import { tradeEscrowAbi } from '@trustchain/shared';
import { ContractFunctionRevertedError, ContractFunctionExecutionError, encodeErrorResult, UserRejectedRequestError } from 'viem';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, query } from './api';
import { errorMessage } from './errors';
import { ipfsLink, lineTotal, money, parseMoney } from './format';

const token = { symbol: 'tUSD', decimals: 6 };

describe('money', () => {
  it('keeps every digit of large amounts', () => {
    expect(money('123456789012345678901234567', token)).toBe('123,456,789,012,345,678,901.234567 tUSD');
    expect(money('1500000', token)).toBe('1.50 tUSD');
    expect(money(0n, token, false)).toBe('0.00');
  });
  it('parses only plain numbers that fit the token', () => {
    expect(parseMoney('60,000.50', token)).toBe(60_000_500_000n);
    for (const bad of ['', '-1', '1e6', '0x10', '1.1234567', 'abc', '1..2']) expect(parseMoney(bad, token)).toBeNull();
  });
  it('multiplies price and quantity without rounding errors', () => {
    expect(lineTotal('100000', '0.3')).toBe(30_000n);
    expect(lineTotal('6200000', 'x')).toBe(0n);
  });
});

it('links only to content identifiers, never to other schemes from events', () => {
  expect(ipfsLink('ipfs://bafkreiabc')).toBe('/api/v1/ipfs/bafkreiabc');
  for (const uri of ['javascript:alert(1)', 'https://evil.example', 'ipfs://../../me', 'ipfs://a?x=1', null])
    expect(ipfsLink(uri)).toBeNull();
});

describe('errorMessage', () => {
  const execution = (cause: never) =>
    new ContractFunctionExecutionError(cause, { abi: tradeEscrowAbi, functionName: 'fund', args: ['0x' + '00'.repeat(32)] as never });
  it('explains contract errors, also unknown ones', () => {
    const revert = (errorName: string) =>
      new ContractFunctionRevertedError({
        abi: tradeEscrowAbi,
        functionName: 'fund',
        data: encodeErrorResult({ abi: tradeEscrowAbi, errorName } as never),
      });
    expect(errorMessage(execution(revert('FundingDeadlinePassed') as never))).toBe('The funding deadline has passed.');
    expect(
      errorMessage(
        execution(
          new ContractFunctionRevertedError({
            abi: tradeEscrowAbi,
            functionName: 'fund',
          }) as never,
        ),
      ),
    ).toBe('The contract refused this action.');
  });
  it('recognises a declined request and lists field errors', () => {
    expect(errorMessage(new UserRejectedRequestError(new Error('no')))).toMatch(/declined/);
    expect(errorMessage(new ApiError(400, 'Some fields are not valid.', [{ field: 'name', message: 'Too short.' }]))).toBe('Too short.');
  });
});

describe('api', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('reports lost connections and pages that are not JSON', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(api.get('/me')).rejects.toThrow(/offline/);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 502 })));
    await expect(api.get('/me')).rejects.toMatchObject({ status: 502 });
  });
  it('omits empty filters', () => expect(query({ a: '', b: undefined, c: 1 })).toBe('?c=1'));
});
