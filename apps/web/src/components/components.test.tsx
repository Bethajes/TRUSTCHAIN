import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { keccak256, toHex } from 'viem';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { BatchDetail, Trade } from '@/lib/api';

const upload = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', async (original) => ({ ...(await original<typeof import('@/lib/api')>()), uploadFile: upload }));
vi.mock('@/lib/hooks', async () => {
  const { useState } = await import('react');
  return {
    useAppConfig: () => ({ data: undefined }),
    useAction: () => {
      const [busy, setBusy] = useState(false);
      return {
        busy,
        run: async (f: () => Promise<unknown>) => {
          setBusy(true);
          try {
            return await f();
          } catch {
            return undefined;
          } finally {
            setBusy(false);
          }
        },
      };
    },
  };
});

import { DocumentCheck } from './provenance';
import { EvidenceDialog } from './trade/evidence-dialog';
import { buildOffer, initialDraft } from './trade/offer-form';
import { Field, Input, QueryState } from './ui';

afterEach(cleanup);
const token = { symbol: 'tUSD', decimals: 6 };
const now = Date.parse('2030-01-01T12:00:00Z');
const address = (n: number) => `0x${String(n).repeat(40)}`;
const trade = {
  quantity: '1000',
  unit: 'kg',
  offers: [],
  product: { pricePerUnit: '6000000' },
  buyer: { owner: { address: address(1) } },
  supplier: { owner: { address: address(2) } },
} as unknown as Trade;

describe('offer form', () => {
  const draft = () => ({ ...initialDraft(trade, 6, address(3), address(4), now), deliveryPlace: 'Djibouti' });
  it('starts from terms the contract accepts', () => {
    const { terms, errors } = buildOffer(draft(), trade, token, now);
    expect(errors).toEqual([]);
    expect(terms!.totalAmount).toBe('6000000000');
    expect(terms!.milestones.reduce((s, m) => s + BigInt(m.amount), 0n)).toBe(6_000_000_000n);
    expect(terms!.fundingDeadline).toBe('2030-01-08T23:59:00Z');
  });
  it('refuses amounts that do not add up, past deadlines and a supplier who confirms a payment', () => {
    const errors = (change: (d: ReturnType<typeof draft>) => void) => {
      const d = draft();
      change(d);
      return buildOffer(d, trade, token, now).errors;
    };
    expect(
      errors((d) => {
        d.total = '7000';
      }),
    ).not.toEqual([]);
    expect(
      errors((d) => {
        d.fundingDay = '2029-01-01';
      }),
    ).not.toEqual([]);
    expect(
      errors((d) => {
        d.milestones[1]!.attestor = address(2);
      }),
    ).not.toEqual([]);
    expect(
      errors((d) => {
        d.milestones[0]!.amount = 'x';
      })[0],
    ).toMatch(/valid amount/);
  });
});

describe('document check', () => {
  beforeAll(() => {
    File.prototype.arrayBuffer ??= function (this: File) {
      return new Response(this).arrayBuffer();
    };
  });
  const batch = {
    documents: [{ docHash: keccak256(toHex('genuine')), docType: 'ORIGIN_CERT', uri: '', addedAt: '2030-01-01T00:00:00Z' }],
  } as unknown as BatchDetail;
  it('tells an identical file from an altered one', async () => {
    render(<DocumentCheck batch={batch} />);
    const input = screen.getByLabelText(/Choose a file/);
    await userEvent.upload(input, new File(['genuine'], 'a.pdf'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/a\.pdf is identical to the certificate of origin/));
    await userEvent.upload(input, new File(['altered'], 'b.pdf'));
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/b\.pdf matches no document/));
  });
});

describe('evidence dialog', () => {
  const props = { open: true, tradeId: 't1', title: 'Confirm milestone', description: 'd', confirm: 'Confirm on-chain' };
  it('uploads privately first and stays open when the transaction fails', async () => {
    upload.mockResolvedValue({ id: 'f1' });
    const onClose = vi.fn();
    const onSubmit = vi.fn().mockRejectedValueOnce(new Error('rejected')).mockResolvedValueOnce('0x');
    render(<EvidenceDialog {...props} onClose={onClose} onSubmit={onSubmit} />);
    const button = screen.getByRole('button', { name: 'Confirm on-chain' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    await userEvent.type(screen.getByLabelText('Statement'), 'Checked');
    await userEvent.click(button);
    await waitFor(() => expect(button.disabled).toBe(false));
    expect(upload).toHaveBeenCalledWith(expect.any(File), 'PRIVATE', 't1');
    expect(onClose).not.toHaveBeenCalled();
    expect((screen.getByLabelText('Statement') as HTMLTextAreaElement).value).toBe('Checked');
    await userEvent.click(button);
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });
});

describe('shared states', () => {
  it('offers a retry when loading fails', async () => {
    const refetch = vi.fn();
    render(<QueryState query={{ data: undefined, error: new Error('No route'), refetch }}>{() => null}</QueryState>);
    expect(screen.getByText('No route')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(refetch).toHaveBeenCalledOnce();
  });
  it('connects labels and announces field errors', () => {
    render(
      <Field label="Amount" error="Too high">
        {(id) => <Input id={id} />}
      </Field>,
    );
    expect(screen.getByLabelText('Amount')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Too high');
  });
});
