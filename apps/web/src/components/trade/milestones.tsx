'use client';
import { tradeAgreementAbi } from '@trustchain/shared';
import { Check, X } from 'lucide-react';
import { useState } from 'react';
import type { Me, Trade, TradeMilestone } from '@/lib/api';
import { cn, date, dateTime, money, same } from '@/lib/format';
import { useAppConfig, useSend } from '@/lib/hooks';
import { Hash } from '../common';
import { Button, Card } from '../ui';
import { EvidenceDialog } from './evidence-dialog';
import { useNameOf } from './terms-view';

export function Milestones({ trade, me }: { trade: Trade; me: Me }) {
  const { data: config } = useAppConfig();
  const send = useSend();
  const nameOf = useNameOf(trade);
  const [target, setTarget] = useState<{ milestone: TradeMilestone; passed: boolean }>();
  if (!config) return null;
  const current = trade.milestones.find((m) => m.status !== 'PASSED');
  return (
    <Card title="Milestones">
      <ol className="space-y-5">
        {trade.milestones.map((m) => {
          const evidence = trade.files.find((f) => f.contentHash === m.evidenceHash);
          const overdue = m.status !== 'PASSED' && Date.parse(m.deadline) < Date.now();
          const canAttest = trade.status === 'ACTIVE' && current?.index === m.index && same(m.attestor, me.address) && !overdue;
          return (
            <li key={m.index} className="flex gap-4">
              <span
                className={cn(
                  'mt-0.5 grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold',
                  m.status === 'PASSED'
                    ? 'bg-good text-ground'
                    : m.status === 'FAILED'
                      ? 'bg-bad text-ground'
                      : 'border-2 border-line text-muted',
                )}
              >
                {m.status === 'PASSED' ? (
                  <Check className="size-4" strokeWidth={3} aria-label="Passed" />
                ) : m.status === 'FAILED' ? (
                  <X className="size-4" strokeWidth={3} aria-label="Failed" />
                ) : (
                  m.index + 1
                )}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap justify-between gap-x-4">
                  <p className="font-medium">{m.title}</p>
                  <p className="tabular-nums">
                    {m.amount === '0' ? (
                      <span className="text-muted">No payment</span>
                    ) : (
                      <span className={m.releasedAt ? 'text-good' : ''}>
                        {money(m.amount, config.token)}
                        {m.releasedAt && ' paid'}
                      </span>
                    )}
                  </p>
                </div>
                <p className="text-sm text-muted">
                  Confirmed by {nameOf(m.attestor)}.{' '}
                  <span className={overdue ? 'text-bad' : ''}>
                    {overdue ? 'Deadline passed on' : 'Deadline'} {date(m.deadline)}
                  </span>
                </p>
                {m.attestedAt && (
                  <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted">
                    {m.status === 'PASSED' ? 'Passed' : 'Failed'} on {dateTime(m.attestedAt)}
                    {evidence && (
                      <a className="text-[#93bbfd] underline underline-offset-4" href={`/api/v1/files/${evidence.id}`}>
                        Evidence
                      </a>
                    )}
                    {m.attestTxHash && <Hash value={m.attestTxHash} tx />}
                  </p>
                )}
                {canAttest && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button small onClick={() => setTarget({ milestone: m, passed: true })}>
                      Confirm milestone
                    </Button>
                    {!same(m.attestor, trade.supplier.owner.address) && (
                      <Button small variant="danger" onClick={() => setTarget({ milestone: m, passed: false })}>
                        Report failure
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {target && (
        <EvidenceDialog
          open
          onClose={() => setTarget(undefined)}
          tradeId={trade.id}
          title={target.passed ? 'Confirm milestone' : 'Report failure'}
          danger={!target.passed}
          confirm={target.passed ? 'Confirm on-chain' : 'Report on-chain'}
          description={`${target.milestone.title}. Your wallet, the time and a fingerprint of your evidence become public and permanent. ${target.passed ? 'This can unlock a payment.' : 'You can still confirm it later, before the deadline.'}`}
          onSubmit={(file) =>
            send({
              label: target.passed ? 'Confirm milestone' : 'Report failure',
              address: config.tradeAgreement,
              abi: tradeAgreementAbi,
              functionName: 'attestMilestone',
              args: [trade.agreementId, BigInt(target.milestone.index), target.passed, file.contentHash],
              tradeId: trade.id,
            })
          }
        />
      )}
    </Card>
  );
}
