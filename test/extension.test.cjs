'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs/promises');
const { join } = require('node:path');
const { startServer } = require('./server.cjs');
const manifest = require('../package.json');

// Exercise the real activation code with the VS Code UI and storage boundary
// replaced. SSH and SFTP traffic in the integration test goes through loopback.
function environment(t) {
  const commands = new Map();
  const inputs = [];
  const choices = [];
  const errors = [];
  const folders = [];
  const events = [];
  let provider, tree, onChange;
  const disposable = { dispose() {} };
  const secrets = new Map();
  const state = new Map();
  const context = {
    subscriptions: [],
    extension: { packageJSON: manifest },
    secrets: { get: key => secrets.get(key), store: (k, v) => secrets.set(k, v), delete: k => secrets.delete(k) },
    globalState: {
      get: key => state.get(key), keys: () => [...state.keys()],
      update: (key, value) => value === undefined ? state.delete(key) : state.set(key, value),
    },
  };
  const api = {
    ExtensionMode: { Production: 1 },
    CancellationError: class extends Error {},
    EventEmitter: class { fire(data) { if (data) events.push(...data); } dispose() {} },
    TreeItem: class {}, ThemeIcon: class {},
    Uri: { from: data => ({ ...data, with(props) { return api.Uri.from({ ...data, ...props }); } }) },
    FileChangeType: { Created: 2, Changed: 1, Deleted: 3 },
    FileSystemError: { NoPermissions: msg => new Error(msg), Unavailable: msg => new Error(msg) },
    ProgressLocation: { Notification: 1 },
    l10n: { t: (message, value) => message.replace('{0}', value) },
    commands: {
      registerCommand: (key, handler) => { commands.set(key, handler); return disposable; },
      executeCommand: async () => {},
    },
    window: {
      registerTreeDataProvider: (_, value) => { tree = value; return disposable; },
      showInputBox: async () => inputs.shift(),
      showQuickPick: async items => items[choices.shift()],
      showWarningMessage: async (_, options, action) => action,
      showErrorMessage: message => errors.push(message),
      withProgress: (_, task) => task({}, { onCancellationRequested: () => disposable }),
    },
    workspace: {
      workspaceFolders: folders, textDocuments: [],
      getConfiguration: () => ({ get: (_, defaultValue) => defaultValue }),
      onDidChangeConfiguration: () => disposable,
      onDidChangeWorkspaceFolders: handler => { onChange = handler; return disposable; },
      registerFileSystemProvider: (_, value) => { provider = value; return disposable; },
      updateWorkspaceFolders: (start, count, ...added) => {
        const removed = folders.splice(start, count, ...added);
        folders.forEach((f, index) => { f.index = index; });
        onChange({ added, removed });
        return true;
      },
    },
  };
  for (const file of ['extension', 'profiles', 'provider']) delete require.cache[require.resolve('../out/' + file)];
  const load = Module._load;
  try {
    Module._load = function (id, ...args) {
      return id === 'vscode' ? api : load.call(this, id, ...args);
    };
    require('../out/extension').activate(context);
  } finally { Module._load = load; }
  t.after(() => context.subscriptions.forEach(subscription => subscription.dispose()));
  return { context, commands, folders, inputs, choices, errors, provider, events, tree, secrets, state, api };
}

test('all commands activate, cancelling the wizard saves nothing and disconnected reads fail', async t => {
  const { commands, state, provider, errors } = environment(t);
  for (const { command } of manifest.contributes.commands) assert.ok(commands.has(command));
  await commands.get('nsftp.connect')();
  assert.equal(state.size, 0);
  assert.deepEqual(errors, []);
  await assert.rejects(provider.readFile({ authority: 'forged', path: '/test' }), /Disconnected/);
});

test('host pins survive reconnects and a changed key is rejected', async t => {
  const { context } = environment(t);
  const { verifyHost } = require('../out/profiles');
  const profile = { host: 'server', port: 22 };
  const signal = new AbortController().signal;
  assert.equal(await verifyHost(context, profile, 'SHA256:first', signal), true);
  assert.equal(await verifyHost(context, profile, 'SHA256:first', signal), true);
  await assert.rejects(verifyHost(context, profile, 'SHA256:changed', signal), /Host key changed/);
  assert.equal(await verifyHost(context, { ...profile, port: 2022 }, 'SHA256:another', signal), true);
});

test('two servers, separate files, opt-in secrets, dirty editors and disconnect', {
  skip: process.platform !== 'linux' && 'Requires the OpenSSH SFTP subsystem on Linux',
  timeout: 20000,
}, async t => {
  const env = environment(t);
  const { commands, folders, state, secrets, provider, errors, events, tree, api } = env;
  const first = await startServer(t);
  const second = await startServer(t);
  async function add(server, label, save) {
    const { host, port, username, root } = server.profile;
    env.inputs.push(host, String(port), username, root, label, server.password);
    env.choices.push(0, 0, save ? 1 : 0);
    await commands.get('nsftp.newProfile')();
    assert.deepEqual(errors, []);
    assert.ok(!JSON.stringify([...state]).includes(server.password));
  }
  await add(first, 'A', true);
  await add(second, 'B', false);
  assert.equal(folders.length, 2);
  assert.equal(secrets.size, 1);
  assert.equal(secrets.get('credential.' + folders[0].uri.authority), first.password);
  const [a, b] = folders.map(f => f.uri.with({ path: '/file.txt' }));
  assert.notEqual(a.authority, b.authority);
  for (const [uri, text] of [[a, 'alpha'], [b, 'beta']]) {
    await provider.writeFile(uri, Buffer.from(text), { create: true, overwrite: false });
    assert.equal((await provider.readFile(uri)).toString(), text);
  }
  assert.equal(events.filter(e => e.type === api.FileChangeType.Created).length, 2);
  assert.equal(await fs.readFile(join(first.root, 'file.txt'), 'utf8'), 'alpha');
  assert.equal(await fs.readFile(join(second.root, 'file.txt'), 'utf8'), 'beta');
  await assert.rejects(provider.rename(a, b, { overwrite: true }), /across servers/);
  api.workspace.textDocuments.push({ uri: a, isDirty: true });
  await commands.get('nsftp.disconnect')(tree.getChildren()[0]);
  assert.match(errors.pop(), /modified files/);
  assert.equal(folders.length, 2);
  api.workspace.textDocuments.length = 0;
  await commands.get('nsftp.disconnect')(tree.getChildren()[0]);
  await assert.rejects(provider.readFile(a), /Disconnected/);
  assert.equal((await provider.readFile(b)).toString(), 'beta');
  await commands.get('nsftp.connect')(tree.getChildren()[0]);
  assert.equal((await provider.readFile(a)).toString(), 'alpha');
  await commands.get('nsftp.disconnect')(tree.getChildren()[0]);
  await commands.get('nsftp.removeProfile')(tree.getChildren()[0]);
  assert.equal(secrets.size, 0);
  assert.equal(folders.length, 1);
  assert.deepEqual(errors, []);
});
