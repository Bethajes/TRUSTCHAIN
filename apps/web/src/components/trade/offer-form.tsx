'use client';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { validateTerms } from '@trustchain/shared';
import { zeroAddress, zeroHash, type Address } from 'viem';
import { api, type OfferTerms, type Trade } from '@/lib/api';
import { lineTotal, money, parseMoney, same } from '@/lib/format';
import { formatUnits } from 'viem';
import { useAction, useAppConfig, useDirectory } from '@/lib/hooks';
import { INCOTERMS } from '@/lib/options';
import { Button, Field, Input, Select, Textarea } from '../ui';

const DAY = 86_400_000;
/** Dates are entered as days and end at 23:59 UTC, so both parties see the same deadline. */
const dayValue = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const endOfDay = (day: string) => `${day}T23:59:00Z`;

export interface Draft {
  quantity: string;
  total: string;
  incoterm: string;
  deliveryPlace: string;
  inspectionRequirements: string;
  disputeRules: string;
  challengeDays: string;
  fundingDay: string;
  arbitrator: string;
  message: string;
  milestones: { kind: string; title: string; attestor: string; amount: string; day: string }[];
}

export function initialDraft(
  trade: Trade,
  decimals: number,
  verifier: string | undefined,
  arbitrator: string | undefined,
  now = Date.now(),
): Draft {
  const plain = (v: string | bigint) => formatUnits(BigInt(v), decimals);
  const last = trade.offers[0]?.terms;
  if (last)
    return {
      ...last,
      total: plain(last.totalAmount),
      challengeDays: String(Math.round(last.challengePeriodHours / 24)),
      fundingDay: last.fundingDeadline.slice(0, 10),
      arbitrator: last.arbitrator ?? '',
      message: '',
      milestones: last.milestones.map((m) => ({
        kind: m.kind,
        title: m.title,
        attestor: m.attestor,
        amount: plain(m.amount),
        day: m.deadline.slice(0, 10),
      })),
    };
  const total = lineTotal(trade.product.pricePerUnit, trade.quantity);
  const inspection = (total * 40n) / 100n;
  const buyer = trade.buyer.owner.address;
  return {
    quantity: trade.quantity,
    total: plain(total),
    incoterm: 'FOB',
    deliveryPlace: '',
    inspectionRequirements: '',
    disputeRules: '',
    challengeDays: '2',
    fundingDay: dayValue(now + 7 * DAY),
    arbitrator: arbitrator ?? '',
    message: '',
    milestones: [
      {
        kind: 'PREPARED',
        title: 'Product prepared and packaged',
        attestor: trade.supplier.owner.address,
        amount: '0',
        day: dayValue(now + 21 * DAY),
      },
      {
        kind: 'INSPECTED',
        title: 'Quality inspection passed',
        attestor: verifier ?? buyer,
        amount: plain(inspection),
        day: dayValue(now + 30 * DAY),
      },
      { kind: 'RECEIVED', title: 'Goods received', attestor: buyer, amount: plain(total - inspection), day: dayValue(now + 75 * DAY) },
    ],
  };
}

