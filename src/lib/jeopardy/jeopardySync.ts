import type { JeopardyEventPing, JeopardyViewerState } from './types.ts'

export type SyncCursor = {
  stateVersion: number
  phase: string
}

export type SyncUpdateReason = 'live' | 'catch-up'

/** Matches @aws-amplify/api-graphql CONNECTION_STATE_CHANGE Hub event name. */
export const API_CONNECTION_STATE_EVENT = 'ConnectionStateChange'

export function isDisconnectedApiConnectionState(
  connectionState: string | undefined,
): boolean {
  return (
    connectionState === 'Disconnected' ||
    connectionState === 'Connecting' ||
    connectionState === 'ConnectionDisrupted' ||
    connectionState === 'ConnectionDisruptedPendingNetwork'
  )
}

/** Subscribe-first buffer: refetch if any ping is newer than the snapshot version. */
export function bufferRequiresRefetch(
  buffer: readonly JeopardyEventPing[],
  snapshotVersion: number,
): boolean {
  return buffer.some((ping) => ping.stateVersion > snapshotVersion)
}

export function maxBufferedVersion(
  buffer: readonly JeopardyEventPing[],
): number {
  return buffer.reduce((max, ping) => Math.max(max, ping.stateVersion), 0)
}

/** Never roll viewer state backwards on stale snapshots or races. */
export function mergeViewerState(
  current: JeopardyViewerState | null,
  incoming: JeopardyViewerState,
): JeopardyViewerState {
  if (!current) return incoming
  if (incoming.stateVersion >= current.stateVersion) return incoming
  return current
}

/** Effects fire only on forward version bumps with a phase change (not initial hydrate). */
export function shouldRunForwardEffects(
  previous: SyncCursor | null,
  next: SyncCursor,
  options: { hydrated: boolean; reason: SyncUpdateReason },
): boolean {
  if (options.reason !== 'live') return false
  if (!options.hydrated || !previous) return false
  return (
    next.stateVersion > previous.stateVersion && next.phase !== previous.phase
  )
}

export type HostPendingSetup = {
  ready: boolean
  domain: number | undefined
  tier: number | undefined
  pointValue: number | undefined
}

/** Host setup: never open a main round when every domain bucket is dry. */
export function hostCanOpenMainRound(
  allDry: boolean,
  status: string,
  selectedDomain: number | null,
  selectedTier: number | null,
  doubleJeopardy: boolean,
  pending: HostPendingSetup | undefined,
  setupSaving: boolean,
): boolean {
  if (status === 'tiebreak') return true
  if (allDry) return false
  if (setupSaving) return false
  if (selectedDomain == null || selectedTier == null) return false
  if (!pending?.ready) return false
  if (pending.domain !== selectedDomain) return false
  if (pending.tier !== selectedTier) return false
  const localPoint = doubleJeopardy ? 2 : 1
  if ((pending.pointValue ?? 1) !== localPoint) return false
  return true
}

export function isNewerPing(
  currentVersion: number,
  ping: JeopardyEventPing,
): boolean {
  return ping.stateVersion > currentVersion
}