import { Injectable, NotFoundException } from '@nestjs/common';
import { Platform, TradeDirection, TradeSource, User } from '@prisma/client';
import type { AnalyticsOverview, CalendarDaySummary } from '@trackdailytrade/shared';
import Decimal from 'decimal.js';
import { IANAZone } from 'luxon';
import { z } from 'zod';
import { AnalyticsService } from '../analytics/analytics.service';
import { formatMoney } from '../common/decimal.util';
import { PrismaService } from '../prisma/prisma.service';
import { TradesService } from '../trades/trades.service';

const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;
const DEFAULT_TIMEZONE = 'Asia/Ho_Chi_Minh';

const ValidIanaTimezoneSchema = z
  .string()
  .trim()
  .min(1)
  .refine((tz) => IANAZone.isValidZone(tz), {
    message: 'Invalid IANA timezone',
  });

export const PublicOverviewQuerySchema = z.object({
  timezone: ValidIanaTimezoneSchema.optional(),
});

export const PublicCalendarQuerySchema = z.object({
  month: z
    .string()
    .trim()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Month must be in YYYY-MM format')
    .optional(),
  timezone: ValidIanaTimezoneSchema.optional(),
});

export const PublicTradesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  from: z.string().trim().min(1).max(40).optional(),
  to: z.string().trim().min(1).max(40).optional(),
});

export type PublicOverviewQuery = z.infer<typeof PublicOverviewQuerySchema>;
export type PublicCalendarQuery = z.infer<typeof PublicCalendarQuerySchema>;
export type PublicTradesQuery = z.infer<typeof PublicTradesQuerySchema>;

export interface PublicTrackRecordAccount {
  name: string;
  publicSlug: string;
  broker: string | null;
  platform: Platform;
  currency: string;
  initialBalance: string;
  displayTimezone: string;
  isSystemDemo: true;
  isPublicReadOnly: true;
}

export interface PublicEquityCurvePoint {
  timestamp: string;
  unixTime: number;
  netPnl: string;
  cumulativePnl: string;
  equity: string;
  drawdownUsd: string;
  drawdownPct: number;
}

export interface PublicTrackRecordOverviewResponse {
  account: PublicTrackRecordAccount;
  overview: AnalyticsOverview;
  equityCurve: {
    startingEquity: string;
    points: PublicEquityCurvePoint[];
  };
}

export interface PublicTrackRecordTrade {
  symbol: string;
  direction: TradeDirection;
  volume: string;
  openTime: string;
  closeTime: string;
  holdingSeconds: number;
  openPrice: string;
  closePrice: string;
  stopLoss: string | null;
  takeProfit: string | null;
  rMultiple: string | null;
  grossPnl: string;
  commission: string;
  swap: string;
  netPnl: string;
  source: TradeSource;
  accountCurrency: string;
}

export interface PublicTrackRecordTradesResponse {
  items: PublicTrackRecordTrade[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

@Injectable()
export class PublicTrackRecordService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly analyticsService: AnalyticsService,
    private readonly tradesService: TradesService,
  ) {}

  private async resolvePublicDemoAccount(rawSlug: string) {
    const slug = (rawSlug ?? '').trim().toLowerCase();
    if (!SLUG_REGEX.test(slug)) {
      throw new NotFoundException('Track record not found');
    }

    const account = await this.prisma.tradingAccount.findFirst({
      where: {
        publicSlug: slug,
        isSystemDemo: true,
        isPublicReadOnly: true,
      },
      select: {
        id: true,
        userId: true,
        name: true,
        publicSlug: true,
        broker: true,
        platform: true,
        currency: true,
        initialBalance: true,
        displayTimezone: true,
        isSystemDemo: true,
        isPublicReadOnly: true,
      },
    });

    if (!account || !account.publicSlug) {
      throw new NotFoundException('Track record not found');
    }

    // Construct minimal owner stub from TradingAccount.userId without joining User table
    // so email/passwordHash/webhookKey are never read from Postgres into memory.
    const scopedUser = {
      id: account.userId,
      displayTimezone: account.displayTimezone || DEFAULT_TIMEZONE,
    } as User;

    return { account, scopedUser };
  }

