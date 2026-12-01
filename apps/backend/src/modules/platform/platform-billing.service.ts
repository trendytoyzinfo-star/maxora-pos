/**
 * SaaS collections: invoices, manual payments and overdue labelling.
 * Raw SQL, matching the rest of the platform module. Money is integer paise.
 * No payment gateway and no auto-suspend: Super Admin suspends by hand.
 */

import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { PlatformAuditService } from './platform-audit.service';
import {
  DEFAULT_GRACE_DAYS,
  addDays,
  assertPayable,
  billingStatusFor,
  computeGst,
  financialYear,
  formatInvoiceNumber,
  parseInvoiceInput,
  parsePaymentInput,
  parseVoidReason,
  periodEndFor,
  stateCodeFromGstin,
} from './billing-rules';

export interface InvoiceRow {
  id: string;
  number: string;
  restaurantId: string;
  restaurantName?: string;
  planName: string | null;
  periodStart: Date;
  periodEnd: Date;
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalPaise: number;
  paidPaise: number;
  gstApplied: boolean;
  status: 'ISSUED' | 'PAID' | 'VOID';
  customerName: string;
  customerGstin: string | null;
  customerStateCode: string | null;
  supplierName: string | null;
  supplierGstin: string | null;
  supplierAddress: string | null;
  issuedAt: Date;
  dueAt: Date;
  paidAt: Date | null;
  voidedAt: Date | null;
  voidReason: string | null;
}

const INVOICE_COLUMNS = `i.id, i.number, i."restaurantId", i."planName", i."periodStart", i."periodEnd",
  i."subtotalPaise", i."cgstPaise", i."sgstPaise", i."igstPaise", i."totalPaise", i."paidPaise",
  i."gstApplied", i.status, i."customerName", i."customerGstin", i."customerStateCode",
  i."supplierName", i."supplierGstin", i."supplierAddress", i."issuedAt", i."dueAt", i."paidAt",
  i."voidedAt", i."voidReason"`;

@Injectable()
export class PlatformBillingService {
  private readonly log = new Logger(PlatformBillingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PlatformAuditService,
    private readonly config: ConfigService,
  ) {}

  // ── Settings (env, never hardcoded) ──────────────────────────────────────

  private supplier() {
    const gstin = (this.config.get<string>('PLATFORM_GSTIN') ?? '').trim().toUpperCase();
    return {
      gstin: gstin || null,
      name: (this.config.get<string>('PLATFORM_LEGAL_NAME') ?? '').trim() || null,
      address: (this.config.get<string>('PLATFORM_ADDRESS') ?? '').trim() || null,
      prefix: (this.config.get<string>('PLATFORM_INVOICE_PREFIX') ?? 'MAX').trim() || 'MAX',
      stateCode:
        stateCodeFromGstin(gstin) ??
        ((this.config.get<string>('PLATFORM_STATE_CODE') ?? '').trim() || null),
    };
  }

  private graceDays(): number {
    const n = Number(this.config.get<string>('BILLING_GRACE_DAYS'));
    return Number.isInteger(n) && n >= 0 && n <= 60 ? n : DEFAULT_GRACE_DAYS;
  }

  /** Shown on the billing page so a missing GST setup is obvious. */
  settings() {
    const s = this.supplier();
    return {
      gstEnabled: !!s.gstin,
      legalName: s.name,
      gstin: s.gstin,
      address: s.address,
      stateCode: s.stateCode,
      invoicePrefix: s.prefix,
      graceDays: this.graceDays(),
      letterhead: this.letterhead(),
    };
  }

  /** Contact and payment lines printed on the invoice letterhead (env, all optional). */
  private letterhead() {
    const get = (key: string) => (this.config.get<string>(key) ?? '').trim() || null;
    return {
      brandName: get('PLATFORM_BRAND_NAME'),
      phone: get('PLATFORM_PHONE'),
      email: get('PLATFORM_EMAIL'),
      website: get('PLATFORM_WEBSITE'),
      upiId: get('PLATFORM_UPI_ID'),
      bankDetails: get('PLATFORM_BANK_DETAILS'),
    };
  }

