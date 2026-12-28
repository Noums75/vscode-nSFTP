import { randomUUID } from 'node:crypto';
import { posix as path } from 'node:path';
import type { Callback, FileEntryWithStats, SFTPWrapper, Stats } from 'ssh2';

export type Fault = 'FileNotFound' | 'FileExists' | 'FileIsADirectory' | 'FileNotADirectory'
  | 'NoPermissions' | 'Unavailable' | 'UnsafePath' | 'ReadOnly' | 'TooLarge' | 'UnsupportedRename';

export class FileFault extends Error {
  constructor(readonly code: Fault) {
    super(code);
  }
}

// SFTP v3 status codes. Never infer absence from a generic server failure.
export function status(error: unknown): Fault | undefined {
  if (error instanceof FileFault) return error.code;
  switch ((error as { code?: number })?.code) {
    case 2: return 'FileNotFound';
    case 3: return 'NoPermissions';
    case 6:
    case 7: return 'Unavailable';
  }
}

function query<T>(send: (done: (err: Error | undefined, value: T) => void) => void): Promise<T> {
  return new Promise((resolve, reject) => send((err, value) => err ? reject(err) : resolve(value)));
}

function change(send: (done: Callback) => void): Promise<void> {
  return new Promise((resolve, reject) => send(err => err ? reject(err) : resolve()));
}

function safeName(name: string): boolean {
  return !!name && name !== '.' && name !== '..' && !/[\/\\\0]/.test(name);
}

export function absolutePath(value: string): string {
  if (value === '/') return value;
  const clean = value.replace(/\/+$/, '');
  if (!clean.startsWith('/') || !clean.slice(1).split('/').every(safeName)) {
    throw new FileFault('UnsafePath');
  }
  return clean;
}

export class RemoteFiles {
  private constructor(
    private readonly sftp: SFTPWrapper,
    readonly root: string,
    readonly readOnly: boolean,
    readonly maxBytes: number,
  ) {}

  static async open(sftp: SFTPWrapper, root: string, readOnly: boolean, maxBytes: number) {
    const canonical = await query<string>(done => sftp.realpath(absolutePath(root), done));
    const files = new RemoteFiles(sftp, absolutePath(canonical), readOnly, maxBytes);
    if (!(await files.stat('/')).isDirectory()) throw new FileFault('FileNotADirectory');
    return files;
  }

  // The URI path is relative to the mount, never an absolute server path.
  // Reject symlinked parents. Inspect the final component with lstat so deleting
  // a link removes only that link, even when recursive deletion was requested.
  private async resolve(uriPath: string, mutate = false): Promise<string> {
    if (mutate && this.readOnly) throw new FileFault('ReadOnly');
    const relative = absolutePath(uriPath);
    if (mutate && relative === '/') throw new FileFault('NoPermissions');
    const remote = relative === '/' ? this.root : path.join(this.root, relative);
    const parent = path.dirname(remote);
    if (remote !== this.root && parent !== '/') {
      const actual = await query<string>(done => this.sftp.realpath(parent, done));
      if (absolutePath(actual) !== parent) throw new FileFault('UnsafePath');
    }
    return remote;
  }

  private lstat(remote: string) {
    return query<Stats>(done => this.sftp.lstat(remote, done));
  }

  private async existing(remote: string) {
    try {
      return await this.lstat(remote);
    } catch (error) {
      if (status(error) !== 'FileNotFound') throw error;
      return undefined;
    }
  }

  async stat(uriPath: string) {
    return this.lstat(await this.resolve(uriPath));
  }

  private async list(remote: string) {
    const entries = await query<FileEntryWithStats[]>(done => this.sftp.readdir(remote, done));
    return entries.filter(entry => safeName(entry.filename));
  }

  async readDirectory(uriPath: string) {
    const remote = await this.resolve(uriPath);
    if (!(await this.lstat(remote)).isDirectory()) throw new FileFault('FileNotADirectory');
    return this.list(remote);
  }

  private requireFile(info: Stats) {
    if (info.isDirectory()) throw new FileFault('FileIsADirectory');
    if (!info.isFile()) throw new FileFault('UnsafePath');
  }

