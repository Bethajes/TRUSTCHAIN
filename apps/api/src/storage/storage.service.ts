import { BadGatewayException, Injectable, NotFoundException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { AppConfig } from '../config.js';
import { isCid, rawCid } from './cid.js';

/** Public, content-addressed storage. */
export interface PublicStore {
  put(data: Buffer, name: string): Promise<string>;
  get(cid: string): Promise<Buffer>;
}

async function atomicWrite(dir: string, name: string, data: Buffer) {
  await mkdir(dir, { recursive: true });
  const temp = join(dir, `.${randomBytes(8).toString('hex')}`);
  await writeFile(temp, data);
  await rename(temp, join(dir, name));
}

/** Development store. CIDs are real, but nothing is announced to the IPFS network. */
export class LocalStore implements PublicStore {
  constructor(private readonly dir: string) {}
  async put(data: Buffer) {
    const cid = rawCid(data);
    await atomicWrite(this.dir, cid, data);
    return cid;
  }
  async get(cid: string) {
    if (!isCid(cid)) throw new NotFoundException('File not found.');
    return readFile(join(this.dir, cid)).catch(() => {
      throw new NotFoundException('File not found.');
    });
  }
}

async function request(url: string, init: RequestInit): Promise<Response> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) }).catch((e: Error) => {
    throw new BadGatewayException(`IPFS storage is unreachable: ${e.message}`);
  });
  if (!res.ok) throw new BadGatewayException(`IPFS storage answered ${res.status}.`);
  return res;
}

function form(data: Buffer, name: string, extra: Record<string, string> = {}) {
  const body = new FormData();
  for (const [k, v] of Object.entries(extra)) body.append(k, v);
  body.append('file', new Blob([new Uint8Array(data)]), name);
  return body;
}

export class KuboStore implements PublicStore {
  constructor(private readonly api: string) {}
  async put(data: Buffer, name: string) {
    const url = new URL('/api/v0/add?cid-version=1&pin=true', this.api).href;
    const res = await request(url, { method: 'POST', body: form(data, name) });
    return ((await res.json()) as { Hash: string }).Hash;
  }
  async get(cid: string) {
    if (!isCid(cid)) throw new NotFoundException('File not found.');
    const res = await request(new URL(`/api/v0/cat?arg=${cid}`, this.api).href, { method: 'POST' });
    return Buffer.from(await res.arrayBuffer());
  }
}

export class PinataStore implements PublicStore {
  constructor(
    private readonly jwt: string,
    private readonly gateway: string,
  ) {}
  async put(data: Buffer, name: string) {
    const res = await request('https://uploads.pinata.cloud/v3/files', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.jwt}` },
      body: form(data, name, { network: 'public', name }),
    });
    return ((await res.json()) as { data: { cid: string } }).data.cid;
  }
  async get(cid: string) {
    if (!isCid(cid)) throw new NotFoundException('File not found.');
    const res = await request(new URL(`/ipfs/${cid}`, this.gateway).href, {});
    return Buffer.from(await res.arrayBuffer());
  }
}

/** AES-256-GCM at rest. Private documents never leave this store for IPFS. */
export class PrivateStore {
  private readonly key: Buffer;
  constructor(
    private readonly dir: string,
    keyHex: string,
  ) {
    this.key = Buffer.from(keyHex, 'hex');
  }
  async put(id: string, data: Buffer) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(id));
    const body = Buffer.concat([cipher.update(data), cipher.final()]);
    await atomicWrite(this.dir, id, Buffer.concat([iv, cipher.getAuthTag(), body]));
  }
  async get(id: string) {
    const raw = await readFile(join(this.dir, id)).catch(() => {
      throw new NotFoundException('File not found.');
    });
    const decipher = createDecipheriv('aes-256-gcm', this.key, raw.subarray(0, 12));
    decipher.setAAD(Buffer.from(id));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
  }
}

@Injectable()
export class StorageService {
  readonly public: PublicStore;
  readonly private: PrivateStore;

  constructor({ env }: AppConfig) {
    this.private = new PrivateStore(join(env.DATA_DIR, 'private'), env.FILE_ENCRYPTION_KEY);
    if (env.STORAGE_DRIVER === 'pinata') this.public = new PinataStore(env.PINATA_JWT!, env.IPFS_GATEWAY_URL!);
    else if (env.STORAGE_DRIVER === 'kubo') this.public = new KuboStore(env.IPFS_API_URL!);
    else this.public = new LocalStore(join(env.DATA_DIR, 'ipfs'));
  }
}
