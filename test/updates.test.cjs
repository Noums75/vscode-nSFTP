'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const fs = require('node:fs/promises');
const { buffer } = require('node:stream/consumers');
const { createHash } = require('node:crypto');
const { ZipFile } = require('yazl');
const { findUpdate, isNewer } = require('../scripts/install-nsftp.cjs');
const { registerUpdates, verifyManifest } = require('../out/updates');
const manifest = require('../package.json');

const toggle = 'workbench.extensions.action.toggleAutoUpdateForExtension';
const id = manifest.publisher + '.' + manifest.name;
const version = '2.0.0';

async function vsix(pkg = { ...manifest, version }) {
  const zip = new ZipFile();
  zip.addBuffer(Buffer.from(JSON.stringify(pkg)), 'extension/package.json');
  zip.end();
  return buffer(zip.outputStream);
}

async function setup(t, config = {}) {
  const root = await fs.mkdtemp(join(tmpdir(), 'nsftp-updates-'));
  const storage = join(root, 'User', 'globalStorage', id);
  const registry = join(root, 'extensions.json');
  const record = {
    identifier: { id: id.toLowerCase() }, version: manifest.version,
    metadata: { pinned: config.pinned ?? true, source: 'vsix' },
  };
  const save = () => fs.writeFile(registry, JSON.stringify([record]));
  if (!config.missing) await save();
  const state = new Map();
  const context = {
    extension: { id, packageJSON: manifest }, extensionPath: join(root, 'extension'),
    extensionMode: 1, globalStorageUri: { fsPath: storage }, subscriptions: [],
    globalState: { get: key => state.get(key), update: (key, value) => state.set(key, value) },
  };
  const events = { commands: [], messages: [], requests: [], errors: [], timers: new Map() };
  const nativeTimeout = setTimeout;
  t.mock.method(global, 'setTimeout', (callback, ms, ...args) => {
    if (![3000, 3600000].includes(ms)) return nativeTimeout(callback, ms, ...args);
    const handle = nativeTimeout(callback, ms, ...args);
    events.timers.set(ms, callback);
    return handle;
  });

  const bytes = await vsix();
  const hash = createHash('sha256').update(bytes).digest('hex');
  const name = 'nsftp-' + version + '.vsix';
  t.mock.method(global, 'fetch', async (url, { signal }) => {
    events.requests.push(url);
    if (config.fetch) return config.fetch(signal);
    assert.ok(url.startsWith('https://api.github.com/repos/Noums75/vscode-nSFTP/releases/'));
    if (url.endsWith('/latest')) return new Response(JSON.stringify({
      tag_name: 'v' + (config.version || version), assets: [{ name, id: 1 }, { name: 'SHA256SUMS', id: 2 }],
    }));
    if (url.endsWith('/assets/2')) return new Response(hash + '  ' + name + '\n');
    return new Response(config.corrupt ? Buffer.from('tampered') : bytes);
  });

  const disposable = { dispose() {} };
  const api = {
    Uri: { file: fsPath => ({ fsPath, scheme: 'file' }) },
    ExtensionMode: { Production: 1 },
    l10n: { t: (message, value) => message.replace('{0}', value) },
    commands: {
      getCommands: async () => [toggle],
      registerCommand: (_, check) => { events.check = check; return disposable; },
      executeCommand: async (command, arg) => {
        events.commands.push(command);
        if (command === toggle) {
          assert.equal(arg, id);
          record.metadata.pinned = !record.metadata.pinned;
        } else {
          assert.equal(command, 'workbench.extensions.installExtension');
          assert.equal(arg.scheme, 'file');
          assert.deepEqual(await fs.readFile(arg.fsPath), bytes);
          events.file = arg.fsPath;
          record.version = version;
          record.metadata.pinned = true;
        }
        await save();
      },
    },
    workspace: {
      getConfiguration: key => ({ get: (_, fallback) =>
        key === 'extensions' ? (config.global ?? true) : (config.auto ?? fallback) }),
      onDidChangeConfiguration: callback => {
        events.setAuto = value => {
          config.auto = value;
          callback({ affectsConfiguration: key => key === 'nsftp.updates.autoUpdate' });
        };
        return disposable;
      },
    },
    window: {
      showInformationMessage: async msg => { events.messages.push(msg); },
      showErrorMessage: async msg => { events.errors.push(msg); },
    },
  };
  registerUpdates(context, api);
  t.after(async () => {
    for (const item of context.subscriptions) item.dispose();
    await fs.rm(root, { recursive: true, force: true });
  });
  return events;
}

