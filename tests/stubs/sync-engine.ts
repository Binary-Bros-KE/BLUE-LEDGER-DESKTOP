// Stand-in for src/main/services/sync-engine.ts: the one call the approval services make before deciding
// (asking the cloud whether another device already decided). Tests run offline, so nothing has.
export async function assertNotAlreadyDecidedRemotely(_entity: string, _id: string, _expectedStatus: string): Promise<void> {}

// Tests are never activated against a cloud: every cloud call is "offline", and ids are this PC's own.
export function getCloudIdentity(): { tenantId: string; deviceId: string } | null {
  return null;
}

export function resolveCloudRef(_entity: string, value: unknown): unknown {
  return value;
}

export function resolveLocalRef(_entity: string, value: unknown): unknown {
  return value;
}
