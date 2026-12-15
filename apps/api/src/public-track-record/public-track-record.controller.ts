import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  PublicCalendarQuery,
  PublicCalendarQuerySchema,
  PublicOverviewQuery,
  PublicOverviewQuerySchema,
  PublicTrackRecordService,
  PublicTradesQuery,
  PublicTradesQuerySchema,
} from './public-track-record.service';

const PUBLIC_CACHE_CONTROL = 'public, max-age=60, stale-while-revalidate=300';

// shortcut: no rate-limit middleware yet, add throttler before high-traffic launch
@Controller('public/track-record')
export class PublicTrackRecordController {
  constructor(private readonly publicTrackRecordService: PublicTrackRecordService) {}

  @Get(':slug/overview')
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  getOverview(
    @Param('slug') slug: string,
    @Query(new ZodValidationPipe(PublicOverviewQuerySchema)) query: PublicOverviewQuery,
  ) {
    return this.publicTrackRecordService.getOverview(slug, query);
  }

  @Get(':slug/calendar')
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  getCalendar(
    @Param('slug') slug: string,
    @Query(new ZodValidationPipe(PublicCalendarQuerySchema)) query: PublicCalendarQuery,
  ) {
    return this.publicTrackRecordService.getCalendar(slug, query);
  }

  @Get(':slug/trades')
  @Header('Cache-Control', PUBLIC_CACHE_CONTROL)
  getTrades(
    @Param('slug') slug: string,
    @Query(new ZodValidationPipe(PublicTradesQuerySchema)) query: PublicTradesQuery,
  ) {
    return this.publicTrackRecordService.getTrades(slug, query);
  }
}
