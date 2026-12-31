'use client';
import { roleManagerAbi } from '@trustchain/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { isAddress, keccak256, toHex, zeroHash } from 'viem';
import { DisputeTable } from '@/components/dispute-table';
import { Hash, VerifiedBadge } from '@/components/common';
import {
  Badge,
  Bars,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Pagination,
  QueryState,
  Select,
  Stat,
  Table,
  Tabs,
  Textarea,
} from '@/components/ui';
import { api, query, type Business, type Page } from '@/lib/api';
import { countryName, dateTime, label, money, type Token } from '@/lib/format';
import { useAction, useAppConfig, useMe, useSend } from '@/lib/hooks';

type Tab = 'overview' | 'verifications' | 'users' | 'roles' | 'disputes' | 'system' | 'audit';
const TABS: { value: Tab; label: string }[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'verifications', label: 'Verifications' },
  { value: 'users', label: 'Users' },
  { value: 'roles', label: 'Roles' },
  { value: 'disputes', label: 'Disputes' },
  { value: 'system', label: 'Contracts and indexer' },
  { value: 'audit', label: 'Audit log' },
];
const ROLES = ['VERIFIER_ROLE', 'ARBITRATOR_ROLE', 'DISPUTE_MANAGER_ROLE', 'TREASURER_ROLE', 'PAUSER_ROLE'];

interface Platform {
  users: number;
  products: number;
  batches: number;
  trades: Record<string, number>;
  businesses: Record<string, number>;
  disputes: Record<string, number>;
  escrow: { count: number; locked: string; paid: string; refunded: string; fees: string };
  categories: { category: string; volume: string }[];
}
function Overview({ token }: { token: Token }) {
  const q = useQuery({ queryKey: ['analytics', 'platform'], queryFn: () => api.get<Platform>('/analytics/platform') });
  return (
    <QueryState query={q}>
      {(d) => (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Locked in escrow" accent value={money(d.escrow.locked, token)} />
            <Stat label="Paid to suppliers" value={money(d.escrow.paid, token)} />
            <Stat label="Returned to buyers" value={money(d.escrow.refunded, token)} />
            <Stat label="Fees" value={money(d.escrow.fees, token)} />
            <Stat label="Users" value={d.users} />
            <Stat label="Verified businesses" value={d.businesses.VERIFIED ?? 0} hint={`${d.businesses.PENDING ?? 0} waiting for review`} />
            <Stat label="Active listings" value={d.products} />
            <Stat label="Registered batches" value={d.batches} />
          </div>
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <Card title="Trades by status">
              <Bars data={Object.entries(d.trades).map(([s, n]) => ({ label: label(s), value: n, text: String(n) }))} />
            </Card>
            <Card title="Funded volume by category">
              {d.categories.length ? (
                <Bars
                  data={d.categories.map((c) => ({ label: label(c.category), value: Number(c.volume), text: money(c.volume, token) }))}
                />
              ) : (
                <p className="text-muted">No funded trades yet.</p>
              )}
            </Card>
          </div>
        </div>
      )}
    </QueryState>
  );
}

