import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { json } from 'node:stream/consumers';
import { setTimeout as delay } from 'node:timers/promises';
import type * as vscode from 'vscode';
import { fromBufferPromise } from 'yauzl';
import { findUpdate, isNewer } from '../scripts/install-nsftp.cjs';

const hour = 60 * 60 * 1000;
const toggle = 'workbench.extensions.action.toggleAutoUpdateForExtension';

// A valid checksum alone does not ensure the release was built for this
// extension. A publisher change, for instance, would install a second copy.
export async function verifyManifest(bytes: Buffer, id: string, version: string) {
  const zip = await fromBufferPromise(bytes);
  let matched = false;
  try {
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName.toLowerCase() !== 'extension/package.json') continue;
      if (matched || entry.uncompressedSize > 1024 * 1024) throw new Error('Invalid VSIX manifest');
      const manifest = await json(await zip.openReadStreamPromise(entry)) as {
        publisher: string; name: string; version: string;
      };
      if ((manifest.publisher + '.' + manifest.name).toLowerCase() !== id.toLowerCase()
        || manifest.version !== version) throw new Error('Unexpected VSIX identity or version');
      matched = true;
    }
  } finally { zip.close(); }
  if (!matched) throw new Error('Missing VSIX manifest');
}

interface InstallRecord {
  identifier: { id: string };
  version: string;
  metadata?: { source?: string; pinned?: boolean };
}

// VS Code exposes a toggle but no public getter for the native checkbox.
// Only inspect the active profile's installation record. Never edit it or
// toggle from an unknown state, since that could turn updates off.
async function installed(context: vscode.ExtensionContext) {
  const user = dirname(dirname(context.globalStorageUri.fsPath));
  const folder = basename(dirname(user)) === 'profiles' ? user : dirname(context.extensionPath);
  try {
    const records: InstallRecord[] = JSON.parse(await readFile(join(folder, 'extensions.json'), 'utf8'));
    return records.find(record => record.identifier.id.toLowerCase() === context.extension.id.toLowerCase());
  } catch {
    return undefined;
  }
}

// One window at a time may change the native checkbox or install a VSIX.
// Reclaim a stale directory after a crash, well beyond the HTTP timeouts.
async function lock(storage: string) {
  const directory = join(storage, 'update.lock');
  await mkdir(storage, { recursive: true });
  const previous = await stat(directory).catch(() => undefined);
  if (previous && Date.now() - previous.mtimeMs > 15 * 60 * 1000) {
    await rm(directory, { recursive: true, force: true });
  }
  try {
    await mkdir(directory);
    return directory;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
}

export function registerUpdates(context: vscode.ExtensionContext, api: typeof vscode) {
  const { commands, l10n, window, workspace } = api;
  const enabled = () => workspace.getConfiguration('nsftp').get<boolean>('updates.autoUpdate', true);
  const production = context.extensionMode === api.ExtensionMode.Production;
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;
  let controller: AbortController | undefined;
  let interactive = false;
  let disposed = false;
  let installedVersion: string = context.extension.packageJSON.version;

  async function enableNative(record: InstallRecord | undefined, signal: AbortSignal, retry = true): Promise<void> {
    const global = workspace.getConfiguration('extensions').get<boolean | string>('autoUpdate', false);
    if (!production || !enabled() || ![true, 'on', 'onlyEnabledExtensions', 'delayed'].includes(global)
      || record?.version !== installedVersion || record?.metadata?.source !== 'vsix'
      || record.metadata.pinned !== true || context.globalState.get('updates.nativeDefault') === record.version) return;

    // Some releases register extension actions after onStartupFinished.
    if (!(await commands.getCommands(true)).includes(toggle)) {
      if (retry) {
        await delay(5000, undefined, { signal });
        return enableNative(await installed(context), signal, false);
      }
      return;
    }
    if (signal.aborted) return;
    await commands.executeCommand(toggle, context.extension.id);
    await context.globalState.update('updates.nativeDefault', record.version);
  }

  function reloadPrompt() {
    const reload = l10n.t('Reload now');
    void window.showInformationMessage(l10n.t('nSFTP {0} is installed. Reload VS Code to use it.', installedVersion), reload)
      .then(action => {
        if (!disposed && action === reload) return commands.executeCommand('workbench.action.reloadWindow');
      });
  }

  async function check(manual: boolean, signal: AbortSignal) {
    const directory = await lock(context.globalStorageUri.fsPath);
    if (!directory) {
      if (manual) void window.showInformationMessage(l10n.t('Another window is checking for nSFTP updates.'));
      return;
    }
    try {
      const record = await installed(context);
      // The GitHub updater also works on editors without the native action.
      await enableNative(record, signal).catch(() => {});
      signal.throwIfAborted();
      if (record && isNewer(record.version, installedVersion)) installedVersion = record.version;
      const update = await findUpdate(installedVersion, undefined, signal);
      signal.throwIfAborted();
      if (!update) {
        if (interactive && installedVersion !== context.extension.packageJSON.version) reloadPrompt();
        else if (interactive) void window.showInformationMessage(l10n.t('nSFTP is up to date.'));
        return;
      }

      if (manual && !enabled()) {
        const install = l10n.t('Install');
        if (await window.showInformationMessage(l10n.t('Install nSFTP {0}?', update.version), install) !== install) return;
      }
      const bytes = await update.verifiedBytes();
      await verifyManifest(bytes, context.extension.id, update.version);
      const file = join(directory, update.filename);
      await writeFile(file, bytes, { flag: 'wx' });
      signal.throwIfAborted();
      if (!manual && !enabled()) return;
      await commands.executeCommand('workbench.extensions.installExtension', api.Uri.file(file));
      installedVersion = update.version;
      // A VSIX update pins the new installation again, even if the previous
      // version was unpinned. Apply the default before offering a reload.
      if (!disposed) {
        await enableNative(await installed(context), signal).catch(() => {});
        reloadPrompt();
      }
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  }

  function schedule(delay: number) {
    clearTimeout(timer);
    if (production && !disposed && enabled()) timer = setTimeout(() => run(false), delay);
  }

  function run(manual: boolean) {
    if (running) {
      if (manual) interactive = true;
      return running;
    }
    if (disposed || (!manual && !enabled())) return;
    clearTimeout(timer);
    interactive = manual;
    controller = new AbortController();
    const { signal } = controller;
    running = check(manual, signal).catch(error => {
      if (signal.aborted) return;
      console.warn('nSFTP update:', error.message);
      if (interactive) void window.showErrorMessage(l10n.t('nSFTP update failed. See the GitHub releases page.'), l10n.t('Releases'))
        .then(choice => {
          if (choice) return api.env.openExternal(api.Uri.parse('https://github.com/Noums75/vscode-nSFTP/releases/latest'));
        });
    }).finally(() => {
      running = undefined;
      controller = undefined;
      schedule(hour);
    });
    return running;
  }

  context.subscriptions.push(
    commands.registerCommand('nsftp.checkForUpdates', () => run(true)),
    workspace.onDidChangeConfiguration(event => {
      if (!event.affectsConfiguration('nsftp.updates.autoUpdate')) return;
      if (!enabled()) controller?.abort();
      schedule(3000);
    }),
    { dispose() { disposed = true; clearTimeout(timer); controller?.abort(); } },
  );
  schedule(3000);
}
