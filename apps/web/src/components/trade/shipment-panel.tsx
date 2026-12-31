'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, uploadFile, type StoredFile, type Trade } from '@/lib/api';
import { dateTime, label } from '@/lib/format';
import { useAction } from '@/lib/hooks';
import { Button, Card, DefinitionList, Dialog, Field, Input, Select, StatusBadge, Textarea } from '../ui';
import { useNameOf } from './terms-view';

const localNow = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export function ShipmentPanel({ trade }: { trade: Trade }) {
  const client = useQueryClient();
  const { busy, run } = useAction();
  const nameOf = useNameOf(trade);
  const [dialog, setDialog] = useState<'setup' | 'event' | null>(null);
  const s = trade.shipment;
  const [setup, setSetup] = useState({
    carrier: s?.carrier ?? '',
    trackingRef: s?.trackingRef ?? '',
    origin: s?.origin ?? trade.product.origin,
    destination: s?.destination ?? '',
  });
  const [event, setEvent] = useState({ status: 'IN_TRANSIT', location: '', note: '', at: '' });
  const [file, setFile] = useState<File>();
  const active = trade.status === 'ACTIVE';
  const supplier = trade.myRoles.includes('SUPPLIER');
  const reporter = supplier || trade.myRoles.includes('ATTESTOR');
  const done = () => {
    setDialog(null);
    return client.invalidateQueries({ queryKey: ['trade', trade.id] });
  };

  return (
    <Card title="Shipment" action={s && <StatusBadge status={s.status} />}>
      {s ? (
        <DefinitionList
          items={[
            ['Carrier', s.carrier],
            ['Tracking reference', s.trackingRef],
            ['From', s.origin],
            ['To', s.destination],
          ]}
        />
      ) : (
        <p className="text-muted">
          {supplier && active ? 'Add the carrier once the goods are booked.' : 'The supplier has not added shipment details yet.'}
        </p>
      )}
      {s && s.events.length > 0 && (
        <ol className="mt-5 space-y-3 border-l border-line pl-4">
          {s.events.map((e) => (
            <li key={e.id}>
              <p className="font-medium">
                {label(e.status)}, {e.location}
              </p>
              <p className="text-sm text-muted">
                {dateTime(e.occurredAt)}, reported by {nameOf(e.reportedBy)}
                {e.note && `. ${e.note}`}{' '}
                {e.file && (
                  <a className="text-[#93bbfd] underline" href={`/api/v1/files/${e.file.id}`}>
                    {e.file.name}
                  </a>
                )}
              </p>
            </li>
          ))}
        </ol>
      )}
      {active && (
        <div className="mt-5 flex flex-wrap gap-2">
          {supplier && (
            <Button small variant="secondary" onClick={() => setDialog('setup')}>
              {s ? 'Edit details' : 'Add shipment'}
            </Button>
          )}
          {s && reporter && (
            <Button
              small
              onClick={() => {
                setEvent((v) => ({ ...v, at: localNow() }));
                setDialog('event');
              }}
            >
              Report update
            </Button>
          )}
        </div>
      )}
      <p className="mt-4 text-[13px] text-muted">Shipment updates inform the parties. Only confirmed milestones release money.</p>
      <Dialog open={dialog === 'setup'} onOpenChange={() => setDialog(null)} title="Shipment details">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await api.put(`/trades/${trade.id}/shipment`, setup);
              await done();
            }, 'Shipment saved');
          }}
        >
          {(
            [
              ['carrier', 'Carrier'],
              ['trackingRef', 'Tracking reference'],
              ['origin', 'From'],
              ['destination', 'To'],
            ] as const
          ).map(([k, l]) => (
            <Field key={k} label={l}>
              {(id) => <Input id={id} required value={setup[k]} onChange={(e) => setSetup({ ...setup, [k]: e.target.value })} />}
            </Field>
          ))}
          <Button type="submit" busy={busy}>
            Save shipment
          </Button>
        </form>
      </Dialog>
      <Dialog open={dialog === 'event'} onOpenChange={() => setDialog(null)} title="Report update">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const stored: StoredFile | undefined = file && (await uploadFile(file, 'PRIVATE', trade.id));
              await api.post(`/trades/${trade.id}/shipment/events`, {
                status: event.status,
                location: event.location,
                note: event.note,
                occurredAt: new Date(event.at).toISOString(),
                fileId: stored?.id,
              });
              setFile(undefined);
              await done();
            }, 'Update reported');
          }}
        >
          <Field label="Status">
            {(id) => (
              <Select id={id} value={event.status} onChange={(e) => setEvent({ ...event, status: e.target.value })}>
                {['PLANNED', 'IN_TRANSIT', 'AT_CUSTOMS', 'DELIVERED'].map((v) => (
                  <option key={v} value={v}>
                    {label(v)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Location">
            {(id) => <Input id={id} required value={event.location} onChange={(e) => setEvent({ ...event, location: e.target.value })} />}
          </Field>
          <Field label="Date and time">
            {(id) => (
              <Input id={id} type="datetime-local" required value={event.at} onChange={(e) => setEvent({ ...event, at: e.target.value })} />
            )}
          </Field>
          <Field label="Note">
            {(id) => <Textarea id={id} rows={2} value={event.note} onChange={(e) => setEvent({ ...event, note: e.target.value })} />}
          </Field>
          <Field label="Document">
            {(id) => <Input id={id} type="file" className="py-2" onChange={(e) => setFile(e.target.files?.[0])} />}
          </Field>
          <Button type="submit" busy={busy}>
            Report update
          </Button>
        </form>
      </Dialog>
    </Card>
  );
}
