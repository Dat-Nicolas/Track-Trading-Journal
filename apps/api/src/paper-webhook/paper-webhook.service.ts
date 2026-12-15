import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, SyncStatus, TradeDirection, TradeSource, TradingAccount } from '@prisma/client';
import {
  calculatePaperTrade,
  DEFAULT_PAPER_FIXED_LOT,
  DEFAULT_PAPER_TIMEZONE,
  PaperSignalClosedPayload,
  PaperSizingMode,
  PaperTradeConfig,
} from '@trackdailytrade/shared';
import { createHash, timingSafeEqual } from 'crypto';
import Decimal from 'decimal.js';
import { formatMoney } from '../common/decimal.util';
import { getZonedDateTime } from '../common/timezone.util';
import { PrismaService } from '../prisma/prisma.service';

export interface PaperWebhookCreatedResponse {
  status: 'CREATED';
  duplicate: false;
  accountId: string;
  tradeId: string;
  externalSignalId: string;
  symbol: string;
  direction: string;
  volume: string;
  openPrice: string;
  closePrice: string;
  grossPnl: string;
  commission: string;
  swap: string;
  netPnl: string;
  spreadCost: string;
  initialRiskAmount: string | null;
  rMultiple: string | null;
  tradingDateUtc7: string;
  warnings: string[];
}

export interface PaperWebhookDuplicateResponse {
  status: 'DUPLICATE_IGNORED';
  duplicate: true;
  accountId: string;
  tradeId: string;
  externalSignalId: string;
  netPnl: string;
  tradingDateUtc7: string;
}

export type PaperWebhookResponse = PaperWebhookCreatedResponse | PaperWebhookDuplicateResponse;

export function isWebhookSecretValid(
  provided: string | undefined,
  expected: string | undefined,
): boolean {
  const a = (provided ?? '').trim();
  const b = (expected ?? '').trim();
  if (!a || !b) return false;
  // SHA-256 normalizes length so timingSafeEqual never leaks secret length via early exit.
  const digestA = createHash('sha256').update(a, 'utf8').digest();
  const digestB = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(digestA, digestB);
}