test('updates are on by default and a workspace cannot opt users in', () => {
  const setting = manifest.contributes.configuration.properties['nsftp.updates.autoUpdate'];
  assert.equal(setting.type, 'boolean');
  assert.equal(setting.scope, 'application');
  assert.equal(setting.default, true);
  assert.ok(manifest.activationEvents.includes('onStartupFinished'));
});

test('updates compare stable versions numerically and skip older or identical releases', async () => {
  assert.ok(isNewer('1.10.0', '1.9.4'));
  for (const other of ['1.1.0', '1.0.0', '1.2.0-beta.2', '../2.0.0', '02.0.0']) {
    assert.equal(isNewer(other, '1.1.0'), false);
  }
  for (const tag_name of ['v1.0.0', 'v1.1.0']) {
    const fetchImpl = async () => new Response(JSON.stringify({ tag_name }));
    assert.equal(await findUpdate('1.1.0', fetchImpl), undefined);
  }
});

test('a publisher, name or version mismatch blocks installation even with valid bytes', async () => {
  for (const pkg of [{ ...manifest, version, publisher: 'other' },
    { ...manifest, version, name: 'other' }, manifest]) {
    await assert.rejects(verifyManifest(await vsix(pkg), id, version), /identity or version/);
  }
});

test('startup checks, verified update, native checkbox after each VSIX, hourly check and no forced reload', async t => {
  const env = await setup(t);
  await env.timers.get(3000)();
  assert.deepEqual(env.errors, []);
  assert.deepEqual(env.commands, [toggle, 'workbench.extensions.installExtension', toggle]);
  assert.match(env.messages[0], /Reload VS Code/);
  await assert.rejects(fs.access(env.file), { code: 'ENOENT' });
  assert.equal(env.requests.length, 3);
  await env.timers.get(3600000)();
  assert.equal(env.requests.length, 4);
  assert.equal(env.commands.length, 3);
});

for (const opts of [{ pinned: false }, { missing: true }, { global: 'off' }, { global: false }]) {
  test('never blindly flip the native checkbox ' + JSON.stringify(opts), async t => {
    const env = await setup(t, { ...opts, version: manifest.version });
    await env.timers.get(3000)();
    assert.deepEqual(env.commands, []);
    assert.deepEqual(env.messages, []);
  });
}

test('disabled means no startup request, manual checks ask before installing, enabling takes effect live', async t => {
  const env = await setup(t, { auto: false });
  assert.equal(env.timers.size, 0);
  assert.equal(env.requests.length, 0);
  await env.check();
  assert.match(env.messages[0], /Install nSFTP/);
  assert.equal(env.requests.length, 1);
  assert.deepEqual(env.commands, []);
  env.setAuto(true);
  await env.timers.get(3000)();
  assert.ok(env.commands.includes('workbench.extensions.installExtension'));
});

test('one corrupt download cannot install or duplicate concurrent requests', async t => {
  const env = await setup(t, { corrupt: true, pinned: false });
  await Promise.all([env.check(), env.check()]);
  assert.equal(env.requests.length, 3);
  assert.deepEqual(env.commands, []);
  assert.equal(env.errors.length, 1);
});

test('disabling auto update immediately aborts the pending check', async t => {
  const started = Promise.withResolvers();
  const env = await setup(t, {
    pinned: false,
    fetch: signal => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
      started.resolve(signal);
    }),
  });
  const task = env.timers.get(3000)();
  const signal = await started.promise;
  env.setAuto(false);
  await task;
  assert.ok(signal.aborted);
  assert.deepEqual(env.commands, []);
  assert.deepEqual(env.errors, []);
  assert.equal(env.timers.has(3600000), false);
});
