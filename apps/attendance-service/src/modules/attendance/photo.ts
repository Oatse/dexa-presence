import { HttpException } from '@nestjs/common';
import sharp from 'sharp';

const unsupported = () => new HttpException({ code: 'UNSUPPORTED_IMAGE' }, 415);

/** Validates a JPEG and re-encodes it, which drops EXIF, ICC and XMP metadata. */
export async function normalizePhoto(bytes: Buffer): Promise<Buffer> {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff)
    throw unsupported();
  try {
    const image = sharp(bytes, {
      limitInputPixels: 12_000_000,
      failOn: 'error',
    });
    if ((await image.metadata()).format !== 'jpeg') throw unsupported();
    return await image
      .rotate()
      .jpeg({ quality: 80, mozjpeg: false })
      .toBuffer();
  } catch (error) {
    if (error instanceof HttpException) throw error;
    if (error instanceof Error && error.message.includes('pixel limit'))
      throw new HttpException({ code: 'IMAGE_TOO_LARGE' }, 413);
    throw unsupported();
  }
}
