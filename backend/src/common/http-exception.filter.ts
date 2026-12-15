import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Response } from 'express';
import { Prisma } from '@prisma/client';
import { cfg } from './config';

/** Format d'erreur homogène ; ne divulgue jamais de stack ni de détail interne en production. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = { statusCode: 500, code: 'INTERNAL_ERROR', message: 'Erreur interne du serveur' };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r = exception.getResponse();
      body =
        typeof r === 'string'
          ? { statusCode: status, code: HttpStatus[status] ?? 'ERROR', message: r }
          : { statusCode: status, code: (r as any).code ?? HttpStatus[status] ?? 'ERROR', ...(r as object) };
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        status = HttpStatus.CONFLICT;
        body = { statusCode: 409, code: 'UNIQUE_VIOLATION', message: 'Cette opération existe déjà (contrainte d’unicité).' };
      } else if (exception.code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        body = { statusCode: 404, code: 'NOT_FOUND', message: 'Ressource introuvable' };
      } else {
        this.logger.error(`Prisma ${exception.code}: ${exception.message}`);
      }
    } else {
      this.logger.error(exception instanceof Error ? (cfg.isProd ? exception.message : exception.stack) : String(exception));
    }

    res.status(status).json(body);
  }
}
