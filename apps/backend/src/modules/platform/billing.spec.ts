import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PLATFORM_ROLES_KEY } from './platform-roles.decorator';
import {
  BILLING_READ_ROLES,
  BILLING_WRITE_ROLES,
  PlatformBillingController,
} from './platform-billing.controller';
import { PlatformBillingService } from './platform-billing.service';
import {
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

describe('computeGst', () => {
  it('splits CGST + SGST 9% each in the same state', () => {
    expect(computeGst(99900, { gstApplied: true, sameState: true })).toEqual({
      subtotalPaise: 99900, cgstPaise: 8991, sgstPaise: 8991, igstPaise: 0, totalPaise: 117882,
    });
  });

  it('charges IGST 18% in a different state', () => {
    expect(computeGst(99900, { gstApplied: true, sameState: false })).toEqual({
      subtotalPaise: 99900, cgstPaise: 0, sgstPaise: 0, igstPaise: 17982, totalPaise: 117882,
    });
  });

  it('rounds once and keeps CGST + SGST equal to the 18% figure', () => {
    // 18% of 1001 paise = 180.18 -> 180, split 90 + 90
    const odd = computeGst(1001, { gstApplied: true, sameState: true });
    expect(odd.cgstPaise + odd.sgstPaise).toBe(180);
    // 18% of 1003 = 180.54 -> 181, split 90 + 91
    const split = computeGst(1003, { gstApplied: true, sameState: true });
    expect(split.cgstPaise).toBe(90);
    expect(split.sgstPaise).toBe(91);
    expect(split.totalPaise).toBe(1003 + 181);
  });

  it('adds no tax on a bill of supply', () => {
    expect(computeGst(50000, { gstApplied: false, sameState: true }).totalPaise).toBe(50000);
  });

  it('rejects fractions and negatives', () => {
    expect(() => computeGst(10.5, { gstApplied: true, sameState: true })).toThrow();
    expect(() => computeGst(-1, { gstApplied: true, sameState: true })).toThrow();
  });
});

describe('invoice numbers and financial year', () => {
  it('runs April to March in IST', () => {
    expect(financialYear(new Date('2026-12-01T00:00:00Z'))).toBe('2026-27');
    expect(financialYear(new Date('2027-03-31T12:00:00Z'))).toBe('2026-27');
    // 31 Mar 20:00 UTC is already 1 Apr in IST
    expect(financialYear(new Date('2027-03-31T20:00:00Z'))).toBe('2027-28');
  });

  it('formats a padded number', () => {
    expect(formatInvoiceNumber('MAX', '2026-27', 1)).toBe('MAX/2026-27/0001');
    expect(formatInvoiceNumber('MAX', '2026-27', 123)).toBe('MAX/2026-27/0123');
  });

  it('reads the state from a GSTIN', () => {
    expect(stateCodeFromGstin('27ABCDE1234F1Z5')).toBe('27');
    expect(stateCodeFromGstin('bad')).toBeNull();
    expect(stateCodeFromGstin(null)).toBeNull();
  });

  it('ends a period one day before the same date next month', () => {
    expect(periodEndFor(new Date('2026-12-05T00:00:00Z')).toISOString().slice(0, 10)).toBe('2027-01-04');
    expect(periodEndFor(new Date('2027-01-31T00:00:00Z')).toISOString().slice(0, 10)).toBe('2027-02-27');
  });
});

describe('billingStatusFor', () => {
  const now = new Date('2026-12-20T00:00:00Z');
  it('is CURRENT with nothing unpaid or not yet due', () => {
    expect(billingStatusFor(null, now)).toBe('CURRENT');
    expect(billingStatusFor(addDays(now, 1), now)).toBe('CURRENT');
  });
  it('is OVERDUE past the due date and GRACE after the grace days', () => {
    expect(billingStatusFor(addDays(now, -1), now, 7)).toBe('OVERDUE');
    expect(billingStatusFor(addDays(now, -7), now, 7)).toBe('OVERDUE');
    expect(billingStatusFor(addDays(now, -8), now, 7)).toBe('GRACE');
  });
});

describe('payments', () => {
  it('allows partial and exact payment', () => {
    expect(() => assertPayable(1000, 0, 400)).not.toThrow();
    expect(() => assertPayable(1000, 400, 600)).not.toThrow();
  });
  it('rejects overpayment and paying a paid invoice', () => {
    expect(() => assertPayable(1000, 400, 601)).toThrow(/more than the balance/);
    expect(() => assertPayable(1000, 1000, 1)).toThrow(/already fully paid/);
  });
  it('parses rupees into paise and needs a reference for UPI and bank', () => {
    const p = parsePaymentInput({ amountInr: 1178.82, method: 'UPI', reference: 'UTR123' });
    expect(p.amountPaise).toBe(117882);
    expect(() => parsePaymentInput({ amountInr: 10, method: 'UPI' })).toThrow();
    expect(() => parsePaymentInput({ amountInr: 10.123, method: 'CASH' })).toThrow();
    expect(() => parsePaymentInput({ amountInr: 0, method: 'CASH' })).toThrow();
    expect(() => parsePaymentInput({ amountInr: 10, method: 'CARD' })).toThrow();
  });
  it('needs a void reason', () => {
    expect(() => parseVoidReason({ reason: 'abc' })).toThrow();
    expect(parseVoidReason({ reason: ' Wrong plan billed ' })).toBe('Wrong plan billed');
  });
  it('validates invoice input', () => {
    expect(() => parseInvoiceInput({})).toThrow();
    expect(parseInvoiceInput({ restaurantId: 'r1' }).dueInDays).toBe(7);
    expect(() => parseInvoiceInput({ restaurantId: 'r1', customerStateCode: '7' })).toThrow();
  });
});

// ── Service, with a scripted database ──────────────────────────────────────

function makeService(opts: { env?: Record<string, string> } = {}) {
  const queries: unknown[][] = [];
  const query = jest.fn();
  const exec = jest.fn().mockResolvedValue(1);
  const prisma: any = {
    $queryRawUnsafe: query,
    $executeRawUnsafe: exec,
    $transaction: jest.fn((cb: (tx: unknown) => unknown) => cb(prisma)),
  };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const config = {
    get: (k: string) => (opts.env ?? {})[k],
  } as unknown as ConfigService;
  const svc = new PlatformBillingService(prisma, audit as any, config);
  return { svc, query, exec, audit, queries };
}

const ENV = {
  PLATFORM_GSTIN: '27ABCDE1234F1Z5',
  PLATFORM_LEGAL_NAME: 'Test Co',
  PLATFORM_ADDRESS: 'Mumbai',
};

describe('PlatformBillingService.createInvoice', () => {
  const restaurant = [{ id: 'r1', name: 'Cafe', legalName: null, status: 'ACTIVE', planId: 'p1' }];
  const plan = [{ name: 'Pro', monthlyPriceInr: 999 }];

  it('uses CGST+SGST for a same-state customer, numbers it and audits it', async () => {
    const { svc, query, exec, audit } = makeService({ env: ENV });
    query
      .mockResolvedValueOnce(restaurant)
      .mockResolvedValueOnce(plan)
      .mockResolvedValueOnce([{ gstNumber: '27AAAAA0000A1Z5' }])
      .mockResolvedValueOnce([{ lastNo: 1 }]) // counter
      .mockResolvedValueOnce([{ dueAt: new Date(Date.now() + 86400000) }]) // refresh: oldest due
      .mockResolvedValueOnce([{ billingStatus: 'CURRENT' }])
      .mockResolvedValueOnce([{ id: 'x', number: 'MAX/2026-27/0001', payments: [] }]) // getInvoice row
      .mockResolvedValueOnce([]); // payments
    await svc.createInvoice({ restaurantId: 'r1' }, 'admin1', '1.1.1.1');
    const insert = exec.mock.calls.find((c) => String(c[0]).includes('INSERT INTO saas_invoices'))!;
    expect(insert[2]).toMatch(/^MAX\/\d{4}-\d{2}\/0001$/);
    // subtotal, cgst, sgst, igst, total
    expect(insert.slice(7, 12)).toEqual([99900, 8991, 8991, 0, 117882]);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'INVOICE_ISSUE', actorId: 'admin1' }));
  });

  it('uses IGST for a customer in another state', async () => {
    const { svc, query, exec } = makeService({ env: ENV });
    query
      .mockResolvedValueOnce(restaurant)
      .mockResolvedValueOnce(plan)
      .mockResolvedValueOnce([{ gstNumber: '29AAAAA0000A1Z5' }])
      .mockResolvedValueOnce([{ lastNo: 2 }])
      .mockResolvedValueOnce([{ dueAt: new Date(Date.now() + 86400000) }])
      .mockResolvedValueOnce([{ billingStatus: 'CURRENT' }])
      .mockResolvedValueOnce([{ id: 'x' }])
      .mockResolvedValueOnce([]);
    await svc.createInvoice({ restaurantId: 'r1' }, 'admin1');
    const insert = exec.mock.calls.find((c) => String(c[0]).includes('INSERT INTO saas_invoices'))!;
    expect(insert.slice(7, 12)).toEqual([99900, 0, 0, 17982, 117882]);
  });

  it('makes a bill of supply when no platform GSTIN is configured', async () => {
    const { svc, query, exec } = makeService({ env: {} });
    query
      .mockResolvedValueOnce(restaurant)
      .mockResolvedValueOnce(plan)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ lastNo: 1 }])
      .mockResolvedValueOnce([{ dueAt: new Date(Date.now() + 86400000) }])
      .mockResolvedValueOnce([{ billingStatus: 'CURRENT' }])
      .mockResolvedValueOnce([{ id: 'x' }])
      .mockResolvedValueOnce([]);
    await svc.createInvoice({ restaurantId: 'r1' }, 'admin1');
    const insert = exec.mock.calls.find((c) => String(c[0]).includes('INSERT INTO saas_invoices'))!;
    expect(insert.slice(7, 12)).toEqual([99900, 0, 0, 0, 99900]);
  });

  it('refuses a restaurant with no priced plan', async () => {
    const { svc, query } = makeService({ env: ENV });
    query.mockResolvedValueOnce([{ ...restaurant[0], planId: null }]);
    await expect(svc.createInvoice({ restaurantId: 'r1' }, 'a')).rejects.toThrow(BadRequestException);
  });
});

