import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { CurrentUser, Public, type AuthUser } from '../common/http.js';
import { ZBody } from '../common/zod.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { isCid } from '../storage/cid.js';
import { StorageService } from '../storage/storage.service.js';
import { FilesService, MAX_FILE_BYTES } from './files.service.js';

const uploadBody = z.object({ visibility: z.enum(['PUBLIC', 'PRIVATE']), tradeId: z.uuid().optional() });

@ApiTags('files')
@Controller()
export class FilesController {
  constructor(
    private readonly files: FilesService,
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  /** PUBLIC files go to IPFS and cannot be withdrawn. PRIVATE files are encrypted and shared with trade parties only. */
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file', 'visibility'],
      properties: {
        file: { type: 'string', format: 'binary' },
        visibility: { type: 'string', enum: ['PUBLIC', 'PRIVATE'] },
        tradeId: { type: 'string', format: 'uuid' },
      },
    },
  })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_FILE_BYTES, files: 1 } }))
  @Post('files')
  async upload(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @ZBody(uploadBody) body: z.infer<typeof uploadBody>,
  ) {
    if (!file) throw new BadRequestException('Attach a file.');
    if (body.tradeId) {
      const member = await this.prisma.tradeParty.count({ where: { tradeId: body.tradeId, address: user.address } });
      if (!member) throw new ForbiddenException('You are not part of this trade.');
    }
    // Multer decodes multipart file names as latin1.
    const name = Buffer.from(file.originalname, 'latin1').toString('utf8');
    return this.files.store(user.id, name, file.buffer, body.visibility, body.tradeId);
  }

  @Public()
  @Get('files/:id')
  async download(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser | undefined, @Res() res: Response) {
    const { file, data } = await this.files.read(id, user);
    this.send(res, data, file.mimeType, file.name, file.visibility === 'PUBLIC');
  }

  /** Gateway for public files uploaded through this platform. It does not proxy arbitrary IPFS content. */
  @Public()
  @Get('ipfs/:cid')
  async gateway(@Param('cid') cid: string, @Res() res: Response) {
    const file = isCid(cid) ? await this.prisma.storedFile.findFirst({ where: { cid } }) : null;
    if (!file) throw new NotFoundException('File not found.');
    this.send(res, await this.storage.public.get(cid), file.mimeType, file.name, true);
  }

  private send(res: Response, data: Buffer, mime: string, name: string, cacheable: boolean) {
    res.set({
      'Content-Type': mime,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': cacheable ? 'public, max-age=86400' : 'private, no-store',
    });
    res.end(data);
  }
}
