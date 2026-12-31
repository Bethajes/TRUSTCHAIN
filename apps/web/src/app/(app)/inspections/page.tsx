'use client';
import { useQuery } from '@tanstack/react-query';
import { Hash } from '@/components/common';
import { TaskList } from '@/components/tasks';
import { Card, EmptyState, LinkButton, PageHeader, QueryState, StatusBadge, Table } from '@/components/ui';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';

interface Attestation {
  id: string;
  subject: 'MILESTONE' | 'BATCH';
  subjectId: string;
  milestoneIndex: number | null;
  passed: boolean;
  txHash: string;
  attestedAt: string;
}

export default function Inspections() {
  const done = useQuery({ queryKey: ['attestations'], queryFn: () => api.get<Attestation[]>('/verification/attestations') });
  return (
    <>
      <PageHeader
        title="Inspections"
        description="Confirm only what you have checked yourself. Your attestations are public and permanent."
        action={
          <LinkButton href="/batches" variant="secondary">
            Inspect a batch
          </LinkButton>
        }
      />
      <div className="space-y-6">
        <Card title="Assigned to you">
          <TaskList />
        </Card>
        <Card title="Your attestations">
          <QueryState query={done}>
            {(items) =>
              items.length === 0 ? (
                <EmptyState title="No attestations yet" />
              ) : (
                <Table head={['Subject', 'Result', 'Date', 'Transaction']}>
                  {items.map((a) => (
                    <tr key={a.id}>
                      <td>
                        {a.subject === 'BATCH' ? 'Batch' : `Milestone ${a.milestoneIndex! + 1} of agreement`} <Hash value={a.subjectId} />
                      </td>
                      <td>
                        <StatusBadge status={a.passed ? 'PASSED' : 'FAILED'} />
                      </td>
                      <td>{dateTime(a.attestedAt)}</td>
                      <td>
                        <Hash value={a.txHash} tx />
                      </td>
                    </tr>
                  ))}
                </Table>
              )
            }
          </QueryState>
        </Card>
      </div>
    </>
  );
}
