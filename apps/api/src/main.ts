import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { PrismaService } from './prisma/prisma.service';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { servePublicUploads } from './common/public-uploads';
import { securityMiddleware } from './common/middleware/security.middleware';
import { csrfMiddleware } from './common/middleware/csrf.middleware';
import { validateEnv } from './config/validate-env';

function resolveAllowedOrigins(): string | string[] {
  const raw = process.env.WEB_ORIGIN ?? 'http://localhost:3000';
  const origins = raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (origins.length <= 1) {
    return origins[0] ?? 'http://localhost:3000';
  }

  return origins;
}

async function bootstrap() {
  validateEnv();
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Lets the transcription worker hand its jobs back when the API stops.
  app.enableShutdownHooks();

  // Number of reverse proxies in front of the API (0 when exposed directly).
  app.set('trust proxy', Number(process.env.TRUST_PROXY) || 0);
  app.use(securityMiddleware);
  app.use(csrfMiddleware);
  app.enableCors({
    origin: resolveAllowedOrigins(),
    credentials: true,
  });
  servePublicUploads(app);
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter(app.get(PrismaService)));

  await app.listen(process.env.PORT ?? 3001);
}
void bootstrap();
