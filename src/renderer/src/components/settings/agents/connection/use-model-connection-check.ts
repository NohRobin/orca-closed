import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import { useCallback, useEffect, useRef, useState } from 'react'
import type {
  ModelConnectionAgent,
  ModelConnectionResult,
  ModelConnectionStep
} from '../../../../../../shared/model-connection/model-connection-check'

export type ModelConnectionCheckState =
  | { phase: 'idle' }
  | { phase: 'running'; step: ModelConnectionStep }
  | { phase: 'done'; result: ModelConnectionResult }

/** Runs only from `check`; leaving the page stops the agent it started. */
export function useModelConnectionCheck(agent: ModelConnectionAgent): {
  state: ModelConnectionCheckState
  check: () => void
  cancel: () => void
} {
  const [state, setState] = useState<ModelConnectionCheckState>({ phase: 'idle' })
  const requestRef = useRef<string | null>(null)

  const cancel = useCallback(() => {
    if (requestRef.current) {
      void window.api.modelConnection.cancel(requestRef.current)
    }
  }, [])
  useEffect(
    () => () => {
      cancel()
      requestRef.current = null
    },
    [cancel]
  )

  const check = useCallback(() => {
    if (requestRef.current) {
      return
    }
    const requestId = createNonSecureContextUuid()
    requestRef.current = requestId
    setState({ phase: 'running', step: 'address' })
    const unsubscribe = window.api.modelConnection.onStep((progress) => {
      if (progress.requestId === requestId && requestRef.current === requestId) {
        setState((current) =>
          current.phase === 'running' ? { ...current, step: progress.step } : current
        )
      }
    })
    void window.api.modelConnection
      .check({ agent, requestId })
      .catch((): ModelConnectionResult => ({
        status: 'failed',
        step: 'address',
        problem: 'unknown'
      }))
      .then((result) => {
        unsubscribe()
        if (requestRef.current === requestId) {
          requestRef.current = null
          setState({ phase: 'done', result })
        }
      })
  }, [agent])

  return { state, check, cancel }
}
