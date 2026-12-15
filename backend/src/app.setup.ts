import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/http-exception.filter';
import { cfg } from './common/config';

/** Configuration commune (production et tests d'intégration). */
export function configureApp(app: INestApplication, opts: { swagger?: boolean } = {}) {
  app.setGlobalPrefix('api');
  // L'adresse IP du client (audit, anti-brute-force) n'est lue dans X-Forwarded-For que derrière un proxy déclaré.
  app.getHttpAdapter().getInstance().set('trust proxy', cfg.trustProxy);
  app.use(helmet());
  app.enableCors({
    origin: (origin: string | undefined, cb: (err: Error | null, allow?: boolean) => void) => {
      // Requêtes serveur-à-serveur (pas d'en-tête Origin) acceptées ; navigateurs : liste blanche uniquement.
      if (!origin || cfg.corsOrigins.includes(origin)) return cb(null, true);
      return cb(null, false); // pas d'en-tête CORS : le navigateur bloque, sans erreur 500 côté serveur
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'x-gateway-key'],
    maxAge: 600,
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new AllExceptionsFilter());

  if (opts.swagger !== false) {
    const doc = new DocumentBuilder()
      .setTitle('REN - Paiement des factures d’eau par USSD et SMS')
      .setDescription('API REST de la Régie des Eaux de Ndayane. Tous les paiements sont SIMULÉS (aucun transfert d’argent réel).')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc), { jsonDocumentUrl: 'api/docs-json' });
  }
  return app;
}
