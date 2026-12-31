'use client';
import { disputeResolutionAbi, mockUSDCAbi, reputationRegistryAbi, tradeEscrowAbi } from '@trustchain/shared';
import { useQuery } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useState } from 'react';
import { keccak256, toHex, type Hex } from 'viem';
import { useAccount, useReadContract } from 'wagmi';
import { api, type Me, type Trade } from '@/lib/api';
import { cn, dateTime, money, parseMoney, same } from '@/lib/format';
import { useAction, useAppConfig, useSend } from '@/lib/hooks';
import type { SupportedChainId } from '@/lib/wagmi';
import { Badge, Button, Card, Dialog, Field, Input } from '../ui';
import { EvidenceDialog } from './evidence-dialog';

interface Live {
  live: { status: string; locked: string; paidToSupplier: string; refundAvailableAt: string };
  inSync: boolean;
}

export function EscrowPanel({ trade, me }: { trade: Trade; me: Me }) {
  const { data: config } = useAppConfig();
  const send = useSend();
  const { busy, run } = useAction();
  const { address } = useAccount();
  const [dialog, setDialog] = useState<'settle' | 'dispute' | 'cancel' | null>(null);
  const [amount, setAmount] = useState('');
  const isBuyer = trade.myRoles.includes('BUYER');
  const principal = isBuyer || trade.myRoles.includes('SUPPLIER');
  const escrow = trade.escrow!;
  const live = useQuery({
    queryKey: ['escrow', trade.id],
    queryFn: () => api.get<Live>(`/escrow/trades/${trade.id}`),
    refetchInterval: 10_000,
  });
  const chainId = config?.chainId as SupportedChainId | undefined;
  const wallet = {
    address: config?.token.address,
    abi: mockUSDCAbi,
    chainId,
    query: { enabled: !!config && !!address && trade.status === 'AWAITING_FUNDING' },
  } as const;
  const allowance = useReadContract({ ...wallet, functionName: 'allowance', args: [address!, config?.tradeEscrow as Hex] });
  const balance = useReadContract({ ...wallet, functionName: 'balanceOf', args: [address!] });
  if (!config) return null;

  const id = trade.agreementId!;
  const total = BigInt(escrow.totalAmount);
  const locked = BigInt(live.data?.live.locked ?? escrow.locked);
  const call = (label: string, functionName: string, args: unknown[] = [id]) =>
    run(async () => {
      await send({ label, address: config.tradeEscrow, abi: tradeEscrowAbi, functionName, args, tradeId: trade.id });
      setDialog(null);
    });

  const challengeMs = (trade.signedTerms?.challengePeriod ?? 0) * 1000;
  const nextUnpaid = trade.milestones.find((m) => !m.releasedAt && m.amount !== '0');
  const payableAt =
    nextUnpaid?.status === 'PASSED' && nextUnpaid.attestedAt
      ? Date.parse(nextUnpaid.attestedAt) + (same(nextUnpaid.attestor, trade.buyer.owner.address) ? 0 : challengeMs)
      : null;
  const refundAt = live.data ? Date.parse(live.data.live.refundAvailableAt) : null;
  const offered = parseMoney(amount, config.token);

  return (
    <Card
      title="Escrow"
      action={
        live.data &&
        (live.data.inSync ? <Badge tone="good">Live from the contract</Badge> : <Badge tone="warn">Records are catching up</Badge>)
      }
    >
      <p className="text-sm text-muted">Locked in escrow</p>
      <p className="text-3xl font-semibold tabular-nums text-gold">{money(locked, config.token)}</p>
      <div className="mt-3 h-2 rounded-full bg-raised">
        <div
          className="h-2 rounded-full bg-brand"
          style={{ width: `${total ? Number((BigInt(escrow.paidToSupplier) * 100n) / total) : 0}%` }}
        />
      </div>
      <dl className="mt-4 space-y-1.5 text-[15px]">
        {[
          ['Agreed price', escrow.totalAmount],
          ['Paid to the supplier', escrow.paidToSupplier],
          ['Returned to the buyer', escrow.refundedToBuyer],
          ['Fees, paid by the supplier', escrow.fees],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4">
            <dt className="text-muted">{k}</dt>
            <dd className="whitespace-nowrap tabular-nums">{money(v!, config.token)}</dd>
          </div>
        ))}
      </dl>

      {trade.status === 'AWAITING_FUNDING' && (
        <div className="mt-5 space-y-3 border-t border-line pt-5">
          {isBuyer ? (
            balance.data !== undefined && balance.data < total ? (
              <p className="text-warn">
                You need {money(total, config.token)}. Your wallet holds {money(balance.data, config.token)}.
              </p>
            ) : allowance.data !== undefined && allowance.data < total ? (
              <>
                <p className="text-[15px] text-muted">Step 1 of 2: allow the escrow contract to take exactly this amount.</p>
                <Button
                  busy={busy}
                  onClick={() =>
                    run(async () => {
                      await send({
                        label: 'Approve deposit',
                        address: config.token.address,
                        abi: mockUSDCAbi,
                        functionName: 'approve',
                        args: [config.tradeEscrow, total],
                        tradeId: trade.id,
                      });
                      await allowance.refetch();
                    })
                  }
                >
                  Approve {money(total, config.token)}
                </Button>
              </>
            ) : (
              <>
                <p className="text-[15px] text-muted">Step 2 of 2: deposit the full price.</p>
                <Button busy={busy} disabled={allowance.data === undefined} onClick={() => call('Fund escrow', 'fund')}>
                  Fund escrow
                </Button>
              </>
            )
          ) : (
            <p className="text-muted">Waiting for the buyer to deposit the full price.</p>
          )}
          {principal && (
            <Button variant="ghost" small onClick={() => setDialog('cancel')}>
              Cancel agreement
            </Button>
          )}
        </div>
      )}

      {trade.status === 'ACTIVE' && (
        <div className="mt-5 space-y-3 border-t border-line pt-5">
          {payableAt !== null &&
            (payableAt <= Date.now() ? (
              <Button busy={busy} onClick={() => call('Release payment', 'release')}>
                Release payment
              </Button>
            ) : (
              <p className="text-[15px] text-muted">
                Milestone {nextUnpaid!.index + 1} is confirmed. Its payment can be released from {dateTime(payableAt)}, unless a party opens
                a dispute.
              </p>
            ))}
          {refundAt !== null && refundAt < Date.now() && (
            <Button variant="secondary" busy={busy} onClick={() => call('Close and refund', 'refund')}>
              Close and refund
            </Button>
          )}
        </div>
      )}

      {(trade.status === 'ACTIVE' || trade.status === 'DISPUTED') && principal && (
        <div className="mt-3 space-y-3">
          {escrow.offerBy && escrow.offerAmount && (
            <div className="rounded-lg bg-raised p-4">
              <p>
                {same(escrow.offerBy, me.address) ? 'You offered' : 'The other party offers'} to end the trade:{' '}
                <strong>{money(escrow.offerAmount, config.token)}</strong> to the supplier,{' '}
                <strong>{money(BigInt(escrow.locked) - BigInt(escrow.offerAmount), config.token)}</strong> back to the buyer.
              </p>
              {!same(escrow.offerBy, me.address) && (
                <Button
                  small
                  className="mt-3"
                  busy={busy}
                  onClick={() => call('Accept settlement', 'acceptSettlement', [id, BigInt(escrow.offerAmount!)])}
                >
                  Accept settlement
                </Button>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" small onClick={() => setDialog('settle')}>
              Offer a settlement
            </Button>
            {trade.status === 'ACTIVE' && (
              <Button variant="danger" small onClick={() => setDialog('dispute')}>
                Open a dispute
              </Button>
            )}
          </div>
        </div>
      )}

      <Dialog
        open={dialog === 'cancel'}
        onOpenChange={() => setDialog(null)}
        title="Cancel this agreement?"
        description="It has not been funded, so no money moves. It cannot be reopened."
      >
        <Button variant="danger" busy={busy} onClick={() => call('Cancel agreement', 'cancelUnfunded')}>
          Cancel agreement
        </Button>
      </Dialog>
      <Dialog
        open={dialog === 'settle'}
        onOpenChange={() => setDialog(null)}
        title="Offer a settlement"
        description={`Split the ${money(locked, config.token)} still in escrow and end the trade. The other party must accept.`}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (offered !== null) void call('Offer settlement', 'offerSettlement', [id, offered]);
          }}
        >
          <Field
            label={`Amount for the supplier (${config.token.symbol})`}
            error={offered !== null && offered > locked ? 'This is more than the escrow holds.' : undefined}
            hint={offered !== null && offered <= locked ? `${money(locked - offered, config.token)} returns to the buyer.` : undefined}
          >
            {(fid) => <Input id={fid} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
          </Field>
          <Button type="submit" busy={busy} disabled={offered === null || offered > locked}>
            Send offer
          </Button>
        </form>
      </Dialog>
      <EvidenceDialog
        open={dialog === 'dispute'}
        onClose={() => setDialog(null)}
        tradeId={trade.id}
        title="Open a dispute"
        danger
        confirm="Open dispute"
        description="All payments freeze. The trade then ends by an arbitrator's decision or a settlement; it cannot go back to normal."
        onSubmit={(file) =>
          send({
            label: 'Open dispute',
            address: config.disputeResolution,
            abi: disputeResolutionAbi,
            functionName: 'openDispute',
            args: [id, file.contentHash, `trustchain:file:${file.id}`],
            tradeId: trade.id,
          })
        }
      />
    </Card>
  );
}

export function RatingPanel({ trade }: { trade: Trade }) {
  const { data: config } = useAppConfig();
  const { address } = useAccount();
  const send = useSend();
  const { busy, run } = useAction();
  const [score, setScore] = useState(0);
  const isBuyer = trade.myRoles.includes('BUYER');
  const record = useReadContract({
    address: config?.reputationRegistry,
    abi: reputationRegistryAbi,
    functionName: 'trades',
    args: [trade.agreementId!],
    chainId: config?.chainId as SupportedChainId | undefined,
    query: { enabled: !!config && !!address },
  });
  if (!config || !record.data) return null;
  const rated = isBuyer ? record.data[2] : record.data[3];
  const other = isBuyer ? trade.supplier.name : trade.buyer.name;
  return (
    <Card title={`Rate ${other}`}>
      {rated ? (
        <p className="text-muted">You rated this trade. Thank you.</p>
      ) : (
        <>
          <div role="radiogroup" aria-label="Score" className="mb-4 flex gap-1">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={score === n}
                aria-label={`${n} of 5`}
                onClick={() => setScore(n)}
                className="p-1.5"
              >
                <Star className={cn('size-7', n <= score ? 'fill-gold text-gold' : 'text-line')} aria-hidden />
              </button>
            ))}
          </div>
          <p className="mb-4 text-sm text-muted">The rating is public, permanent and tied to this trade.</p>
          <Button
            busy={busy}
            disabled={!score}
            onClick={() =>
              run(async () => {
                await send({
                  label: 'Rate partner',
                  address: config.reputationRegistry,
                  abi: reputationRegistryAbi,
                  functionName: 'rate',
                  args: [trade.agreementId, score, keccak256(toHex(''))],
                  tradeId: trade.id,
                });
                await record.refetch();
              })
            }
          >
            Submit rating
          </Button>
        </>
      )}
    </Card>
  );
}
