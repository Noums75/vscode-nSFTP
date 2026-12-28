'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { RemoteFiles, absolutePath, status } = require('../out/files');

const directory = { isDirectory: () => true };
const file = { isDirectory: () => false, isFile: () => true, mode: 0o640 };

function mount(overrides) {
  return RemoteFiles.open({
    realpath: (path, done) => done(undefined, path),
    lstat: (path, done) => done(undefined, path === '/app' ? directory : file),
    ...overrides,
  }, '/app/', false, 32);
}

test('mount paths reject traversal, ambiguous segments, NUL and Windows separators', () => {
  for (const invalid of ['', 'relative', '/..', '/a/../b', '/a/./b', '/a//b', '/a\0b', '/a\\b']) {
    assert.throws(() => absolutePath(invalid), { code: 'UnsafePath' });
  }
  assert.equal(absolutePath('/a/b/'), '/a/b');
  assert.equal(absolutePath('/'), '/');
});

test('untrusted directory entries cannot expand a recursive operation outside its parent', async () => {
  const files = await mount({
    readdir: (_, done) => done(undefined, ['.', '..', '/file', 'a/b', '../escape', 'ok'].map(filename => ({ filename }))),
  });
  assert.deepEqual(await files.readDirectory('/'), [{ filename: 'ok' }]);
});

test('permission failures are never treated as missing files', async () => {
  const files = await mount({
    lstat: (path, done) => path === '/app' ? done(undefined, directory) : done({ code: 3 }),
  });
  await assert.rejects(files.writeFile('/file', Buffer.alloc(1), { create: true, overwrite: true }),
    error => status(error) === 'NoPermissions');
  assert.equal(status({ code: 2 }), 'FileNotFound');
  assert.equal(status({ code: 7 }), 'Unavailable');
});

test('interrupted OpenSSH write cleans up only its own temporary file and never replaces the target', async () => {
  const actions = [];
  let temp;
  const files = await mount({
    _extensions: { 'posix-rename@openssh.com': '1' },
    open: (path, flag, mode, done) => {
      temp = path;
      assert.match(path, /^\/app\/\.nsftp-[a-f0-9-]+\.tmp$/);
      assert.equal(flag, 'wx');
      assert.equal(mode, 0o600);
      done(undefined, Buffer.from('handle'));
    },
    write: (...args) => args.at(-1)(new Error('disk full')),
    close: (_, done) => { actions.push('close'); done(); },
    unlink: (path, done) => { actions.push(path); done(); },
    ext_openssh_rename: () => actions.push('replaced'),
  });
  await assert.rejects(files.writeFile('/file', Buffer.from('abc'), { overwrite: true }), /disk full/);
  assert.deepEqual(actions, ['close', temp]);
});

test('plain SFTP saves in place and refuses destructive overwrite-by-rename', async () => {
  const writes = [];
  const files = await mount({
    writeFile: (path, data, options, done) => { writes.push([path, data.toString(), options.flag]); done(); },
  });
  await files.writeFile('/file', Buffer.from('abc'), { overwrite: true });
  assert.deepEqual(writes, [['/app/file', 'abc', 'w']]);
  await assert.rejects(files.rename('/file', '/target', true), { code: 'UnsupportedRename' });
});

test('a growing file cannot bypass the read limit and its handle is closed', async () => {
  let closed = false;
  const files = await mount({
    open: (_, flag, done) => done(undefined, Buffer.from('handle')),
    read: (_, buffer, start, length, offset, done) => done(undefined, length),
    close: (_, done) => { closed = true; done(); },
  });
  await assert.rejects(files.readFile('/file'), { code: 'TooLarge' });
  assert.equal(closed, true);
});
