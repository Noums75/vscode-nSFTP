import * as vscode from 'vscode';
import { registerUpdates } from './updates';
import { status } from './files';
import { mountUri, Provider, scheme } from './provider';
import { authentication, createProfile, hostKey, required, secretKey, UserError, verifyHost } from './profiles';
import { connect, endpoint, type Profile, type Session } from './session';

const { commands, l10n, window, workspace } = vscode;
const profileKey = (id: string) => 'profile.' + id;

function folder(id: string) {
  return workspace.workspaceFolders?.find(f => f.uri.scheme === scheme && f.uri.authority === id);
}

function describe(error: unknown) {
  if (error instanceof UserError) return error.message;
  if (status(error) === 'FileNotFound') return l10n.t('The remote folder does not exist.');
  if (status(error) === 'FileNotADirectory') return l10n.t('The remote path is not a directory.');
  if (status(error) === 'NoPermissions') return l10n.t('Permission denied on the remote folder.');
  const { level, code } = error as { level?: string; code?: string };
  if (level === 'client-authentication') return l10n.t('Authentication failed. Check your username and credentials.');
  if (code === 'ENOTFOUND') return l10n.t('Server name not found.');
  if (code === 'ECONNREFUSED') return l10n.t('Connection refused. Check the SSH port.');
  if (code === 'ETIMEDOUT' || level === 'client-timeout') return l10n.t('Connection timed out.');
  return l10n.t('Operation failed. Check the server, SSH credentials and remote path.');
}

class ServerItem extends vscode.TreeItem {
  constructor(readonly profile: Profile, state: 'online' | 'offline' | 'mounted' | 'busy') {
    super(profile.name);
    this.id = profile.id;
    this.contextValue = state;
    this.iconPath = new vscode.ThemeIcon({
      online: 'vm-connect', offline: 'server', mounted: 'debug-disconnect', busy: 'loading~spin',
    }[state]);
    const label = {
      online: l10n.t('Connected'), offline: l10n.t('Disconnected'),
      mounted: l10n.t('Reconnect'), busy: l10n.t('Connecting…'),
    }[state];
    this.description = profile.readOnly ? label + ' · ' + l10n.t('Read only') : label;
    this.tooltip = profile.username + '@' + endpoint(profile) + '\n' + profile.root + '\n' + this.description;
  }
}

class Explorer implements vscode.TreeDataProvider<ServerItem>, vscode.Disposable {
  readonly sessions = new Map<string, Session>();
  private readonly changes = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changes.event;
  private readonly pending = new Map<string, AbortController>();
  private changingFolders = false;
  private disposed = false;

  constructor(private readonly context: vscode.ExtensionContext) {}

  dispose() {
    this.disposed = true;
    for (const controller of this.pending.values()) controller.abort();
    for (const session of this.sessions.values()) session.close();
    this.sessions.clear();
    this.changes.dispose();
  }

