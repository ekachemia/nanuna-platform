import 'reflect-metadata';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import {
  DEFAULT_PREVIEW_SUFFIX,
  isAllowedOrigin,
  parseAllowedOrigins,
} from './cors-origin.js';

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

  // CORS — the web app (nanuna.ge) is a different origin from the API. Allow the
  // production site, its www, THIS project's Vercel previews, and local dev.
  // Override/extend via CORS_ORIGINS (comma-separated) without a redeploy of code.
  // The decision itself lives in cors-origin.ts so it can be unit-tested.
  const allowedOrigins = parseAllowedOrigins(process.env.CORS_ORIGINS);
  const previewSuffix = process.env.VERCEL_PREVIEW_SUFFIX ?? DEFAULT_PREVIEW_SUFFIX;
  app.enableCors({
    origin: (origin, cb) => cb(null, isAllowedOrigin(origin, allowedOrigins, previewSuffix)),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
  });

  const port = Number(process.env.PORT) || 3001;
  await app.listen(port);

  const logger = new Logger('Bootstrap');
  logger.log(`Nanuna API listening on http://localhost:${port}`);
  logger.log(`Health check: GET http://localhost:${port}/healthz`);
}

void bootstrap();
