import { Body, CanActivate, Controller, ExecutionContext, ForbiddenException, Get, Injectable, NotFoundException, Param, Post, UnauthorizedException, UseGuards, HttpCode } from '@nestjs/common';
import { ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { UssdService } from './ussd.service';
import { UssdSessionStore } from './ussd-session.store';
import { Public } from '../common/decorators';
import { AuthService } from '../auth/auth.service';
import { hasPermission } from '../auth/permissions';
import { cfg } from '../common/config';
import { safeEqual } from '../common/utils';

/** Accès : passerelle opérateur (clé x-gateway-key) OU agent authentifié (simulateur du back-office). */
@Injectable()
export class UssdAccessGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const gw = req.headers['x-gateway-key'];
    if (typeof gw === 'string' && safeEqual(gw, cfg.ussdGatewayKey)) return true;
    const h: string | undefined = req.headers['authorization'];
    const token = h?.startsWith('Bearer ') ? h.slice(7) : undefined;
    if (!token) throw new UnauthorizedException({ code: 'NO_CREDENTIALS', message: 'Clé passerelle ou jeton agent requis' });
    const user = await this.auth.verifyToken(token);
    if (!user) throw new UnauthorizedException({ code: 'INVALID_TOKEN', message: 'Session expirée ou invalide' });
    if (!hasPermission(user.permissions, 'ussd:use')) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Permission insuffisante' });
    req.user = user;
    return true;
  }
}

class UssdRequestDto {
  @IsString() @MinLength(3) @MaxLength(100) @Matches(/^[\w.:-]+$/) sessionId!: string;
  @IsString() @MinLength(8) @MaxLength(20) phoneNumber!: string;
  /** Saisie de l'utilisateur (chaîne vide ou *123# pour ouvrir une session). */
  @IsOptional() @IsString() @MaxLength(600) input?: string;
  /** Alias "text" (convention des passerelles USSD). */
  @IsOptional() @IsString() @MaxLength(600) text?: string;
  /** État annoncé par le client : informatif, le serveur (Redis) fait foi. */
  @IsOptional() @IsString() @MaxLength(30) state?: string;
}

@ApiTags('USSD')
@Public()
@SkipThrottle()
@UseGuards(UssdAccessGuard)
@Controller('ussd')
export class UssdController {
  constructor(private readonly svc: UssdService, private readonly store: UssdSessionStore) {}

  @Post()
  @HttpCode(200)
  @ApiHeader({ name: 'x-gateway-key', required: false, description: 'Clé de la passerelle USSD (ou jeton Bearer d’un agent)' })
  @ApiOperation({ summary: 'Traiter une requête USSD (sessionId + numéro + saisie → écran suivant)' })
  handle(@Body() dto: UssdRequestDto) {
    return this.svc.handle({ sessionId: dto.sessionId, phoneNumber: dto.phoneNumber, input: dto.input ?? dto.text ?? '' });
  }

  @Get('sessions/:id')
  @ApiOperation({ summary: 'Lire une session (Redis si active, sinon historique PostgreSQL)' })
  async session(@Param('id') id: string) {
    const r = await this.store.find(id);
    if (!r) throw new NotFoundException({ code: 'SESSION_NOT_FOUND', message: 'Session introuvable' });
    return r;
  }
}