  async readFile(uriPath: string) {
    const remote = await this.resolve(uriPath);
    const info = await this.lstat(remote);
    this.requireFile(info);
    if (info.size > this.maxBytes) throw new FileFault('TooLarge');

    // Check actual bytes as well as metadata: a file may grow during a read.
    const chunks: Buffer[] = [];
    let length = 0;
    const handle = await query<Buffer>(done => this.sftp.open(remote, 'r', done));
    try {
      while (true) {
        const chunk = Buffer.alloc(Math.min(64 * 1024, this.maxBytes - length + 1));
        const count = await query<number>(done => this.sftp.read(handle, chunk, 0, chunk.length, length, done));
        if (!count) break;
        length += count;
        if (length > this.maxBytes) throw new FileFault('TooLarge');
        chunks.push(chunk.subarray(0, count));
      }
    } finally {
      await change(done => this.sftp.close(handle, done));
    }
    return Buffer.concat(chunks, length);
  }

  private get atomicRename() {
    // ssh2 2.0 exposes the negotiated SFTP extensions only on this map.
    // Unknown or plain v3 servers use the direct-write path.
    const { _extensions } = this.sftp as SFTPWrapper & { _extensions?: Record<string, string> };
    return _extensions?.['posix-rename@openssh.com'] === '1';
  }

  private async replace(source: string, target: string) {
    if (!this.atomicRename) throw new FileFault('UnsupportedRename');
    await change(done => this.sftp.ext_openssh_rename(source, target, done));
  }

  async writeFile(uriPath: string, content: Uint8Array, options: { create: boolean; overwrite: boolean }) {
    const remote = await this.resolve(uriPath, true);
    if (content.byteLength > this.maxBytes) throw new FileFault('TooLarge');
    const previous = await this.existing(remote);
    const data = Buffer.from(content.buffer, content.byteOffset, content.byteLength);
    if (!previous) {
      if (!options.create) throw new FileFault('FileNotFound');
      await change(done => this.sftp.writeFile(remote, data, { flag: 'wx', mode: 0o644 }, done));
      return 'created';
    }

    this.requireFile(previous);
    if (!options.overwrite) throw new FileFault('FileExists');

    if (!this.atomicRename) {
      // Plain SFTP v3 cannot atomically replace an existing file.
      await change(done => this.sftp.writeFile(remote, data, { flag: 'w' }, done));
      return 'changed';
    }

    // Only clean up a temporary file if we successfully created it ourselves.
    const temp = path.join(path.dirname(remote), '.nsftp-' + randomUUID() + '.tmp');
    const handle = await query<Buffer>(done => this.sftp.open(temp, 'wx', 0o600, done));
    try {
      try {
        await change(done => this.sftp.write(handle, data, 0, data.length, 0, done));
        await change(done => this.sftp.fchmod(handle, previous.mode & 0o777, done));
      } finally {
        await change(done => this.sftp.close(handle, done));
      }
      await this.replace(temp, remote);
    } catch (error) {
      await change(done => this.sftp.unlink(temp, done)).catch(() => {});
      throw error;
    }
    return 'changed';
  }

  async createDirectory(uriPath: string) {
    const remote = await this.resolve(uriPath, true);
    const info = await this.existing(remote);
    if (info?.isDirectory()) return;
    if (info) throw new FileFault('FileExists');
    await change(done => this.sftp.mkdir(remote, done));
  }

  async delete(uriPath: string, recursive: boolean) {
    const remote = await this.resolve(uriPath, true);
    if ((await this.lstat(remote)).isDirectory()) {
      if (recursive) {
        for (const { filename } of await this.list(remote)) {
          await this.delete(path.join(uriPath, filename), true);
        }
      }
      await change(done => this.sftp.rmdir(remote, done));
    } else {
      await change(done => this.sftp.unlink(remote, done));
    }
  }

  async rename(from: string, to: string, overwrite: boolean) {
    const source = await this.resolve(from, true);
    const target = await this.resolve(to, true);
    if (source === target) return;
    if (await this.existing(target)) {
      if (!overwrite) throw new FileFault('FileExists');
      await this.replace(source, target);
    } else {
      await change(done => this.sftp.rename(source, target, done));
    }
  }
}
