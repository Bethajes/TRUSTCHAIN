'use client';
import { disputeResolutionAbi } from '@trustchain/shared';
import { useState } from 'react';
import type { Hex } from 'viem';
import { useReadContract } from 'wagmi';
import type { Me, Trade } from '@/lib/api';
import { dateTime, money, same } from '@/lib/format';
import { useAction, useAppConfig, useDirectory, useSend } from '@/lib/hooks';
import type { SupportedChainId } from '@/lib/wagmi';
import { Button, Card, Field, Input, Select, StatusBadge } from '../ui';
import { EvidenceDialog } from './evidence-dialog';
import { useNameOf } from './terms-view';

const DAY = 86_400_000;

export function DisputePanel({ trade, me }: { trade: Trade; me: Me }) {
  const { data: config } = useAppConfig();
  const { data: directory } = useDirectory();
  const send = useSend();
  const { busy, run } = useAction();
  const nameOf = useNameOf(trade);
  const [dialog, setDialog] = useState<'evidence' | 'decide' | null>(null);
  const [share, setShare] = useState('50');
  const [arbitrator, setArbitrator] = useState('');
  const dispute = trade.escrow?.dispute;
  // The time limits run from values that only the contract keeps.
  const record = useReadContract({
    address: config?.disputeResolution,
    abi: disputeResolutionAbi,
    functionName: 'getDispute',
    args: [dispute?.agreementId as Hex],
    chainId: config?.chainId as SupportedChainId | undefined,
    query: { enabled: !!config && !!dispute && trade.status === 'DISPUTED' },
  });
  if (!dispute || !config) return null;

  const call = (label: string, functionName: string, args: unknown[] = [dispute.agreementId]) =>
    send({ label, address: config.disputeResolution, abi: disputeResolutionAbi, functionName, args, tradeId: trade.id });
  const party = trade.myRoles.some((r) => r === 'BUYER' || r === 'SUPPLIER');
  const live = trade.status === 'DISPUTED';
  const appealEnds = dispute.decidedAt ? Date.parse(dispute.decidedAt) + 3 * DAY : null;
  const canAppeal = live && party && dispute.status === 'DECIDED' && dispute.round === 1 && appealEnds! > Date.now();
  const canExecute = live && dispute.status === 'DECIDED' && (dispute.round > 1 || appealEnds! < Date.now());
  const pastDays = (since: bigint | undefined, days: number) => !!since && Number(since) * 1000 + days * DAY < Date.now();
  const waiting = live && dispute.status === 'OPEN';
  const abandoned = waiting && pastDays(record.data?.roundStartedAt, 60);
  const needsArbitrator = waiting && (!dispute.arbitrator || pastDays(record.data?.assignedAt, 14));
  const locked = BigInt(trade.escrow!.locked);
  const percent = Number(share);
  const validShare = /^\d{1,3}(\.\d{1,2})?$/.test(share) && percent <= 100;
  const toSupplier = (bps: number) => (locked * BigInt(bps)) / 10_000n;

  return (
    <Card title="Dispute" action={<StatusBadge status={dispute.status} />} className="border-bad/40">
      <p className="text-[15px] text-muted">
        Opened by {nameOf(dispute.openedBy)} on {dateTime(dispute.openedAt)}.{' '}
        {dispute.arbitrator ? `Arbitrator: ${nameOf(dispute.arbitrator)}.` : live ? 'No arbitrator is assigned yet.' : ''}
        {dispute.round === 2 && ' This is the appeal round; its decision is final.'}
      </p>
      {dispute.supplierBps !== null && (
        <p className="mt-3 rounded-lg bg-raised p-4">
          Decision: <strong>{dispute.supplierBps / 100}%</strong> to the supplier and{' '}
          <strong>{(10_000 - dispute.supplierBps) / 100}%</strong> to the buyer.
          {live &&
            ` That is ${money(toSupplier(dispute.supplierBps), config.token)} and ${money(locked - toSupplier(dispute.supplierBps), config.token)}.`}
          {canAppeal && ` Either party can appeal until ${dateTime(appealEnds!)}.`}
        </p>
      )}
      <h3 className="mt-5 font-medium">Evidence</h3>
      <ul className="mt-2 space-y-2">
        {dispute.evidence.map((e) => {
          const file = trade.files.find((f) => f.contentHash === e.evidenceHash);
          return (
            <li key={e.id} className="flex flex-wrap items-center gap-x-3 text-[15px]">
              {file ? (
                <a className="text-[#93bbfd] underline underline-offset-4" href={`/api/v1/files/${file.id}`}>
                  {file.name}
                </a>
              ) : (
                <span>File not shared on this platform</span>
              )}
              <span className="text-sm text-muted">
                {nameOf(e.submittedBy)}, {dateTime(e.submittedAt)}
              </span>
            </li>
          );
        })}
      </ul>
      {abandoned && (
        <p className="mt-4 text-[15px] text-muted">
          No decision came within 60 days. Closing pays the supplier for confirmed milestones and returns the rest to the buyer.
        </p>
      )}
      <div className="mt-5 flex flex-wrap gap-2">
        {live && party && dispute.status === 'OPEN' && (
          <Button variant="secondary" small onClick={() => setDialog('evidence')}>
            Add evidence
          </Button>
        )}
        {live && dispute.status === 'OPEN' && same(dispute.arbitrator, me.address) && (
          <Button small onClick={() => setDialog('decide')}>
            Decide
          </Button>
        )}
        {canAppeal && (
          <Button variant="secondary" small busy={busy} onClick={() => run(() => call('Appeal', 'appeal'))}>
            Appeal decision
          </Button>
        )}
        {abandoned && (
          <Button small busy={busy} onClick={() => run(() => call('Close abandoned dispute', 'resolveTimeout'))}>
            Close without a decision
          </Button>
        )}
        {canExecute && (
          <Button small busy={busy} onClick={() => run(() => call('Carry out decision', 'execute'))}>
            Carry out decision
          </Button>
        )}
      </div>
      {needsArbitrator && me.roles.includes('DISPUTE_MANAGER_ROLE') && (
        <form
          className="mt-5 flex flex-wrap items-end gap-3 border-t border-line pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => call('Assign arbitrator', 'assignArbitrator', [dispute.agreementId, arbitrator]));
          }}
        >
          <div className="min-w-0 flex-1">
            <Field label="Assign arbitrator">
              {(id) => (
                <Select id={id} value={arbitrator} onChange={(e) => setArbitrator(e.target.value)}>
                  <option value="">Choose</option>
                  {directory?.arbitrators.map((a) => (
                    <option key={a.address} value={a.address}>
                      {a.name ?? a.address}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Button type="submit" busy={busy} disabled={!arbitrator}>
            Assign
          </Button>
        </form>
      )}
      <EvidenceDialog
        open={dialog === 'evidence'}
        onClose={() => setDialog(null)}
        tradeId={trade.id}
        title="Add evidence"
        confirm="Submit evidence"
        description="The other party and the arbitrator can open it. Its fingerprint is recorded on-chain."
        onSubmit={(f) => call('Submit evidence', 'submitEvidence', [dispute.agreementId, f.contentHash, `trustchain:file:${f.id}`])}
      />
      <EvidenceDialog
        open={dialog === 'decide'}
        onClose={() => setDialog(null)}
        tradeId={trade.id}
        title="Decide the dispute"
        confirm="Submit decision"
        description={`Split the ${money(locked, config.token)} in escrow and explain why. ${dispute.round === 1 ? 'Either party can appeal once.' : 'This decision is final.'}`}
        extra={
          <Field
            label="Share for the supplier (%)"
            error={validShare ? undefined : 'Enter a number from 0 to 100.'}
            hint={validShare ? `${money(toSupplier(Math.round(percent * 100)), config.token)} to the supplier, before fees` : undefined}
          >
            {(id) => <Input id={id} inputMode="decimal" value={share} onChange={(e) => setShare(e.target.value)} />}
          </Field>
        }
        onSubmit={(f) => {
          if (!validShare) throw new Error('Enter a share from 0 to 100.');
          return call('Decide dispute', 'decide', [dispute.agreementId, Math.round(percent * 100), f.contentHash]);
        }}
      />
    </Card>
  );
}
