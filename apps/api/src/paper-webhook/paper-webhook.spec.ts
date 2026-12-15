import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Platform, Prisma, SyncStatus, TradeDirection, TradeSource } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PaperWebhookController } from './paper-webhook.controller';
import { PaperWebhookService } from './paper-webhook.service';

describe('PaperWebhook HTTP endpoint & service', () => {
  const SECRET = 'test-paper-webhook-secret-987654';

  const demoAccount = {
    id: 'acc-paper-1',
    userId: 'user-1',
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
    webhookSecret: null,
    isSystemDemo: true,
    createdAt: new Date('2026-05-01T00:00:00.000Z'),
    updatedAt: new Date('2026-05-01T00:00:00.000Z'),
  };

  const validPayload = {
    externalSignalId: 'BB:5001',
    telegramMessageId: '-100999:42',
    symbol: 'XAUUSDm',
    direction: 'BUY',
    entry: 2650,
    sl: 2640,
    tp: 2670,
    closePrice: 2670,
    outcome: 'TP',
    openedAt: '2026-05-04T16:45:00.000Z',
    closedAt: '2026-05-04T17:15:00.000Z',
    meta: {
      source: 'BB',
      tier: 'TIER_3_BB',
      timeframe: 'M5',
    },
  };

  let app: INestApplication;
  let baseUrl: string;
  let storedTrades: Map<string, any>;
  let syncLogs: any[];
  let envMap: Record<string, string | undefined>;
  let mockPrisma: any;

  beforeEach(async () => {
    storedTrades = new Map();
    syncLogs = [];
    envMap = {
      PAPER_WEBHOOK_SECRET: SECRET,
      PAPER_SIZING_MODE: 'RISK_PERCENT',
      PAPER_RISK_PERCENT: '1',
      PAPER_FIXED_LOT: '0.01',
      PAPER_XAU_SPREAD: '0.25',
      PAPER_COMMISSION_PER_LOT: '7',
    };

    mockPrisma = {
      tradingAccount: {
        findUnique: jest.fn(async ({ where }: any) =>
          where.id === demoAccount.id ? demoAccount : null,
        ),
        findFirst: jest.fn(async ({ where }: any) =>
          where?.isSystemDemo ? demoAccount : null,
        ),
      },
      trade: {
        findUnique: jest.fn(async ({ where }: any) => {
          const key = `${where.accountId_externalId.accountId}:${where.accountId_externalId.externalId}`;
          return storedTrades.get(key) ?? null;
        }),
        create: jest.fn(async ({ data }: any) => {
          const key = `${data.accountId}:${data.externalId}`;
          if (storedTrades.has(key)) {
            throw new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
              code: 'P2002',
              clientVersion: '6.19.3',
            });
          }
          const row = {
            id: `trade-${storedTrades.size + 1}`,
            ...data,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
          storedTrades.set(key, row);
          return row;
        }),
        update: jest.fn(),
      },
      syncLog: {
        create: jest.fn(async ({ data }: any) => {
          const row = { id: `log-${syncLogs.length + 1}`, ...data };
          syncLogs.push(row);
          return row;
        }),
      },
      $transaction: jest.fn(async (fn: (tx: any) => Promise<any>) => fn(mockPrisma)),
    };

    const mockConfig = {
      get: jest.fn((key: string) => envMap[key]),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [PaperWebhookController],
      providers: [
        PaperWebhookService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: ConfigService, useValue: mockConfig },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.listen(0);
    const addr = app.getHttpServer().address();
    baseUrl = `http://127.0.0.1:${addr.port}/api`;
  });

  afterEach(async () => {
    await app.close();
  });

  const postSignal = (body: unknown, secret?: string) =>
    fetch(`${baseUrl}/webhooks/paper/signal-closed`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(secret !== undefined ? { 'X-Webhook-Secret': secret } : {}),
      },
      body: JSON.stringify(body),
    });

  it('returns 401 when X-Webhook-Secret is missing, invalid, unset, or whitespace — even on malformed body (guard runs before validation)', async () => {
    const missingRes = await postSignal(validPayload);
    expect(missingRes.status).toBe(401);

    const wrongRes = await postSignal(validPayload, 'wrong-secret');
    expect(wrongRes.status).toBe(401);

    // Malformed payload without valid secret must still get 401, not 400
    const malformedNoAuth = await postSignal({ direction: 'LONG' }, 'wrong-secret');
    expect(malformedNoAuth.status).toBe(401);

    envMap.PAPER_WEBHOOK_SECRET = '   ';
    const whitespaceServerSecret = await postSignal(validPayload, '   ');
    expect(whitespaceServerSecret.status).toBe(401);

    envMap.PAPER_WEBHOOK_SECRET = undefined;
    const unsetRes = await postSignal(validPayload, SECRET);
    expect(unsetRes.status).toBe(401);
  });

  it('returns 400 on invalid payloads including partialCloses sent with non-PARTIAL outcome', async () => {
    const invalidDir = await postSignal({ ...validPayload, direction: 'LONG' }, SECRET);
    expect(invalidDir.status).toBe(400);

    const forbiddenPartial = await postSignal(
      {
        ...validPayload,
        outcome: 'TP',
        partialCloses: [
          { ratio: 0.5, closePrice: 2660 },
          { ratio: 0.5, closePrice: 2670 },
        ],
      },
      SECRET,
    );
    expect(forbiddenPartial.status).toBe(400);

    const unsupportedSymbol = await postSignal({ ...validPayload, symbol: 'USDJPY' }, SECRET);
    expect(unsupportedSymbol.status).toBe(400);
  });

  it('creates a Trade and atomic SyncLog on valid webhook and returns 200 CREATED with UTC+7 date', async () => {
    const res = await postSignal(validPayload, SECRET);
    expect(res.status).toBe(200);

    const body = (await res.json()) as any;
    expect(body).toMatchObject({
      status: 'CREATED',
      duplicate: false,
      accountId: 'acc-paper-1',
      externalSignalId: 'BB:5001',
      symbol: 'XAUUSD',
      direction: 'BUY',
      volume: '0.10',
      grossPnl: '197.50',
      commission: '-0.70',
      swap: '0.00',
      netPnl: '196.80',
      spreadCost: '2.50',
      initialRiskAmount: '100.00',
      rMultiple: '1.9680',
      tradingDateUtc7: '2026-05-05', // 17:15 UTC -> 00:15 UTC+7 next day
    });

    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(storedTrades.size).toBe(1);
    const saved = storedTrades.get('acc-paper-1:BB:5001');
    expect(saved.source).toBe(TradeSource.PAPER_WEBHOOK);
    expect(saved.direction).toBe(TradeDirection.BUY);
    expect(saved.note).toContain('TG #-100999:42');
    expect(saved.rawPayload.telegramMessageId).toBe('-100999:42');
    expect(syncLogs).toHaveLength(1);
    expect(syncLogs[0]).toMatchObject({
      accountId: 'acc-paper-1',
      source: TradeSource.PAPER_WEBHOOK,
      status: SyncStatus.SUCCESS,
      insertedCount: 1,
    });
  });

  it('returns 200 DUPLICATE_IGNORED on retry without overwriting PnL or creating extra rows', async () => {
    const first = await postSignal(validPayload, SECRET);
    expect(first.status).toBe(200);

    const retry = await postSignal(
      { ...validPayload, outcome: 'SL', closePrice: 2640 },
      SECRET,
    );
    expect(retry.status).toBe(200);

    const body = (await retry.json()) as any;
    expect(body).toMatchObject({
      status: 'DUPLICATE_IGNORED',
      duplicate: true,
      accountId: 'acc-paper-1',
      externalSignalId: 'BB:5001',
      netPnl: '196.80',
      tradingDateUtc7: '2026-05-05',
    });

    expect(mockPrisma.trade.create).toHaveBeenCalledTimes(1);
    expect(mockPrisma.trade.update).not.toHaveBeenCalled();
    expect(syncLogs).toHaveLength(1);
  });

  it('handles concurrent P2002 unique constraint race gracefully with 200 DUPLICATE_IGNORED', async () => {
    // Pre-seed row so create throws P2002, while simulating a stale pre-check miss on the first findUnique call
    const existingRow = {
      id: 'trade-raced',
      accountId: 'acc-paper-1',
      externalId: 'BB:5001',
      closeTime: new Date('2026-05-04T17:15:00.000Z'),
      netPnl: new Prisma.Decimal('196.80'),
    };
    storedTrades.set('acc-paper-1:BB:5001', existingRow);
    mockPrisma.trade.findUnique
      .mockResolvedValueOnce(null) // stale concurrent pre-check sees nothing
      .mockResolvedValueOnce(existingRow); // recovery lookup after P2002 sees committed row

    const res = await postSignal(validPayload, SECRET);
    expect(res.status).toBe(200);

    const body = (await res.json()) as any;
    expect(body).toMatchObject({
      status: 'DUPLICATE_IGNORED',
      duplicate: true,
      tradeId: 'trade-raced',
      externalSignalId: 'BB:5001',
      netPnl: '196.80',
      tradingDateUtc7: '2026-05-05',
    });
  });

  it('keeps default spread/commission when env strings are blank and returns 503 if Paper Demo account is missing', async () => {
    envMap.PAPER_XAU_SPREAD = '';
    envMap.PAPER_COMMISSION_PER_LOT = '  ';

    const res = await postSignal(validPayload, SECRET);
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.spreadCost).toBe('2.50');
    expect(body.commission).toBe('-0.70');
    expect(body.netPnl).toBe('196.80');

    mockPrisma.tradingAccount.findFirst.mockResolvedValueOnce(null);
    const missingAccRes = await postSignal(
      { ...validPayload, externalSignalId: 'BB:9999' },
      SECRET,
    );
    expect(missingAccRes.status).toBe(503);
  });
});