describe('PlatformBillingService.recordPayment', () => {
  const inv = (paid: number) => [{ restaurantId: 'r1', status: 'ISSUED', totalPaise: 117882, paidPaise: paid }];

  it('takes a partial payment and leaves the invoice open', async () => {
    const { svc, query, exec, audit } = makeService({ env: ENV });
    query
      .mockResolvedValueOnce(inv(0)) // FOR UPDATE
      .mockResolvedValueOnce([{ dueAt: new Date(Date.now() + 86400000) }])
      .mockResolvedValueOnce([{ billingStatus: 'CURRENT' }])
      .mockResolvedValueOnce([{ id: 'i1' }])
      .mockResolvedValueOnce([]);
    await svc.recordPayment('i1', { amountInr: 500, method: 'CASH' }, 'a');
    const upd = exec.mock.calls.find((c) => String(c[0]).includes('UPDATE saas_invoices SET "paidPaise"'))!;
    expect(upd.slice(1)).toEqual(['i1', 50000, 'ISSUED', null]);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'INVOICE_PAYMENT' }));
  });

  it('marks the invoice PAID when the rest is paid', async () => {
    const { svc, query, exec } = makeService({ env: ENV });
    query
      .mockResolvedValueOnce(inv(50000))
      .mockResolvedValueOnce([{ dueAt: null }])
      .mockResolvedValueOnce([{ billingStatus: 'OVERDUE' }])
      .mockResolvedValueOnce([{ id: 'i1' }])
      .mockResolvedValueOnce([]);
    await svc.recordPayment('i1', { amountInr: 678.82, method: 'CASH' }, 'a');
    const upd = exec.mock.calls.find((c) => String(c[0]).includes('UPDATE saas_invoices SET "paidPaise"'))!;
    expect(upd[2]).toBe(117882);
    expect(upd[3]).toBe('PAID');
    // billing status goes back to CURRENT
    expect(exec.mock.calls.some((c) => String(c[0]).includes('UPDATE restaurants SET "billingStatus"') && c[2] === 'CURRENT')).toBe(true);
  });

  it('rejects overpayment without writing anything', async () => {
    const { svc, query, exec } = makeService({ env: ENV });
    query.mockResolvedValueOnce(inv(100000));
    await expect(svc.recordPayment('i1', { amountInr: 500, method: 'CASH' }, 'a')).rejects.toThrow(/more than the balance/);
    expect(exec).not.toHaveBeenCalled();
  });

  it('rejects a payment on a void invoice', async () => {
    const { svc, query } = makeService({ env: ENV });
    query.mockResolvedValueOnce([{ restaurantId: 'r1', status: 'VOID', totalPaise: 100, paidPaise: 0 }]);
    await expect(svc.recordPayment('i1', { amountInr: 1, method: 'CASH' }, 'a')).rejects.toThrow(/void/);
  });
});

