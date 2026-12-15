import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Platform, Prisma, TradeDirection, TradeSource } from '@prisma/client';
import { AnalyticsService } from '../analytics/analytics.service';
import { DefaultUserService } from '../common/default-user.service';
import { PrismaService } from '../prisma/prisma.service';
import { TradesService } from '../trades/trades.service';
import { PublicTrackRecordController } from './public-track-record.controller';
import { PublicTrackRecordService } from './public-track-record.service';

const FORBIDDEN_KEYS = new Set([
  'webhookSecret',
  'userId',
  'email',
  'passwordHash',
  'webhookKey',
  'rawPayload',
  'accountNumber',
  'accountId',
  'id',
  'tradeId',
  'externalId',
  'note',
  'preTradePlan',
  'postTradeReview',
  'screenshotUrl',
]);

const FORBIDDEN_SECRET_VALUES = [
  'super-secret-webhook-123',
  'owner-secret-email@example.com',
  'private-user-id-999',
  'acc-private-777',
  'PAPER-BOT-XAU-001',
  'SECRET-NOTE-DO-NOT-LEAK',
  'PRIVATE-PRE-PLAN',
  'PRIVATE-POST-REVIEW',
  'RAW-PAYLOAD-SECRET',
  'hashed-pw-secret',
  'trade-cuid-secret-1',
  'acc-paper-demo-1',
];

function collectKeysAndValues(
  node: unknown,
  keys: string[] = [],
  stringValues: string[] = [],
): { keys: string[]; stringValues: string[] } {
  if (Array.isArray(node)) {
    for (const item of node) collectKeysAndValues(item, keys, stringValues);
    return { keys, stringValues };
  }
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      keys.push(k);
      collectKeysAndValues(v, keys, stringValues);
    }
    return { keys, stringValues };
  }
  if (typeof node === 'string') {
    stringValues.push(node);
  }
  return { keys, stringValues };
}

function assertNoSensitiveLeak(body: unknown) {
  const { keys, stringValues } = collectKeysAndValues(body);
  for (const key of keys) {
    expect(FORBIDDEN_KEYS.has(key)).toBe(false);
  }
  const joined = stringValues.join(' | ');
  for (const secretVal of FORBIDDEN_SECRET_VALUES) {
    expect(joined).not.toContain(secretVal);
  }
}

