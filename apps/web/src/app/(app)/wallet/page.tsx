'use client';
import { mockUSDCAbi, tradeEscrowAbi } from '@trustchain/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useAccount, useReadContract } from 'wagmi';
import { Hash } from '@/components/common';
import { Button, Card, EmptyState, PageHeader, Pagination, QueryState, Stat, StatusBadge, Table } from '@/components/ui';
import { api, query, type Page } from '@/lib/api';
import { dateTime, label, money } from '@/lib/format';
import { useAction, useAppConfig, useMe, useSend } from '@/lib/hooks';
import type { SupportedChainId } from '@/lib/wagmi';

interface Payment {
  id: string;
  kind: string;
  amount: string;
  txHash: string;
  occurredAt: string;
  escrow: { trade: { id: string; reference: string } | null } | null;
}
interface Sent {
  hash: string;
  action: string;
  status: string;
  createdAt: string;
  tradeId: string | null;
}

const STATUS_HELP: Record<string, string> = {
  FAILED: 'Reverted. Nothing changed, so you can try again.',
  DROPPED: 'Never confirmed. You can send it again.',
};

export default function WalletPage() {
  const { data: config } = useAppConfig();
  const { data: me } = useMe();
  const { address } = useAccount();
  const send = useSend();
  const { busy, run } = useAction();
  const [paymentPage, setPaymentPage] = useState(1);
  const [sentPage, setSentPage] = useState(1);
  const balance = useQuery({
    queryKey: ['balance'],
    queryFn: () => api.get<{ claimable: string }>('/escrow/balance'),
    refetchInterval: 10_000,
  });
  const payments = useQuery({
    queryKey: ['payments', paymentPage],
    queryFn: () => api.get<Page<Payment>>(`/escrow/transactions${query({ page: paymentPage, pageSize: 10 })}`),
  });
  const sent = useQuery({
    queryKey: ['transactions', sentPage],
    queryFn: () => api.get<Page<Sent>>(`/transactions${query({ page: sentPage, pageSize: 10 })}`),
    refetchInterval: 10_000,
  });
  const token = { address: config?.token.address, abi: mockUSDCAbi, chainId: config?.chainId as SupportedChainId | undefined };
  const held = useReadContract({
    ...token,
    functionName: 'balanceOf',
    args: [address ?? me?.address ?? '0x'],
    query: { enabled: !!config && !!me, refetchInterval: 10_000 },
  });
  const claimable = BigInt(balance.data?.claimable ?? '0');
  if (!config || !me) return null;
  const canMint = config.token.symbol === 'tUSD';
  return (
    <>
      <PageHeader title="Wallet" description="Released payments and refunds wait in the escrow contract until you withdraw them." />
      <div className="mb-6 grid gap-3 sm:grid-cols-2">
        <Stat
          label="Ready to withdraw"
          accent
          value={money(claimable, config.token)}
          hint={
            <Button
              small
              className="mt-2"
              busy={busy}
              disabled={claimable === 0n}
              onClick={() =>
                run(() =>
                  send({
                    label: 'Withdraw',
                    address: config.tradeEscrow,
                    abi: tradeEscrowAbi,
                    functionName: 'withdraw',
                    args: [config.token.address, me.address],
                  }),
                )
              }
            >
              Withdraw
            </Button>
          }
        />
        <Stat
          label="In your wallet"
          value={held.data === undefined ? 'Not available' : money(held.data, config.token)}
          hint={
            canMint && (
              <Button
                small
                variant="secondary"
                className="mt-2"
                busy={busy}
                onClick={() =>
                  run(async () => {
                    await send({
                      label: 'Get test funds',
                      address: config.token.address,
                      abi: mockUSDCAbi,
                      functionName: 'faucet',
                      args: [100_000n * 10n ** BigInt(config.token.decimals)],
                    });
                    await held.refetch();
                  })
                }
              >
                Get 100,000 test {config.token.symbol}
              </Button>
            )
          }
        />
      </div>
      <div className="space-y-6">
        <Card title="Escrow payments">
          <QueryState query={payments}>
            {(data) =>
              data.total === 0 ? (
                <EmptyState title="No payments yet" />
              ) : (
                <>
                  <Table head={['Type', 'Amount', 'Trade', 'Date', 'Transaction']}>
                    {data.items.map((p) => (
                      <tr key={p.id}>
                        <td>{label(p.kind)}</td>
                        <td className="tabular-nums">{money(p.amount, config.token)}</td>
                        <td>
                          {p.escrow?.trade ? (
                            <Link className="text-[#93bbfd] hover:underline" href={`/trades/${p.escrow.trade.id}`}>
                              {p.escrow.trade.reference}
                            </Link>
                          ) : (
                            'All trades'
                          )}
                        </td>
                        <td>{dateTime(p.occurredAt)}</td>
                        <td>
                          <Hash value={p.txHash} tx />
                        </td>
                      </tr>
                    ))}
                  </Table>
                  <Pagination {...data} onChange={setPaymentPage} />
                </>
              )
            }
          </QueryState>
        </Card>
        <Card title="Transactions you sent">
          <QueryState query={sent}>
            {(data) =>
              data.total === 0 ? (
                <EmptyState title="No transactions yet" />
              ) : (
                <>
                  <Table head={['Action', 'Status', 'Date', 'Transaction']}>
                    {data.items.map((t) => (
                      <tr key={t.hash}>
                        <td>
                          {t.tradeId ? (
                            <Link className="text-[#93bbfd] hover:underline" href={`/trades/${t.tradeId}`}>
                              {t.action}
                            </Link>
                          ) : (
                            t.action
                          )}
                        </td>
                        <td>
                          <StatusBadge status={t.status} />
                          {STATUS_HELP[t.status] && <span className="mt-1 block text-sm text-muted">{STATUS_HELP[t.status]}</span>}
                        </td>
                        <td>{dateTime(t.createdAt)}</td>
                        <td>
                          <Hash value={t.hash} tx />
                        </td>
                      </tr>
                    ))}
                  </Table>
                  <Pagination {...data} onChange={setSentPage} />
                </>
              )
            }
          </QueryState>
        </Card>
      </div>
    </>
  );
}
