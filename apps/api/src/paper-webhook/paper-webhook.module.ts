import { Module } from '@nestjs/common';
import { PaperWebhookController, PaperWebhookSecretGuard } from './paper-webhook.controller';
import { PaperWebhookService } from './paper-webhook.service';

@Module({
  controllers: [PaperWebhookController],
  providers: [PaperWebhookService, PaperWebhookSecretGuard],
})
export class PaperWebhookModule {}
