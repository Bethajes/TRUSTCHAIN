import { hashStruct, type Address, type Hex } from 'viem';

export interface Milestone {
  kind: Hex;
  attestor: Address;
  amount: bigint;
  deadline: bigint;
}

export interface Terms {
  buyer: Address;
  supplier: Address;
  token: Address;
  totalAmount: bigint;
  feeBps: number;
  challengePeriod: number;
  fundingDeadline: bigint;
  signatureDeadline: bigint;
  arbitrator: Address;
  documentHash: Hex;
  salt: Hex;
  milestones: readonly Milestone[];
}

export const termsTypes = {
  Terms: [
    { name: 'buyer', type: 'address' },
    { name: 'supplier', type: 'address' },
    { name: 'token', type: 'address' },
    { name: 'totalAmount', type: 'uint128' },
    { name: 'feeBps', type: 'uint16' },
    { name: 'challengePeriod', type: 'uint32' },
    { name: 'fundingDeadline', type: 'uint64' },
    { name: 'signatureDeadline', type: 'uint64' },
    { name: 'arbitrator', type: 'address' },
    { name: 'documentHash', type: 'bytes32' },
    { name: 'salt', type: 'bytes32' },
    { name: 'milestones', type: 'Milestone[]' },
  ],
  Milestone: [
    { name: 'kind', type: 'bytes32' },
    { name: 'attestor', type: 'address' },
    { name: 'amount', type: 'uint128' },
    { name: 'deadline', type: 'uint64' },
  ],
} as const;

export function termsDomain(chainId: number, verifyingContract: Address) {
  return { name: 'TrustChain', version: '1', chainId, verifyingContract } as const;
}

/** Agreement id: the EIP-712 struct hash of the terms. Equals TradeAgreement.hashTerms(terms). */
export function agreementId(terms: Terms): Hex {
  return hashStruct({ data: terms, primaryType: 'Terms', types: termsTypes });
}

export function termsTypedData(chainId: number, verifyingContract: Address, terms: Terms) {
  return {
    domain: termsDomain(chainId, verifyingContract),
    types: termsTypes,
    primaryType: 'Terms' as const,
    message: terms,
  };
}

/** Mirrors TradeAgreement._validate so users see problems before they sign. Returns readable errors. */
export function validateTerms(terms: Terms, now: bigint): string[] {
  const errors: string[] = [];
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  if (same(terms.buyer, terms.supplier)) errors.push('Buyer and supplier must be different wallets.');
  if (same(terms.arbitrator, terms.buyer) || same(terms.arbitrator, terms.supplier))
    errors.push('The arbitrator cannot be a party to the trade.');
  if (terms.challengePeriod > 7 * 86400) errors.push('The challenge period cannot exceed 7 days.');
  if (terms.fundingDeadline < now) errors.push('The funding deadline is in the past.');
  if (terms.milestones.length < 1 || terms.milestones.length > 16) errors.push('Use between 1 and 16 milestones.');
  let previous = terms.fundingDeadline;
  let sum = 0n;
  terms.milestones.forEach((m, i) => {
    if (same(m.attestor, terms.supplier) && m.amount > 0n)
      errors.push(`Milestone ${i + 1}: the supplier cannot confirm a step that pays the supplier.`);
    if (m.deadline < previous)
      errors.push(`Milestone ${i + 1}: the deadline must not be before the previous one or the funding deadline.`);
    previous = m.deadline;
    sum += m.amount;
  });
  if (previous > now + 730n * 86400n) errors.push('The trade must end within 730 days.');
  if (terms.milestones.at(-1)?.amount === 0n) errors.push('The last milestone must carry a payment.');
  if (sum !== terms.totalAmount) errors.push('Milestone amounts must add up to the total price.');
  return errors;
}
