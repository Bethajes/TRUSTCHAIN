import { applyDecorators, BadRequestException, Body, Query, type PipeTransform } from '@nestjs/common';
import { ApiBody, ApiQuery } from '@nestjs/swagger';
import { z } from 'zod';

class ZodPipe<T extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value ?? {});
    if (result.success) return result.data;
    throw new BadRequestException({
      message: 'Some fields are not valid.',
      details: result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
    });
  }
}

export const ZBody = (schema: z.ZodType) => Body(new ZodPipe(schema));
export const ZQuery = (schema: z.ZodType) => Query(new ZodPipe(schema));

/** Documents a zod body in OpenAPI, so validation and documentation cannot drift apart. */
export function ApiZodBody(schema: z.ZodType) {
  const json = z.toJSONSchema(schema, { io: 'input', target: 'openapi-3.0', unrepresentable: 'any' });
  return ApiBody({ schema: json as never });
}

export function ApiZodQuery(schema: z.ZodObject) {
  return applyDecorators(
    ...Object.entries(schema.shape).map(([name, field]) =>
      ApiQuery({
        name,
        required: false,
        schema: z.toJSONSchema(field as z.ZodType, { io: 'input', target: 'openapi-3.0', unrepresentable: 'any' }) as never,
      }),
    ),
  );
}

export const zAddress = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/, 'Enter a valid wallet address.')
  .transform((v) => v.toLowerCase());
export const zHash = z
  .string()
  .regex(/^0x[0-9a-fA-F]{64}$/, 'Enter a valid 32-byte hash.')
  .transform((v) => v.toLowerCase());
export const zAmount = z.string().regex(/^(0|[1-9]\d{0,37})$/, 'Enter a whole number of token base units.');
export const zQuantity = z.string().regex(/^\d{1,14}(\.\d{1,3})?$/, 'Enter a number with at most 3 decimals.');
export const zCode = z.string().regex(/^[A-Z0-9][A-Z0-9_-]{0,30}$/, 'Use capital letters, digits, - and _.');
export const zText = (max: number) => z.string().trim().min(1).max(max);

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type PageQuery = z.infer<typeof pageQuery>;

export const skipTake = (q: PageQuery) => ({ skip: (q.page - 1) * q.pageSize, take: q.pageSize });
export const paged = <T>(items: T[], total: number, q: PageQuery) => ({
  items,
  total,
  page: q.page,
  pageSize: q.pageSize,
});
