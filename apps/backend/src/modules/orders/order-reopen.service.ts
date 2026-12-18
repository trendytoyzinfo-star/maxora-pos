import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import {
  permissionSatisfied,
  type ReopenInfoDto,
  type ReopenOrderDto,
  type SessionUser,
} from '@maxora/types';
import { AuditService } from '../../audit/audit.service';
import {
  effectivePermissions,
  permissionInclude,
} from '../../auth/effective-permissions';
import { PrismaService } from '../../prisma/prisma.service';
import { RealtimeGateway } from '../../realtime/realtime.gateway';
import { GiftCardsService } from '../gift-cards/gift-cards.service';
import { InventoryService } from '../inventory/inventory.service';
import { computeOrderTotals, priceLine, round2 } from './pricing';
import {
  REOPEN_LOCKOUT_MS,
  REOPEN_MAX_PIN_FAILURES,
  pointsKey,
  reopenBlockReason,
} from './reopen-rules';

// PrismaService is assignable to the transaction client, so one type serves both the plain and the in-transaction read.
type Db = Prisma.TransactionClient;

const PERMISSION = 'orders.reopen';

/**
 * Takes a paid bill back to OPEN on the same trading day, so it can be edited, cancelled or paid again.
 *
 * Nothing is rewritten silently: stock, loyalty points and gift-card balance are put back with compensating entries,
 * the payments that were on the bill are kept in the reopen record (and removed from the live payments table so
 * reports count only the new payment), and every reopen is audited with who asked, who approved, and why.
 * Everything happens in one transaction: it all happens or none of it does.
 */
