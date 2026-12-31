import { formatUnits, parseUnits } from 'viem';

export const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');
export const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export const shortHex = (v: string, tail = 4) => (v.length > 14 ? `${v.slice(0, 6)}…${v.slice(-tail)}` : v);

export interface Token {
  symbol: string;
  decimals: number;
}

/** Formats base units without going through floating point. */
export function money(value: string | bigint, token: Token, withSymbol = true): string {
  const [whole = '0', fraction = ''] = formatUnits(BigInt(value), token.decimals).split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const grouped = whole.replace('-', '').replace(/\B(?=(\d{3})+$)/g, ',');
  const text = `${sign}${grouped}.${fraction.padEnd(2, '0')}`;
  return withSymbol ? `${text} ${token.symbol}` : text;
}

/** Parses a typed amount. Returns null for anything that is not a plain, non-negative number the token can hold. */
export function parseMoney(input: string, token: Token): bigint | null {
  const text = input.replace(/,/g, '').trim();
  if (!/^\d{1,20}(\.\d+)?$/.test(text)) return null;
  if ((text.split('.')[1] ?? '').length > token.decimals) return null;
  return parseUnits(text, token.decimals);
}

/** price (base units per unit) × quantity (up to 3 decimals), rounded down. */
export function lineTotal(pricePerUnit: string, quantity: string): bigint {
  if (!/^\d+(\.\d{1,3})?$/.test(quantity)) return 0n;
  return (BigInt(pricePerUnit) * parseUnits(quantity, 3)) / 1000n;
}

export const number = (v: string) => {
  const [whole = '0', fraction] = v.split('.');
  return whole.replace(/\B(?=(\d{3})+$)/g, ',') + (fraction ? `.${fraction}` : '');
};

const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});
export const date = (v: string | number | Date) => dateFormat.format(new Date(v));
export const dateTime = (v: string | number | Date) => timeFormat.format(new Date(v));
export const label = (v: string) => {
  const text = v.replace(/_/g, ' ').toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};
/** Turns ipfs://<cid> into a link on our own gateway. Any other scheme comes from an untrusted event: no link. */
export const ipfsLink = (uri: string | null) => {
  const cid = uri?.match(/^ipfs:\/\/([A-Za-z0-9]+)$/)?.[1];
  return cid ? `/api/v1/ipfs/${cid}` : null;
};
export const countryName = (code: string) => {
  try {
    return new Intl.DisplayNames('en', { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
};
