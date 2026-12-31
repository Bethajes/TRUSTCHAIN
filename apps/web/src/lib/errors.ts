import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from 'viem';
import { ApiError } from './api';

/** Contract errors a user can meet, in plain words. */
const REVERTS: Record<string, string> = {
  AgreementExists: 'This agreement is already registered.',
  AlreadyRated: 'You already rated this trade.',
  AppealUnavailable: 'The appeal window is closed.',
  AppealWindowOpen: 'The decision can still be appealed. Try again after the appeal window.',
  ArbitratorStillActive: 'An arbitrator is already working on this dispute.',
  BatchExists: 'You already registered a batch with this reference.',
  BatchNotActive: 'This batch is not active.',
  DocumentExists: 'This document is already recorded for the batch.',
  ERC20InsufficientBalance: 'Your wallet does not hold enough of the settlement token.',
  EscrowNotActive: 'The escrow is not active.',
  EscrowNotDisputed: 'This dispute is already closed.',
  FundingDeadlinePassed: 'The funding deadline has passed.',
  IneligibleArbitrator: 'This arbitrator cannot be assigned to this dispute.',
  InvalidStatus: 'The escrow is no longer in the right state for this. Reload the page.',
  MilestoneDeadlinePassed: 'The deadline for this milestone has passed.',
  MilestoneOutOfOrder: 'Milestones must be confirmed in order.',
  MissingRole: 'Your wallet does not have the role this needs.',
  NotAttestor: 'Only the named verifier can confirm this milestone.',
  NothingToRelease: 'No milestone is ready to be paid yet.',
  NothingToWithdraw: 'There is nothing to withdraw.',
  OfferMismatch: 'The settlement offer changed. Review the latest one.',
  ProtocolPaused: 'The protocol is paused for safety. Withdrawals still work.',
  RefundNotAvailable: 'A refund is not available yet.',
  SignatureExpired: 'The signed terms have expired.',
  TimeoutNotReached: 'The arbitration time limit has not been reached.',
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.details?.length ? error.details.map((d) => d.message).join(' ') : error.message;
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) return 'You declined the request in your wallet.';
    const revert = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName ?? '';
      return REVERTS[name] ?? (name ? `The contract refused this action (${name}).` : 'The contract refused this action.');
    }
    if (/insufficient funds/i.test(error.message)) return 'Your wallet needs ETH on this network to pay for gas.';
    return error.shortMessage;
  }
  return error instanceof Error ? error.message : 'Something went wrong.';
}