describe('PlatformBillingService.voidInvoice', () => {
  it('voids an unpaid invoice with a reason and audits it', async () => {
    const { svc, query, exec, audit } = makeService({ env: ENV });
    query
      .mockResolvedValueOnce([{ restaurantId: 'r1', status: 'ISSUED', number: 'MAX/2026-27/0001', paidPaise: 0 }])
      .mockResolvedValueOnce([{ dueAt: null }])
      .mockResolvedValueOnce([{ billingStatus: 'CURRENT' }])
      .mockResolvedValueOnce([{ id: 'i1' }])
      .mockResolvedValueOnce([]);
    await svc.voidInvoice('i1', { reason: 'Billed wrong plan' }, 'a');
    expect(exec.mock.calls.some((c) => String(c[0]).includes("SET status = 'VOID'"))).toBe(true);
    expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'INVOICE_VOID' }));
  });

  it('will not void without a reason or after a payment', async () => {
    const a = makeService({ env: ENV });
    await expect(a.svc.voidInvoice('i1', {}, 'a')).rejects.toThrow(BadRequestException);
    const b = makeService({ env: ENV });
    b.query.mockResolvedValueOnce([{ restaurantId: 'r1', status: 'ISSUED', number: 'n', paidPaise: 100 }]);
    await expect(b.svc.voidInvoice('i1', { reason: 'Some reason' }, 'a')).rejects.toThrow(/payments/);
  });
});

