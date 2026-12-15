import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, catchError, tap, throwError } from 'rxjs';
import { AuditService } from './audit.service';
import { clientIp } from '../common/utils';

/** Journalise toute opération d'écriture effectuée par un agent authentifié. */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly audit: AuditService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest();
    if (!req.user || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next.handle();
    const base = {
      userId: req.user.id as string,
      userEmail: req.user.email as string,
      action: `${req.method} ${(req.route?.path ?? req.url).toString()}`,
      entity: ctx.getClass().name.replace('Controller', ''),
      entityId: req.params?.id as string | undefined,
      ip: clientIp(req),
    };
    return next.handle().pipe(
      tap(() => void this.audit.log({ ...base, result: 'SUCCESS' })),
      catchError((err) => {
        void this.audit.log({ ...base, result: 'FAILURE', details: { error: String(err?.message ?? err).slice(0, 300) } });
        return throwError(() => err);
      }),
    );
  }
}
