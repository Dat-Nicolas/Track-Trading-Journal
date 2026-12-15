import {
  Body,
  CanActivate,
  Controller,
  ExecutionContext,
  HttpCode,
  HttpStatus,
  Injectable,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PaperSignalClosedPayload, PaperSignalClosedSchema } from '@trackdailytrade/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PaperWebhookService } from './paper-webhook.service';

@Injectable()
export class PaperWebhookSecretGuard implements CanActivate {
  constructor(private readonly paperWebhookService: PaperWebhookService) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{ headers?: Record<string, string | string[] | undefined> }>();
    const rawHeader = req.headers?.['x-webhook-secret'];
    const headerSecret = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    this.paperWebhookService.assertValidSecret(headerSecret);
    return true;
  }
}

@Controller('webhooks/paper')
@UseGuards(PaperWebhookSecretGuard)
export class PaperWebhookController {
  constructor(private readonly paperWebhookService: PaperWebhookService) {}

  @Post('signal-closed')
  @HttpCode(HttpStatus.OK)
  receiveClosedSignal(
    @Body(new ZodValidationPipe(PaperSignalClosedSchema)) payload: PaperSignalClosedPayload,
  ) {
    return this.paperWebhookService.ingestClosedSignal(payload);
  }
}
