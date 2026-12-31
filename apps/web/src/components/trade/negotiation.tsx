'use client';
import { agreementId as computeId, termsTypedData, tradeAgreementAbi, type Terms } from '@trustchain/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useState } from 'react';
import type { Hex } from 'viem';
import { useSignTypedData } from 'wagmi';
import { api, type Me, type Trade } from '@/lib/api';
import { dateTime, same } from '@/lib/format';
import { useAction, useAppConfig, useSend } from '@/lib/hooks';
import { Badge, Button, Card, Dialog } from '../ui';
import { OfferForm } from './offer-form';
import { TermsView, useNameOf } from './terms-view';

interface SigningData {
  agreementId: Hex;
  chainId: number;
  verifyingContract: Hex;
  terms: Record<string, unknown> & { milestones: Record<string, unknown>[] };
  buyerSignature: Hex | null;
  supplierSignature: Hex | null;
}

export function reviveTerms(t: SigningData['terms']): Terms {
  const big = (v: unknown) => BigInt(v as string);
  return {
    ...t,
    totalAmount: big(t.totalAmount),
    fundingDeadline: big(t.fundingDeadline),
    signatureDeadline: big(t.signatureDeadline),
    milestones: t.milestones.map((m) => ({ ...m, amount: big(m.amount), deadline: big(m.deadline) })),
  } as unknown as Terms;
}

export function Negotiation({ trade, me }: { trade: Trade; me: Me }) {
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState(false);
  const { busy, run } = useAction();
  const client = useQueryClient();
  const nameOf = useNameOf(trade);
  const principal = trade.myRoles.some((r) => r === 'BUYER' || r === 'SUPPLIER');
  const offer = trade.offers[0];
  const refresh = () => client.invalidateQueries({ queryKey: ['trade', trade.id] });
  const open = trade.status === 'REQUESTED' || trade.status === 'NEGOTIATING';
  const mine = offer && same(offer.proposedBy.address, me.address);

  if (editing)
    return (
      <Card title={offer ? 'Counter-offer' : 'Propose terms'}>
        <OfferForm
          trade={trade}
          onDone={() => {
            setEditing(false);
            void refresh();
          }}
        />
      </Card>
    );
  return (
    <Card
      title={offer ? `Offer, version ${offer.version}` : 'Trade request'}
      action={
        offer && open && <Badge tone={mine ? 'neutral' : 'warn'}>{mine ? 'Waiting for the other party' : 'Your answer is needed'}</Badge>
      }
    >
      {offer ? (
        <>
          <p className="mb-4 text-sm text-muted">
            Proposed by {nameOf(offer.proposedBy.address)} on {dateTime(offer.createdAt)}
          </p>
          <TermsView trade={trade} offer={offer} />
        </>
      ) : (
        <p className="text-muted">
          {trade.message ? <span className="whitespace-pre-line text-ink">{trade.message}</span> : 'The buyer added no message.'}
        </p>
      )}
      {open && principal && (
        <div className="mt-6 flex flex-wrap gap-3">
          {offer && !mine && (
            <Button
              busy={busy}
              onClick={() =>
                run(async () => {
                  await api.post(`/trades/${trade.id}/accept`, { version: offer.version });
                  await refresh();
                }, 'Offer accepted')
              }
            >
              Accept offer
            </Button>
          )}
          <Button variant={offer ? 'secondary' : 'primary'} onClick={() => setEditing(true)}>
            {offer ? (mine ? 'Change my offer' : 'Counter-offer') : 'Propose terms'}
          </Button>
          <Button variant="ghost" onClick={() => setClosing(true)}>
            {trade.myRoles.includes('SUPPLIER') ? 'Decline' : 'Cancel request'}
          </Button>
        </div>
      )}
      <Dialog
        open={closing}
        onOpenChange={setClosing}
        title="End this negotiation?"
        description="The other party is told, and this trade cannot be reopened."
      >
        <Button
          variant="danger"
          busy={busy}
          onClick={() =>
            run(async () => {
              await api.post(`/trades/${trade.id}/close`);
              setClosing(false);
              await refresh();
            }, 'Negotiation ended')
          }
        >
          End negotiation
        </Button>
      </Dialog>
    </Card>
  );
}

