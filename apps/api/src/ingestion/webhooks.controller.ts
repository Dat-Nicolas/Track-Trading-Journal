import { Body, Controller, Headers, Post, Query, UnauthorizedException } from '@nestjs/common';
import {
  Mt5BatchWebhookPayload,
  Mt5BatchWebhookSchema,
  Mt5SingleWebhookPayload,
  Mt5SingleWebhookSchema,
} from '@trackdailytrade/shared';
import { AccountsService } from '../accounts/accounts.service';
import { AuthService } from '../auth/auth.service';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { Mt5WebhookAdapter } from './adapters/mt5-webhook.adapter';
import { TradeIngestionService } from './ingestion.service';

@Controller('webhooks/mt5')
export class WebhooksController {
  constructor(
    private readonly accountsService: AccountsService,
    private readonly authService: AuthService,
    private readonly mt5WebhookAdapter: Mt5WebhookAdapter,
    private readonly ingestionService: TradeIngestionService,
  ) {}

  private async resolveWebhookOwner(queryKey?: string, headerKey?: string) {
    const key = (queryKey || headerKey || '').trim();
    if (!key) return null; // Legacy local EA compatibility (falls back to default user)
    const user = await this.authService.findByWebhookKey(key);
    if (!user) {
      throw new UnauthorizedException('Invalid webhook key');
    }
    return user;
  }

  @Post('trade')
  async receiveSingleTrade(
    @Body(new ZodValidationPipe(Mt5SingleWebhookSchema)) payload: Mt5SingleWebhookPayload,
    @Query('key') queryKey?: string,
    @Headers('x-webhook-key') headerKey?: string,
  ) {
    const owner = await this.resolveWebhookOwner(queryKey, headerKey);
    const liveBalance = payload.accountBalance ?? payload.balance ?? null;
    const liveEquity = payload.accountEquity ?? payload.equity ?? null;
    const initialCapital = payload.initialCapital ?? null;

    const account = await this.accountsService.findOrCreateByMt5AccountNumber({
      userId: owner?.id,
      displayTimezone: owner?.displayTimezone,
      accountNumber: payload.accountNumber,
      broker: payload.broker,
      currency: payload.currency,
      brokerTimezone: payload.brokerTimezone,
      initialCapital,
      accountBalance: liveBalance,
      accountEquity: liveEquity,
    });

    const brokerTimezone = payload.brokerTimezone ?? account.brokerTimezone;
    const parsed = await this.mt5WebhookAdapter.parse([payload.trade], { brokerTimezone });

    return this.ingestionService.ingestTrades(parsed.trades, {
      accountId: account.id,
      source: this.mt5WebhookAdapter.source,
      skippedRows: parsed.skippedRows,
      warnings: parsed.warnings,
      initialCapital,
      accountBalance: liveBalance,
      accountEquity: liveEquity,
      currency: payload.currency ?? null,
    });
  }

  @Post('batch')
  async receiveBatchTrades(
    @Body(new ZodValidationPipe(Mt5BatchWebhookSchema)) payload: Mt5BatchWebhookPayload,
    @Query('key') queryKey?: string,
    @Headers('x-webhook-key') headerKey?: string,
  ) {
    const owner = await this.resolveWebhookOwner(queryKey, headerKey);
    const liveBalance = payload.accountBalance ?? payload.balance ?? null;
    const liveEquity = payload.accountEquity ?? payload.equity ?? null;
    const initialCapital = payload.initialCapital ?? null;

    const account = await this.accountsService.findOrCreateByMt5AccountNumber({
      userId: owner?.id,
      displayTimezone: owner?.displayTimezone,
      accountNumber: payload.accountNumber,
      broker: payload.broker,
      currency: payload.currency,
      brokerTimezone: payload.brokerTimezone,
      initialCapital,
      accountBalance: liveBalance,
      accountEquity: liveEquity,
    });

    const brokerTimezone = payload.brokerTimezone ?? account.brokerTimezone;
    const parsed = await this.mt5WebhookAdapter.parse(payload.trades, { brokerTimezone });

    return this.ingestionService.ingestTrades(parsed.trades, {
      accountId: account.id,
      source: this.mt5WebhookAdapter.source,
      skippedRows: parsed.skippedRows,
      warnings: parsed.warnings,
      initialCapital,
      accountBalance: liveBalance,
      accountEquity: liveEquity,
      currency: payload.currency ?? null,
    });
  }
}
