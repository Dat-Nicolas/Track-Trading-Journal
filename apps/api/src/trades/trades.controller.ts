import { Body, Controller, Delete, Get, Param, Patch, Query, UseGuards } from '@nestjs/common';
import { User } from '@prisma/client';
import {
  TradeQueryInput,
  TradeQuerySchema,
  UpdateTradeJournalInput,
  UpdateTradeJournalSchema,
} from '@trackdailytrade/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { TradesService } from './trades.service';

@UseGuards(JwtAuthGuard)
@Controller('trades')
export class TradesController {
  constructor(private readonly tradesService: TradesService) {}

  @Get()
  findAll(
    @CurrentUser() user: User,
    @Query(new ZodValidationPipe(TradeQuerySchema)) query: TradeQueryInput,
  ) {
    return this.tradesService.findAll(query, user);
  }

  @Get('symbols')
  getSymbols(@CurrentUser() user: User, @Query('accountId') accountId?: string) {
    return this.tradesService.getDistinctSymbols(accountId, user.id);
  }

  @Get(':id')
  findOne(@CurrentUser() user: User, @Param('id') id: string) {
    return this.tradesService.findOne(id, user.id);
  }

  @Patch(':id')
  updateJournal(
    @CurrentUser() user: User,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(UpdateTradeJournalSchema)) body: UpdateTradeJournalInput,
  ) {
    return this.tradesService.updateJournal(id, body, user.id);
  }

  @Delete(':id')
  remove(@CurrentUser() user: User, @Param('id') id: string) {
    return this.tradesService.remove(id, user.id);
  }
}
