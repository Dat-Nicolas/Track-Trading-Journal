import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  MessageEvent,
  Param,
  Post,
  Query,
  Sse,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import {
  CreateSoloChallengeInput,
  CreateSoloChallengeSchema,
  JoinSoloChallengeInput,
  JoinSoloChallengeSchema,
  SoloOrderInput,
  SoloOrderSchema,
} from '@trackdailytrade/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  CHART_INTERVALS,
  type ChartInterval,
  getChartCandles,
  subscribeGoldTicks,
} from './gold';
import { SoloService } from './solo.service';

// Token người chơi nhận khi tạo/vào phòng, gửi lại qua header để đặt/đóng lệnh của chính mình.
const TOKEN = 'x-solo-token';

@Controller('solo')
export class SoloController {
  constructor(private readonly solo: SoloService) {}

  @Get()
  list() {
    return this.solo.list();
  }

  @Sse('stream')
  stream(): Observable<MessageEvent> {
    return new Observable<MessageEvent>((subscriber) => {
      const unsubscribe = subscribeGoldTicks((tick) => {
        subscriber.next({ data: tick });
      });
      const keepAlive = setInterval(() => {
        subscriber.next({ type: 'ping', data: { ts: Date.now() } });
      }, 15_000);
      return () => {
        clearInterval(keepAlive);
        unsubscribe();
      };
    });
  }

  @Get('candles')
  candles(@Query('interval') intervalRaw?: string, @Query('limit') limitRaw?: string) {
    const interval: ChartInterval = (CHART_INTERVALS as readonly string[]).includes(intervalRaw ?? '')
      ? (intervalRaw as ChartInterval)
      : '1m';
    const limit = limitRaw ? Number(limitRaw) : 240;
    return getChartCandles(interval, limit);
  }

  @Post()
  create(@Body(new ZodValidationPipe(CreateSoloChallengeSchema)) body: CreateSoloChallengeInput) {
    return this.solo.create(body);
  }

  @Get(':code')
  scoreboard(@Param('code') code: string, @Headers(TOKEN) token?: string) {
    return this.solo.scoreboard(code, token);
  }

  @Post(':code/join')
  join(
    @Param('code') code: string,
    @Body(new ZodValidationPipe(JoinSoloChallengeSchema)) body: JoinSoloChallengeInput,
  ) {
    return this.solo.join(code, body);
  }

  @Post(':code/start')
  start(@Param('code') code: string, @Headers(TOKEN) token?: string) {
    return this.solo.startEarly(code, token);
  }

  @Post(':code/orders')
  order(
    @Param('code') code: string,
    @Headers(TOKEN) token: string | undefined,
    @Body(new ZodValidationPipe(SoloOrderSchema)) body: SoloOrderInput,
  ) {
    return this.solo.placeOrder(code, token, body);
  }

  @Post(':code/positions/close-bulk')
  closeBulk(
    @Param('code') code: string,
    @Headers(TOKEN) token: string | undefined,
    @Body() body: { mode?: string },
  ) {
    const mode = body?.mode === 'PROFIT' || body?.mode === 'LOSS' ? body.mode : 'ALL';
    return this.solo.closeBulk(code, token, mode);
  }

  @Post(':code/positions/:id/close')
  close(@Param('code') code: string, @Param('id') id: string, @Headers(TOKEN) token?: string) {
    return this.solo.closeManually(code, token, id);
  }

  @Delete(':code')
  cancel(@Param('code') code: string, @Headers(TOKEN) token?: string) {
    return this.solo.cancel(code, token);
  }
}
