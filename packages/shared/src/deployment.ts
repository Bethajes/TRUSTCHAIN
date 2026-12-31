import type { Address } from 'viem';

/** Shape of contracts/deployments/<chainId>.json, written by script/Deploy.s.sol. */
export interface Deployment {
  chainId: number;
  startBlock: number;
  roleManager: Address;
  tokenRegistry: Address;
  feeManager: Address;
  tradeAgreement: Address;
  tradeEscrow: Address;
  reputationRegistry: Address;
  disputeResolution: Address;
  productRegistry: Address;
  settlementToken: Address;
}
