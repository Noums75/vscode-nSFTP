import * as vscode from 'vscode';
import { posix as path } from 'node:path';
import type { Stats } from 'ssh2';
import { status, type RemoteFiles } from './files';
import type { Session } from './session';

const { FileChangeType, FileSystemError, FileType, l10n } = vscode;
export const scheme = 'nsftp';

export function mountUri(id: string) {
  return vscode.Uri.from({ scheme, authority: id, path: '/' });
}

function typeOf(info: Stats) {
  if (info.isDirectory()) return FileType.Directory;
  if (info.isSymbolicLink()) return FileType.SymbolicLink;
  return info.isFile() ? FileType.File : FileType.Unknown;
}

export function asFileError(error: unknown, uri: vscode.Uri) {
  switch (status(error)) {
    case 'FileNotFound': return FileSystemError.FileNotFound(uri);
    case 'FileExists': return FileSystemError.FileExists(uri);
    case 'FileIsADirectory': return FileSystemError.FileIsADirectory(uri);
    case 'FileNotADirectory': return FileSystemError.FileNotADirectory(uri);
    case 'NoPermissions': return FileSystemError.NoPermissions(uri);
    case 'Unavailable': return FileSystemError.Unavailable(uri);
    case 'ReadOnly': return FileSystemError.NoPermissions(l10n.t('This nSFTP profile is read-only.'));
    case 'UnsafePath': return FileSystemError.NoPermissions(l10n.t('Unsafe path or symbolic link. Open the real path instead.'));
    case 'TooLarge': return FileSystemError.Unavailable(l10n.t('This file exceeds the nSFTP size limit. See nsftp.maxFileSizeMB.'));
    case 'UnsupportedRename': return FileSystemError.Unavailable(l10n.t('This server cannot replace an existing file by renaming.'));
    default: return new FileSystemError(l10n.t('SFTP operation failed for {0}.', uri.path));
  }
}

export class Provider implements vscode.FileSystemProvider, vscode.Disposable {
  private readonly changes = new vscode.EventEmitter<vscode.FileChangeEvent[]>();
  readonly onDidChangeFile = this.changes.event;

  constructor(private readonly sessions: ReadonlyMap<string, Session>) {}

  dispose() {
    this.changes.dispose();
  }

  // SFTP v3 has no subscription protocol. Publish local changes immediately;
  // users can refresh the Explorer for changes made by other clients.
  watch() {
    return new vscode.Disposable(() => {});
  }

  private notify(uri: vscode.Uri, type: vscode.FileChangeType) {
    this.changes.fire([
      { type, uri },
      { type: FileChangeType.Changed, uri: uri.with({ path: path.dirname(uri.path) }) },
    ]);
  }

  private async run<T>(uri: vscode.Uri, operation: (files: RemoteFiles) => Promise<T>) {
    const session = this.sessions.get(uri.authority);
    if (!session) throw FileSystemError.Unavailable(l10n.t('Disconnected. Run nSFTP: Connect to reopen this folder.'));
    try {
      return await operation(session.files);
    } catch (error) {
      throw asFileError(error, uri);
    }
  }

  stat(uri: vscode.Uri): Promise<vscode.FileStat> {
    return this.run(uri, async files => {
      const info = await files.stat(uri.path);
      return {
        type: typeOf(info),
        ctime: info.mtime * 1000,
        mtime: info.mtime * 1000,
        size: info.size,
        permissions: files.readOnly ? vscode.FilePermission.Readonly : undefined,
      };
    });
  }

  readDirectory(uri: vscode.Uri): Promise<[string, vscode.FileType][]> {
    return this.run(uri, async files =>
      (await files.readDirectory(uri.path)).map(entry => [entry.filename, typeOf(entry.attrs)]));
  }

  readFile(uri: vscode.Uri) {
    return this.run(uri, files => files.readFile(uri.path));
  }

  async writeFile(uri: vscode.Uri, content: Uint8Array, options: { create: boolean; overwrite: boolean }) {
    const action = await this.run(uri, files => files.writeFile(uri.path, content, options));
    this.notify(uri, action === 'created' ? FileChangeType.Created : FileChangeType.Changed);
  }

  async createDirectory(uri: vscode.Uri) {
    await this.run(uri, files => files.createDirectory(uri.path));
    this.notify(uri, FileChangeType.Created);
  }

  async delete(uri: vscode.Uri, options: { recursive: boolean }) {
    await this.run(uri, files => files.delete(uri.path, options.recursive));
    this.notify(uri, FileChangeType.Deleted);
  }

  async rename(from: vscode.Uri, to: vscode.Uri, options: { overwrite: boolean }) {
    if (from.authority !== to.authority || from.scheme !== to.scheme) {
      throw FileSystemError.NoPermissions(l10n.t('Cannot rename across servers. Copy the file instead.'));
    }
    await this.run(from, files => files.rename(from.path, to.path, options.overwrite));
    this.notify(from, FileChangeType.Deleted);
    this.notify(to, FileChangeType.Created);
  }
}
