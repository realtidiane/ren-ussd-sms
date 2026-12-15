import { HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { PrismaService } from '../common/prisma.service';
import { RedisService } from '../common/redis.service';
import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/decorators';
import { cfg } from '../common/config';

const MAX_FAILS = 5;
const LOCK_SECONDS = 15 * 60;
/** Index des sessions ouvertes d'un utilisateur : permet de les fermer toutes d'un coup. */
const userSessionsKey = (userId: string) => `auth:user:${userId}:sessions`;

function ttlSeconds(expr: string): number {
  const m = /^(\d+)([smhd])?$/.exec(expr.trim());
  if (!m) return 8 * 3600;
  const n = Number(m[1]);
  return n * ({ s: 1, m: 60, h: 3600, d: 86400 }[m[2] ?? 's'] ?? 1);
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {}

  async login(email: string, password: string, ip?: string) {
    const key = `auth:fail:${email.toLowerCase()}`;
    const fails = Number((await this.redis.client.get(key)) ?? 0);
    if (fails >= MAX_FAILS) {
      await this.audit.log({ userEmail: email, action: 'LOGIN', result: 'FAILURE', ip, details: { reason: 'LOCKED' } });
      throw new HttpException({ code: 'ACCOUNT_LOCKED', message: 'Compte temporairement verrouillé (trop de tentatives).' }, HttpStatus.TOO_MANY_REQUESTS);
    }

    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() }, include: { role: true } });
    // Comparaison toujours effectuée pour limiter les attaques par chronométrage
    const hash = user?.passwordHash ?? '$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidinva';
    const ok = await bcrypt.compare(password, hash).catch(() => false);
    if (!user || !ok || !user.active) {
      await this.redis.client.multi().incr(key).expire(key, LOCK_SECONDS).exec();
      await this.audit.log({ userEmail: email, action: 'LOGIN', result: 'FAILURE', ip, details: { reason: 'BAD_CREDENTIALS' } });
      throw new UnauthorizedException({ code: 'BAD_CREDENTIALS', message: 'Identifiants invalides' });
    }

    await this.redis.client.del(key);
    const jti = randomUUID();
    const expiresIn = ttlSeconds(cfg.jwtExpiresIn);
    const token = await this.jwt.signAsync({ sub: user.id, jti }, { secret: cfg.jwtSecret, expiresIn });
    const session: AuthUser = { id: user.id, email: user.email, name: user.name, role: user.role.name, permissions: user.role.permissions, jti };
    await this.redis.setJson(`auth:session:${jti}`, session, expiresIn);
    await this.redis.client.multi().sadd(userSessionsKey(user.id), jti).expire(userSessionsKey(user.id), expiresIn).exec();
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await this.audit.log({ userId: user.id, userEmail: user.email, action: 'LOGIN', ip });
    return { accessToken: token, tokenType: 'Bearer', expiresIn, user: this.publicUser(session) };
  }

  async logout(user: AuthUser, ip?: string) {
    await this.redis.del(`auth:session:${user.jti}`);
    await this.redis.client.srem(userSessionsKey(user.id), user.jti);
    await this.audit.log({ userId: user.id, userEmail: user.email, action: 'LOGOUT', ip });
    return { success: true };
  }

  /**
   * Ferme toutes les sessions d'un utilisateur (compte désactivé, rôle modifié) :
   * les permissions sont copiées dans la session à la connexion, elles ne doivent pas survivre au changement.
   */
  async revokeUserSessions(userId: string): Promise<number> {
    const key = userSessionsKey(userId);
    const jtis = await this.redis.client.smembers(key);
    await this.redis.del(key, ...jtis.map((j) => `auth:session:${j}`));
    return jtis.length;
  }

  /** Valide le jeton ET l'existence de la session serveur (révocation immédiate à la déconnexion). */
  async verifyToken(token: string): Promise<AuthUser | null> {
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; jti: string }>(token, { secret: cfg.jwtSecret });
      return await this.redis.getJson<AuthUser>(`auth:session:${payload.jti}`);
    } catch {
      return null;
    }
  }

  publicUser(u: AuthUser) {
    return { id: u.id, email: u.email, name: u.name, role: u.role, permissions: u.permissions };
  }
}