export function Signing({ trade, me }: { trade: Trade; me: Me }) {
  const { data: config } = useAppConfig();
  const { signTypedDataAsync } = useSignTypedData();
  const send = useSend();
  const { busy, run } = useAction();
  const client = useQueryClient();
  const [editing, setEditing] = useState(false);
  const parties = trade.parties.filter((p) => p.role === 'BUYER' || p.role === 'SUPPLIER').sort((a) => (a.role === 'BUYER' ? -1 : 1));
  const mine = parties.find((p) => same(p.address, me.address));
  const expired = !!trade.signedTerms && Number(trade.signedTerms.signatureDeadline) * 1000 < Date.now();

  const load = async () => {
    const data = await api.get<SigningData>(`/trades/${trade.id}/signing`);
    const terms = reviveTerms(data.terms);
    // The wallet must sign what this page shows, on the contract this app is configured for.
    if (computeId(terms) !== data.agreementId || !same(data.verifyingContract, config?.tradeAgreement) || data.chainId !== config?.chainId)
      throw new Error('The terms do not match their id. Do not sign. Reload the page.');
    return { data, terms };
  };
  const sign = () =>
    run(async () => {
      const { data, terms } = await load();
      const signature = await signTypedDataAsync(termsTypedData(data.chainId, data.verifyingContract, terms) as never);
      await api.post(`/trades/${trade.id}/signatures`, { signature });
      await client.invalidateQueries({ queryKey: ['trade', trade.id] });
    }, 'Terms signed');
  const register = () =>
    run(async () => {
      const { data, terms } = await load();
      await send({
        label: 'Register agreement',
        address: config!.tradeAgreement,
        abi: tradeAgreementAbi,
        functionName: 'createAgreement',
        args: [terms, data.buyerSignature, data.supplierSignature],
        tradeId: trade.id,
      });
    });

  if (editing)
    return (
      <Card title="New offer">
        <OfferForm
          trade={trade}
          onDone={() => {
            setEditing(false);
            void client.invalidateQueries({ queryKey: ['trade', trade.id] });
          }}
        />
      </Card>
    );
  return (
    <Card title={trade.status === 'SIGNED' ? 'Register the agreement' : 'Sign the agreement'}>
      <ul className="mb-5 space-y-2">
        {parties.map((p) => (
          <li key={p.role} className="flex items-center gap-2">
            <span className={`grid size-5 place-items-center rounded-full ${p.signedAt ? 'bg-good text-ground' : 'border border-line'}`}>
              {p.signedAt && <Check className="size-3.5" strokeWidth={3} aria-hidden />}
            </span>
            {p.role === 'BUYER' ? trade.buyer.name : trade.supplier.name}
            <span className="text-sm text-muted">{p.signedAt ? `signed ${dateTime(p.signedAt)}` : 'not signed yet'}</span>
          </li>
        ))}
      </ul>
      {expired ? (
        <>
          <p className="mb-4 text-warn">The signing deadline has passed, so these terms can no longer be used.</p>
          {mine && <Button onClick={() => setEditing(true)}>Send a new offer</Button>}
        </>
      ) : trade.status === 'SIGNED' ? (
        <>
          <p className="mb-4 text-muted">
            Both signatures are ready. One transaction records the agreement on-chain. Either party can send it.
          </p>
          {mine && (
            <Button busy={busy} onClick={register}>
              Register on-chain
            </Button>
          )}
        </>
      ) : mine && !mine.signedAt ? (
        <>
          <p className="mb-4 text-muted">
            Read the terms below first. Your signature binds you to them once both parties have signed. It costs no gas.
          </p>
          <Button busy={busy} onClick={sign}>
            Sign terms
          </Button>
        </>
      ) : (
        <p className="text-muted">Waiting for the other signature.</p>
      )}
      {mine?.signedAt && !expired && (
        <div className="mt-6 border-t border-line pt-4">
          <Button
            variant="ghost"
            small
            className="-ml-3"
            busy={busy}
            onClick={() =>
              run(() =>
                send({
                  label: 'Withdraw signature',
                  address: config!.tradeAgreement,
                  abi: tradeAgreementAbi,
                  functionName: 'revokeTerms',
                  args: [trade.agreementId],
                  tradeId: trade.id,
                }),
              )
            }
          >
            Withdraw my signature
          </Button>
          <p className="text-sm text-muted">Reopens the negotiation. This needs a transaction.</p>
        </div>
      )}
    </Card>
  );
}
