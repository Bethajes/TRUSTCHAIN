import { encodeFunctionData, type Address } from 'viem';
import { describe, expect, it } from 'vitest';
import { agreementId, fromCode, toCode, tradeAgreementAbi, validateTerms, type Terms } from './index.js';

const a = (n: number) => `0x${n.toString(16).padStart(40, '0')}` as Address;
const terms = (): Terms => ({
  buyer: a(1),
  supplier: a(2),
  token: a(3),
  totalAmount: 100n,
  feeBps: 50,
  challengePeriod: 0,
  fundingDeadline: 100n,
  signatureDeadline: 100n,
  arbitrator: a(4),
  documentHash: toCode('X'),
  salt: toCode('Y'),
  milestones: [
    { kind: toCode('PREPARED'), attestor: a(2), amount: 0n, deadline: 100n },
    { kind: toCode('RECEIVED'), attestor: a(1), amount: 100n, deadline: 200n },
  ],
});

describe('terms', () => {
  it('accepts valid terms and matches the contract ABI', () => {
    expect(validateTerms(terms(), 10n)).toEqual([]);
    expect(() => encodeFunctionData({ abi: tradeAgreementAbi, functionName: 'hashTerms', args: [terms()] })).not.toThrow();
  });
  it('changes the id when any field changes', () => {
    expect(agreementId({ ...terms(), feeBps: 51 })).not.toBe(agreementId(terms()));
  });
  it('reports each broken rule', () => {
    const t = terms();
    expect(validateTerms({ ...t, supplier: t.buyer }, 10n)[0]).toMatch(/different wallets/);
    expect(validateTerms({ ...t, totalAmount: 99n }, 10n)[0]).toMatch(/add up/);
    expect(validateTerms(t, 101n)[0]).toMatch(/past/);
    const self = { ...t, milestones: [t.milestones[1]!, { ...t.milestones[1]!, attestor: t.supplier }], totalAmount: 200n };
    expect(validateTerms(self, 10n)[0]).toMatch(/supplier cannot confirm/);
  });
  it('round-trips codes', () => {
    expect(fromCode(toCode('ET-SIDAMA'))).toBe('ET-SIDAMA');
    expect(() => toCode('lower case')).toThrow();
  });
});
