import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Public } from '../common/http.js';
import { zAddress } from '../common/zod.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { reputationView } from './reputation.view.js';

@ApiTags('reputation')
@Controller('reputation')
export class ReputationController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get(':address')
  async get(@Param('address') raw: string) {
    const parsed = zAddress.safeParse(raw);
    if (!parsed.success) throw new NotFoundException('Unknown address.');
    const ratings = await this.prisma.rating.findMany({
      where: { subject: parsed.data },
      orderBy: { ratedAt: 'desc' },
      take: 20,
    });
    return { ...(await reputationView(this.prisma, parsed.data)), ratings };
  }
}