/** Checks a draft with the same rules as the contract. Returns the request body, or readable errors. */
export function buildOffer(
  d: Draft,
  trade: Trade,
  token: { symbol: string; decimals: number },
  now = Date.now(),
): { terms?: OfferTerms & { message: string }; errors: string[] } {
  const errors: string[] = [];
  const total = parseMoney(d.total, token);
  const amounts = d.milestones.map((m) => parseMoney(m.amount, token));
  if (total === null || total === 0n) errors.push('Enter a valid total price.');
  if (!/^\d+(\.\d{1,3})?$/.test(d.quantity) || Number(d.quantity) <= 0) errors.push('Enter a valid quantity.');
  if (!d.deliveryPlace.trim()) errors.push('Enter the delivery place.');
  if (d.milestones.some((m) => !m.title.trim())) errors.push('Give every milestone a title.');
  if (amounts.some((a) => a === null)) errors.push('Enter a valid amount for every milestone. Use 0 for steps without payment.');
  if (!d.fundingDay || d.milestones.some((m) => !m.day)) errors.push('Choose every deadline.');
  if (errors.length) return { errors };
  const seconds = (day: string) => BigInt(Date.parse(endOfDay(day)) / 1000);
  errors.push(
    ...validateTerms(
      {
        buyer: trade.buyer.owner.address,
        supplier: trade.supplier.owner.address,
        token: zeroAddress,
        totalAmount: total!,
        feeBps: 0,
        challengePeriod: Number(d.challengeDays) * 86400,
        fundingDeadline: seconds(d.fundingDay),
        signatureDeadline: 0n,
        arbitrator: (d.arbitrator || zeroAddress) as Address,
        documentHash: zeroHash,
        salt: zeroHash,
        milestones: d.milestones.map((m, i) => ({
          kind: zeroHash,
          attestor: m.attestor as Address,
          amount: amounts[i]!,
          deadline: seconds(m.day),
        })),
      },
      BigInt(Math.floor(now / 1000)),
    ),
  );
  if (errors.length) return { errors };
  return {
    errors,
    terms: {
      quantity: d.quantity,
      totalAmount: total!.toString(),
      incoterm: d.incoterm,
      deliveryPlace: d.deliveryPlace,
      inspectionRequirements: d.inspectionRequirements,
      disputeRules: d.disputeRules,
      challengePeriodHours: Number(d.challengeDays) * 24,
      fundingDeadline: endOfDay(d.fundingDay),
      arbitrator: d.arbitrator || null,
      message: d.message,
      milestones: d.milestones.map((m, i) => ({
        kind: m.kind,
        title: m.title,
        attestor: m.attestor,
        amount: amounts[i]!.toString(),
        deadline: endOfDay(m.day),
      })),
    },
  };
}

export function OfferForm({ trade, onDone }: { trade: Trade; onDone: () => void }) {
  const { data: config } = useAppConfig();
  const { data: directory } = useDirectory();
  if (!config || !directory) return null;
  return <Form trade={trade} onDone={onDone} token={config.token} directory={directory} />;
}