  async getOverview(
    slug: string,
    query: PublicOverviewQuery,
  ): Promise<PublicTrackRecordOverviewResponse> {
    const { account, scopedUser } = await this.resolvePublicDemoAccount(slug);
    const filter = {
      accountId: account.id,
      timezone: query.timezone || account.displayTimezone || DEFAULT_TIMEZONE,
    };

    const [overview, equityCurve] = await Promise.all([
      this.analyticsService.getOverview(filter, scopedUser),
      this.analyticsService.getEquityCurve(filter, scopedUser),
    ]);

    return {
      account: {
        name: account.name,
        publicSlug: account.publicSlug!,
        broker: account.broker,
        platform: account.platform,
        currency: account.currency,
        initialBalance: formatMoney(new Decimal(account.initialBalance.toString())),
        displayTimezone: account.displayTimezone || DEFAULT_TIMEZONE,
        isSystemDemo: true,
        isPublicReadOnly: true,
      },
      overview: {
        totalTrades: overview.totalTrades,
        winCount: overview.winCount,
        lossCount: overview.lossCount,
        breakevenCount: overview.breakevenCount,
        winRate: overview.winRate,
        netPnl: overview.netPnl,
        grossProfit: overview.grossProfit,
        grossLoss: overview.grossLoss,
        profitFactor: overview.profitFactor,
        expectancy: overview.expectancy,
        expectancyR: overview.expectancyR,
        avgWin: overview.avgWin,
        avgLoss: overview.avgLoss,
        largestWin: overview.largestWin,
        largestLoss: overview.largestLoss,
        avgHoldingSeconds: overview.avgHoldingSeconds,
        startingEquity: overview.startingEquity,
        endingEquity: overview.endingEquity,
        maxDrawdownUsd: overview.maxDrawdownUsd,
        maxDrawdownPct: overview.maxDrawdownPct,
        zellaScore: {
          overall: overview.zellaScore.overall,
          grade: overview.zellaScore.grade,
          metrics: overview.zellaScore.metrics.map((m) => ({
            key: m.key,
            label: m.label,
            score: m.score,
          })),
        },
      },
      equityCurve: {
        startingEquity: equityCurve.startingEquity,
        points: equityCurve.points.map((pt) => ({
          timestamp: pt.timestamp,
          unixTime: pt.unixTime,
          netPnl: pt.netPnl,
          cumulativePnl: pt.cumulativePnl,
          equity: pt.equity,
          drawdownUsd: pt.drawdownUsd,
          drawdownPct: pt.drawdownPct,
        })),
      },
    };
  }

  async getCalendar(slug: string, query: PublicCalendarQuery): Promise<CalendarDaySummary[]> {
    const { account, scopedUser } = await this.resolvePublicDemoAccount(slug);
    const days = await this.analyticsService.getCalendar(
      {
        accountId: account.id,
        timezone: query.timezone || account.displayTimezone || DEFAULT_TIMEZONE,
      },
      query.month,
      scopedUser,
    );

    return days.map((d) => ({
      date: d.date,
      netPnl: d.netPnl,
      tradeCount: d.tradeCount,
      winCount: d.winCount,
      lossCount: d.lossCount,
    }));
  }

  async getTrades(
    slug: string,
    query: PublicTradesQuery,
  ): Promise<PublicTrackRecordTradesResponse> {
    const { account, scopedUser } = await this.resolvePublicDemoAccount(slug);
    const result = await this.tradesService.findAll(
      {
        accountId: account.id,
        page: query.page,
        limit: query.limit,
        from: query.from,
        to: query.to,
      },
      scopedUser,
    );

    return {
      items: result.items.map((t) => ({
        symbol: t.symbol,
        direction: t.direction,
        volume: t.volume,
        openTime: t.openTime,
        closeTime: t.closeTime,
        holdingSeconds: t.holdingSeconds,
        openPrice: t.openPrice,
        closePrice: t.closePrice,
        stopLoss: t.stopLoss,
        takeProfit: t.takeProfit,
        rMultiple: t.rMultiple,
        grossPnl: t.grossPnl,
        commission: t.commission,
        swap: t.swap,
        netPnl: t.netPnl,
        source: t.source,
        accountCurrency: t.accountCurrency,
      })),
      pagination: {
        page: result.pagination.page,
        limit: result.pagination.limit,
        total: result.pagination.total,
        totalPages: result.pagination.totalPages,
      },
    };
  }
}
