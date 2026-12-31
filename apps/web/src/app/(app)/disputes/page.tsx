'use client';
import { useState } from 'react';
import { DisputeTable } from '@/components/dispute-table';
import { Card, PageHeader, Tabs } from '@/components/ui';
import { useMe } from '@/lib/hooks';

type Scope = 'party' | 'assigned' | 'all';

export default function Disputes() {
  const { data: me } = useMe();
  const arbitrator = me?.roles.includes('ARBITRATOR_ROLE');
  const manager = me?.roles.includes('DISPUTE_MANAGER_ROLE');
  const [chosen, setChosen] = useState<Scope>();
  const scope = chosen ?? (arbitrator ? 'assigned' : manager ? 'all' : 'party');
  const items: { value: Scope; label: string }[] = [
    { value: 'party', label: 'Your trades' },
    ...(arbitrator ? [{ value: 'assigned' as const, label: 'Assigned to you' }] : []),
    ...(manager ? [{ value: 'all' as const, label: 'All disputes' }] : []),
  ];
  return (
    <>
      <PageHeader title="Disputes" description="You open a dispute from the page of an active trade." />
      {items.length > 1 && <Tabs value={scope} onChange={setChosen} items={items} />}
      <Card>
        <DisputeTable key={scope} scope={scope} empty="No disputes" />
      </Card>
    </>
  );
}
