'use client';
import { useState, type ReactNode } from 'react';
import { uploadFile, type StoredFile } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { Button, Dialog, Field, Input, Textarea } from '../ui';

/**
 * Collects a written statement or a file, stores it privately with the trade, and passes it on so its hash can go
 * on-chain. The content itself never becomes public.
 */
export function EvidenceDialog({
  open,
  onClose,
  tradeId,
  title,
  description,
  confirm,
  extra,
  danger,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  tradeId: string;
  title: string;
  description: string;
  confirm: string;
  extra?: ReactNode;
  danger?: boolean;
  onSubmit: (file: StoredFile) => Promise<unknown>;
}) {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File>();
  const { busy, run } = useAction();
  const submit = () =>
    run(async () => {
      const source = file ?? new File([text], `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.txt`, { type: 'text/plain' });
      await onSubmit(await uploadFile(source, 'PRIVATE', tradeId));
      setText('');
      setFile(undefined);
      onClose();
    });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !busy && onClose()} title={title} description={description}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {extra}
        <Field label="Statement" hint={file ? 'The attached file is used instead of this text.' : undefined}>
          {(id) => <Textarea id={id} rows={4} value={text} onChange={(e) => setText(e.target.value)} />}
        </Field>
        <Field label="Or attach a document" hint="PDF, image, CSV, JSON or text, up to 10 MB. Only the parties of this trade can open it.">
          {(id) => (
            <Input
              id={id}
              type="file"
              className="py-2"
              accept=".pdf,.png,.jpg,.jpeg,.webp,.json,.csv,.txt"
              onChange={(e) => setFile(e.target.files?.[0])}
            />
          )}
        </Field>
        <Button type="submit" busy={busy} variant={danger ? 'danger' : 'primary'} disabled={!file && !text.trim()}>
          {confirm}
        </Button>
      </form>
    </Dialog>
  );
}
