import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type {
  CreditLimitDto,
  CreditReceiptDto,
  CustomerAddressDto,
  CustomerAddressUpdateDto,
  CustomerDto,
} from '@maxora/types';
import { AuditService } from '../../audit/audit.service';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(branchId: string, search?: string, onlyOwing?: boolean) {
    return this.prisma.customer.findMany({
      where: {
        branchId,
        ...(onlyOwing ? { creditBalance: { gt: 0 } } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { phone: { contains: search } },
                { email: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getById(branchId: string, id: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, branchId },
      include: {
        orders: {
          where: { status: 'PAID' },
          orderBy: { billedAt: 'desc' },
          take: 20,
          select: {
            id: true,
            orderNumber: true,
            totalAmount: true,
            billedAt: true,
          },
        },
        giftCards: true,
        addresses: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }] },
      },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  async creditLedger(
    branchId: string,
    customerId: string,
    page = 1,
    pageSize = 25,
  ) {
    await this.assertInBranch(branchId, customerId);
    const safePage = Math.max(1, Math.floor(page));
    const safePageSize = Math.min(100, Math.max(1, Math.floor(pageSize)));
    const where = { branchId, customerId };
    const [entries, total, customer] = await Promise.all([
      this.prisma.creditEntry.findMany({
        where,
        include: {
          order: { select: { id: true, orderNumber: true } },
          createdBy: { select: { id: true, name: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (safePage - 1) * safePageSize,
        take: safePageSize,
      }),
      this.prisma.creditEntry.count({ where }),
      this.prisma.customer.findUniqueOrThrow({
        where: { id: customerId },
        select: { creditBalance: true, creditLimit: true },
      }),
    ]);
    const creditBalance = Number(customer.creditBalance);
    const creditLimit =
      customer.creditLimit === null ? null : Number(customer.creditLimit);
    const mappedEntries = entries.map((entry) => ({
      id: entry.id,
      orderId: entry.orderId ?? null,
      orderNumber: entry.order?.orderNumber ?? null,
      type: entry.type,
      method: entry.method,
      amount: Number(entry.amount),
      balanceAfter: Number(entry.balanceAfter),
      reference: entry.reference,
      note: entry.note,
      date: entry.createdAt,
      who: entry.createdBy
        ? { id: entry.createdBy.id, name: entry.createdBy.name }
        : null,
    }));
    return {
      customerId,
      creditBalance,
      creditLimit,
      balance: creditBalance,
      limit: creditLimit,
      entries: mappedEntries,
      data: mappedEntries,
      total,
      page: safePage,
      pageSize: safePageSize,
      totalPages: Math.max(1, Math.ceil(total / safePageSize)),
    };
  }

  async receiveCredit(
    branchId: string,
    customerId: string,
    userId: string,
    dto: CreditReceiptDto,
  ) {
    const entry = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "customers" WHERE "id" = ${customerId} AND "branchId" = ${branchId} FOR UPDATE`;
      const customer = await tx.customer.findFirst({
        where: { id: customerId, branchId },
      });
      if (!customer) throw new NotFoundException('Customer not found');
      const balance = Number(customer.creditBalance);
      if (dto.amount > balance) {
        throw new BadRequestException(
          `Customer owes only Rs ${balance.toFixed(2)}`,
        );
      }
      const balanceAfter = Number((balance - dto.amount).toFixed(2));
      await tx.customer.update({
        where: { id: customerId },
        data: { creditBalance: { decrement: dto.amount } },
      });
      return tx.creditEntry.create({
        data: {
          branchId,
          customerId,
          type: 'RECEIPT',
          amount: dto.amount,
          method: dto.method,
          reference: dto.reference?.trim() || null,
          note: dto.note?.trim() || null,
          balanceAfter,
          createdById: userId,
          createdAt: new Date(dto.receivedAt),
        },
      });
    });
    await this.audit.record({
      userId,
      action: 'customer.credit_receipt_recorded',
      entity: 'Customer',
      entityId: customerId,
      metadata: { amount: dto.amount, method: dto.method },
    });
    return entry;
  }

  async setCreditLimit(
    branchId: string,
    customerId: string,
    userId: string,
    dto: CreditLimitDto,
  ) {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "customers" WHERE "id" = ${customerId} AND "branchId" = ${branchId} FOR UPDATE`;
      const customer = await tx.customer.findFirst({
        where: { id: customerId, branchId },
      });
      if (!customer) throw new NotFoundException('Customer not found');
      return tx.customer.update({
        where: { id: customerId },
        data: { creditLimit: dto.creditLimit },
        select: { id: true, creditLimit: true, creditBalance: true },
      });
    });
    await this.audit.record({
      userId,
      action: 'customer.credit_limit_changed',
      entity: 'Customer',
      entityId: customerId,
      metadata: {
        creditLimit:
          result.creditLimit === null ? null : Number(result.creditLimit),
      },
    });
    return {
      creditLimit:
        result.creditLimit === null ? null : Number(result.creditLimit),
      creditBalance: Number(result.creditBalance),
    };
  }

  // An empty PIN code means "none", stored as null.
  private clean(dto: Partial<CustomerDto>) {
    return dto.pincode === undefined
      ? dto
      : { ...dto, pincode: dto.pincode || null };
  }

  create(branchId: string, dto: CustomerDto) {
    return this.prisma.customer.create({
      data: { ...this.clean(dto), branchId },
    });
  }

  async update(branchId: string, id: string, dto: Partial<CustomerDto>) {
    await this.assertInBranch(branchId, id);
    return this.prisma.customer.update({
      where: { id },
      data: this.clean(dto),
    });
  }

  // Hard delete — Order.customerId and GiftCard.customerId are both
  // optional with onDelete: SetNull (schema.prisma), so this never orphans
  // or blocks on past orders/gift cards; it just detaches them from the
  // profile being removed.
  async remove(branchId: string, id: string) {
    await this.assertInBranch(branchId, id);
    await this.prisma.customer.delete({ where: { id } });
    return { ok: true };
  }

  // ---- Saved delivery addresses -------------------------------------------

  async listAddresses(branchId: string, customerId: string) {
    await this.assertInBranch(branchId, customerId);
    return this.prisma.customerAddress.findMany({
      where: { customerId },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
  }

  async addAddress(
    branchId: string,
    customerId: string,
    dto: CustomerAddressDto,
  ) {
    await this.assertInBranch(branchId, customerId);
    return this.prisma.$transaction(async (tx) => {
      const count = await tx.customerAddress.count({ where: { customerId } });
      // The first address is the default; asking for a new default demotes
      // the old one in the same transaction so there is only ever one.
      const isDefault = count === 0 || dto.isDefault === true;
      if (isDefault) {
        await tx.customerAddress.updateMany({
          where: { customerId },
          data: { isDefault: false },
        });
      }
      return tx.customerAddress.create({
        data: { ...dto, customerId, isDefault },
      });
    });
  }

  async updateAddress(
    branchId: string,
    customerId: string,
    addressId: string,
    dto: CustomerAddressUpdateDto,
  ) {
    await this.assertInBranch(branchId, customerId);
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.customerAddress.findFirst({
        where: { id: addressId, customerId },
      });
      if (!existing) throw new NotFoundException('Address not found');
      if (dto.isDefault === true) {
        await tx.customerAddress.updateMany({
          where: { customerId, NOT: { id: addressId } },
          data: { isDefault: false },
        });
      }
      // Never leave a customer with addresses but no default.
      const data =
        dto.isDefault === false && existing.isDefault
          ? { ...dto, isDefault: true }
          : dto;
      return tx.customerAddress.update({ where: { id: addressId }, data });
    });
  }

  async removeAddress(branchId: string, customerId: string, addressId: string) {
    await this.assertInBranch(branchId, customerId);
    await this.prisma.$transaction(async (tx) => {
      const existing = await tx.customerAddress.findFirst({
        where: { id: addressId, customerId },
      });
      if (!existing) throw new NotFoundException('Address not found');
      await tx.customerAddress.delete({ where: { id: addressId } });
      if (existing.isDefault) {
        const next = await tx.customerAddress.findFirst({
          where: { customerId },
          orderBy: { createdAt: 'asc' },
        });
        if (next) {
          await tx.customerAddress.update({
            where: { id: next.id },
            data: { isDefault: true },
          });
        }
      }
    });
    return { ok: true };
  }

  private async assertInBranch(branchId: string, id: string) {
    const customer = await this.prisma.customer.findFirst({
      where: { id, branchId },
    });
    if (!customer) throw new NotFoundException('Customer not found');
  }
}
