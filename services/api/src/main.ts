import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

async function bootstrap(): Promise<void> {
  // rawBody: true captures the exact request bytes so the notifications
  // auth-webhook can HMAC-verify the Supabase signature (us_email_verification).
  const app = await NestFactory.create(AppModule, { rawBody: true });

  // Global validation: strip unknown props, reject extras.
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const port = Number(process.env.PORT) || 3001;
  await app.listen(port);

  const logger = new Logger('Bootstrap');
  logger.log(`Nanuna API listening on http://localhost:${port}`);
  logger.log(`Health check: GET http://localhost:${port}/healthz`);
}

void bootstrap();
