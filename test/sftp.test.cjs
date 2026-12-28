'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { join } = require('node:path');
const { connect } = require('../out/session');
const { startServer } = require('./server.cjs');

const linux = { skip: process.platform !== 'linux' && 'Requires the OpenSSH SFTP subsystem on Linux', timeout: 20000 };

function login(server, overrides = {}, credentials = { password: server.password }) {
  return connect(server.profile, credentials, {
    signal: AbortSignal.timeout(10000), maxBytes: 1024,
    verify: async fingerprint => fingerprint === server.fingerprint,
    onLost: () => assert.fail('Unexpected disconnect'),
    ...overrides,
  });
}

test('SSH rejects an untrusted key before authentication, invalid credentials and cancelled logins', async t => {
  const server = await startServer(t);
  let presented;
  await assert.rejects(login(server, { verify: async key => { presented = key; return false; } }), /verification failed/i);
  assert.equal(presented, server.fingerprint);
  await assert.rejects(login(server, {}, { password: 'wrong' }), /authentication methods failed/);
  await assert.rejects(login(server, { signal: AbortSignal.abort() }), { name: 'AbortError' });
});

test('password login, Explorer CRUD, binary content, permissions and overwrite policy', linux, async t => {
  const server = await startServer(t);
  const { files, close } = await login(server);
  try {
    await files.createDirectory('/example');
    const file = '/example/été #1.txt';
    const disk = join(server.root, file);
    const bytes = Buffer.from([0, 1, 150, 255]);
    await assert.rejects(files.writeFile(file, bytes, { create: false, overwrite: true }), { code: 'FileNotFound' });
    assert.equal(await files.writeFile(file, bytes, { create: true, overwrite: false }), 'created');
    assert.deepEqual(await files.readFile(file), bytes);
    await assert.rejects(files.writeFile(file, Buffer.alloc(0), { create: true, overwrite: false }), { code: 'FileExists' });
    await fs.chmod(disk, 0o750);
    assert.equal(await files.writeFile(file, Buffer.from('second'), { create: false, overwrite: true }), 'changed');
    assert.equal(await fs.readFile(disk, 'utf8'), 'second');
    assert.equal((await fs.stat(disk)).mode & 0o777, 0o750);
    assert.deepEqual((await files.readDirectory('/example')).map(item => item.filename), ['été #1.txt']);
    await files.rename(file, '/example/moved', false);
    await files.writeFile(file, Buffer.alloc(0), { create: true, overwrite: true });
    assert.equal((await files.stat(file)).size, 0);
    await assert.rejects(files.rename('/example/moved', file, false), { code: 'FileExists' });
    await files.rename('/example/moved', file, true);
    assert.equal((await files.readFile(file)).toString(), 'second');
    await assert.rejects(files.delete('/example', false));
    await files.delete('/example', true);
    assert.deepEqual(await fs.readdir(server.root), []);
  } finally { close(); }
});

test('private key login, link safety, size limits and disconnection events', linux, async t => {
  const server = await startServer(t);
  const outside = join(server.dir, 'outside');
  await fs.mkdir(outside);
  await fs.writeFile(join(outside, 'keep'), 'safe');
  await fs.mkdir(join(server.root, 'inside'));
  await fs.symlink(outside, join(server.root, 'inside/link'));
  await fs.writeFile(join(server.root, 'large'), Buffer.alloc(1025));
  const { promise: lost, resolve: onLost } = Promise.withResolvers();
  const { files, close } = await login(server, { onLost }, { privateKey: server.privateKey });
  try {
    await assert.rejects(files.readFile('/inside/link/keep'), { code: 'UnsafePath' });
    await assert.rejects(files.writeFile('/inside/link', Buffer.alloc(1), { create: true, overwrite: true }), { code: 'UnsafePath' });
    await assert.rejects(files.delete('/', true), { code: 'NoPermissions' });
    await assert.rejects(files.rename('/inside', '/', true), { code: 'NoPermissions' });
    await assert.rejects(files.readFile('/large'), { code: 'TooLarge' });
    await files.delete('/inside', true);
    assert.equal(await fs.readFile(join(outside, 'keep'), 'utf8'), 'safe');
    server.disconnect();
    await lost;
  } finally { close(); }
});

test('read-only access rejects every mutation and leaves files untouched', linux, async t => {
  const server = await startServer(t);
  server.profile.readOnly = true;
  await fs.writeFile(join(server.root, 'keep'), 'abc');
  const { files, close } = await login(server);
  try {
    assert.equal((await files.readFile('/keep')).toString(), 'abc');
    const blocked = { code: 'ReadOnly' };
    await assert.rejects(files.delete('/keep', false), blocked);
    await assert.rejects(files.rename('/keep', '/other', true), blocked);
    await assert.rejects(files.createDirectory('/dir'), blocked);
    await assert.rejects(files.writeFile('/keep', Buffer.from('x'), { create: true, overwrite: true }), blocked);
    assert.equal(await fs.readFile(join(server.root, 'keep'), 'utf8'), 'abc');
  } finally { close(); }
});
