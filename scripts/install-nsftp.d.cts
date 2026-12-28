export interface Update {
  version: string;
  filename: string;
  verifiedBytes(): Promise<Buffer>;
}
export function findUpdate(current: string, fetchImpl?: typeof fetch, signal?: AbortSignal): Promise<Update | undefined>;
export function isNewer(candidate: string, current: string): boolean;
