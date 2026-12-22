import { useSyncExternalStore } from 'react'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'

export type BotAccessDecision = 'granted' | 'denied'

export type ConnectorAccessRequest = {
  requestId: string
  botId: string
  createdAt: number
  expiresAt: number
  source?: string
  channel?: string | null
  message?: string | null
  requester: {
    id?: string
    name: string
    handle: string
    avatarUrl?: string | null
    [key: string]: unknown
  }
  [key: string]: unknown
}

export type HostAccessRequest = ConnectorAccessRequest & { hostId: ExecutionHostId }

const NO_REQUESTS: readonly HostAccessRequest[] = []
const subscribeToNothing = (): (() => void) => () => {}
const readNoRequests = (): readonly HostAccessRequest[] => NO_REQUESTS
const readNoReview = (): HostAccessRequest | null => null

export function reviewAccessRequest(_request: HostAccessRequest): void {}

export async function refreshAccessRequests(): Promise<void> {}

export function watchAccessRequests(): () => void {
  return () => {}
}

export async function decideAccessRequest(
  _request: HostAccessRequest,
  _decision: BotAccessDecision
): Promise<void> {}

export function takeAccessReview(
  _matches: (request: HostAccessRequest) => boolean
): HostAccessRequest | null {
  return null
}

export const readRequests = (): readonly HostAccessRequest[] => NO_REQUESTS

export function useAccessRequests(_enabled = true): readonly HostAccessRequest[] {
  return useSyncExternalStore(subscribeToNothing, readNoRequests)
}

export function useAccessReview(): HostAccessRequest | null {
  return useSyncExternalStore(subscribeToNothing, readNoReview)
}