function Form({
  trade,
  onDone,
  token,
  directory,
}: {
  trade: Trade;
  onDone: () => void;
  token: { symbol: string; decimals: number };
  directory: { verifiers: { address: string; name: string | null }[]; arbitrators: { address: string; name: string | null }[] };
}) {
  const [draft, setDraft] = useState(() =>
    initialDraft(trade, token.decimals, directory.verifiers[0]?.address, directory.arbitrators[0]?.address),
  );
  const [errors, setErrors] = useState<string[]>([]);
  const { busy, run } = useAction();
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));
  const setMilestone = (index: number, patch: Partial<Draft['milestones'][number]>) =>
    set({ milestones: draft.milestones.map((m, i) => (i === index ? { ...m, ...patch } : m)) });
  const buyer = trade.buyer.owner.address;
  const supplier = trade.supplier.owner.address;
  const allocated = draft.milestones.reduce((sum, m) => sum + (parseMoney(m.amount, token) ?? 0n), 0n);
  const total = parseMoney(draft.total, token) ?? 0n;

  const submit = async () => {
    const { terms, errors: found } = buildOffer(draft, trade, token);
    setErrors(found);
    if (!terms) return;
    if (await run(() => api.post(`/trades/${trade.id}/offers`, terms, crypto.randomUUID()), 'Offer sent')) onDone();
  };

  return (
    <form
      className="space-y-6"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      noValidate
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={`Quantity (${trade.unit})`}>
          {(id) => <Input id={id} inputMode="decimal" value={draft.quantity} onChange={(e) => set({ quantity: e.target.value })} />}
        </Field>
        <Field label={`Total price (${token.symbol})`}>
          {(id) => <Input id={id} inputMode="decimal" value={draft.total} onChange={(e) => set({ total: e.target.value })} />}
        </Field>
        <Field label="Delivery term (Incoterms)">
          {(id) => (
            <Select id={id} value={draft.incoterm} onChange={(e) => set({ incoterm: e.target.value })}>
              {INCOTERMS.map((i) => (
                <option key={i}>{i}</option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Delivery place">
          {(id) => (
            <Input
              id={id}
              placeholder="Port of Djibouti"
              value={draft.deliveryPlace}
              onChange={(e) => set({ deliveryPlace: e.target.value })}
            />
          )}
        </Field>
        <Field label="Buyer must fund by">
          {(id) => <Input id={id} type="date" value={draft.fundingDay} onChange={(e) => set({ fundingDay: e.target.value })} />}
        </Field>
        <Field label="Time to object after each confirmation" hint="Payment waits this long, so the buyer can open a dispute.">
          {(id) => (
            <Select id={id} value={draft.challengeDays} onChange={(e) => set({ challengeDays: e.target.value })}>
              {[0, 1, 2, 3, 5, 7].map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? 'No waiting time' : `${n} ${n === 1 ? 'day' : 'days'}`}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Arbitrator">
          {(id) => (
            <Select id={id} value={draft.arbitrator} onChange={(e) => set({ arbitrator: e.target.value })}>
              <option value="">Assigned if a dispute is opened</option>
              {directory.arbitrators.map((a) => (
                <option key={a.address} value={a.address}>
                  {a.name ?? a.address}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field label="Inspection requirements">
        {(id) => (
          <Textarea
            id={id}
            placeholder="For example: moisture below 12%, cupping score of at least 85"
            value={draft.inspectionRequirements}
            onChange={(e) => set({ inspectionRequirements: e.target.value })}
          />
        )}
      </Field>
      <Field label="Dispute rules">
        {(id) => (
          <Textarea
            id={id}
            rows={2}
            placeholder="For example: lab results from an accredited lab decide quality claims"
            value={draft.disputeRules}
            onChange={(e) => set({ disputeRules: e.target.value })}
          />
        )}
      </Field>

      <fieldset className="space-y-3">
        <legend className="mb-1 font-semibold">Milestones</legend>
        <p className="text-sm text-muted">They are confirmed in this order. Deadlines end at 23:59 UTC.</p>
        {draft.milestones.map((m, i) => (
          <div key={i} className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-2">
            <Field label={`Milestone ${i + 1}`}>
              {(id) => <Input id={id} value={m.title} maxLength={120} onChange={(e) => setMilestone(i, { title: e.target.value })} />}
            </Field>
            <Field label="Confirmed by">
              {(id) => (
                <Select id={id} value={m.attestor} onChange={(e) => setMilestone(i, { attestor: e.target.value })}>
                  <option value={buyer}>Buyer: {trade.buyer.name}</option>
                  <option value={supplier}>Supplier: {trade.supplier.name} (no payment)</option>
                  {directory.verifiers
                    .filter((v) => !same(v.address, buyer) && !same(v.address, supplier))
                    .map((v) => (
                      <option key={v.address} value={v.address}>
                        Verifier: {v.name ?? v.address}
                      </option>
                    ))}
                </Select>
              )}
            </Field>
            <Field label={`Payment (${token.symbol})`}>
              {(id) => <Input id={id} inputMode="decimal" value={m.amount} onChange={(e) => setMilestone(i, { amount: e.target.value })} />}
            </Field>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Field label="Deadline">
                  {(id) => <Input id={id} type="date" value={m.day} onChange={(e) => setMilestone(i, { day: e.target.value })} />}
                </Field>
              </div>
              <Button
                variant="ghost"
                aria-label={`Remove milestone ${i + 1}`}
                disabled={draft.milestones.length === 1}
                onClick={() => set({ milestones: draft.milestones.filter((_, j) => j !== i) })}
              >
                <Trash2 className="size-4" />
              </Button>
            </div>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            variant="secondary"
            small
            disabled={draft.milestones.length >= 16}
            onClick={() =>
              set({
                milestones: [
                  ...draft.milestones,
                  { kind: 'CUSTOM', title: '', attestor: buyer, amount: '0', day: draft.milestones.at(-1)?.day ?? '' },
                ],
              })
            }
          >
            <Plus className="size-4" />
            Add milestone
          </Button>
          <p className={`text-sm tabular-nums ${allocated === total ? 'text-muted' : 'text-warn'}`}>
            {money(allocated, token, false)} of {money(total, token)} allocated
          </p>
        </div>
      </fieldset>
      <Field label="Message">
        {(id) => <Textarea id={id} rows={2} maxLength={2000} value={draft.message} onChange={(e) => set({ message: e.target.value })} />}
      </Field>
      {errors.length > 0 && (
        <ul role="alert" className="list-inside list-disc rounded-lg bg-bad/10 p-4 text-[15px] text-bad">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <div className="flex gap-3">
        <Button type="submit" busy={busy}>
          Send offer
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Close
        </Button>
      </div>
    </form>
  );
}
