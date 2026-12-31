import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { extname } from 'node:path';
import { keccak256 } from 'viem';
import type { AuthUser } from '../common/http.js';
import type { FileVisibility } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { StorageService } from '../storage/storage.service.js';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

const isText = (b: Buffer) => !b.includes(0);
/** Accepted types, checked by content and not only by the name the client sent. */
const TYPES: Record<string, { mime: string; matches: (b: Buffer) => boolean }> = {
  '.pdf': { mime: 'application/pdf', matches: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  '.png': { mime: 'image/png', matches: (b) => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) },
  '.jpg': { mime: 'image/jpeg', matches: (b) => b.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) },
  '.webp': { mime: 'image/webp', matches: (b) => b.subarray(8, 12).toString('latin1') === 'WEBP' },
  '.json': { mime: 'application/json', matches: isText },
  '.csv': { mime: 'text/csv', matches: isText },
  '.txt': { mime: 'text/plain', matches: isText },
};
TYPES['.jpeg'] = TYPES['.jpg']!;

@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async store(ownerId: string, name: string, data: Buffer, visibility: FileVisibility, tradeId?: string) {
    if (data.length === 0) throw new BadRequestException('The file is empty.');
    if (data.length > MAX_FILE_BYTES) throw new BadRequestException('The file is larger than 10 MB.');
    const type = TYPES[extname(name).toLowerCase()];
    if (!type) throw new BadRequestException('Use a PDF, PNG, JPG, WEBP, JSON, CSV or TXT file.');
    if (!type.matches(data)) throw new BadRequestException('The file content does not match its extension.');
    const safeName = name.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-120);

    const cid = visibility === 'PUBLIC' ? await this.storage.public.put(data, safeName) : null;
    const file = await this.prisma.storedFile.create({
      data: {
        ownerId,
        name: safeName,
        mimeType: type.mime,
        size: data.length,
        contentHash: keccak256(new Uint8Array(data)),
        cid,
        visibility,
        tradeId,
      },
    });
    if (visibility === 'PRIVATE') {
      try {
        await this.storage.private.put(file.id, data);
      } catch (error) {
        await this.prisma.storedFile.delete({ where: { id: file.id } });
        throw error;
      }
    }
    return file;
  }

  async read(id: string, user?: AuthUser) {
    const file = await this.prisma.storedFile.findUnique({ where: { id } });
    if (!file) throw new NotFoundException('File not found.');
    if (file.visibility === 'PRIVATE' && !(await this.canRead(file, user)))
      throw new ForbiddenException('You do not have access to this file.');
    const data = file.cid ? await this.storage.public.get(file.cid) : await this.storage.private.get(file.id);
    // Never serve bytes that differ from what was recorded, whatever the storage provider returns.
    if (keccak256(new Uint8Array(data)) !== file.contentHash) throw new NotFoundException('The stored file is damaged.');
    return { file, data };
  }

  private async canRead(file: { ownerId: string; tradeId: string | null; id: string }, user?: AuthUser) {
    if (!user) return false;
    if (file.ownerId === user.id) return true;
    if (file.tradeId)
      return (await this.prisma.tradeParty.count({ where: { tradeId: file.tradeId, address: user.address } })) > 0;
    return user.roles.includes('DEFAULT_ADMIN_ROLE'); // business verification documents
  }
}
