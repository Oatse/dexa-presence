import { readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Injectable } from '@nestjs/common';
import { requireEnv } from '../../common/config';

// shortcut: local disk only, swap for object storage when hosting (PLAN 1.4) is decided.
@Injectable()
export class LocalPhotoStore {
  private readonly dir = requireEnv('PHOTO_DIR');

  async put(key: string, bytes: Buffer) {
    try {
      await writeFile(this.path(key), bytes, { flag: 'wx', mode: 0o600 });
    } catch (error) {
      // EEXIST means the file belongs to another submission; anything else may leave a partial file.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST')
        await this.remove(key);
      throw error;
    }
  }

  read(key: string) {
    return readFile(this.path(key));
  }

  async remove(key: string) {
    await unlink(this.path(key)).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    });
  }

  private path(key: string) {
    return join(this.dir, `${key}.jpg`);
  }
}