  private profiles() {
    const store = this.context.globalState;
    return store.keys().filter(key => key.startsWith('profile.'))
      .map(key => store.get<Profile>(key)!)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  getChildren() {
    return this.profiles().map(profile => new ServerItem(profile,
      this.pending.has(profile.id) ? 'busy' : this.sessions.has(profile.id) ? 'online'
        : folder(profile.id) ? 'mounted' : 'offline'));
  }

  getTreeItem(item: ServerItem) {
    return item;
  }

  private async select(item: unknown, filter: (profile: Profile) => boolean, newOption = false) {
    const choices = this.profiles().filter(p => !this.pending.has(p.id) && filter(p));
    // Commands can also come from other extensions or command URIs. Only use
    // profile data from our own storage, never credentials or paths in arguments.
    if (item instanceof ServerItem) return required(choices.find(p => p.id === item.profile.id));
    if (!choices.length) {
      if (newOption) return this.add();
      throw new UserError(l10n.t('No matching profile.'));
    }
    const items: vscode.QuickPickItem[] = choices.map(p => ({
      label: p.name, description: p.username + '@' + endpoint(p), detail: p.root,
    }));
    if (newOption) items.push({ label: '$(add) ' + l10n.t('New profile') });
    const selection = required(await window.showQuickPick(items, { placeHolder: l10n.t('Select a profile') }));
    return choices[items.indexOf(selection)] ?? this.add();
  }

  private async add() {
    const profile = await createProfile();
    await this.context.globalState.update(profileKey(profile.id), profile);
    this.changes.fire();
    return profile;
  }

  async connectProfile(item?: unknown, create = false) {
    const profile = create ? await this.add() : await this.select(item, p => !this.sessions.has(p.id), true);
    await this.open(profile);
  }

  private async open(profile: Profile) {
    const { id, name } = profile;
    if (this.pending.has(id) || this.sessions.has(id) || this.disposed) return;
    const controller = new AbortController();
    const { signal } = controller;
    this.pending.set(id, controller);
    this.changes.fire();
    try {
      const { credentials, remember } = await authentication(this.context, profile);
      const mb = workspace.getConfiguration('nsftp').get<number>('maxFileSizeMB', 32);
      const session = await window.withProgress({
        location: vscode.ProgressLocation.Notification, cancellable: true,
        title: l10n.t('Connecting to {0}…', name),
      }, async (_, token) => {
        const cancellation = token.onCancellationRequested(() => controller.abort());
        try {
          return await connect(profile, credentials, {
            signal,
            maxBytes: (Number.isInteger(mb) && mb > 0 && mb <= 512 ? mb : 32) * 1024 * 1024,
            verify: fingerprint => verifyHost(this.context, profile, fingerprint, signal),
            onLost: () => this.lost(profile),
          });
        } finally { cancellation.dispose(); }
      });
      this.sessions.set(id, session);
      if (remember !== undefined) await this.context.secrets.store(secretKey(id), remember);
      if (!folder(id)) await this.updateFolders(profile, true);
      else await commands.executeCommand('workbench.files.action.refreshFilesExplorer');
    } catch (error) {
      this.close(id);
      if (signal.aborted) return;
      if ((error as { level?: string }).level === 'client-authentication') {
        await this.context.secrets.delete(secretKey(id));
      }
      throw error;
    } finally {
      this.pending.delete(id);
      this.changes.fire();
    }
  }

  private lost(profile: Profile) {
    if (!this.sessions.delete(profile.id) || this.disposed) return;
    this.changes.fire();
    const reconnect = l10n.t('Reconnect');
    void window.showWarningMessage(l10n.t('Connection to {0} lost.', profile.name), reconnect).then(choice => {
      if (choice === reconnect && !this.disposed) {
        const current = this.context.globalState.get<Profile>(profileKey(profile.id));
        if (current) void this.run(() => this.open(current));
      }
    });
  }

  private close(id: string) {
    this.sessions.get(id)?.close();
    this.sessions.delete(id);
    this.changes.fire();
  }

  async disconnect(item: unknown) {
    const profile = await this.select(item, p => this.sessions.has(p.id) || !!folder(p.id));
    if (workspace.textDocuments.some(doc =>
      doc.uri.scheme === scheme && doc.uri.authority === profile.id && doc.isDirty)) {
      throw new UserError(l10n.t('Save or close modified files before disconnecting.'));
    }
    if (folder(profile.id)) await this.updateFolders(profile, false);
    this.close(profile.id);
  }

  // VS Code can restart the extension host while changing workspace folders.
  // Hand off only the IDs of sessions the user just opened, never a secret.
  private async updateFolders(profile: Profile, adding: boolean) {
    if (this.changingFolders) throw new UserError(l10n.t('Workspace is changing. Please try again.'));
    this.changingFolders = true;
    const ids = [...this.sessions.keys()].filter(id => adding || id !== profile.id);
    try {
      await this.context.globalState.update('handoff', { ids, time: Date.now() });
      const accepted = adding
        ? workspace.updateWorkspaceFolders(workspace.workspaceFolders?.length ?? 0, 0,
          { uri: mountUri(profile.id), name: 'SFTP · ' + profile.name })
        : workspace.updateWorkspaceFolders(required(folder(profile.id)).index, 1);
      if (!accepted) throw new UserError(l10n.t('VS Code could not update the workspace folders.'));
    } catch (error) {
      this.changingFolders = false;
      await this.context.globalState.update('handoff', undefined);
      throw error;
    }
  }

  foldersChanged(event: vscode.WorkspaceFoldersChangeEvent) {
    if (this.changingFolders) {
      this.changingFolders = false;
      void this.context.globalState.update('handoff', undefined);
    }
    for (const { uri } of event.removed) {
      if (uri.scheme === scheme && !folder(uri.authority)) this.close(uri.authority);
    }
    this.changes.fire();
  }

  async resume() {
    const pending = this.context.globalState.get<{ ids: string[]; time: number }>('handoff');
    if (!pending || Date.now() - pending.time > 60000) return;
    const profiles = this.profiles().filter(p => pending.ids.includes(p.id) && folder(p.id));
    if (!profiles.length) return;
    await this.context.globalState.update('handoff', undefined);
    for (const profile of profiles) await this.run(() => this.open(profile));
  }

  async manage(item: unknown, action: 'remove' | 'mode' | 'secret' | 'key') {
    const profile = await this.select(item, p => action === 'secret' || !this.sessions.has(p.id));
    const { id, name } = profile;
    if (action === 'mode') {
      await this.context.globalState.update(profileKey(id), { ...profile, readOnly: !profile.readOnly });
      this.changes.fire();
      return;
    }
    if (action === 'key') {
      const key = hostKey(profile);
      const fingerprint = this.context.globalState.get<string>(key);
      if (!fingerprint) throw new UserError(l10n.t('No saved fingerprint for this server.'));
      const confirm = l10n.t('Forget');
      const answer = await window.showWarningMessage(l10n.t('Forget the SSH host key for {0} in all profiles?', endpoint(profile)),
        { modal: true, detail: fingerprint }, confirm);
      if (answer === confirm) await this.context.globalState.update(key, undefined);
      return;
    }
    if (action === 'remove') {
      if (folder(id)) throw new UserError(l10n.t('Disconnect this folder before removing its profile.'));
      const confirm = l10n.t('Remove');
      if (await window.showWarningMessage(l10n.t('Remove {0} and its saved secret?', name),
        { modal: true }, confirm) !== confirm) return;
      await this.context.secrets.delete(secretKey(id));
      await this.context.globalState.update(profileKey(id), undefined);
      this.changes.fire();
    } else {
      await this.context.secrets.delete(secretKey(id));
      void window.showInformationMessage(l10n.t('Saved secret cleared for {0}.', name));
    }
  }

  async run(action: () => Promise<unknown>) {
    try { await action(); }
    catch (error) {
      if (!this.disposed && !(error instanceof vscode.CancellationError)) {
        void window.showErrorMessage('nSFTP · ' + describe(error));
      }
    }
  }
}

export function activate(context: vscode.ExtensionContext) {
  const explorer = new Explorer(context);
  const provider = new Provider(explorer.sessions);
  const actions: Record<string, (item: unknown) => PromiseLike<unknown>> = {
    newProfile: () => explorer.connectProfile(undefined, true),
    connect: item => explorer.connectProfile(item),
    disconnect: item => explorer.disconnect(item),
    refresh: () => commands.executeCommand('workbench.files.action.refreshFilesExplorer'),
    toggleReadOnly: item => explorer.manage(item, 'mode'),
    forgetSecret: item => explorer.manage(item, 'secret'),
    forgetHostKey: item => explorer.manage(item, 'key'),
    removeProfile: item => explorer.manage(item, 'remove'),
  };
  context.subscriptions.push(
    explorer, provider,
    workspace.registerFileSystemProvider(scheme, provider, { isCaseSensitive: true }),
    window.registerTreeDataProvider('nsftp.profiles', explorer),
    workspace.onDidChangeWorkspaceFolders(event => explorer.foldersChanged(event)),
    ...Object.entries(actions).map(([name, action]) =>
      commands.registerCommand('nsftp.' + name, item => explorer.run(async () => action(item)))),
  );
  void explorer.run(() => explorer.resume());
  registerUpdates(context, vscode);
}