@Injectable()
export class PaperWebhookService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  assertValidSecret(headerSecret: string | undefined): void {
    const expected = this.config.get<string>('PAPER_WEBHOOK_SECRET');
    if (!isWebhookSecretValid(headerSecret, expected)) {
      throw new UnauthorizedException('Invalid or missing webhook secret');
    }
  }

  private async resolvePaperAccount(): Promise<TradingAccount> {
    const configuredId = this.config.get<string>('PAPER_ACCOUNT_ID')?.trim();
    const account = configuredId
      ? await this.prisma.tradingAccount.findUnique({ where: { id: configuredId } })
      : await this.prisma.tradingAccount.findFirst({
          where: { isSystemDemo: true },
          orderBy: { createdAt: 'asc' },
        });

    if (!account) {
      throw new ServiceUnavailableException(
        'Paper Demo account not found. Run "pnpm db:seed:paper" or set PAPER_ACCOUNT_ID.',
      );
    }

    return account;
  }

  private buildTradeConfig(account: TradingAccount): PaperTradeConfig {
    const rawMode = (this.config.get<string>('PAPER_SIZING_MODE') ?? 'RISK_PERCENT')
      .trim()
      .toUpperCase();
    const sizingMode: PaperSizingMode = rawMode === 'FIXED_LOT' ? 'FIXED_LOT' : 'RISK_PERCENT';

    return {
      sizingMode,
      initialCapital: account.initialBalance.toString(),
      riskPercent: this.config.get<string>('PAPER_RISK_PERCENT')?.trim() || '1',
      fixedLot: this.config.get<string>('PAPER_FIXED_LOT')?.trim() || DEFAULT_PAPER_FIXED_LOT,
      xauSpreadPrice: this.config.get<string>('PAPER_XAU_SPREAD')?.trim() || '0.25',
      commissionPerLot: this.config.get<string>('PAPER_COMMISSION_PER_LOT')?.trim() || '7',
      displayTimezone: account.displayTimezone || DEFAULT_PAPER_TIMEZONE,
    };
  }

  private buildDuplicateResponse(
    account: TradingAccount,
    existing: { id: string; externalId: string; closeTime: Date; netPnl: Prisma.Decimal },
  ): PaperWebhookDuplicateResponse {
    const tz = account.displayTimezone || DEFAULT_PAPER_TIMEZONE;
    return {
      status: 'DUPLICATE_IGNORED',
      duplicate: true,
      accountId: account.id,
      tradeId: existing.id,
      externalSignalId: existing.externalId,
      netPnl: formatMoney(new Decimal(existing.netPnl.toString())),
      tradingDateUtc7: getZonedDateTime(existing.closeTime, tz).toFormat('yyyy-MM-dd'),
    };
  }

  async ingestClosedSignal(payload: PaperSignalClosedPayload): Promise<PaperWebhookResponse> {
    const account = await this.resolvePaperAccount();

    const existing = await this.prisma.trade.findUnique({
      where: {
        accountId_externalId: {
          accountId: account.id,
          externalId: payload.externalSignalId,
        },
      },
      select: { id: true, externalId: true, closeTime: true, netPnl: true },
    });

    if (existing) {
      return this.buildDuplicateResponse(account, existing);
    }

    let computed;
    try {
      computed = calculatePaperTrade(payload, this.buildTradeConfig(account));
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Invalid paper signal payload',
      );
    }

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const trade = await tx.trade.create({
          data: {
            accountId: account.id,
            externalId: computed.externalId,
            symbol: computed.symbol,
            direction: computed.direction as TradeDirection,
            volume: new Prisma.Decimal(computed.volume),
            openTime: computed.openTimeUtc,
            closeTime: computed.closeTimeUtc,
            holdingSeconds: computed.holdingSeconds,
            openPrice: new Prisma.Decimal(computed.openPrice),
            closePrice: new Prisma.Decimal(computed.closePrice),
            stopLoss: computed.stopLoss ? new Prisma.Decimal(computed.stopLoss) : null,
            takeProfit: computed.takeProfit ? new Prisma.Decimal(computed.takeProfit) : null,
            initialStopLoss: computed.initialStopLoss
              ? new Prisma.Decimal(computed.initialStopLoss)
              : null,
            initialRiskAmount: computed.initialRiskAmount
              ? new Prisma.Decimal(computed.initialRiskAmount)
              : null,
            rMultiple: computed.rMultiple ? new Prisma.Decimal(computed.rMultiple) : null,
            isManualRisk: false,
            grossPnl: new Prisma.Decimal(computed.grossPnl),
            commission: new Prisma.Decimal(computed.commission),
            swap: new Prisma.Decimal(computed.swap),
            netPnl: new Prisma.Decimal(computed.netPnl),
            note: computed.note,
            source: TradeSource.PAPER_WEBHOOK,
            rawPayload: {
              ...payload,
              computed: {
                spreadCost: computed.spreadCost,
                openTimeUtc7: computed.openTimeUtc7,
                closeTimeUtc7: computed.closeTimeUtc7,
                tradingDateUtc7: computed.tradingDateUtc7,
                warnings: computed.warnings,
              },
            } as unknown as Prisma.InputJsonValue,
          },
        });

        await tx.syncLog.create({
          data: {
            accountId: account.id,
            source: TradeSource.PAPER_WEBHOOK,
            status: SyncStatus.SUCCESS,
            insertedCount: 1,
            updatedCount: 0,
            skippedCount: 0,
            errorMessage: computed.warnings.length > 0 ? computed.warnings.join('; ') : null,
          },
        });

        return trade;
      });

      return {
        status: 'CREATED',
        duplicate: false,
        accountId: account.id,
        tradeId: created.id,
        externalSignalId: computed.externalId,
        symbol: computed.symbol,
        direction: computed.direction,
        volume: computed.volume,
        openPrice: computed.openPrice,
        closePrice: computed.closePrice,
        grossPnl: computed.grossPnl,
        commission: computed.commission,
        swap: computed.swap,
        netPnl: computed.netPnl,
        spreadCost: computed.spreadCost,
        initialRiskAmount: computed.initialRiskAmount,
        rMultiple: computed.rMultiple,
        tradingDateUtc7: computed.tradingDateUtc7,
        warnings: computed.warnings,
      };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const raced = await this.prisma.trade.findUnique({
          where: {
            accountId_externalId: {
              accountId: account.id,
              externalId: payload.externalSignalId,
            },
          },
          select: { id: true, externalId: true, closeTime: true, netPnl: true },
        });
        if (raced) {
          return this.buildDuplicateResponse(account, raced);
        }
      }
      throw err;
    }
  }
}
