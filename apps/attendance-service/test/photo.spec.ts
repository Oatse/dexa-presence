import { HttpException } from '@nestjs/common';
import sharp from 'sharp';
import { normalizePhoto } from '../src/modules/attendance/photo';

const image = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: '#2a6' } });

async function rejection(bytes: Buffer) {
  const error = await normalizePhoto(bytes).then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(HttpException);
  const http = error as HttpException;
  return [http.getStatus(), (http.getResponse() as { code: string }).code];
}

describe('normalizePhoto', () => {
  it('re-encodes a valid JPEG and drops EXIF, ICC and XMP', async () => {
    const input = await image(64, 48)
      .jpeg()
      .withMetadata({ exif: { IFD0: { Copyright: 'synthetic-marker' } } })
      .toBuffer();
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const output = await normalizePhoto(input);
    const metadata = await sharp(output).metadata();
    expect(metadata).toMatchObject({ format: 'jpeg', width: 64, height: 48 });
    expect(metadata.exif).toBeUndefined();
    expect(metadata.icc).toBeUndefined();
    expect(metadata.xmp).toBeUndefined();
    expect(output.includes('synthetic-marker')).toBe(false);
  });
  it('rejects a PNG', async () => {
    expect(await rejection(await image(8, 8).png().toBuffer())).toEqual([
      415,
      'UNSUPPORTED_IMAGE',
    ]);
  });
  it('rejects a JPEG signature that does not decode', async () => {
    const valid = await image(64, 48).jpeg().toBuffer();
    expect(await rejection(valid.subarray(0, valid.length / 2))).toEqual([
      415,
      'UNSUPPORTED_IMAGE',
    ]);
    expect(
      await rejection(Buffer.concat([valid.subarray(0, 3), Buffer.alloc(64)])),
    ).toEqual([415, 'UNSUPPORTED_IMAGE']);
    expect(await rejection(Buffer.alloc(0))).toEqual([
      415,
      'UNSUPPORTED_IMAGE',
    ]);
  });
  it('rejects more than 12 megapixels and accepts exactly 12', async () => {
    expect(await rejection(await image(4001, 3000).jpeg().toBuffer())).toEqual([
      413,
      'IMAGE_TOO_LARGE',
    ]);
    await expect(
      normalizePhoto(await image(4000, 3000).jpeg().toBuffer()),
    ).resolves.toBeInstanceOf(Buffer);
  });
});