  // ── Summary ──────────────────────────────────────────────────────────────

  async summary() {
    const [mrr, collected, outstanding, overdue] = await Promise.all([
      this.prisma.$queryRawUnsafe<Array<{ total: number }>>(
        `SELECT COALESCE(SUM(p."monthlyPriceInr"), 0)::int AS total
           FROM restaurants r JOIN saas_plans p ON p.id = r."planId"
          WHERE r.status = 'ACTIVE' AND p."monthlyPriceInr" > 0`,
      ),
      this.prisma.$queryRawUnsafe<Array<{ total: number }>>(
        `SELECT COALESCE(SUM(pay."amountPaise"), 0)::int AS total
           FROM saas_payments pay JOIN saas_invoices i ON i.id = pay."invoiceId"
          WHERE i.status <> 'VOID'
            AND pay."receivedAt" >= date_trunc('month', NOW() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata'`,
      ),
      this.prisma.$queryRawUnsafe<Array<{ total: number }>>(
        `SELECT COALESCE(SUM("totalPaise" - "paidPaise"), 0)::int AS total
           FROM saas_invoices WHERE status = 'ISSUED'`,
      ),
      this.prisma.$queryRawUnsafe<Array<{ count: number }>>(
        `SELECT COUNT(*)::int AS count FROM restaurants
          WHERE "billingStatus" IN ('OVERDUE','GRACE') AND status <> 'DELETED'`,
      ),
    ]);
    return {
      mrrInr: mrr[0]?.total ?? 0,
      collectedThisMonthPaise: collected[0]?.total ?? 0,
      outstandingPaise: outstanding[0]?.total ?? 0,
      overdueCount: overdue[0]?.count ?? 0,
      settings: this.settings(),
    };
  }

  // ── Invoices ─────────────────────────────────────────────────────────────

  async listInvoices(q: {
    status?: string;
    restaurantId?: string;
    month?: string; // YYYY-MM, matched on issue date (IST)
    skip?: number;
    take?: number;
  }) {
    const where: string[] = [];
    const vals: unknown[] = [];
    if (q.status) {
      if (!['ISSUED', 'PAID', 'VOID', 'OVERDUE'].includes(q.status)) {
        throw new BadRequestException('Unknown status');
      }
      if (q.status === 'OVERDUE') {
        where.push(`i.status = 'ISSUED' AND i."dueAt" < NOW()`);
      } else {
        vals.push(q.status);
        where.push(`i.status = $${vals.length}`);
      }
    }
    if (q.restaurantId) {
      vals.push(q.restaurantId);
      where.push(`i."restaurantId" = $${vals.length}`);
    }
    if (q.month) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(q.month)) throw new BadRequestException('month must be YYYY-MM');
      vals.push(q.month);
      where.push(`to_char(i."issuedAt" AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') = $${vals.length}`);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const take = Math.min(Math.max(q.take ?? 25, 1), 100);
    const skip = Math.max(q.skip ?? 0, 0);

