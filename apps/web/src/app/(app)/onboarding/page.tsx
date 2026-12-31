'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button, Card, Field, Input, PageHeader, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { countryName } from '@/lib/format';
import { useAction, useMe } from '@/lib/hooks';
import { COUNTRIES } from '@/lib/options';

export default function Onboarding() {
  const { data: me } = useMe();
  const client = useQueryClient();
  const router = useRouter();
  const { busy, run } = useAction();
  const [form, setForm] = useState({
    name: '',
    type: 'BUYER',
    country: 'ET',
    city: '',
    description: '',
    registrationNumber: '',
    contactEmail: '',
  });
  const bind = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  });
  if (me?.business) return <PageHeader title="You already have a business profile" description="Change it in Settings." />;
  return (
    <>
      <PageHeader title="Create your business profile" description="One wallet has one business." />
      <Card className="max-w-2xl">
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api.post('/businesses', Object.fromEntries(Object.entries(form).filter(([, v]) => v.trim() !== '')));
              await client.invalidateQueries({ queryKey: ['me'] });
              router.push('/dashboard');
            }, 'Profile created');
          }}
        >
          <Field label="Business name" hint="It cannot be changed later.">
            {(id) => <Input id={id} required maxLength={120} {...bind('name')} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="What do you do?">
              {(id) => (
                <Select id={id} {...bind('type')}>
                  <option value="BUYER">Buy or import</option>
                  <option value="SUPPLIER">Supply or export</option>
                  <option value="BOTH">Both</option>
                  <option value="LOGISTICS">Logistics</option>
                  <option value="SERVICE">Inspection or arbitration</option>
                </Select>
              )}
            </Field>
            <Field label="Country">
              {(id) => (
                <Select id={id} {...bind('country')}>
                  {COUNTRIES.map((c) => (
                    <option key={c} value={c}>
                      {countryName(c)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Field label="City">{(id) => <Input id={id} maxLength={80} {...bind('city')} />}</Field>
          <Field label="About your business">{(id) => <Textarea id={id} maxLength={2000} {...bind('description')} />}</Field>
          <Field label="Registration number" hint="Only administrators see this.">
            {(id) => <Input id={id} maxLength={80} {...bind('registrationNumber')} />}
          </Field>
          <Field label="Contact email" hint="Only administrators see this.">
            {(id) => <Input id={id} type="email" {...bind('contactEmail')} />}
          </Field>
          <Button type="submit" busy={busy} disabled={!form.name.trim()}>
            Create profile
          </Button>
        </form>
      </Card>
    </>
  );
}
