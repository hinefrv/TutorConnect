import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { NextFunction, Request, Response } from 'express';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import {
  ensureSeedKycPdfOnDisk,
  resolveUploadsRoot,
} from './common/kyc-document-file';
import { securityMiddleware } from './common/middleware/security.middleware';
import { csrfMiddleware } from './common/middleware/csrf.middleware';
import { validateEnv } from './config/validate-env';

async function bootstrap() {
  validateEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const uploadsRoot = resolveUploadsRoot();

  app.use(securityMiddleware);
  app.use(csrfMiddleware);
  app.enableCors({
    origin: process.env.WEB_ORIGIN ?? 'http://localhost:3000',
    credentials: true,
  });
  app.use(
    '/uploads',
    (request: Request, response: Response, next: NextFunction) => {
      response.setHeader('cross-origin-resource-policy', 'cross-origin');
      response.setHeader('x-frame-options', 'SAMEORIGIN');

      if (
        (request.method === 'GET' || request.method === 'HEAD') &&
        request.path.startsWith('/seed/')
      ) {
        ensureSeedKycPdfOnDisk(uploadsRoot, request.path)
          .then(() => next())
          .catch(next);
        return;
      }

      next();
    },
  );
  app.setGlobalPrefix('api/v1');
  app.useStaticAssets(uploadsRoot, {
    prefix: '/uploads/',
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());

  await app.listen(process.env.PORT ?? 3001);
}
void bootstrap();
