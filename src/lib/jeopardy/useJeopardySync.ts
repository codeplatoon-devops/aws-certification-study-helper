import { useCallback, useEffect, useRef, useState } from 'react'
import { Hub } from 'aws-amplify/utils'
import {
  API_CONNECTION_STATE_EVENT,
  bufferRequiresRefetch,
  isDisconnectedApiConnectionState,
  isNewerPing,
  mergeViewerState,
  shouldRunForwardEffects,
  type SyncCursor,
  type SyncUpdateReason,
} from './jeopardySync.ts'
import { fetchJeopardyState, subscribeJeopardySession } from './api.ts'
import type { JeopardyEventPing, JeopardyViewerState } from './types.ts'
import { parseJeopardyError } from './parseError.ts'

const DISCONNECTED_POLL_MS = 10_000

export type ForwardTransitionPayload = {
  cursor: SyncCursor
  snapshot: JeopardyViewerState
}

export type JeopardyRefetchOptions = {
  /** When true, refresh state without showing the Reconnecting badge. */
  silent?: boolean
}

export type UseJeopardySyncResult = {
  state: JeopardyViewerState | null
  loading: boolean
  error: string | null
  reconnecting: boolean
  refetch: (options?: JeopardyRefetchOptions) => Promise<void>
  onForwardTransition: (callback: (payload: ForwardTransitionPayload) => void) => void
}

export function useJeopardySync(sessionId: string): UseJeopardySyncResult {
  const [state, setState] = useState<JeopardyViewerState | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reconnecting, setReconnecting] = useState(false)
  const pingBuffer = useRef<JeopardyEventPing[]>([])
  const hydrated = useRef(false)
  const cursor = useRef<SyncCursor | null>(null)
  const forwardCb = useRef<((payload: ForwardTransitionPayload) => void) | null>(null)
  const connected = useRef(true)
  const pollTimer = useRef<number | null>(null)
  const loadGeneration = useRef(0)

  const applySnapshot = useCallback(
    async (reason: SyncUpdateReason, generation: number) => {
      try {
        const snapshot = await fetchJeopardyState(sessionId)
        if (generation !== loadGeneration.current || snapshot.sessionId !== sessionId) {
          return
        }
        setState((prev) => mergeViewerState(prev, snapshot))
        setError(null)
        const nextCursor = {
          stateVersion: snapshot.stateVersion,
          phase: snapshot.phase,
        }
        const prior = cursor.current
        if (snapshot.stateVersion >= (prior?.stateVersion ?? 0)) {
          if (
            shouldRunForwardEffects(prior, nextCursor, {
              hydrated: hydrated.current,
              reason,
            })
          ) {
            forwardCb.current?.({ cursor: nextCursor, snapshot })
          }
          cursor.current = nextCursor
        }
        hydrated.current = true
        pingBuffer.current = pingBuffer.current.filter(
          (ping) => ping.stateVersion > snapshot.stateVersion,
        )
      } catch (err) {
        if (generation !== loadGeneration.current) return
        const code = parseJeopardyError(err)
        setError(code ?? (err instanceof Error ? err.message : 'Failed to load game'))
      } finally {
        if (generation === loadGeneration.current) {
          setLoading(false)
          setReconnecting(false)
        }
      }
    },
    [sessionId],
  )

  const refetch = useCallback(
    async (options?: JeopardyRefetchOptions) => {
      if (!options?.silent) setReconnecting(true)
      await applySnapshot('catch-up', loadGeneration.current)
    },
    [applySnapshot],
  )

  const onForwardTransition = useCallback(
    (callback: (payload: ForwardTransitionPayload) => void) => {
      forwardCb.current = callback
    },
    [],
  )

  useEffect(() => {
    loadGeneration.current += 1
    const generation = loadGeneration.current
    hydrated.current = false
    cursor.current = null
    pingBuffer.current = []
    setLoading(true)
    setState(null)
    setError(null)

    let cancelled = false
    let subscription: { unsubscribe: () => void } | null = null

    const runBootstrap = async () => {
      try {
        subscription = subscribeJeopardySession(
          sessionId,
          (ping) => {
            if (cancelled || generation !== loadGeneration.current) return
            const version = cursor.current?.stateVersion ?? 0
            if (hydrated.current && isNewerPing(version, ping)) {
              void applySnapshot('live', generation)
              return
            }
            pingBuffer.current.push(ping)
          },
          () => {
            if (cancelled || generation !== loadGeneration.current) return
            connected.current = false
            setReconnecting(true)
            void applySnapshot('catch-up', generation)
          },
        )
      } catch {
        connected.current = false
        setReconnecting(true)
      }

      await applySnapshot('catch-up', generation)
      if (cancelled || generation !== loadGeneration.current) return
      if (bufferRequiresRefetch(pingBuffer.current, cursor.current?.stateVersion ?? -1)) {
        await applySnapshot('catch-up', generation)
      }
    }

    void runBootstrap().catch((err) => {
      if (cancelled || generation !== loadGeneration.current) return
      const code = parseJeopardyError(err)
      setError(code ?? (err instanceof Error ? err.message : 'Failed to load game'))
      setLoading(false)
    })

    const hubCancel = Hub.listen('api', ({ payload }) => {
      const event = payload as { event?: string; data?: { connectionState?: string } }
      if (event.event !== API_CONNECTION_STATE_EVENT) return
      const next = event.data?.connectionState
      if (next === 'Connected') {
        connected.current = true
        void refetch()
      } else if (isDisconnectedApiConnectionState(next)) {
        connected.current = false
        setReconnecting(true)
      }
    })

    const onVisibility = () => {
      if (document.visibilityState === 'visible') void refetch({ silent: true })
    }
    const onOnline = () => void refetch({ silent: true })
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', onOnline)

    pollTimer.current = window.setInterval(() => {
      if (!connected.current) void refetch()
    }, DISCONNECTED_POLL_MS)

    return () => {
      cancelled = true
      subscription?.unsubscribe()
      hubCancel()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', onOnline)
      if (pollTimer.current) window.clearInterval(pollTimer.current)
    }
  }, [sessionId, applySnapshot, refetch])

  return { state, loading, error, reconnecting, refetch, onForwardTransition }
}