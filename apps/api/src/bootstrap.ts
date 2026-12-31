import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { pinoHttp } from 'pino-http';
import { AppModule } from './app.module.js';
import { installJsonSerializers } from './common/http.js';
import { createLogger, NestPino } from './common/logger.js';
import type { AppConfig } from './config.js';

export async function createApp(config: AppConfig): Promise<NestExpressApplication> {
  installJsonSerializers();
  const logger = createLogger(config.env.LOG_LEVEL);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), {
    logger: new NestPino(logger),
  });
  app.set('trust proxy', config.env.TRUST_PROXY);
  app.setGlobalPrefix('api/v1');
  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url?.includes('/health/') ?? false },
    }),
  );
  app.use(helmet());
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '256kb' });
  app.enableShutdownHooks();

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('TrustChain API')
      .setDescription('Trade, escrow and provenance API. Amounts are strings in token base units.')
      .setVersion('1')
      .addCookieAuth('tc_session')
      .build(),
  );
  SwaggerModule.setup('api/docs', app, document, { jsonDocumentUrl: 'api/openapi.json' });
  return app;
}
