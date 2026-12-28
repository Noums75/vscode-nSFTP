import { createHash } from 'node:crypto';
import { Client, type ConnectConfig, type HostVerifier } from 'ssh2';
import { RemoteFiles } from './files';

export interface Profile {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  root: string;
  readOnly: boolean;
  auth: 'password' | 'key' | 'agent';
  keyPath?: string;
}

export function endpoint(profile: Profile) {
  const host = profile.host.toLowerCase();
  return (host.includes(':') ? '[' + host + ']' : host) + ':' + profile.port;
}

export type Credentials = Pick<ConnectConfig, 'password' | 'privateKey' | 'passphrase' | 'agent'>;

export interface Session {
  files: RemoteFiles;
  close(): void;
}

export interface SessionOptions {
  signal: AbortSignal;
  maxBytes: number;
  verify: (fingerprint: string) => Promise<boolean>;
  onLost: () => void;
}

export function connect(profile: Profile, credentials: Credentials, options: SessionOptions): Promise<Session> {
  const { signal, verify, onLost, maxBytes } = options;
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const client = new Client();
    let state: 'connecting' | 'ready' | 'closed' = 'connecting';

    function stop(error?: unknown) {
      if (state === 'closed') return;
      const previous = state;
      state = 'closed';
      clearTimeout(timeout);
      signal.removeEventListener('abort', abort);
      if (error) client.destroy();
      else client.end();
      if (previous === 'connecting') reject(error);
      else if (error) onLost();
    }

    const abort = () => stop(signal.reason);
    const closed = () => stop(new Error('SSH connection closed'));
    const timeout = setTimeout(() => stop(new Error('SFTP session timeout')), 90_000);
    signal.addEventListener('abort', abort, { once: true });
    client.on('error', stop);
    client.once('close', closed);
    client.once('end', closed);
    client.once('ready', () => {
      client.setNoDelay(true);
      client.sftp((error, sftp) => {
        if (error) return stop(error);
        sftp.on('error', stop);
        sftp.once('close', closed);
        RemoteFiles.open(sftp, profile.root, profile.readOnly, maxBytes).then(files => {
          if (state !== 'connecting') return;
          clearTimeout(timeout);
          signal.removeEventListener('abort', abort);
          state = 'ready';
          resolve({ files, close: () => stop() });
        }, stop);
      });
    });

    // ssh2 interprets a return value synchronously. Do not return the Promise:
    // authentication must wait for the user's fingerprint decision.
    const hostVerifier: HostVerifier = (key, done) => {
      const digest = createHash('sha256').update(key).digest('base64').replace(/=+$/, '');
      verify('SHA256:' + digest).then(accepted => {
        if (state !== 'closed') done(accepted);
      }, stop);
    };

    try {
      client.connect({
        ...credentials,
        host: profile.host,
        port: profile.port,
        username: profile.username,
        hostVerifier,
        readyTimeout: 75_000,
        keepaliveInterval: 15_000,
        keepaliveCountMax: 3,
      });
    } catch (error) {
      stop(error);
    }
  });
}
