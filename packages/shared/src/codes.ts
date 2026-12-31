import { hexToString, stringToHex, type Hex } from 'viem';

/** Encodes a short ASCII code as bytes32, the way Solidity string literals are encoded. */
export function toCode(value: string): Hex {
  if (!/^[A-Z0-9][A-Z0-9_-]{0,30}$/.test(value)) throw new Error(`Invalid code: ${value}`);
  return stringToHex(value, { size: 32 });
}

export function fromCode(value: Hex): string {
  return hexToString(value, { size: 32 });
}

export const ROLE_NAMES = [
  'DEFAULT_ADMIN_ROLE',
  'VERIFIER_ROLE',
  'ARBITRATOR_ROLE',
  'DISPUTE_MANAGER_ROLE',
  'TREASURER_ROLE',
  'PAUSER_ROLE',
] as const;
export type RoleName = (typeof ROLE_NAMES)[number];

/** Same order as the Solidity enum `EscrowStatus`. */
export const ESCROW_STATUS = [
  'NONE', 'ACTIVE', 'DISPUTED', 'COMPLETED', 'REFUNDED', 'SETTLED', 'CANCELLED',
] as const;
export type EscrowStatusName = (typeof ESCROW_STATUS)[number];
