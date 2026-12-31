import {
  BadRequestException,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../common/http.js';
import { ApiZodBody, ApiZodQuery, paged, pageQuery, skipTake, ZBody, ZQuery, zText } from '../common/zod.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { reputationView } from '../reputation/reputation.view.js';

const TYPES = ['BUYER', 'SUPPLIER', 'BOTH', 'LOGISTICS', 'SERVICE'] as const;

const businessBody = z.object({
  name: zText(120),
  type: z.enum(TYPES),
  country: z.string().regex(/^[A-Z]{2}$/, 'Use a two-letter country code.'),
  city: zText(80).optional(),
  description: z.string().trim().max(2000).default(''),
  website: z
    .url({ protocol: /^https?$/ })
    .max(200)
    .optional(),
  registrationNumber: zText(80).optional(),
  contactEmail: z.email().max(200).optional(),
});
const businessPatch = z.object({
  city: zText(80).optional(),
  description: z.string().trim().max(2000).optional(),
  website: z
    .url({ protocol: /^https?$/ })
    .max(200)
    .optional(),
  contactEmail: z.email().max(200).optional(),
});
const listQuery = pageQuery.extend({
  search: z.string().trim().max(100).optional(),
  type: z.enum(TYPES).optional(),
  verified: z.enum(['true', 'false']).optional(),
});
const verificationBody = z.object({ fileId: z.uuid(), note: z.string().trim().max(1000).default('') });

/** Columns anyone may see. Registration number and contact email are deliberately left out. */
export const publicBusiness = {
  id: true,
  name: true,
  type: true,
  country: true,
  city: true,
  description: true,
  website: true,
  status: true,
  createdAt: true,
  owner: { select: { address: true } },
} as const;

@ApiTags('businesses')
@Controller('businesses')
export class BusinessesController {
  constructor(private readonly prisma: PrismaService) {}

  @ApiZodBody(businessBody)
  @Post()
  async create(@CurrentUser() user: AuthUser, @ZBody(businessBody) body: z.infer<typeof businessBody>) {
    if (await this.prisma.business.findUnique({ where: { ownerId: user.id } }))
      throw new ConflictException('This wallet already has a business profile.');
    return this.prisma.business.create({ data: { ...body, ownerId: user.id } });
  }

  /** Name, country and registration number are fixed after creation, because verification depends on them. */
  @ApiZodBody(businessPatch)
  @Patch('me')
  update(@CurrentUser() user: AuthUser, @ZBody(businessPatch) body: z.infer<typeof businessPatch>) {
    return this.prisma.business.update({ where: { ownerId: user.id }, data: body });
  }

  @Get('me/verifications')
  myVerifications(@CurrentUser() user: AuthUser) {
    return this.prisma.businessVerification.findMany({
      where: { business: { ownerId: user.id } },
      include: { file: { select: { id: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  @ApiZodBody(verificationBody)
  @Post('me/verifications')
  async requestVerification(@CurrentUser() user: AuthUser, @ZBody(verificationBody) body: z.infer<typeof verificationBody>) {
    const file = await this.prisma.storedFile.findFirst({
      where: { id: body.fileId, ownerId: user.id, visibility: 'PRIVATE', tradeId: null },
    });
    if (!file) throw new BadRequestException('Upload the registration document as a private file first.');
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.business.updateMany({
        where: { ownerId: user.id, status: { in: ['UNVERIFIED', 'REJECTED'] } },
        data: { status: 'PENDING' },
      });
      if (count !== 1) throw new ConflictException('A verification is already pending or complete.');
      const business = await tx.business.findUniqueOrThrow({ where: { ownerId: user.id } });
      return tx.businessVerification.create({ data: { ...body, businessId: business.id } });
    });
  }

  @Public()
  @ApiZodQuery(listQuery)
  @Get()
  async list(@ZQuery(listQuery) q: z.infer<typeof listQuery>) {
    const where = {
      ...(q.search ? { name: { contains: q.search, mode: 'insensitive' as const } } : {}),
      ...(q.type === 'SUPPLIER' || q.type === 'BUYER' ? { type: { in: [q.type, 'BOTH' as const] } } : { type: q.type }),
      ...(q.verified ? { status: q.verified === 'true' ? ('VERIFIED' as const) : { not: 'VERIFIED' as const } } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.business.findMany({ where, select: publicBusiness, orderBy: { createdAt: 'desc' }, ...skipTake(q) }),
      this.prisma.business.count({ where }),
    ]);
    return paged(items, total, q);
  }

  @Public()
  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const business = await this.prisma.business.findUnique({
      where: { id },
      select: { ...publicBusiness, products: { where: { active: true }, orderBy: { createdAt: 'desc' }, take: 50 } },
    });
    if (!business) throw new NotFoundException('Business not found.');
    return { ...business, reputation: await reputationView(this.prisma, business.owner.address) };
  }
}
