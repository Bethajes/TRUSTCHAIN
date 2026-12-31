import {
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { publicBusiness } from '../businesses/businesses.controller.js';
import { CurrentUser, Public, type AuthUser } from '../common/http.js';
import {
  ApiZodBody, ApiZodQuery, paged, pageQuery, skipTake, zAmount, ZBody, zCode, ZQuery, zQuantity, zText,
} from '../common/zod.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { reputationView } from '../reputation/reputation.view.js';

const CATEGORIES = ['COFFEE', 'SESAME', 'TEFF', 'PULSES', 'SPICES', 'OILSEEDS', 'HONEY', 'FLOWERS', 'OTHER'] as const;

const productBody = z.object({
  name: zText(120),
  category: z.enum(CATEGORIES),
  description: zText(4000),
  productCode: zCode,
  origin: zText(120),
  originCode: zCode,
  grade: zText(60).optional(),
  unit: z.enum(['kg', 'quintal', 'tonne', 'bag', 'unit']).default('kg'),
  pricePerUnit: zAmount,
  minQuantity: zQuantity,
  available: zQuantity,
});
const productPatch = productBody.partial().extend({
  unit: z.enum(['kg', 'quintal', 'tonne', 'bag', 'unit']).optional(),
  active: z.boolean().optional(),
});
const listQuery = pageQuery.extend({
  search: z.string().trim().max(100).optional(),
  category: z.enum(CATEGORIES).optional(),
  verified: z.enum(['true', 'false']).optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc']).default('newest'),
  mine: z.enum(['true', 'false']).optional(),
});

@ApiTags('products')
@Controller('products')
export class ProductsController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @ApiZodQuery(listQuery)
  @Get()
  async list(@ZQuery(listQuery) q: z.infer<typeof listQuery>, @CurrentUser() user?: AuthUser) {
    if (q.mine === 'true' && !user) throw new UnauthorizedException('Sign in to see your listings.');
    const contains = q.search ? { contains: q.search, mode: 'insensitive' as const } : undefined;
    const where: Prisma.ProductWhereInput = {
      ...(q.mine === 'true' ? {} : { active: true }),
      business: {
        ...(q.mine === 'true' ? { ownerId: user!.id } : {}),
        ...(q.verified === 'true' ? { status: 'VERIFIED' } : {}),
      },
      category: q.category,
      ...(contains ? { OR: [{ name: contains }, { origin: contains }, { business: { name: contains } }] } : {}),
    };
    const orderBy: Prisma.ProductOrderByWithRelationInput =
      q.sort === 'newest' ? { createdAt: 'desc' } : { pricePerUnit: q.sort === 'price_asc' ? 'asc' : 'desc' };
    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        orderBy,
        include: { business: { select: publicBusiness } },
        ...skipTake(q),
      }),
      this.prisma.product.count({ where }),
    ]);
    return paged(items, total, q);
  }

  @Public()
  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const product = await this.prisma.product.findUnique({
      where: { id },
      include: { business: { select: publicBusiness } },
    });
    if (!product) throw new NotFoundException('Product not found.');
    return { ...product, reputation: await reputationView(this.prisma, product.business.owner.address) };
  }

  @ApiZodBody(productBody)
  @Post()
  async create(@CurrentUser() user: AuthUser, @ZBody(productBody) body: z.infer<typeof productBody>) {
    const business = await this.prisma.business.findUnique({ where: { ownerId: user.id } });
    if (!business || (business.type !== 'SUPPLIER' && business.type !== 'BOTH'))
      throw new ForbiddenException('Create a supplier business profile first.');
    return this.prisma.product.create({ data: { ...body, businessId: business.id } });
  }

  @ApiZodBody(productPatch)
  @Patch(':id')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(productPatch) body: z.infer<typeof productPatch>,
  ) {
    await this.requireOwner(id, user);
    return this.prisma.product.update({ where: { id }, data: body });
  }

  /** Takes the listing down. Trades that refer to it keep working. */
  @Delete(':id')
  async archive(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.requireOwner(id, user);
    await this.prisma.product.update({ where: { id }, data: { active: false } });
    return { ok: true };
  }

  private async requireOwner(id: string, user: AuthUser) {
    const product = await this.prisma.product.findUnique({ where: { id }, include: { business: true } });
    if (!product) throw new NotFoundException('Product not found.');
    if (product.business.ownerId !== user.id) throw new ForbiddenException('This listing belongs to another business.');
  }
}
