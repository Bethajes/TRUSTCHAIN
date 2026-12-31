'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Card, Field, Input } from '@/components/ui';

export default function VerifyLookup() {
  const router = useRouter();
  const [value, setValue] = useState('');
  const id = value.match(/0x[0-9a-fA-F]{64}/)?.[0];
  return (
    <main className="px-4 py-12">
      <Card className="mx-auto max-w-xl">
        <h1 className="text-2xl font-semibold">Verify a batch</h1>
        <p className="mt-2 text-muted">Scan the QR code on the goods with your phone camera, or paste the batch id or link here.</p>
        <form
          className="mt-6 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (id) router.push(`/verify/${id}`);
          }}
        >
          <Field label="Batch id or link" error={value && !id ? 'A batch id starts with 0x and has 66 characters.' : undefined}>
            {(fid) => <Input id={fid} value={value} onChange={(e) => setValue(e.target.value)} autoComplete="off" spellCheck={false} />}
          </Field>
          <Button type="submit" disabled={!id}>
            Show record
          </Button>
        </form>
      </Card>
    </main>
  );
}
