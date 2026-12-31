import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalize } from '../dist/chain/indexer.service.js';
import { AppConfig } from '../dist/config.js';
import { isCid, rawCid } from '../dist/storage/cid.js';
import { KuboStore, LocalStore, PinataStore, PrivateStore } from '../dist/storage/storage.service.js';

afterEach(() => vi.unstubAllGlobals());
const dir = () => mkdtempSync(join(tmpdir(), 'tc-unit-'));

describe('cid', () => {
  it('matches known CIDv1 raw values', () => {
    expect(rawCid(Buffer.alloc(0))).toBe('bafkreihdwdcefgh4dqkjv67uzcmw7ojee6xedzdetojuzjevtenxquvyku');
    expect(rawCid(Buffer.from('hello world'))).toBe('bafkreifzjut3te2nhyekklss27nh3k72ysco7y32koao5eei66wof36n5e');
    expect(isCid('../../etc/passwd')).toBe(false);
  });
});

describe('storage', () => {
  it('encrypts private files and detects tampering or swapping', async () => {
    const d = dir();
    const store = new PrivateStore(d, 'ab'.repeat(32));
    await store.put('a', Buffer.from('secret contract'));
    await store.put('b', Buffer.from('other'));
    expect(readFileSync(join(d, 'a')).toString('latin1')).not.toContain('secret');
    expect((await store.get('a')).toString()).toBe('secret contract');
    writeFileSync(join(d, 'b'), readFileSync(join(d, 'a')));
    await expect(store.get('b')).rejects.toThrow();
  });
  it('stores public files by content', async () => {
    const d = dir();
    const store = new LocalStore(d);
    const cid = await store.put(Buffer.from('x'));
    expect(readdirSync(d)).toEqual([cid]);
    await expect(store.get('../secret')).rejects.toThrow('not found');
  });
  it('speaks the Kubo and Pinata APIs', async () => {
    const calls: [string, RequestInit][] = [];
    const respond = (body: unknown, status = 200) =>
      vi.stubGlobal('fetch', async (url: string, init: RequestInit) => (calls.push([url, init]), Response.json(body, { status })));
    respond({ Hash: 'bafkubo' });
    expect(await new KuboStore('http://ipfs:5001').put(Buffer.from('x'), 'x.txt')).toBe('bafkubo');
    expect(calls[0]![0]).toBe('http://ipfs:5001/api/v0/add?cid-version=1&pin=true');
    respond({ data: { cid: 'bafpinata' } });
    const pinata = new PinataStore('jwt', 'https://gateway.example');
    expect(await pinata.put(Buffer.from('x'), 'x.txt')).toBe('bafpinata');
    expect((calls[1]![1].headers as Record<string, string>).Authorization).toBe('Bearer jwt');
    expect((calls[1]![1].body as FormData).get('network')).toBe('public');
    respond({}, 500);
    await expect(pinata.put(Buffer.from('x'), 'x.txt')).rejects.toThrow('500');
  });
});

describe('helpers', () => {
  it('normalises event args', () => {
    const address = '0x5FbDB2315678afecb367f032d93F642f64180aa3';
    expect(normalize({ a: 1n, b: [address], c: 'x\0y', d: '0xAB', e: true })).toEqual({
      a: '1',
      b: [address.toLowerCase()],
      c: 'xy',
      d: '0xAB',
      e: true,
    });
  });
  it('rejects unsafe production configuration', () => {
    const env = {
      DATABASE_URL: 'postgresql://x/y',
      DEPLOYMENT_FILE: 'x',
      NODE_ENV: 'production',
      WEB_ORIGIN: 'http://site.example',
      FILE_ENCRYPTION_KEY: '0'.repeat(64),
    };
    expect(() => AppConfig.load(env)).toThrow(/https[\s\S]*FILE_ENCRYPTION_KEY/);
  });
});