describe('PublicTrackRecord HTTP API (Phase 2A)', () => {
  const ownerUser = {
    id: 'private-user-id-999',
    email: 'owner-secret-email@example.com',
    name: 'Owner',
    passwordHash: 'hashed-pw-secret',
    webhookKey: 'whk-secret',
    displayTimezone: 'UTC', // deliberately different from account's Asia/Ho_Chi_Minh
    createdAt: new Date('2026-05-01T00:00:00.000Z'),
    updatedAt: new Date('2026-05-01T00:00:00.000Z'),
  };

  const accounts = [
    {
      id: 'acc-paper-demo-1',
      userId: ownerUser.id,
      name: 'Bot XAU/USD Paper Demo',
      broker: 'Telegram Alert Bot (Paper)',
      platform: Platform.MT5,
      accountNumber: 'PAPER-BOT-XAU-001',
      currency: 'USD',
      initialBalance: new Prisma.Decimal('10000.00'),
      currentBalance: null,
      currentEquity: null,
      brokerTimezone: 'Asia/Ho_Chi_Minh',
      displayTimezone: 'Asia/Ho_Chi_Minh',
      webhookSecret: 'super-secret-webhook-123',
      isSystemDemo: true,
      isPublicReadOnly: true,
      publicSlug: 'bot-xau-demo',
      createdAt: new Date('2026-05-01T00:00:00.000Z'),
      updatedAt: new Date('2026-05-01T00:00:00.000Z'),
      user: ownerUser,
    },
    {
      id: 'acc-private-777',
      userId: ownerUser.id,
      name: 'Personal Live Account',
      broker: 'Exness',
      platform: Platform.MT5,
      accountNumber: 'LIVE-999',
      currency: 'USD',
      initialBalance: new Prisma.Decimal('50000.00'),
      currentBalance: null,
      currentEquity: null,
      brokerTimezone: 'Asia/Ho_Chi_Minh',
      displayTimezone: 'Asia/Ho_Chi_Minh',
      webhookSecret: 'super-secret-webhook-123',
      isSystemDemo: false,
      isPublicReadOnly: true, // even if true, isSystemDemo=false MUST return 404
      publicSlug: 'private-live',
      createdAt: new Date('2026-05-01T00:00:00.000Z'),
      updatedAt: new Date('2026-05-01T00:00:00.000Z'),
      user: ownerUser,
    },
    {
      id: 'acc-demo-hidden',
      userId: ownerUser.id,
      name: 'Hidden Demo Account',
      broker: 'Paper',
      platform: Platform.MT5,
      accountNumber: 'DEMO-HIDDEN-1',
      currency: 'USD',
      initialBalance: new Prisma.Decimal('10000.00'),
      currentBalance: null,
      currentEquity: null,
      brokerTimezone: 'Asia/Ho_Chi_Minh',
      displayTimezone: 'Asia/Ho_Chi_Minh',
      webhookSecret: 'super-secret-webhook-123',
      isSystemDemo: true,
      isPublicReadOnly: false, // disabled -> MUST return 404
      publicSlug: 'hidden-demo',
      createdAt: new Date('2026-05-01T00:00:00.000Z'),
      updatedAt: new Date('2026-05-01T00:00:00.000Z'),
      user: ownerUser,
    },
  ];

  // Trade closed at 2026-05-04T17:15:00.000Z == 2026-05-05 00:15:00+07:00 (UTC+7 rollover day!)
  const trades = [
    {
      id: 'trade-cuid-secret-1',
      accountId: 'acc-paper-demo-1',
      externalId: 'BB:1042',
      symbol: 'XAUUSD',
      direction: TradeDirection.BUY,
      volume: new Prisma.Decimal('0.10000000'),
      openTime: new Date('2026-05-04T16:45:00.000Z'),
      closeTime: new Date('2026-05-04T17:15:00.000Z'),
      holdingSeconds: 1800,
      openPrice: new Prisma.Decimal('2650.00000000'),
      closePrice: new Prisma.Decimal('2655.00000000'),
      stopLoss: new Prisma.Decimal('2640.00000000'),
      takeProfit: new Prisma.Decimal('2660.00000000'),
      initialStopLoss: new Prisma.Decimal('2640.00000000'),
      initialRiskAmount: new Prisma.Decimal('100.00'),
      rMultiple: new Prisma.Decimal('0.4680'),
      isManualRisk: false,
      grossPnl: new Prisma.Decimal('47.50'),
      commission: new Prisma.Decimal('-0.70'),
      swap: new Prisma.Decimal('0.00'),
      netPnl: new Prisma.Decimal('46.80'),
      note: 'SECRET-NOTE-DO-NOT-LEAK',
      preTradePlan: 'PRIVATE-PRE-PLAN',
      postTradeReview: 'PRIVATE-POST-REVIEW',
      screenshotUrl: 'https://private.example/chart.png',
      source: TradeSource.PAPER_WEBHOOK,
      rawPayload: { secret: 'RAW-PAYLOAD-SECRET' },
      createdAt: new Date('2026-05-04T17:15:05.000Z'),
      updatedAt: new Date('2026-05-04T17:15:05.000Z'),
      account: {
        id: 'acc-paper-demo-1',
        name: 'Bot XAU/USD Paper Demo',
        currency: 'USD',
        platform: Platform.MT5,
      },
      tags: [],
    },
    {
      id: 'trade-private-999',
      accountId: 'acc-private-777',
      externalId: 'LIVE:999',
      symbol: 'BTCUSD',
      direction: TradeDirection.SELL,
      volume: new Prisma.Decimal('1.00000000'),
      openTime: new Date('2026-05-04T10:00:00.000Z'),
      closeTime: new Date('2026-05-04T12:00:00.000Z'),
      holdingSeconds: 7200,
      openPrice: new Prisma.Decimal('90000.00000000'),
      closePrice: new Prisma.Decimal('88000.00000000'),
      stopLoss: null,
      takeProfit: null,
      initialStopLoss: null,
      initialRiskAmount: null,
      rMultiple: null,
      isManualRisk: false,
      grossPnl: new Prisma.Decimal('2000.00'),
      commission: new Prisma.Decimal('0.00'),
      swap: new Prisma.Decimal('0.00'),
      netPnl: new Prisma.Decimal('2000.00'),
      note: 'PRIVATE ACCOUNT TRADE',
      preTradePlan: null,
      postTradeReview: null,
      screenshotUrl: null,
      source: TradeSource.MT5_WEBHOOK,
      rawPayload: null,
      createdAt: new Date('2026-05-04T12:00:00.000Z'),
      updatedAt: new Date('2026-05-04T12:00:00.000Z'),
      account: {
        id: 'acc-private-777',
        name: 'Personal Live Account',
        currency: 'USD',
        platform: Platform.MT5,
      },
      tags: [],
    },
  ];

  let app: INestApplication;
  let baseUrl: string;
  let mockPrisma: any;

  function filterTrades(where: any) {
    return trades.filter((t) => {
      if (where?.accountId) {
        if (typeof where.accountId === 'string' && t.accountId !== where.accountId) return false;
        if (where.accountId.in && !where.accountId.in.includes(t.accountId)) return false;
      }
      if (where?.account?.userId) {
        const acc = accounts.find((a) => a.id === t.accountId);
        if (!acc || acc.userId !== where.account.userId) return false;
      }
      if (where?.closeTime?.gte && t.closeTime < where.closeTime.gte) return false;
      if (where?.closeTime?.lte && t.closeTime > where.closeTime.lte) return false;
      if (where?.closeTime?.lt && t.closeTime >= where.closeTime.lt) return false;
      return true;
    });
  }

  beforeEach(async () => {
    mockPrisma = {
      tradingAccount: {
        findFirst: jest.fn(async ({ where, select }: any) => {
          const match = accounts.find(
            (a) =>
              a.publicSlug === where?.publicSlug &&
              a.isSystemDemo === where?.isSystemDemo &&
              a.isPublicReadOnly === where?.isPublicReadOnly,
          );
          if (!match) return null;
          if (!select) return match;
          // Honor select strictly to verify passwordHash/email are not requested
          const projected: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(select)) {
            if (k === 'user' && v && typeof v === 'object' && 'select' in v) {
              const userProj: Record<string, unknown> = {};
              for (const uk of Object.keys((v as any).select)) {
                userProj[uk] = (match.user as any)[uk];
              }
              projected.user = userProj;
            } else if (v === true) {
              projected[k] = (match as any)[k];
            }
          }
          return projected;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          accounts.filter((a) => {
            if (where?.userId && a.userId !== where.userId) return false;
            if (where?.id && a.id !== where.id) return false;
            return true;
          }),
        ),
      },
      trade: {
        findMany: jest.fn(async ({ where, skip = 0, take }: any) => {
          const rows = filterTrades(where);
          return take !== undefined ? rows.slice(skip, skip + take) : rows;
        }),
        count: jest.fn(async ({ where }: any) => filterTrades(where).length),
        aggregate: jest.fn(async ({ where }: any) => {
          const rows = filterTrades(where);
          const sum = rows.reduce((acc, r) => acc + Number(r.netPnl), 0);
          return { _sum: { netPnl: rows.length > 0 ? new Prisma.Decimal(sum.toFixed(2)) : null } };
        }),
        groupBy: jest.fn(async () => []),
      },
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [PublicTrackRecordController],
      providers: [
        PublicTrackRecordService,
        AnalyticsService,
        TradesService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: DefaultUserService, useValue: { getDefaultUser: jest.fn() } },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.listen(0);
    const addr = app.getHttpServer().address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await app.close();
  });

  it('returns 200 with Cache-Control and strictly whitelisted fields for public demo account across all 3 endpoints', async () => {
    const [ovRes, calRes, trRes] = await Promise.all([
      fetch(`${baseUrl}/api/public/track-record/bot-xau-demo/overview`),
      fetch(`${baseUrl}/api/public/track-record/bot-xau-demo/calendar?month=2026-05&timezone=Asia/Ho_Chi_Minh`),
      fetch(`${baseUrl}/api/public/track-record/bot-xau-demo/trades`),
    ]);

    expect(ovRes.status).toBe(200);
    expect(calRes.status).toBe(200);
    expect(trRes.status).toBe(200);

    for (const res of [ovRes, calRes, trRes]) {
      expect(res.headers.get('cache-control')).toBe('public, max-age=60, stale-while-revalidate=300');
    }

    const [ovBody, calBody, trBody] = (await Promise.all([
      ovRes.json(),
      calRes.json(),
      trRes.json(),
    ])) as [any, any, any];

    // Verify Prisma findFirst did NOT join User table at all (passwordHash/email never loaded)
    const firstCallArg = mockPrisma.tradingAccount.findFirst.mock.calls[0][0];
    expect(firstCallArg.include).toBeUndefined();
    expect(firstCallArg.select.user).toBeUndefined();
    expect(firstCallArg.select.webhookSecret).toBeUndefined();
    expect(firstCallArg.select.accountNumber).toBeUndefined();

    // Verify overview + equity curve data
    expect(ovBody.account).toEqual({
      name: 'Bot XAU/USD Paper Demo',
      publicSlug: 'bot-xau-demo',
      broker: 'Telegram Alert Bot (Paper)',
      platform: 'MT5',
      currency: 'USD',
      initialBalance: '10000.00',
      displayTimezone: 'Asia/Ho_Chi_Minh',
      isSystemDemo: true,
      isPublicReadOnly: true,
    });
    expect(ovBody.overview.totalTrades).toBe(1);
    expect(ovBody.overview.netPnl).toBe('46.80');
    expect(ovBody.overview.startingEquity).toBe('10000.00');
    expect(ovBody.overview.endingEquity).toBe('10046.80');
    expect(ovBody.equityCurve.points).toHaveLength(1);
    expect(ovBody.equityCurve.points[0].equity).toBe('10046.80');

    // Verify calendar groups 17:15Z into 2026-05-05 (UTC+7)
    expect(calBody).toEqual([
      {
        date: '2026-05-05',
        netPnl: '46.80',
        tradeCount: 1,
        winCount: 1,
        lossCount: 0,
      },
    ]);

    // Verify trades list
    expect(trBody.items).toHaveLength(1);
    expect(trBody.items[0].symbol).toBe('XAUUSD');
    expect(trBody.items[0].netPnl).toBe('46.80');
    expect(trBody.items[0].source).toBe('PAPER_WEBHOOK');
    expect(trBody.pagination.total).toBe(1);

    // Recursive denylist assertion across all 3 endpoints
    assertNoSensitiveLeak(ovBody);
    assertNoSensitiveLeak(calBody);
    assertNoSensitiveLeak(trBody);
  });

  it('returns 404 for non-demo account, non-public demo account, unknown slug, and malformed slug', async () => {
    const slugs = ['private-live', 'hidden-demo', 'nonexistent-slug', '../etc/passwd', 'BAD SLUG!!'];
    for (const slug of slugs) {
      const encoded = encodeURIComponent(slug);
      const ov = await fetch(`${baseUrl}/api/public/track-record/${encoded}/overview`);
      const cal = await fetch(`${baseUrl}/api/public/track-record/${encoded}/calendar`);
      const tr = await fetch(`${baseUrl}/api/public/track-record/${encoded}/trades`);
      expect(ov.status).toBe(404);
      expect(cal.status).toBe(404);
      expect(tr.status).toBe(404);
    }
  });

  it('returns 400 Bad Request for invalid timezone (e.g. Fake/Zone)', async () => {
    const calRes = await fetch(
      `${baseUrl}/api/public/track-record/bot-xau-demo/calendar?month=2026-05&timezone=Fake/Zone`,
    );
    expect(calRes.status).toBe(400);

    const ovRes = await fetch(
      `${baseUrl}/api/public/track-record/bot-xau-demo/overview?timezone=Not/A_Zone`,
    );
    expect(ovRes.status).toBe(400);
  });

  it('ignores injected ?accountId query param and never returns trades from private accounts', async () => {
    const [ovRes, trRes] = await Promise.all([
      fetch(`${baseUrl}/api/public/track-record/bot-xau-demo/overview?accountId=acc-private-777`),
      fetch(`${baseUrl}/api/public/track-record/bot-xau-demo/trades?accountId=acc-private-777`),
    ]);
    expect(ovRes.status).toBe(200);
    expect(trRes.status).toBe(200);

    const ovBody = (await ovRes.json()) as any;
    const trBody = (await trRes.json()) as any;
    expect(ovBody.overview.netPnl).toBe('46.80');
    expect(trBody.items).toHaveLength(1);
    expect(trBody.items[0].symbol).toBe('XAUUSD');
    assertNoSensitiveLeak(ovBody);
    assertNoSensitiveLeak(trBody);
  });

  it('matches UTC+7 day boundary (17:15Z -> 2026-05-05) with both explicit +07:00 ISO and YYYY-MM-DD from/to filters', async () => {
    const isoFrom = encodeURIComponent('2026-05-05T00:00:00+07:00');
    const isoTo = encodeURIComponent('2026-05-05T23:59:59.999+07:00');
    const isoRes = await fetch(
      `${baseUrl}/api/public/track-record/bot-xau-demo/trades?from=${isoFrom}&to=${isoTo}`,
    );
    expect(isoRes.status).toBe(200);
    const isoBody = (await isoRes.json()) as any;
    expect(isoBody.items).toHaveLength(1);
    expect(isoBody.items[0].netPnl).toBe('46.80');

    // Same day in YYYY-MM-DD MUST also use account's Asia/Ho_Chi_Minh timezone (NOT owner's UTC!)
    const ymdRes = await fetch(
      `${baseUrl}/api/public/track-record/bot-xau-demo/trades?from=2026-05-05&to=2026-05-05`,
    );
    expect(ymdRes.status).toBe(200);
    const ymdBody = (await ymdRes.json()) as any;
    expect(ymdBody.items).toHaveLength(1);
    expect(ymdBody.items[0].netPnl).toBe('46.80');

    // Previous UTC+7 day (2026-05-04) MUST NOT include the 17:15Z trade
    const prevRes = await fetch(
      `${baseUrl}/api/public/track-record/bot-xau-demo/trades?from=2026-05-04&to=2026-05-04`,
    );
    expect(prevRes.status).toBe(200);
    const prevBody = (await prevRes.json()) as any;
    expect(prevBody.items).toHaveLength(0);
  });
});
