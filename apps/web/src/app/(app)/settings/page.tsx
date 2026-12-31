'use client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { VerifiedBadge } from '@/components/common';
import { Button, Card, DefinitionList, EmptyState, Field, Input, LinkButton, PageHeader, StatusBadge, Textarea } from '@/components/ui';
import { api, uploadFile, type Me } from '@/lib/api';
import { countryName, date } from '@/lib/format';
import { useAction, useMe } from '@/lib/hooks';

interface Verification {
  id: string;
  status: string;
  reviewNote: string | null;
  createdAt: string;
  file: { id: string; name: string };
}

function Profile({ business: b }: { business: NonNullable<Me['business']> }) {
  const client = useQueryClient();
  const { busy, run } = useAction();
  const [form, setForm] = useState({
    city: b.city ?? '',
    website: b.website ?? '',
    description: b.description,
    contactEmail: b.contactEmail ?? '',
  });
  const bind = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  });
  return (
    <Card title={b.name} action={<VerifiedBadge status={b.status} />}>
      <DefinitionList
        items={[
          ['Country', countryName(b.country)],
          ['Registration number', b.registrationNumber ?? 'Not given'],
        ]}
      />
      <form
        className="mt-6 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await api.patch('/businesses/me', Object.fromEntries(Object.entries(form).filter(([k, v]) => k === 'description' || v !== '')));
            await client.invalidateQueries({ queryKey: ['me'] });
          }, 'Profile saved');
        }}
      >
        <Field label="City">{(id) => <Input id={id} {...bind('city')} />}</Field>
        <Field label="Website">{(id) => <Input id={id} type="url" placeholder="https://" {...bind('website')} />}</Field>
        <Field label="About your business">{(id) => <Textarea id={id} {...bind('description')} />}</Field>
        <Field label="Contact email" hint="Only administrators see this.">
          {(id) => <Input id={id} type="email" {...bind('contactEmail')} />}
        </Field>
        <Button type="submit" busy={busy}>
          Save profile
        </Button>
      </form>
    </Card>
  );
}

function Verification({ status }: { status: string }) {
  const client = useQueryClient();
  const { busy, run } = useAction();
  const [file, setFile] = useState<File>();
  const [note, setNote] = useState('');
  const history = useQuery({ queryKey: ['verifications'], queryFn: () => api.get<Verification[]>('/businesses/me/verifications') });
  return (
    <Card title="Business verification">
      {status === 'UNVERIFIED' || status === 'REJECTED' ? (
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (file)
              void run(async () => {
                const stored = await uploadFile(file, 'PRIVATE');
                await api.post('/businesses/me/verifications', { fileId: stored.id, note });
                await client.invalidateQueries();
              }, 'Sent for review');
          }}
        >
          <p className="text-muted">
            Send your trade licence or registration certificate. It is encrypted, and only administrators can open it.
          </p>
          <Field label="Document">
            {(id) => <Input id={id} type="file" className="py-2" required onChange={(e) => setFile(e.target.files?.[0])} />}
          </Field>
          <Field label="Note for the reviewer">
            {(id) => <Textarea id={id} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}
          </Field>
          <Button type="submit" busy={busy} disabled={!file}>
            Request verification
          </Button>
        </form>
      ) : (
        <p className="text-muted">{status === 'PENDING' ? 'Your document is being reviewed.' : 'Your business is verified.'}</p>
      )}
      <ul className="mt-5 space-y-2">
        {history.data?.map((v) => (
          <li key={v.id} className="flex flex-wrap items-center gap-2 text-[15px]">
            <StatusBadge status={v.status} />
            {v.file.name}, sent {date(v.createdAt)}
            {v.reviewNote && <span className="text-muted">{v.reviewNote}</span>}
          </li>
        ))}
      </ul>
    </Card>
  );
}

export default function Settings() {
  const { data: me } = useMe();
  if (!me) return null;
  return (
    <>
      <PageHeader title="Settings" />
      {me.business ? (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Profile business={me.business} />
          <Verification status={me.business.status} />
        </div>
      ) : (
        <EmptyState title="No business profile yet" action={<LinkButton href="/onboarding">Create business profile</LinkButton>} />
      )}
    </>
  );
}
