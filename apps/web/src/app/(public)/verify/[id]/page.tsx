'use client';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { DocumentCheck, ProvenanceRecord } from '@/components/provenance';
import { Card, PageHeader, QueryState } from '@/components/ui';
import { api, type BatchDetail } from '@/lib/api';

const LIMITS = [
  ['Unchanged document', 'Proven. A matching file is identical to the one recorded on that date.'],
  ['Truthful document', 'Not proven. You rely on the business or inspector that added it.'],
  ['Genuine product', 'Not proven. A QR code can be copied onto other goods. Check seals, weight and quality yourself.'],
];

export default function VerifyPage() {
  const { id } = useParams<{ id: string }>();
  const batch = useQuery({ queryKey: ['batch', id], queryFn: () => api.get<BatchDetail>(`/verification/batches/${id}`) });
  return (
    <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <PageHeader title="Provenance record" />
      <QueryState query={batch}>
        {(b) => (
          <div className="grid gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_380px]">
            <ProvenanceRecord batch={b} />
            <div className="space-y-6">
              <DocumentCheck batch={b} />
              <Card title="What this record proves">
                <dl className="space-y-3">
                  {LIMITS.map(([k, v]) => (
                    <div key={k}>
                      <dt className="font-medium">{k}</dt>
                      <dd className="text-[15px] text-muted">{v}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
            </div>
          </div>
        )}
      </QueryState>
    </main>
  );
}
