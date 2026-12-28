import { randomUUID } from 'node:crypto';
import { isIPv6 } from 'node:net';
import { readFile } from 'node:fs/promises';
import { utils } from 'ssh2';
import { CancellationError, l10n, window, workspace, type ExtensionContext } from 'vscode';
import { absolutePath } from './files';
import { endpoint, type Credentials, type Profile } from './session';

export class UserError extends Error {}

export function required<T>(value: T | undefined): T {
  if (value === undefined) throw new CancellationError();
  return value;
}

function nonEmpty(value: string) {
  return value.trim() ? undefined : l10n.t('Enter a value.');
}

export async function createProfile(): Promise<Profile> {
  const title = l10n.t('nSFTP · New profile');
  const input = { title, ignoreFocusOut: true };
  const host = required(await window.showInputBox({
    ...input, prompt: l10n.t('Server hostname or IP address'), placeHolder: 'sftp.example.com',
    validateInput: value => !value || (value.includes(':') && !isIPv6(value)) || /[\s/@\\\0]/.test(value)
      ? l10n.t('Enter a hostname or IP without a protocol, username or path.') : undefined,
  }));
  const port = Number(required(await window.showInputBox({
    ...input, prompt: l10n.t('SSH port'), value: '22',
    validateInput: value => /^\d+$/.test(value) && Number(value) > 0 && Number(value) <= 65535
      ? undefined : l10n.t('Enter a port from 1 to 65535.'),
  })));
  const username = required(await window.showInputBox({
    ...input, prompt: l10n.t('Username'), validateInput: nonEmpty,
  })).trim();
  const root = absolutePath(required(await window.showInputBox({
    ...input, prompt: l10n.t('Remote folder to mount'),
    value: workspace.getConfiguration('nsftp').get<string>('remoteRoot', '/'),
    validateInput: value => {
      try { absolutePath(value); }
      catch { return l10n.t('Use an absolute path such as /srv/site, without . or .. segments.'); }
    },
  })));
  const choices = [
    { label: '$(lock) ' + l10n.t('Password'), auth: 'password' },
    { label: '$(key) ' + l10n.t('SSH private key'), auth: 'key' },
    { label: '$(terminal) ' + l10n.t('SSH agent'), auth: 'agent' },
  ] as const;
  const { auth } = required(await window.showQuickPick(choices, {
    ...input, placeHolder: l10n.t('Authentication method'),
  }));
  let keyPath: string | undefined;
  if (auth === 'key') {
    const file = required((await window.showOpenDialog({
      title: l10n.t('Choose a local SSH private key'), canSelectMany: false, canSelectFiles: true,
      canSelectFolders: false,
    }))?.[0]);
    if (file.scheme !== 'file') throw new UserError(l10n.t('The private key must be a local file.'));
    keyPath = file.fsPath;
  }
  const { readOnly } = required(await window.showQuickPick([
    { label: '$(edit) ' + l10n.t('Read and write'), readOnly: false },
    { label: '$(lock) ' + l10n.t('Read only'), readOnly: true },
  ], { ...input, placeHolder: l10n.t('Access mode') }));
  const name = required(await window.showInputBox({
    ...input, prompt: l10n.t('Save this connection profile as'), validateInput: nonEmpty,
    value: username + '@' + host + (port === 22 ? '' : ':' + port),
  })).trim();
  return { id: randomUUID(), name, host, port, username, root, auth, keyPath, readOnly };
}

export const secretKey = (id: string) => 'credential.' + id;
export const hostKey = (profile: Profile) => 'hostKey.' + endpoint(profile);

export async function verifyHost(context: ExtensionContext, profile: Profile, fingerprint: string, signal: AbortSignal) {
  const key = hostKey(profile);
  const known = context.globalState.get<string>(key);
  const mismatch = () => new UserError(l10n.t(
    'Host key changed for {0}. Connection blocked. Verify the new fingerprint with the administrator before using Forget Host Key.',
    endpoint(profile)));
  if (known) {
    if (known !== fingerprint) throw mismatch();
    return true;
  }
  const trust = l10n.t('Trust and save');
  const answer = await window.showWarningMessage(l10n.t('Trust the SSH host key for {0}?', endpoint(profile)), {
    modal: true,
    detail: l10n.t('Check this SHA-256 fingerprint with the server administrator before connecting.\n\n{0}', fingerprint),
  }, trust);
  if (answer !== trust || signal.aborted) throw new CancellationError();
  const latest = context.globalState.get<string>(key);
  if (latest && latest !== fingerprint) throw mismatch();
  await context.globalState.update(key, fingerprint);
  return true;
}

export async function authentication(context: ExtensionContext, profile: Profile): Promise<{
  credentials: Credentials; remember?: string;
}> {
  if (profile.auth === 'agent') {
    const agent = process.env.SSH_AUTH_SOCK || (process.platform === 'win32' ? '//./pipe/openssh-ssh-agent' : '');
    if (!agent) throw new UserError(l10n.t('SSH agent unavailable. Start it and set SSH_AUTH_SOCK before launching VS Code.'));
    return { credentials: { agent } };
  }

  let privateKey: Buffer | undefined;
  if (profile.auth === 'key') {
    try {
      privateKey = await readFile(required(profile.keyPath));
    } catch {
      throw new UserError(l10n.t('Cannot read the selected SSH private key.'));
    }
    const parsed = utils.parseKey(privateKey);
    if (!(parsed instanceof Error)) return { credentials: { privateKey } };
    if (!/passphrase/i.test(parsed.message)) throw new UserError(l10n.t('Invalid SSH private key.'));
  }

  let secret = await context.secrets.get(secretKey(profile.id));
  let remember: string | undefined;
  if (secret === undefined) {
    const title = 'nSFTP · ' + profile.username + '@' + endpoint(profile);
    secret = required(await window.showInputBox({
      title, password: true, ignoreFocusOut: true,
      prompt: privateKey ? l10n.t('SSH key passphrase') : l10n.t('Password'),
    }));
    const choice = required(await window.showQuickPick([
      { label: l10n.t('Use once'), save: false },
      { label: l10n.t('Remember in VS Code SecretStorage'), save: true },
    ], { title, ignoreFocusOut: true, placeHolder: l10n.t('Save this secret after successful sign-in?') }));
    if (choice.save) remember = secret;
  }
  if (privateKey && utils.parseKey(privateKey, secret) instanceof Error) {
    await context.secrets.delete(secretKey(profile.id));
    throw new UserError(l10n.t('Cannot unlock the key. Check your passphrase.'));
  }
  return {
    credentials: privateKey ? { privateKey, passphrase: secret } : { password: secret },
    remember,
  };
}
