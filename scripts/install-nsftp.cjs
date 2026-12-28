'use strict';

// Standalone GitHub release asset. Requires Node.js 22+ and the VS Code CLI.
const { createHash } = require('node:crypto');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

const releases = 'https://api.github.com/repos/Noums75/vscode-nSFTP/releases';

async function download(path, maxBytes, fetchImpl) {
  const response = await fetchImpl(releases + path, {
    headers: {
      'User-Agent': 'nsftp-installer',
      Accept: path === '/latest' ? 'application/vnd.github+json' : 'application/octet-stream',
    },
    signal: AbortSignal.timeout(60000),
  });
  if (!response.ok) throw new Error('GitHub returned HTTP ' + response.status);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('Download too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function latest(fetchImpl = fetch) {
  const release = JSON.parse((await download('/latest', 1024 * 1024, fetchImpl)).toString());
  if (release.draft || release.prerelease || !/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(release.tag_name)) {
    throw new Error('Expected a stable nSFTP release');
  }
  const filename = 'nsftp-' + release.tag_name.slice(1) + '.vsix';
  const asset = (name, limit) => {
    const matches = release.assets.filter(a => a.name === name);
    if (matches.length !== 1 || !Number.isSafeInteger(matches[0].id) || matches[0].id < 1) {
      throw new Error('Missing or ambiguous GitHub asset: ' + name);
    }
    return download('/assets/' + matches[0].id, limit, fetchImpl);
  };

  const manifest = (await asset('SHA256SUMS', 65536)).toString();
  const lines = manifest.split(/\r?\n/).filter(line => line.slice(64) === '  ' + filename);
  const vsix = await asset(filename, 32 * 1024 * 1024);
  const digest = createHash('sha256').update(vsix).digest('hex');
  if (lines.length !== 1 || lines[0].slice(0, 64) !== digest) {
    throw new Error('SHA-256 verification failed. Installation cancelled.');
  }
  return { filename, vsix };
}

async function install(fetchImpl = fetch, run = spawnSync) {
  const { filename, vsix } = await latest(fetchImpl);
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
module.exports = { install };
