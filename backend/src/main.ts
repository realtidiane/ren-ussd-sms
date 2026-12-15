import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { cfg } from './common/config';
import { PrismaService } from './common/prisma.service';
import { seedIfEmpty } from './seed/seed';

async function bootstrap() {
  // Échec immédiat si un secret obligatoire manque (aucun secret par défaut dans le code).
  void [cfg.jwtSecret, cfg.webhookSecret, cfg.providerApiKey, cfg.ussdGatewayKey, cfg.databaseUrl];
  if (cfg.jwtSecret.length < 32) throw new Error('JWT_SECRET doit contenir au moins 32 caractères');

  const app = await NestFactory.create(AppModule, { rawBody: true }); // rawBody : vérification HMAC des webhooks
  configureApp(app);
  app.enableShutdownHooks();
  if (process.env.SEED_ON_START === 'true') {
    await seedIfEmpty(app.get(PrismaService)); // données fictives si la base est vide
  }
  await app.listen(cfg.port, '0.0.0.0');
  new Logger('Bootstrap').log(`REN API prête sur :${cfg.port}  |  Swagger : /api/docs`);
}

bootstrap().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
