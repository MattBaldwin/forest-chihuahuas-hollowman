import { PROTOCOL_VERSION } from '@fch/protocol';
import pkg from '../package.json' with { type: 'json' };

export const SERVICE_NAME = '@fch/server';

/** Server version: the package version, plus the git commit when the build provides one. */
export function serverVersion(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const sha = env.GIT_SHA?.trim();
  return sha ? `${pkg.version}+${sha.slice(0, 12)}` : pkg.version;
}

export interface HealthInfo {
  status: 'ok';
  service: string;
  version: string;
  protocolVersion: number;
  uptimeSeconds: number;
}

export function healthInfo(version: string, startedAtMs: number, nowMs: number): HealthInfo {
  return {
    status: 'ok',
    service: SERVICE_NAME,
    version,
    protocolVersion: PROTOCOL_VERSION,
    uptimeSeconds: Math.max(0, Math.round((nowMs - startedAtMs) / 1000)),
  };
}