interface Review {
  id: string;
  note: string;
  createdAt: string;
  file: { id: string; name: string };
  business: Business & { owner: { address: string } };
}
function Verifications() {
  const [page, setPage] = useState(1);
  const [target, setTarget] = useState<{ item: Review; approve: boolean }>();
  const [note, setNote] = useState('');
  const client = useQueryClient();
  const { busy, run } = useAction();
  const q = useQuery({
    queryKey: ['admin', 'verifications', page],
    queryFn: () => api.get<Page<Review>>(`/admin/verifications${query({ page })}`),
  });
  return (
    <QueryState query={q}>
      {(d) =>
        d.total === 0 ? (
          <EmptyState title="No requests to review" />
        ) : (
          <div className="space-y-4">
            {d.items.map((v) => (
              <Card
                key={v.id}
                title={v.business.name}
                action={
                  <span className="flex gap-2">
                    <Button small onClick={() => setTarget({ item: v, approve: true })}>
                      Approve
                    </Button>
                    <Button small variant="danger" onClick={() => setTarget({ item: v, approve: false })}>
                      Reject
                    </Button>
                  </span>
                }
              >
                <p className="text-muted">
                  {countryName(v.business.country)}, registration number {v.business.registrationNumber ?? 'not given'}, sent{' '}
                  {dateTime(v.createdAt)}
                </p>
                {v.note && <p className="mt-2">{v.note}</p>}
                <a className="mt-2 inline-block text-[#93bbfd] underline underline-offset-4" href={`/api/v1/files/${v.file.id}`}>
                  {v.file.name}
                </a>
              </Card>
            ))}
            <Pagination {...d} onChange={setPage} />
            <Dialog
              open={!!target}
              onOpenChange={() => setTarget(undefined)}
              title={target?.approve ? 'Approve business' : 'Reject request'}
              description={target?.approve ? 'The profile gets a verified badge.' : 'The business can send a new document.'}
            >
              <Field label="Note to the business">
                {(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} />}
              </Field>
              <Button
                className="mt-4"
                busy={busy}
                variant={target?.approve ? 'primary' : 'danger'}
                onClick={() =>
                  run(async () => {
                    await api.post(`/admin/verifications/${target!.item.id}/review`, { approve: target!.approve, note });
                    setTarget(undefined);
                    setNote('');
                    await client.invalidateQueries({ queryKey: ['admin'] });
                  }, 'Review saved')
                }
              >
                {target?.approve ? 'Approve' : 'Reject'}
              </Button>
            </Dialog>
          </div>
        )
      }
    </QueryState>
  );
}

interface AdminUser {
  id: string;
  address: string;
  createdAt: string;
  business: Business | null;
  roles: string[];
}
function Users() {
  const [filter, setFilter] = useState({ search: '', page: 1 });
  const q = useQuery({ queryKey: ['admin', 'users', filter], queryFn: () => api.get<Page<AdminUser>>(`/admin/users${query(filter)}`) });
  return (
    <Card>
      <div className="mb-4 max-w-sm">
        <Field label="Search">
          {(id) => (
            <Input
              id={id}
              type="search"
              placeholder="Name or address"
              value={filter.search}
              onChange={(e) => setFilter({ search: e.target.value, page: 1 })}
            />
          )}
        </Field>
      </div>
      <QueryState query={q}>
        {(d) =>
          d.total === 0 ? (
            <EmptyState title="No users match" />
          ) : (
            <>
              <Table head={['Wallet', 'Business', 'Status', 'Roles', 'Joined']}>
                {d.items.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <Hash value={u.address} />
                    </td>
                    <td>{u.business?.name ?? 'None'}</td>
                    <td>{u.business && <VerifiedBadge status={u.business.status} />}</td>
                    <td>{u.roles.map((r) => label(r.replace('_ROLE', ''))).join(', ')}</td>
                    <td>{dateTime(u.createdAt)}</td>
                  </tr>
                ))}
              </Table>
              <Pagination {...d} onChange={(page) => setFilter({ ...filter, page })} />
            </>
          )
        }
      </QueryState>
    </Card>
  );
}

