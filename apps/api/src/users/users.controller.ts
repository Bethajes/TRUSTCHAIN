import { Controller, Get, Patch } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../common/http.js';
import { ApiZodBody, ZBody, zText } from '../common/zod.js';
import { PrismaService } from '../prisma/prisma.service.js';

const profile = z.object({ displayName: zText(80) });

@ApiTags('users')
@Controller()
export class UsersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('me')
  async me(@CurrentUser() user: AuthUser) {
    const record = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, include: { business: true } });
    return { ...record, roles: user.roles };
  }

  @ApiZodBody(profile)
  @Patch('me')
  update(@CurrentUser() user: AuthUser, @ZBody(profile) body: z.infer<typeof profile>) {
    return this.prisma.user.update({ where: { id: user.id }, data: body });
  }

  /** Accredited verifiers and arbitrators that can be named in an agreement. */
  @Public()
  @Get('directory')
  async directory() {
    const grants = await this.prisma.roleGrant.findMany({
      where: { role: { in: ['VERIFIER_ROLE', 'ARBITRATOR_ROLE'] } },
      orderBy: { grantedAt: 'asc' },
    });
    const users = await this.prisma.user.findMany({
      where: { address: { in: grants.map((g) => g.address) } },
      include: { business: { select: { name: true } } },
    });
    const names = new Map(users.map((u) => [u.address, u.business?.name ?? u.displayName]));
    const pick = (role: string) =>
      grants.filter((g) => g.role === role).map((g) => ({ address: g.address, name: names.get(g.address) ?? null }));
    return { verifiers: pick('VERIFIER_ROLE'), arbitrators: pick('ARBITRATOR_ROLE') };
  }
}
