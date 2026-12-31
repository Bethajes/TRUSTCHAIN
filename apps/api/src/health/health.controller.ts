import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { IndexerService } from '../chain/indexer.service.js';
import { Public } from '../common/http.js';
import { AppConfig } from '../config.js';
import { PrismaService } from '../prisma/prisma.service.js';

const STALE_MS = 2 * 60 * 1000;

@ApiTags('health')
@SkipThrottle()
@Public()
@Controller('health')
export class HealthController {
  private readonly startedAt = Date.now();

  constructor(
    private readonly prisma: PrismaService,
    private readonly indexer: IndexerService,
    private readonly config: AppConfig,
  ) {}

  @Get('live')
  live() {
    return { status: 'ok' };
  }

  /** Not ready when the database is down or the indexer has made no progress for two minutes. */
  @Get('ready')
  async ready() {
    const database = await this.prisma.$queryRaw`SELECT 1`.then(
      () => true,
      () => false,
    );
    const { head, indexed, lastSuccessAt } = this.indexer.state;
    const last = lastSuccessAt?.getTime() ?? this.startedAt;
    const indexer = !this.config.env.INDEXER_ENABLED || Date.now() - last < STALE_MS;
    const body = { status: database && indexer ? 'ok' : 'unavailable', database, indexer, head, indexed };
    if (!database || !indexer) throw new ServiceUnavailableException({ message: 'Not ready.', details: body });
    return body;
  }
}
