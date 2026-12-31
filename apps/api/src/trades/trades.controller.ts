import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Hex } from 'viem';
import type { z } from 'zod';
import { CurrentUser, type AuthUser } from '../common/http.js';
import { ApiZodBody, ApiZodQuery, ZBody, ZQuery } from '../common/zod.js';
import { acceptBody, listQuery, offerBody, requestBody, signatureBody, type OfferBody } from './trades.schemas.js';
import { TradesService } from './trades.service.js';

@ApiTags('trades')
@Controller('trades')
export class TradesController {
  constructor(private readonly trades: TradesService) {}

  @ApiZodQuery(listQuery)
  @Get()
  list(@CurrentUser() user: AuthUser, @ZQuery(listQuery) q: z.infer<typeof listQuery>) {
    return this.trades.list(user, q);
  }

  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiZodBody(requestBody)
  @Post()
  request(@CurrentUser() user: AuthUser, @ZBody(requestBody) body: z.infer<typeof requestBody>) {
    return this.trades.request(user, body);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.trades.get(id, user);
  }

  /** Proposes terms or counters the current offer. */
  @ApiHeader({ name: 'Idempotency-Key', required: false })
  @ApiZodBody(offerBody)
  @Post(':id/offers')
  offer(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ZBody(offerBody) body: OfferBody) {
    return this.trades.offer(user, id, body);
  }

  /** Accepts the counterparty's latest offer and fixes the EIP-712 terms. */
  @ApiZodBody(acceptBody)
  @HttpCode(200)
  @Post(':id/accept')
  accept(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(acceptBody) body: z.infer<typeof acceptBody>,
  ) {
    return this.trades.accept(user, id, body.version);
  }

  /** Buyer cancels or supplier declines, before an offer is accepted. */
  @HttpCode(200)
  @Post(':id/close')
  close(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.trades.close(user, id);
  }

  /** Terms to sign, plus both signatures once they exist: everything createAgreement() needs. */
  @Get(':id/signing')
  signing(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.trades.signingData(user, id);
  }

  @ApiZodBody(signatureBody)
  @HttpCode(200)
  @Post(':id/signatures')
  sign(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @ZBody(signatureBody) body: z.infer<typeof signatureBody>,
  ) {
    return this.trades.sign(user, id, body.signature as Hex);
  }
}
