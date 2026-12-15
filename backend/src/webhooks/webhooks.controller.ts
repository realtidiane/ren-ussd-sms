import { Controller, Headers, HttpCode, Ip, Post, Req } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { WebhooksService } from './webhooks.service';
import { Public } from '../common/decorators';

@ApiTags('Webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly svc: WebhooksService) {}

  @Public()
  @SkipThrottle()
  @Post('mobile-money')
  @HttpCode(200)
  @ApiHeader({ name: 'x-provider-signature', description: 't=<unix>,v1=<HMAC-SHA256(secret, "<t>.<corps brut>")>' })
  @ApiOperation({ summary: 'Réception des événements du fournisseur Mobile Money (signés, idempotents)' })
  receive(@Req() req: any, @Headers('x-provider-signature') signature: string | undefined, @Ip() ip: string) {
    const raw: Buffer = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    return this.svc.handle(raw, signature, ip);
  }
}