    const total = await this.prisma.$queryRawUnsafe<Array<{ count: number }>>(
      `SELECT COUNT(*)::int AS count FROM saas_invoices i ${clause}`,
      ...vals,
    );
    const data = await this.prisma.$queryRawUnsafe<InvoiceRow[]>(
      `SELECT ${INVOICE_COLUMNS}, r.name AS "restaurantName"
         FROM saas_invoices i JOIN restaurants r ON r.id = i."restaurantId"
         ${clause}
        ORDER BY i."issuedAt" DESC, i.number DESC
        LIMIT ${take} OFFSET ${skip}`,
      ...vals,
    );
    return { data, total: total[0]?.count ?? 0 };
  }

  async restaurantInvoices(restaurantId: string) {
    const data = await this.prisma.$queryRawUnsafe<InvoiceRow[]>(
      `SELECT ${INVOICE_COLUMNS} FROM saas_invoices i
        WHERE i."restaurantId" = $1 ORDER BY i."issuedAt" DESC LIMIT 50`,
      restaurantId,
    );
    const r = await this.prisma.$queryRawUnsafe<Array<{ billingStatus: string }>>(
      `SELECT "billingStatus" FROM restaurants WHERE id = $1`,
      restaurantId,
    );
    if (!r[0]) throw new NotFoundException('Restaurant not found');
    return { billingStatus: r[0].billingStatus, invoices: data };
  }

  async getInvoice(id: string) {
    const rows = await this.prisma.$queryRawUnsafe<InvoiceRow[]>(
      `SELECT ${INVOICE_COLUMNS}, r.name AS "restaurantName"
         FROM saas_invoices i JOIN restaurants r ON r.id = i."restaurantId"
        WHERE i.id = $1`,
      id,
    );
    if (!rows[0]) throw new NotFoundException('Invoice not found');
    const payments = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; amountPaise: number; method: string; reference: string | null; receivedAt: Date; recordedBy: string | null }>
    >(
      `SELECT id, "amountPaise", method, reference, "receivedAt", "recordedBy"
         FROM saas_payments WHERE "invoiceId" = $1 ORDER BY "receivedAt" ASC, "createdAt" ASC`,
      id,
    );
    return { ...rows[0], payments };
  }

  async createInvoice(body: unknown, actorId: string, ip?: string) {
    const input = this.parse(() => parseInvoiceInput(body));
    const rest = await this.prisma.$queryRawUnsafe<
      Array<{ id: string; name: string; legalName: string | null; status: string; planId: string | null }>
    >(
      `SELECT id, name, "legalName", status::text AS status, "planId" FROM restaurants WHERE id = $1`,
      input.restaurantId,
    );
    const r = rest[0];
    if (!r) throw new NotFoundException('Restaurant not found');
    if (r.status === 'DELETED') throw new BadRequestException('Cannot invoice a deleted restaurant');

    let planName: string | null = null;
    let subtotalPaise = input.amountPaise;
    if (r.planId) {
      const plan = await this.prisma.$queryRawUnsafe<Array<{ name: string; monthlyPriceInr: number }>>(
        `SELECT name, "monthlyPriceInr" FROM saas_plans WHERE id = $1`,
        r.planId,
      );
      planName = plan[0]?.name ?? null;
      if (subtotalPaise === null && plan[0]) subtotalPaise = plan[0].monthlyPriceInr * 100;
    }
    if (subtotalPaise === null || subtotalPaise <= 0) {
      throw new BadRequestException('This restaurant has no priced plan. Assign a plan or enter an amount.');
    }

    const gstin = await this.prisma.$queryRawUnsafe<Array<{ gstNumber: string | null }>>(
      `SELECT "gstNumber" FROM branches WHERE "restaurantId" = $1 ORDER BY "createdAt" ASC LIMIT 1`,
      input.restaurantId,
    );
    const customerGstin = gstin[0]?.gstNumber?.trim().toUpperCase() || null;

    const sup = this.supplier();
    const gstApplied = !!sup.gstin;
    const customerStateCode =
      input.customerStateCode ?? stateCodeFromGstin(customerGstin) ?? sup.stateCode;
    // With no way to tell the buyer's state we treat it as the seller's own state.
    const sameState = !customerStateCode || !sup.stateCode || customerStateCode === sup.stateCode;
    const gst = computeGst(subtotalPaise, { gstApplied, sameState });

    const now = new Date();
    const periodStart = input.periodStart ?? now;
    const periodEnd = periodEndFor(periodStart);
    const dueAt = addDays(now, input.dueInDays);
    const id = randomUUID();

    let number = '';
    try {
      number = await this.prisma.$transaction(async (tx) => {
        const fy = financialYear(now);
        const seq = await tx.$queryRawUnsafe<Array<{ lastNo: number }>>(
          `INSERT INTO saas_invoice_counters (fy, "lastNo") VALUES ($1, 1)
           ON CONFLICT (fy) DO UPDATE SET "lastNo" = saas_invoice_counters."lastNo" + 1
           RETURNING "lastNo"`,
          fy,
        );
        const n = formatInvoiceNumber(sup.prefix, fy, seq[0]!.lastNo);
        await tx.$executeRawUnsafe(
          `INSERT INTO saas_invoices
             (id, number, "restaurantId", "planName", "periodStart", "periodEnd",
              "subtotalPaise", "cgstPaise", "sgstPaise", "igstPaise", "totalPaise",
              "gstApplied", status, "customerName", "customerGstin", "customerStateCode",
              "supplierName", "supplierGstin", "supplierAddress", "issuedAt", "dueAt", "createdBy")
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'ISSUED',$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
          id, n, r.id, planName, periodStart, periodEnd,
          gst.subtotalPaise, gst.cgstPaise, gst.sgstPaise, gst.igstPaise, gst.totalPaise,
          gstApplied, r.legalName || r.name, customerGstin, customerStateCode,
          sup.name, sup.gstin, sup.address, now, dueAt, actorId,
        );
        return n;
      });
    } catch (e) {
      if (/one_per_period|23505|unique constraint/i.test((e as Error).message)) {
        throw new BadRequestException('An invoice already exists for this restaurant and period');
      }
      throw e;
    }

    await this.audit.record({
      actorId, action: 'INVOICE_ISSUE', entity: 'SaasInvoice', entityId: id,
      after: { number, restaurantId: r.id, ...gst, gstApplied, dueAt }, ip,
    });
    await this.refreshBillingStatus(r.id, actorId, ip);
    return this.getInvoice(id);
  }

  async recordPayment(invoiceId: string, body: unknown, actorId: string, ip?: string) {
    const pay = this.parse(() => parsePaymentInput(body));
    const paymentId = randomUUID();

    const restaurantId = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRawUnsafe<
        Array<{ restaurantId: string; status: string; totalPaise: number; paidPaise: number }>
      >(
        `SELECT "restaurantId", status, "totalPaise", "paidPaise" FROM saas_invoices WHERE id = $1 FOR UPDATE`,
        invoiceId,
      );
      const inv = rows[0];
      if (!inv) throw new NotFoundException('Invoice not found');
      if (inv.status !== 'ISSUED') throw new BadRequestException(`A ${inv.status.toLowerCase()} invoice cannot take payments`);
      this.parse(() => assertPayable(inv.totalPaise, inv.paidPaise, pay.amountPaise));

      const newPaid = inv.paidPaise + pay.amountPaise;
      const full = newPaid === inv.totalPaise;
      await tx.$executeRawUnsafe(
        `INSERT INTO saas_payments (id, "invoiceId", "amountPaise", method, reference, "receivedAt", "recordedBy")
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        paymentId, invoiceId, pay.amountPaise, pay.method, pay.reference, pay.receivedAt, actorId,
      );
      await tx.$executeRawUnsafe(
        `UPDATE saas_invoices SET "paidPaise" = $2, status = $3, "paidAt" = $4 WHERE id = $1`,
        invoiceId, newPaid, full ? 'PAID' : 'ISSUED', full ? new Date() : null,
      );
      return inv.restaurantId;
    });

    await this.audit.record({
      actorId, action: 'INVOICE_PAYMENT', entity: 'SaasInvoice', entityId: invoiceId,
      after: { paymentId, amountPaise: pay.amountPaise, method: pay.method, reference: pay.reference }, ip,
    });
    await this.refreshBillingStatus(restaurantId, actorId, ip);
    return this.getInvoice(invoiceId);
  }

  async voidInvoice(invoiceId: string, body: unknown, actorId: string, ip?: string) {
    const reason = this.parse(() => parseVoidReason(body));
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{ restaurantId: string; status: string; number: string; paidPaise: number }>
    >(
      `SELECT "restaurantId", status, number, "paidPaise" FROM saas_invoices WHERE id = $1`,
      invoiceId,
    );
    const inv = rows[0];
    if (!inv) throw new NotFoundException('Invoice not found');
    if (inv.status === 'VOID') throw new BadRequestException('Invoice is already void');
    if (inv.paidPaise > 0) {
      throw new BadRequestException('This invoice has payments recorded and cannot be voided');
    }
    await this.prisma.$executeRawUnsafe(
      `UPDATE saas_invoices SET status = 'VOID', "voidedAt" = NOW(), "voidReason" = $2 WHERE id = $1 AND status = 'ISSUED'`,
      invoiceId, reason,
    );
    await this.audit.record({
      actorId, action: 'INVOICE_VOID', entity: 'SaasInvoice', entityId: invoiceId,
      before: { status: inv.status, number: inv.number }, after: { status: 'VOID', reason }, ip,
    });
    await this.refreshBillingStatus(inv.restaurantId, actorId, ip);
    return this.getInvoice(invoiceId);
  }

  // ── Overdue labelling ────────────────────────────────────────────────────

  /**
   * Sets restaurants.billingStatus from the oldest unpaid invoice. It is an
   * absolute value, so running it twice changes nothing. Returns true if it
   * changed. Never suspends a restaurant.
   */
  async refreshBillingStatus(
    restaurantId: string,
    actorId?: string,
    ip?: string,
    now: Date = new Date(),
  ): Promise<boolean> {
    const due = await this.prisma.$queryRawUnsafe<Array<{ dueAt: Date | null }>>(
      `SELECT MIN("dueAt") AS "dueAt" FROM saas_invoices
        WHERE "restaurantId" = $1 AND status = 'ISSUED'`,
      restaurantId,
    );
    const next = billingStatusFor(due[0]?.dueAt ?? null, now, this.graceDays());
    const cur = await this.prisma.$queryRawUnsafe<Array<{ billingStatus: string }>>(
      `SELECT "billingStatus" FROM restaurants WHERE id = $1`,
      restaurantId,
    );
    if (!cur[0] || cur[0].billingStatus === next) return false;
    await this.prisma.$executeRawUnsafe(
      `UPDATE restaurants SET "billingStatus" = $2 WHERE id = $1`,
      restaurantId, next,
    );
    await this.audit.record({
      actorId, action: 'BILLING_STATUS_CHANGE', entity: 'Restaurant', entityId: restaurantId,
      before: { billingStatus: cur[0].billingStatus }, after: { billingStatus: next }, ip,
    });
    return true;
  }

  async runOverdueJob(now: Date = new Date()): Promise<{ checked: number; changed: number }> {
    const ids = await this.prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `SELECT DISTINCT "restaurantId" AS id FROM saas_invoices WHERE status = 'ISSUED'
       UNION
       SELECT id FROM restaurants WHERE "billingStatus" <> 'CURRENT'`,
    );
    let changed = 0;
    for (const { id } of ids) {
      if (await this.refreshBillingStatus(id, undefined, undefined, now)) changed++;
    }
    return { checked: ids.length, changed };
  }

  @Cron(CronExpression.EVERY_DAY_AT_2AM)
  async dailyOverdueCheck() {
    try {
      const r = await this.runOverdueJob();
      this.log.log(`Billing check: ${r.checked} restaurants, ${r.changed} changed`);
    } catch (e) {
      this.log.error(`Billing check failed: ${(e as Error).message}`);
    }
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  private parse<T>(fn: () => T): T {
    try {
      return fn();
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
  }
}
