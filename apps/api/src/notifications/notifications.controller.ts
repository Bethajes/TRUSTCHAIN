import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, type AuthUser } from '../common/http.js';
import { ApiZodBody, ApiZodQuery, paged, pageQuery, skipTake, ZBody, ZQuery, type PageQuery } from '../common/zod.js';
import { PrismaService } from '../prisma/prisma.service.js';

const readBody = z.object({ ids: z.array(z.uuid()).max(100).optional() });

@ApiTags('notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly prisma: PrismaService) {}

  @ApiZodQuery(pageQuery)
  @Get()
  async list(@CurrentUser() user: AuthUser, @ZQuery(pageQuery) q: PageQuery) {
    const where = { userId: user.id };
    const [items, total, unread] = await Promise.all([
      this.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(q) }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { ...where, readAt: null } }),
    ]);
    return { ...paged(items, total, q), unread };
  }

  /** Marks the given notifications, or all of them, as read. */
  @ApiZodBody(readBody)
  @HttpCode(200)
  @Post('read')
  async read(@CurrentUser() user: AuthUser, @ZBody(readBody) body: z.infer<typeof readBody>) {
    const { count } = await this.prisma.notification.updateMany({
      where: { userId: user.id, readAt: null, ...(body.ids ? { id: { in: body.ids } } : {}) },
      data: { readAt: new Date() },
    });
    return { updated: count };
  }
}
