import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { User } from '@prisma/client';
import { AnalyticsFilterInput, AnalyticsFilterSchema } from '@trackdailytrade/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AnalyticsService } from './analytics.service';

@UseGuards(JwtAuthGuard)
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('overview')
  getOverview(
    @CurrentUser() user: User,
    @Query(new ZodValidationPipe(AnalyticsFilterSchema)) filter: AnalyticsFilterInput,
  ) {
    return this.analyticsService.getOverview(filter, user);
  }

  @Get('equity-curve')
  getEquityCurve(
    @CurrentUser() user: User,
    @Query(new ZodValidationPipe(AnalyticsFilterSchema)) filter: AnalyticsFilterInput,
  ) {
    return this.analyticsService.getEquityCurve(filter, user);
  }

  @Get('calendar')
  getCalendar(
    @CurrentUser() user: User,
    @Query(new ZodValidationPipe(AnalyticsFilterSchema)) filter: AnalyticsFilterInput,
    @Query('month') month?: string,
  ) {
    return this.analyticsService.getCalendar(filter, month, user);
  }

  @Get('breakdowns')
  getBreakdowns(
    @CurrentUser() user: User,
    @Query(new ZodValidationPipe(AnalyticsFilterSchema)) filter: AnalyticsFilterInput,
  ) {
    return this.analyticsService.getBreakdowns(filter, user);
  }
}
