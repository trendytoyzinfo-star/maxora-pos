/**
 * Orders and GMV across all restaurants (read-only). Raw SQL, like the rest of the platform module.
 * Never selects items, guests or customers: only counts and totals per restaurant or per day.
 */

import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  IST_DAY_START_SQL,
  clampInt,
  fillRange,
  istEndOfSql,
  istStartOfSql,
  likeEscape,
  resolveRange,
  round2,
  type DayRow,
  type ResolvedRange,
} from './orders-rules';

const DAY0 = IST_DAY_START_SQL;

// orders that count: not cancelled. gmv: paid orders only.
const COUNT_ORDERS = `COUNT(o.id) FILTER (WHERE o.status <> 'CANCELLED')`;
const SUM_GMV = `COALESCE(SUM(o."totalAmount") FILTER (WHERE o.status = 'PAID'), 0)::float8`;

export interface RestaurantOrdersRow {
  id: string;
  name: string;
  status: string;
  orders: number;
  paidOrders: number;
  gmv: number;
  lastOrderAt: Date | null;
}

@Injectable()
export class PlatformOrdersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Today, last 7 days and last 30 days (IST), for the cards at the top. */
  async summary() {
    const rows = await this.prisma.$queryRawUnsafe<
      Array<{
        ordersToday: number;
        gmvToday: number;
        orders7d: number;
        gmv7d: number;
        orders30d: number;
        gmv30d: number;
        restaurantsToday: number;
        cancelledToday: number;
      }>
    >(
      `SELECT
         COUNT(o.id) FILTER (WHERE o.status <> 'CANCELLED' AND o."createdAt" >= ${DAY0})::int AS "ordersToday",
         COALESCE(SUM(o."totalAmount") FILTER (WHERE o.status = 'PAID' AND o."createdAt" >= ${DAY0}), 0)::float8 AS "gmvToday",
         COUNT(o.id) FILTER (WHERE o.status <> 'CANCELLED' AND o."createdAt" >= ${DAY0} - interval '6 days')::int AS "orders7d",
         COALESCE(SUM(o."totalAmount") FILTER (WHERE o.status = 'PAID' AND o."createdAt" >= ${DAY0} - interval '6 days'), 0)::float8 AS "gmv7d",
         ${COUNT_ORDERS}::int AS "orders30d",
         ${SUM_GMV} AS "gmv30d",
         COUNT(DISTINCT r.id) FILTER (WHERE o.status <> 'CANCELLED' AND o."createdAt" >= ${DAY0})::int AS "restaurantsToday",
         COUNT(o.id) FILTER (WHERE o.status = 'CANCELLED' AND o."createdAt" >= ${DAY0})::int AS "cancelledToday"
       FROM orders o
       JOIN branches b ON b.id = o."branchId"
       JOIN restaurants r ON r.id = b."restaurantId"
       WHERE r.status::text <> 'DELETED' AND o."createdAt" >= ${DAY0} - interval '29 days'`,
    );
    const r = rows[0];
    return {
      ordersToday: r?.ordersToday ?? 0,
      gmvToday: round2(r?.gmvToday ?? 0),
      restaurantsToday: r?.restaurantsToday ?? 0,
      cancelledToday: r?.cancelledToday ?? 0,
      orders7d: r?.orders7d ?? 0,
      gmv7d: round2(r?.gmv7d ?? 0),
      orders30d: r?.orders30d ?? 0,
      gmv30d: round2(r?.gmv30d ?? 0),
    };
  }

  private range(input: { days?: unknown; from?: unknown; to?: unknown }): ResolvedRange {
    try {
      return resolveRange(input);
    } catch (e) {
      throw new BadRequestException(e instanceof RangeError ? e.message : 'Invalid date range');
    }
  }

  /** One point per IST day of the range (the last N days, or from..to), zeros filled in. */
  async daily(input: { days?: unknown; from?: unknown; to?: unknown }) {
    const range = this.range(input);
    const rows = await this.prisma.$queryRawUnsafe<DayRow[]>(
      `SELECT
         to_char((o."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS day,
         ${COUNT_ORDERS}::int AS orders,
         ${SUM_GMV} AS gmv
       FROM orders o
       JOIN branches b ON b.id = o."branchId"
       JOIN restaurants r ON r.id = b."restaurantId"
       WHERE r.status::text <> 'DELETED'
         AND o."createdAt" >= ${istStartOfSql('$1')}
         AND o."createdAt" < ${istEndOfSql('$2')}
       GROUP BY 1 ORDER BY 1`,
      range.from,
      range.to,
    );
    const series = fillRange(rows, range.from, range.to);
    return {
      from: range.from,
      to: range.to,
      days: range.days,
      custom: range.custom,
      series,
      totals: {
        orders: series.reduce((n, p) => n + p.orders, 0),
        gmv: round2(series.reduce((n, p) => n + p.gmv, 0)),
      },
    };
  }

  /** Every restaurant (also those with no orders) with its orders and GMV in the range, best first. */
  async restaurants(params: {
    days?: unknown;
    from?: unknown;
    to?: unknown;
    search?: string;
    skip?: unknown;
    take?: unknown;
  }) {
    const range = this.range(params);
    const skip = clampInt(params.skip, 0, 0, 1_000_000);
    const take = clampInt(params.take, 25, 1, 100);
    const search = params.search?.trim().slice(0, 100) ?? '';

    const filter: string[] = [`r.status::text <> 'DELETED'`];
    const filterVals: unknown[] = [];
    if (search) {
      filterVals.push(`%${likeEscape(search)}%`);
      filter.push(`r.name ILIKE $${filterVals.length + 2}`); // $1 and $2 are the dates
    }
    const where = filter.join(' AND ');

    const rows = await this.prisma.$queryRawUnsafe<RestaurantOrdersRow[]>(
      `SELECT r.id, r.name, r.status::text AS status,
         ${COUNT_ORDERS}::int AS orders,
         COUNT(o.id) FILTER (WHERE o.status = 'PAID')::int AS "paidOrders",
         ${SUM_GMV} AS gmv,
         MAX(o."createdAt") AS "lastOrderAt"
       FROM restaurants r
       LEFT JOIN branches b ON b."restaurantId" = r.id
       LEFT JOIN orders o ON o."branchId" = b.id
         AND o."createdAt" >= ${istStartOfSql('$1')}
         AND o."createdAt" < ${istEndOfSql('$2')}
       WHERE ${where}
       GROUP BY r.id, r.name, r.status
       ORDER BY gmv DESC, orders DESC, r.name ASC
       LIMIT $${filterVals.length + 3} OFFSET $${filterVals.length + 4}`,
      range.from,
      range.to,
      ...filterVals,
      take,
      skip,
    );

    const countRows = await this.prisma.$queryRawUnsafe<Array<{ n: number }>>(
      // $1 and $2 (the dates) are unused here, so the filter placeholders are renumbered from $1
      `SELECT COUNT(*)::int AS n FROM restaurants r WHERE ${where.replace(/\$(\d+)/g, (_m, d) => `$${Number(d) - 2}`)}`,
      ...filterVals,
    );

    return {
      from: range.from,
      to: range.to,
      days: range.days,
      custom: range.custom,
      total: countRows[0]?.n ?? 0,
      data: rows.map((r) => ({
        id: r.id,
        name: r.name,
        status: r.status,
        orders: r.orders,
        paidOrders: r.paidOrders,
        gmv: round2(r.gmv),
        avgOrderValue: r.paidOrders > 0 ? round2(r.gmv / r.paidOrders) : 0,
        lastOrderAt: r.lastOrderAt ? new Date(r.lastOrderAt).toISOString() : null,
      })),
    };
  }
}
