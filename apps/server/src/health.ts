import { PROTOCOL_VERSION } from '@fch/protocol';
import pkg from '../package.json' with { type: 'json' };
import { serverWorldVersion } from './world';

export const SERVICE_NAME = '@fch/server';

/**
 * Server version: the deployed commit (`GIT_SHA`, set by the image build and the production
 * compose file) when there is one, else the package version (local runs).
 */
export function serverVersion(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  return env.GIT_SHA?.trim() || pkg.version;
}

export interface HealthInfo {
  status: 'ok';
  service: string;
  version: string;
  protocolVersion: number;
  /**
   * What a joining client's world must match (#149), next to `protocolVersion`, so a tool without
   * the game's code (the smoke test) can host and join.
   */
  worldgenVersion: number;
  worldContentHash: string;
  uptimeSeconds: number;
}

export function healthInfo(version: string, startedAtMs: number, nowMs: number): HealthInfo {
  return {
    status: 'ok',
    service: SERVICE_NAME,
    version,
    protocolVersion: PROTOCOL_VERSION,
    ...serverWorldVersion(),
    uptimeSeconds: Math.max(0, Math.round((nowMs - startedAtMs) / 1000)),
  };
}
