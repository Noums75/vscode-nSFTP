'use strict';

const { Server, utils } = require('ssh2');
const { spawn } = require('node:child_process');
const { generateKeyPairSync, randomBytes, createHash } = require('node:crypto');
const { once } = require('node:events');
const { mkdtemp, rm, mkdir, realpath } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

function keyPair() {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return privateKey.export({ type: 'sec1', format: 'pem' });
}

// An ephemeral SSH listener bound exclusively to loopback. The Linux tests use
// OpenSSH's real SFTP subsystem without starting sshd or needing a system account.
async function startServer(t) {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'nsftp-test-')));
  const root = join(dir, 'root');
  await mkdir(root);
  const hostKey = keyPair();
  const hostBytes = utils.parseKey(hostKey).getPublicSSH();
  const fingerprint = 'SHA256:' + createHash('sha256').update(hostBytes).digest('base64').replace(/=+$/, '');
  const privateKey = keyPair();
  const userKey = utils.parseKey(privateKey);
  const password = randomBytes(32).toString('hex');
  const clients = new Set();
  const server = new Server({ hostKeys: [hostKey] }, client => {
    clients.add(client);
    client.setNoDelay(true);
    client.on('close', () => clients.delete(client));
    client.on('error', () => client.end());
    client.on('authentication', ctx => {
      if (ctx.username === 'tester') {
        if (ctx.method === 'password' && ctx.password === password) return ctx.accept();
        if (ctx.method === 'publickey' && userKey.getPublicSSH().equals(ctx.key.data)
          && (!ctx.signature || userKey.verify(ctx.blob, ctx.signature) === true)) return ctx.accept();
      }
      ctx.reject(['password', 'publickey']);
    });
    client.on('session', accept => {
      accept().on('subsystem', (start, reject, info) => {
        if (info.name !== 'sftp') return reject();
        const stream = start();
        const child = spawn('/usr/lib/openssh/sftp-server', [], { cwd: root });
        stream.pipe(child.stdin);
        child.stdout.pipe(stream);
        child.stdin.on('error', () => stream.end());
        stream.on('close', () => child.kill());
      });
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const disconnect = () => { for (const client of clients) client.end(); };
  t.after(async () => {
    disconnect();
    await new Promise(resolve => server.close(resolve));
    await rm(dir, { recursive: true, force: true });
  });
  const profile = {
    host: '127.0.0.1', port: server.address().port, username: 'tester',
    auth: 'password', root, readOnly: false, name: 'Test host', id: 'test',
  };
  return { dir, root, profile, password, privateKey, fingerprint, disconnect };
}

module.exports = { startServer };
