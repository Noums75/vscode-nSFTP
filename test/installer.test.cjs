'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync, existsSync } = require('node:fs');
const { install } = require('../scripts/install-nsftp.cjs');

const name = 'nsftp-1.2.3.vsix';
const digest = createHash('sha256').update('archive').digest('hex');
const assets = [{ name, id: 1 }, { name: 'SHA256SUMS', id: 2 }];
const line = digest + '  ' + name + '\n';

function github({ release = {}, checksum = line, bytes = 'archive' } = {}) {
  const responses = {
    latest: JSON.stringify({ tag_name: 'v1.2.3', assets, ...release }),
    'assets/1': bytes,
    'assets/2': checksum,
  };
  return async url => {
    const prefix = 'https://api.github.com/repos/Noums75/vscode-nSFTP/releases/';
    assert.ok(url.startsWith(prefix));
    return new Response(responses[url.slice(prefix.length)]);
  };
}

test('standalone installer checks the exact asset, invokes code and cleans up', async () => {
  let file;
  await install(github(), (command, args) => {
    assert.equal(command, process.platform === 'win32' ? 'code.cmd' : 'code');
    assert.equal(args[0], '--install-extension');
    file = args[1].replace(/^"|"$/g, '');
    assert.equal(readFileSync(file, 'utf8'), 'archive');
    return { status: 0 };
  });
  assert.equal(existsSync(file), false);
});

test('rejects invalid versions, ambiguous assets, bad digests and failed installations', async () => {
  let called = false;
  for (const change of [
    { release: { tag_name: '../evil' } }, { release: { prerelease: true } },
    { release: { assets: [] } }, { release: { assets: [...assets, assets[0]] } },
    { checksum: line + line }, { checksum: line.replace(name, 'other.vsix') }, { bytes: 'corrupted' },
  ]) {
    await assert.rejects(install(github(change), () => { called = true; }));
  }
  assert.equal(called, false);
  await assert.rejects(install(github(), () => ({ status: 1 })), /Installation failed/);
});