describe('overdue job', () => {
  it('flags OVERDUE then GRACE, is idempotent and never suspends', async () => {
    const now = new Date('2026-12-20T00:00:00Z');
    // run 1: due 2 days ago -> OVERDUE
    let h = makeService({ env: ENV });
    h.query
      .mockResolvedValueOnce([{ id: 'r1' }])
      .mockResolvedValueOnce([{ dueAt: addDays(now, -2) }])
      .mockResolvedValueOnce([{ billingStatus: 'CURRENT' }]);
    expect(await h.svc.runOverdueJob(now)).toEqual({ checked: 1, changed: 1 });
    expect(h.audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'BILLING_STATUS_CHANGE' }));
    // run 2: same state again -> nothing changes
    h = makeService({ env: ENV });
    h.query
      .mockResolvedValueOnce([{ id: 'r1' }])
      .mockResolvedValueOnce([{ dueAt: addDays(now, -2) }])
      .mockResolvedValueOnce([{ billingStatus: 'OVERDUE' }]);
    expect(await h.svc.runOverdueJob(now)).toEqual({ checked: 1, changed: 0 });
    // 10 days late with 7 grace days -> GRACE
    h = makeService({ env: ENV });
    h.query
      .mockResolvedValueOnce([{ id: 'r1' }])
      .mockResolvedValueOnce([{ dueAt: addDays(now, -10) }])
      .mockResolvedValueOnce([{ billingStatus: 'OVERDUE' }]);
    await h.svc.runOverdueJob(now);
    const set = h.exec.mock.calls.find((c) => String(c[0]).includes('"billingStatus" = $2'))!;
    expect(set[2]).toBe('GRACE');
    expect(h.exec.mock.calls.some((c) => /SUSPENDED/.test(String(c[0])))).toBe(false);
  });
});

describe('billing roles (enforced by PlatformRolesGuard on the server)', () => {
  const rolesOf = (method: keyof PlatformBillingController) =>
    Reflect.getMetadata(PLATFORM_ROLES_KEY, PlatformBillingController.prototype[method]) as string[];

  it('lets only SUPER_ADMIN and BILLING_MANAGER write', () => {
    expect([...BILLING_WRITE_ROLES].sort()).toEqual(['BILLING_MANAGER', 'SUPER_ADMIN']);
    for (const m of ['create', 'pay', 'voidInvoice'] as const) {
      const r = rolesOf(m);
      expect(r).toEqual([...BILLING_WRITE_ROLES]);
      expect(r).not.toContain('ANALYST');
      expect(r).not.toContain('PLATFORM_ADMIN');
      expect(r).not.toContain('SUPPORT_AGENT');
    }
  });

  it('keeps SUPPORT_AGENT out of every billing route', () => {
    expect(BILLING_READ_ROLES).not.toContain('SUPPORT_AGENT' as never);
    for (const m of ['summary', 'list', 'detail', 'restaurant'] as const) {
      expect(rolesOf(m)).not.toContain('SUPPORT_AGENT');
      expect(rolesOf(m)).toContain('ANALYST');
    }
  });
});
