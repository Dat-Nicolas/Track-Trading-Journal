import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module';
import { TradesModule } from '../trades/trades.module';
import { PublicTrackRecordController } from './public-track-record.controller';
import { PublicTrackRecordService } from './public-track-record.service';

@Module({
  imports: [AnalyticsModule, TradesModule],
  controllers: [PublicTrackRecordController],
  providers: [PublicTrackRecordService],
})
export class PublicTrackRecordModule {}
