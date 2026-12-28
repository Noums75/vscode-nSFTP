'use strict';

// Standalone GitHub release asset. Requires Node.js 22+ and the VS Code CLI.
const { createHash } = require('node:crypto');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

const releases = 'https://api.github.com/repos/Noums75/vscode-nSFTP/releases';

// Both the VS Code updater and this standalone installer use this exact code.
// A release supplies numeric asset IDs, never the URLs we should contact.
const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function isNewer(candidate, current) {
  if (!stable.test(candidate) || !stable.test(current)) return false;
  const before = current.split('.').map(BigInt);
  const after = candidate.split('.').map(BigInt);
  for (let i = 0; i < 3; i++) {
    if (after[i] !== before[i]) return after[i] > before[i];
  }
  return false;
}

async function download(path, maxBytes, fetchImpl, signal) {
  signal?.throwIfAborted();
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timeout = setTimeout(abort, 60000);
  signal?.addEventListener('abort', abort, { once: true });
  try {
    const response = await fetchImpl(releases + path, {
      headers: {
        'User-Agent': 'nsftp-updates',
        Accept: path === '/latest' ? 'application/vnd.github+json' : 'application/octet-stream',
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('GitHub returned HTTP ' + response.status);
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of response.body) {
      controller.signal.throwIfAborted();
      size += chunk.length;
      if (size > maxBytes) throw new Error('Download too large');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

async function findUpdate(current, fetchImpl = fetch, signal) {
  const metadata = await download('/latest', 1024 * 1024, fetchImpl, signal);
  const release = JSON.parse(metadata.toString());
  const version = typeof release.tag_name === 'string' && release.tag_name.startsWith('v')
    ? release.tag_name.slice(1) : '';
  if (release.draft || release.prerelease || !stable.test(version)) {
    throw new Error('Expected a stable nSFTP release');
  }
  if (!isNewer(version, current)) return;
  const filename = 'nsftp-' + version + '.vsix';
  const asset = name => {
    const matches = release.assets.filter(a => a.name === name);
    if (matches.length !== 1 || !Number.isSafeInteger(matches[0].id) || matches[0].id < 1) {
      throw new Error('Missing or ambiguous GitHub asset: ' + name);
    }
    return '/assets/' + matches[0].id;
  };
  const manifestPath = asset('SHA256SUMS');
  const vsixPath = asset(filename);
  async function verifiedBytes() {
    const manifest = (await download(manifestPath, 65536, fetchImpl, signal)).toString();
    const lines = manifest.split(/\r?\n/).filter(line => line.slice(64) === '  ' + filename);
    if (lines.length !== 1) throw new Error('Missing or ambiguous SHA-256 checksum');
    const vsix = await download(vsixPath, 32 * 1024 * 1024, fetchImpl, signal);
    const digest = createHash('sha256').update(vsix).digest('hex');
    if (lines[0].slice(0, 64) !== digest) {
      throw new Error('SHA-256 verification failed. Installation cancelled.');
    }
    return vsix;
  }
  return { version, filename, verifiedBytes };
}

async function install(fetchImpl = fetch, run = spawnSync) {
  const update = await findUpdate('0.0.0', fetchImpl);
  if (!update) throw new Error('No stable release available.');
  const { filename } = update;
  const vsix = await update.verifiedBytes();
  const dir = await mkdtemp(join(tmpdir(), 'nsftp-'));
  try {
    const file = join(dir, filename);
    await writeFile(file, vsix, { flag: 'wx' });
    // The Windows launcher is a .cmd file. Quote paths and prevent variable expansion.
    const windows = process.platform === 'win32';
    if (windows && /["%!\r\n]/.test(file)) throw new Error('Unsafe Windows temporary directory');
    const result = run(windows ? 'code.cmd' : 'code', [
      '--install-extension', windows ? '"' + file + '"' : file, '--force',
    ], { shell: windows, stdio: 'inherit' });
    if (result.error || result.status !== 0) throw new Error('Installation failed. Is code on your PATH?');
    console.log('Installed ' + filename + '. Reload VS Code to use nSFTP.');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

if (require.main === module) {
  install().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
module.exports = { install, findUpdate, isNewer };
