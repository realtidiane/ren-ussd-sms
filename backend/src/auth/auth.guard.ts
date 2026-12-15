import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC, PERMS_KEY } from '../common/decorators';
import { AuthService } from './auth.service';
import { hasPermission } from './permissions';

/** Garde globale : JWT + session Redis + permissions par rôle. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly auth: AuthService) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers['authorization'];
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) throw new UnauthorizedException({ code: 'NO_TOKEN', message: 'Authentification requise' });

    const user = await this.auth.verifyToken(token);
    if (!user) throw new UnauthorizedException({ code: 'INVALID_TOKEN', message: 'Session expirée ou invalide' });
    req.user = user;

    const needed = this.reflector.getAllAndOverride<string[]>(PERMS_KEY, targets) ?? [];
    if (!needed.every((p) => hasPermission(user.permissions, p))) {
      throw new ForbiddenException({ code: 'FORBIDDEN', message: 'Permission insuffisante' });
    }
    return true;
  }
}