function Roles() {
  const { data: config } = useAppConfig();
  const { data: me } = useMe();
  const send = useSend();
  const { busy, run } = useAction();
  const [role, setRole] = useState(ROLES[0]!);
  const [address, setAddress] = useState('');
  const q = useQuery({
    queryKey: ['admin', 'roles'],
    queryFn: () => api.get<{ role: string; address: string; grantedAt: string }[]>('/admin/roles'),
    refetchInterval: 10_000,
  });
  const change = (fn: 'grantRole' | 'revokeRole', name: string, account: string) =>
    run(() =>
      send({
        label: fn === 'grantRole' ? 'Grant role' : 'Revoke role',
        address: config!.roleManager,
        abi: roleManagerAbi,
        functionName: fn,
        args: [name === 'DEFAULT_ADMIN_ROLE' ? zeroHash : keccak256(toHex(name)), account],
      }),
    );
  return (
    <div className="space-y-6">
      <Card title="Grant a role">
        <form
          className="grid gap-4 sm:grid-cols-[200px_minmax(0,1fr)_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            void change('grantRole', role, address);
          }}
        >
          <Field label="Role">
            {(id) => (
              <Select id={id} value={role} onChange={(e) => setRole(e.target.value)}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {label(r.replace('_ROLE', ''))}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Wallet address">
            {(id) => <Input id={id} value={address} onChange={(e) => setAddress(e.target.value.trim())} />}
          </Field>
          <Button type="submit" busy={busy} disabled={!isAddress(address)}>
            Grant
          </Button>
        </form>
        <p className="mt-3 text-sm text-muted">Roles live in the contract. No role can move money out of an escrow.</p>
      </Card>
      <Card title="Current roles">
        <QueryState query={q}>
          {(rows) => (
            <Table head={['Role', 'Wallet', 'Since', 'Action']}>
              {rows.map((r) => (
                <tr key={r.role + r.address}>
                  <td>{label(r.role.replace('_ROLE', ''))}</td>
                  <td>
                    <Hash value={r.address} />
                  </td>
                  <td>{dateTime(r.grantedAt)}</td>
                  <td>
                    {r.role !== 'DEFAULT_ADMIN_ROLE' && me && (
                      <Button small variant="ghost" disabled={busy} onClick={() => change('revokeRole', r.role, r.address)}>
                        Revoke
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </QueryState>
      </Card>
    </div>
  );
}

interface System {
  deployment: Record<string, string | number>;
  escrow: { held: string; owed: string; solvent: boolean };
  pausedUntil: string | null;
  indexer: { head: string; indexed: string; lastError: string | null; lastSuccessAt: string | null; pendingEvents: number };
  recentEvents: { id: string; contract: string; name: string; blockNumber: string; txHash: string; projectedAt: string | null }[];
}
function SystemTab({ token }: { token: Token }) {
  const q = useQuery({ queryKey: ['admin', 'system'], queryFn: () => api.get<System>('/admin/system'), refetchInterval: 5000 });
  const { data: config } = useAppConfig();
  const send = useSend();
  const { busy, run } = useAction();
  const [pausing, setPausing] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <QueryState query={q}>
      {(s) => {
        const paused = !!s.pausedUntil && Date.parse(s.pausedUntil) > Date.now();
        return (
          <div className="space-y-6">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat
                label="Escrow holds"
                value={money(s.escrow.held, token)}
                hint={s.escrow.solvent ? <Badge tone="good">Covers everything owed</Badge> : <Badge tone="bad">Less than owed</Badge>}
              />
              <Stat label="Escrow owes" value={money(s.escrow.owed, token)} />
              <Stat label="Indexed block" value={s.indexer.indexed} hint={`Chain head ${s.indexer.head}`} />
              <Stat
                label="Events waiting"
                value={s.indexer.pendingEvents}
                hint={s.indexer.lastError ? <span className="text-bad">{s.indexer.lastError}</span> : 'No errors'}
              />
            </div>
            <Card title="Emergency pause" action={paused ? <Badge tone="bad">Paused</Badge> : <Badge tone="good">Running</Badge>}>
              <p className="mb-4 text-muted">
                {paused
                  ? `Payments are paused until ${dateTime(s.pausedUntil!)} at the latest.`
                  : 'A pause stops new agreements, deposits and settlements for up to 7 days. Withdrawals always work.'}
              </p>
              {paused ? (
                <Button
                  busy={busy}
                  onClick={() =>
                    run(() =>
                      send({ label: 'Resume protocol', address: config!.roleManager, abi: roleManagerAbi, functionName: 'unpause' }),
                    )
                  }
                >
                  Resume
                </Button>
              ) : (
                <Button variant="danger" onClick={() => setPausing(true)}>
                  Pause protocol
                </Button>
              )}
            </Card>
            <Card title="Recent contract events">
              <Table head={['Event', 'Contract', 'Block', 'State', 'Transaction']}>
                {s.recentEvents.map((e) => (
                  <tr key={e.id}>
                    <td>{e.name}</td>
                    <td>{e.contract}</td>
                    <td>{e.blockNumber}</td>
                    <td>{e.projectedAt ? <Badge tone="good">Confirmed</Badge> : <Badge tone="warn">Pending</Badge>}</td>
                    <td>
                      <Hash value={e.txHash} tx />
                    </td>
                  </tr>
                ))}
              </Table>
            </Card>
            <Card title="Contract addresses">
              <dl className="grid gap-3 sm:grid-cols-2">
                {Object.entries(s.deployment)
                  .filter(([, v]) => typeof v === 'string')
                  .map(([k, v]) => (
                    <div key={k}>
                      <dt className="text-sm text-muted">{label(k.replace(/([A-Z])/g, ' $1'))}</dt>
                      <dd>
                        <Hash value={String(v)} />
                      </dd>
                    </div>
                  ))}
              </dl>
            </Card>
            <Dialog
              open={pausing}
              onOpenChange={setPausing}
              title="Pause the protocol?"
              description="Active trades cannot be settled while paused. After a pause ends, there is a waiting time before the next one."
            >
              <Field label="Reason (public)">{(id) => <Input id={id} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
              <Button
                className="mt-4"
                variant="danger"
                busy={busy}
                disabled={!reason.trim()}
                onClick={() =>
                  run(async () => {
                    await send({
                      label: 'Pause protocol',
                      address: config!.roleManager,
                      abi: roleManagerAbi,
                      functionName: 'pause',
                      args: [reason],
                    });
                    setPausing(false);
                  })
                }
              >
                Pause now
              </Button>
            </Dialog>
          </div>
        );
      }}
    </QueryState>
  );
}

interface Audit {
  id: string;
  actor: string | null;
  action: string;
  entityId: string | null;
  detail: { outcome: string } | null;
  createdAt: string;
}
function AuditLog() {
  const [page, setPage] = useState(1);
  const q = useQuery({ queryKey: ['admin', 'audit', page], queryFn: () => api.get<Page<Audit>>(`/admin/audit-logs${query({ page })}`) });
  return (
    <Card>
      <QueryState query={q}>
        {(d) => (
          <>
            <Table head={['Time', 'Wallet', 'Action', 'Result']}>
              {d.items.map((a) => (
                <tr key={a.id}>
                  <td className="whitespace-nowrap">{dateTime(a.createdAt)}</td>
                  <td>{a.actor ? <Hash value={a.actor} /> : 'Visitor'}</td>
                  <td>{a.action}</td>
                  <td>{a.detail?.outcome}</td>
                </tr>
              ))}
            </Table>
            <Pagination {...d} onChange={setPage} />
          </>
        )}
      </QueryState>
    </Card>
  );
}

export default function Admin() {
  const { data: me } = useMe();
  const { data: config } = useAppConfig();
  const [tab, setTab] = useState<Tab>('overview');
  if (!me || !config) return null;
  if (!me.roles.includes('DEFAULT_ADMIN_ROLE')) return <EmptyState title="This page is for administrators" />;
  return (
    <>
      <PageHeader title="Administration" />
      <Tabs value={tab} onChange={setTab} items={TABS} />
      {tab === 'overview' && <Overview token={config.token} />}
      {tab === 'verifications' && <Verifications />}
      {tab === 'users' && <Users />}
      {tab === 'roles' && <Roles />}
      {tab === 'disputes' && (
        <Card>
          <DisputeTable scope="all" empty="No disputes" />
        </Card>
      )}
      {tab === 'system' && <SystemTab token={config.token} />}
      {tab === 'audit' && <AuditLog />}
    </>
  );
}
