import { z } from 'zod';
import { pageQuery, zAddress, zAmount, zCode, zQuantity, zText } from '../common/zod.js';

export const requestBody = z.object({
  productId: z.uuid(),
  quantity: zQuantity,
  message: z.string().trim().max(2000).default(''),
});

export const offerBody = z.object({
  quantity: zQuantity,
  totalAmount: zAmount,
  incoterm: z.enum(['EXW', 'FCA', 'FAS', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP']),
  deliveryPlace: zText(200),
  inspectionRequirements: z.string().trim().max(2000).default(''),
  disputeRules: z.string().trim().max(2000).default(''),
  challengePeriodHours: z.number().int().min(0).max(168),
  fundingDeadline: z.iso.datetime(),
  arbitrator: zAddress.nullable().default(null),
  milestones: z
    .array(z.object({ kind: zCode, title: zText(120), attestor: zAddress, amount: zAmount, deadline: z.iso.datetime() }))
    .min(1)
    .max(16),
  message: z.string().trim().max(2000).default(''),
});
export type OfferBody = z.infer<typeof offerBody>;
/** What is stored with each offer version. */
export type OfferTerms = Omit<OfferBody, 'message'>;

export const acceptBody = z.object({ version: z.number().int().positive() });
export const signatureBody = z.object({
  signature: z
    .string()
    .regex(/^0x[0-9a-fA-F]+$/)
    .max(20_000),
});

export const listQuery = pageQuery.extend({
  role: z.enum(['BUYER', 'SUPPLIER', 'ATTESTOR', 'ARBITRATOR']).optional(),
  status: z
    .enum([
      'REQUESTED',
      'NEGOTIATING',
      'AWAITING_SIGNATURES',
      'SIGNED',
      'AWAITING_FUNDING',
      'ACTIVE',
      'DISPUTED',
      'COMPLETED',
      'REFUNDED',
      'SETTLED',
      'CANCELLED',
      'DECLINED',
    ])
    .optional(),
});