@Injectable()
export class OrderReopenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly inventory: InventoryService,
    private readonly giftCards: GiftCardsService,
    private readonly realtime: RealtimeGateway,
  ) {}

  // ---------------------------------------------------------------- info

  async info(
    branchId: string,
    orderId: string,
    actor: SessionUser,
  ): Promise<ReopenInfoDto> {
    const { facts } = await this.loadFacts(this.prisma, branchId, orderId);
    const blockedReason = reopenBlockReason(facts);
    const canReopenDirectly = permissionSatisfied(actor.permissions, PERMISSION);
    const approvers =
      blockedReason || canReopenDirectly
        ? []
        : await this.listApprovers(actor);
    return {
      allowed: blockedReason === null,
      blockedReason,
      canReopenDirectly,
      approvers,
    };
  }

  private async listApprovers(actor: SessionUser) {
    const users = await this.prisma.user.findMany({
      where: {
        restaurantId: actor.restaurantId,
        isActive: true,
        pinHash: { not: null },
        id: { not: actor.id },
      },
      include: permissionInclude,
      orderBy: { name: 'asc' },
    });
    return users
      .filter((u) => permissionSatisfied(effectivePermissions(u), PERMISSION))
      .map((u) => ({ id: u.id, name: u.name, roleName: u.role.name }));
  }

  // -------------------------------------------------------------- reopen

  async reopen(
    branchId: string,
    orderId: string,
    actor: SessionUser,
    dto: ReopenOrderDto,
  ) {
    // Cheap checks first, so a bill that cannot be reopened never costs an approver a PIN attempt.
    const { facts } = await this.loadFacts(this.prisma, branchId, orderId);
    const blocked = reopenBlockReason(facts);
    if (blocked) throw new BadRequestException(blocked);

    const direct = permissionSatisfied(actor.permissions, PERMISSION);
    let approverId = actor.id;
    let method: 'DIRECT' | 'PIN' = 'DIRECT';
    if (!direct) {
      if (!dto.approverId || !dto.pin) {
        throw new BadRequestException(
          'A manager or owner has to approve this: pick their name and have them type their own PIN',
        );
      }
      const approver = await this.checkApproverPin(
        actor,
        orderId,
        dto.approverId,
        dto.pin,
      );
      approverId = approver.id;
      method = 'PIN';
    }

    const reopenId = randomUUID();
    const now = new Date();
    const summary = await this.prisma.$transaction(async (tx) => {
      // Row lock on the bill for the rest of this transaction: a second reopen, a refund or a checkout for the same
      // order waits here, then sees the new state. Fails when the bill is no longer PAID.
      const locked = await tx.order.updateMany({
        where: { id: orderId, branchId, status: 'PAID' },
        data: { updatedAt: now },
      });
      if (locked.count === 0) {
        throw new ConflictException(
          'This bill is no longer paid, so it cannot be reopened',
        );
      }
      // Everything below is decided on the locked row, not on the earlier read.
      const { order, facts: fresh } = await this.loadFacts(
        tx,
        branchId,
        orderId,
        now,
      );
      const stillBlocked = reopenBlockReason(fresh);
      if (stillBlocked) throw new BadRequestException(stillBlocked);

      const cycle = await tx.orderReopen.count({ where: { orderId } });

      const creditPayments = order.payments.filter(
        (payment) => payment.method === 'CREDIT',
      );
      if (order.customerId && creditPayments.length > 0) {
        const creditCharged = round2(
          creditPayments.reduce(
            (sum, payment) => sum + Number(payment.amount),
            0,
          ),
        );
        await tx.$queryRaw`SELECT "id" FROM "customers" WHERE "id" = ${order.customerId} AND "branchId" = ${branchId} FOR UPDATE`;
        const customer = await tx.customer.findFirst({
          where: { id: order.customerId, branchId },
          select: { creditBalance: true },
        });
        if (!customer) throw new NotFoundException('Customer not found');
        const balance = Number(customer.creditBalance);
        const reversed = Math.min(balance, creditCharged);
        if (reversed > 0) {
          await tx.customer.update({
            where: { id: order.customerId },
            data: { creditBalance: { decrement: reversed } },
          });
        }
        await tx.creditEntry.create({
          data: {
            branchId,
            customerId: order.customerId,
            orderId,
            paymentId: creditPayments[0].id,
            type: 'ADJUSTMENT',
            amount: reversed,
            method: 'CREDIT',
            note: 'Reversed credit charge when reopening the order',
            balanceAfter: round2(balance - reversed),
            createdById: actor.id,
          },
        });
      }

      // 1. Stock the sale took out goes back.
      const stockRestored = await this.inventory.reverseAllForOrder(
        tx,
        branchId,
        actor.id,
        orderId,
      );

      // 2. Gift-card money goes back on the card.
      const giftCards = await this.giftCards.creditBack(tx, orderId);

      // 3. Loyalty: points the guest used are returned, points the sale earned are taken back (never below zero).
      const loyalty = await this.reverseLoyalty(tx, {
        branchId,
        reopenId,
        cycle,
        order,
      });

      // 4. The payments move into the reopen record; the bill is back to a clean OPEN bill.
      const payments = order.payments.map((p) => ({
        method: p.method,
        amount: Number(p.amount),
        tendered: p.tendered === null ? null : Number(p.tendered),
        changeGiven: p.changeGiven === null ? null : Number(p.changeGiven),
        reference: p.reference,
        createdById: p.createdById,
        createdAt: p.createdAt.toISOString(),
      }));
      await tx.payment.deleteMany({ where: { orderId } });

      const totals = computeOrderTotals(
        order.items.map((item) =>
          priceLine({
            quantity: item.quantity,
            unitPriceInclusive: Number(item.lineTotal) / item.quantity,
            taxRatePercent: Number(item.taxRateSnapshot),
          }),
        ),
      );
      await tx.order.update({
        where: { id: orderId, status: 'PAID' },
        data: {
          status: 'OPEN',
          billedAt: null,
          subtotal: totals.subtotal,
          taxAmount: totals.taxAmount,
          totalAmount: totals.subtotal,
          discountAmount: 0,
          discountType: null,
          discountValue: null,
          discountReason: null,
          tipAmount: 0,
          loyaltyPointsRedeemed: 0,
          loyaltyDiscountAmount: 0,
          couponCode: null,
          promotionName: null,
          isComplimentary: false,
          complimentaryReason: null,
          complimentaryNote: null,
          complimentaryApprovedById: null,
          complimentaryValue: null,
        },
      });

      // 5. A dine-in table that was freed when the bill was paid is occupied again.
      if (order.tableId) {
        // Only a table that is free or being cleaned: never over a table that has been reserved, taken out of service
        // or already seated with someone else.
        await tx.table.updateMany({
          where: { id: order.tableId, status: { in: ['AVAILABLE', 'CLEANING'] } },
          data: { status: 'OCCUPIED', statusSince: now },
        });
      }

      const snapshot = {
        total: Number(order.totalAmount),
        subtotal: Number(order.subtotal),
        discountAmount: Number(order.discountAmount),
        tipAmount: Number(order.tipAmount),
        billedAt: order.billedAt?.toISOString() ?? null,
        payments,
        stockRestored,
        giftCards,
        loyalty,
      };
      await tx.orderReopen.create({
        data: {
          id: reopenId,
          branchId,
          orderId,
          orderNumber: order.orderNumber,
          reason: dto.reason,
          requestedById: actor.id,
          approvedById: approverId,
          method,
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
        },
      });
      return { orderNumber: order.orderNumber, tableId: order.tableId, snapshot };
    });

    await this.audit.record({
      userId: actor.id,
      action: 'order.reopened',
      entity: 'Order',
      entityId: orderId,
      metadata: {
        orderNumber: summary.orderNumber,
        reason: dto.reason,
        method,
        requestedBy: actor.id,
        approvedBy: approverId,
        reopenId,
        total: summary.snapshot.total,
        payments: summary.snapshot.payments.map(
          (p) => `${p.method}:${p.amount}`,
        ),
        stockItemsRestored: summary.snapshot.stockRestored.length,
        giftCardMoneyReturned: summary.snapshot.giftCards.reduce(
          (sum, g) => sum + g.amount,
          0,
        ),
        loyalty: summary.snapshot.loyalty,
      },
    });

    this.realtime.emitToBranch(branchId, 'order.updated', {
      id: orderId,
      status: 'OPEN',
    });
    if (summary.tableId) {
      this.realtime.emitToBranch(branchId, 'table.updated', {
        id: summary.tableId,
      });
    }
    return { id: orderId, orderNumber: summary.orderNumber, status: 'OPEN' };
  }

  // -------------------------------------------------------------- pieces

  private async loadFacts(
    db: Db,
    branchId: string,
    orderId: string,
    now = new Date(),
  ) {
    const order = await db.order.findFirst({
      where: { id: orderId, branchId },
      include: {
        items: true,
        payments: true,
        refunds: { select: { id: true } },
        branch: {
          select: {
            restaurant: {
              select: { timezone: true, salesDayStartMinutes: true },
            },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    // NEEDS_REVIEW means the gateway took the money but the order could not be settled: that money is not ours to
    // move by reopening either.
    const paidAt = order.billedAt;
    const [gatewayPaidCount, fiscalRecords, rewards, tillClosings, phoneClosings] =
      await Promise.all([
        db.gatewayPayment.count({
          where: { orderId, status: { in: ['SUCCEEDED', 'NEEDS_REVIEW'] } },
        }),
        db.verifactuRecord.count({ where: { orderId } }),
        db.referral.count({ where: { qualifyingOrderId: orderId } }),
        // A drawer closed after the bill was paid already counted it. (By time, not by date, so a restaurant whose
        // trading day crosses midnight is judged correctly.)
        paidAt
          ? db.cashClosing.count({ where: { branchId, createdAt: { gte: paidAt } } })
          : Promise.resolve(0),
        paidAt
          ? db.phoneTillClosing.count({ where: { branchId, closedAt: { gte: paidAt } } })
          : Promise.resolve(0),
      ]);
    const r = order.branch.restaurant;
    return {
      order,
      facts: {
        status: order.status,
        billedAt: order.billedAt,
        now,
        timezone: r.timezone,
        salesDayStartMinutes: r.salesDayStartMinutes,
        refundCount: order.refunds.length,
        gatewayPaidCount,
        closedSincePaid: tillClosings + phoneClosings > 0,
        hasFiscalRecord: fiscalRecords > 0,
        paidReferralReward: rewards > 0,
      },
    };
  }

  private async reverseLoyalty(
    tx: Prisma.TransactionClient,
    a: {
      branchId: string;
      reopenId: string;
      cycle: number;
      order: { id: string; customerId: string | null; loyaltyPointsRedeemed: number };
    },
  ) {
    const none = { pointsReturned: 0, pointsTakenBack: 0, shortfall: 0 };
    const { order } = a;
    if (!order.customerId) return none;

    const earnedRow = await tx.pointsLedger.findUnique({
      where: { idempotencyKey: pointsKey('earn', order.id, a.cycle) },
      select: { delta: true },
    });
    const earned = earnedRow?.delta ?? 0;
    const redeemed = order.loyaltyPointsRedeemed;

    if (redeemed > 0) {
      await tx.customer.update({
        where: { id: order.customerId },
        data: { loyaltyPoints: { increment: redeemed } },
      });
      await tx.pointsLedger.create({
        data: {
          branchId: a.branchId,
          customerId: order.customerId,
          delta: redeemed,
          reason: 'REOPEN_RETURN_REDEEM',
          orderId: order.id,
          idempotencyKey: `reopen-redeem:${a.reopenId}`,
        },
      });
    }

    let takenBack = 0;
    if (earned > 0) {
      const customer = await tx.customer.findUniqueOrThrow({
        where: { id: order.customerId },
        select: { loyaltyPoints: true },
      });
      // If the guest already spent some of what this sale earned, only what is left can be taken back.
      takenBack = Math.min(earned, Math.max(customer.loyaltyPoints, 0));
      if (takenBack > 0) {
        const res = await tx.customer.updateMany({
          where: { id: order.customerId, loyaltyPoints: { gte: takenBack } },
          data: { loyaltyPoints: { decrement: takenBack } },
        });
        if (res.count === 0) {
          throw new ConflictException(
            'The customer\u2019s points changed while reopening - please try again',
          );
        }
        await tx.pointsLedger.create({
          data: {
            branchId: a.branchId,
            customerId: order.customerId,
            delta: -takenBack,
            reason: 'REOPEN_REVERSE_EARN',
            orderId: order.id,
            idempotencyKey: `reopen-earn:${a.reopenId}`,
          },
        });
      }
    }
    return {
      pointsReturned: redeemed,
      pointsTakenBack: takenBack,
      shortfall: round2(earned - takenBack),
    };
  }

  // ------------------------------------------------------------ PIN check

  /**
   * The approver is a named person (picked from a list) with their own PIN: the audit log then says exactly who
   * approved. Wrong PINs count per approver and lock that approver out for a while, kept in the database so a
   * restart does not clear it. Every refusal reads the same, so it never reveals which part was wrong.
   */
  private async checkApproverPin(
    actor: SessionUser,
    orderId: string,
    approverId: string,
    pin: string,
  ) {
    const key = `reopen-pin:${approverId}`;
    const refuse = new ForbiddenException(
      'That approval did not work. Check the name and the PIN',
    );
    if (await this.isLocked(key)) {
      throw new ForbiddenException(
        'Too many wrong PINs for this person. Try again in 15 minutes, or ask someone else to approve',
      );
    }
    const approver = await this.prisma.user.findFirst({
      where: {
        id: approverId,
        restaurantId: actor.restaurantId,
        isActive: true,
      },
      include: permissionInclude,
    });
    if (
      !approver ||
      !approver.pinHash ||
      approver.id === actor.id ||
      !permissionSatisfied(effectivePermissions(approver), PERMISSION)
    ) {
      throw refuse;
    }
    const ok = await bcrypt.compare(pin, approver.pinHash);
    if (!ok) {
      const lockedNow = await this.recordFailure(key);
      await this.audit.record({
        userId: actor.id,
        action: 'order.reopen_pin_failed',
        entity: 'Order',
        entityId: orderId,
        metadata: { approverId, lockedNow },
      });
      throw refuse;
    }
    await this.clearFailures(key);
    return approver;
  }

  // Lockout store. If the database cannot be reached the approval is refused (fails closed), never waved through.
  private unavailable() {
    return new ServiceUnavailableException(
      'Approval is not available right now. Ask a manager to reopen it from their own login',
    );
  }

  private async isLocked(key: string): Promise<boolean> {
    try {
      const row = await this.prisma.authLockout.findUnique({ where: { key } });
      if (!row?.lockedUntil) return false;
      if (row.lockedUntil.getTime() > Date.now()) return true;
      await this.prisma.authLockout.deleteMany({ where: { key } });
      return false;
    } catch {
      throw this.unavailable();
    }
  }

  /** True when this failure triggered the lockout. */
  private async recordFailure(key: string): Promise<boolean> {
    try {
      const row = await this.prisma.authLockout.upsert({
        where: { key },
        create: { key, failedCount: 1 },
        update: { failedCount: { increment: 1 } },
      });
      if (row.failedCount >= REOPEN_MAX_PIN_FAILURES) {
        await this.prisma.authLockout.update({
          where: { key },
          data: {
            failedCount: 0,
            lockedUntil: new Date(Date.now() + REOPEN_LOCKOUT_MS),
          },
        });
        return true;
      }
      return false;
    } catch {
      throw this.unavailable();
    }
  }

  private async clearFailures(key: string): Promise<void> {
    await this.prisma.authLockout.deleteMany({ where: { key } }).catch(() => undefined);
  }
}
