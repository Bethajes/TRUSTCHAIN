'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { Button, Card, EmptyState, PageHeader, Pagination, QueryState } from '@/components/ui';
import { api, query, type Page } from '@/lib/api';
import { cn, dateTime } from '@/lib/format';
import { useAction } from '@/lib/hooks';

interface Item {
  id: string;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export default function Notifications() {
  const [page, setPage] = useState(1);
  const client = useQueryClient();
  const { busy, run } = useAction();
  const inbox = useQuery({
    queryKey: ['notifications', page],
    queryFn: () => api.get<Page<Item> & { unread: number }>(`/notifications${query({ page })}`),
    refetchInterval: 15_000,
  });
  const read = (ids?: string[]) =>
    api.post('/notifications/read', ids ? { ids } : {}).then(() => client.invalidateQueries({ queryKey: ['notifications'] }));
  return (
    <>
      <PageHeader
        title="Notifications"
        action={
          <Button variant="secondary" busy={busy} disabled={!inbox.data?.unread} onClick={() => run(() => read())}>
            Mark all as read
          </Button>
        }
      />
      <QueryState query={inbox}>
        {(data) =>
          data.total === 0 ? (
            <EmptyState title="No notifications yet" />
          ) : (
            <Card>
              <ul className="divide-y divide-line">
                {data.items.map((n) => (
                  <li key={n.id} className="flex gap-3 py-4 first:pt-0 last:pb-0">
                    <span
                      className={cn('mt-2 size-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-gold')}
                      aria-label={n.readAt ? undefined : 'Unread'}
                    />
                    <div className="min-w-0">
                      {n.link ? (
                        <Link href={n.link} onClick={() => void read([n.id])} className="font-medium underline-offset-4 hover:underline">
                          {n.title}
                        </Link>
                      ) : (
                        <p className="font-medium">{n.title}</p>
                      )}
                      <p className="text-muted">{n.body}</p>
                      <p className="text-sm text-muted">{dateTime(n.createdAt)}</p>
                    </div>
                  </li>
                ))}
              </ul>
              <Pagination {...data} onChange={setPage} />
            </Card>
          )
        }
      </QueryState>
    </>
  );
}
