// Team repositories of the host Settings has picked (`gitSources.*`).
import {
  GIT_SOURCE_ERROR_CODES,
  GIT_SOURCE_RPC_ERROR_PREFIX,
  type GitSourceErrorCode,
  type GitSourceItem,
  type GitSourceParts,
  type GitSourceReview,
  type GitSourceView
} from '../../../../shared/git-sources/git-sources'
import type {
  WikiModelCheck,
  WikiModelInput,
  WikiSearchStatus
} from '../../../../shared/git-sources/wiki-search-model'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { callRuntimeRpc } from '../rpc/calls/runtime-rpc-call'
import { RuntimeRpcCallError } from '../rpc/calls/runtime-rpc-result'

// A download may take Git's own two minutes, twice when the server refuses a partial one.
const DOWNLOAD_TIMEOUT = { timeoutMs: 300_000, responseTimeoutMs: 300_000 }

/** The host downloads a default repository on its own, so its outcome is asked for. */
export const FIRST_DOWNLOAD_POLL_MS = 2000

const isErrorCode = (value: string): value is GitSourceErrorCode =>
  GIT_SOURCE_ERROR_CODES.some((code) => code === value)

/** A refused call's code and detail; anything else is `failed` with what it said. */
export function gitSourceFailure(error: unknown): { code: GitSourceErrorCode; detail: string } {
  const detail = error instanceof Error ? error.message : String(error)
  const code =
    error instanceof RuntimeRpcCallError && error.code.startsWith(GIT_SOURCE_RPC_ERROR_PREFIX)
      ? error.code.slice(GIT_SOURCE_RPC_ERROR_PREFIX.length)
      : ''
  return isErrorCode(code) ? { code, detail } : { code: 'failed', detail }
}

type OneSource = { source: GitSourceView }

/** `removedDefaults` names the administrator's repositories the user removed; an older host has none. */
export const listGitSources = (
  target: RuntimeClientTarget
): Promise<{ sources: GitSourceView[]; removedDefaults?: string[] }> =>
  callRuntimeRpc(target, 'gitSources.list', {})

export async function restoreDefaultGitSources(target: RuntimeClientTarget): Promise<void> {
  await callRuntimeRpc(target, 'gitSources.restoreDefaults', {}, DOWNLOAD_TIMEOUT)
}

export async function addGitSource(
  target: RuntimeClientTarget,
  input: { url: string; ref: string; parts: GitSourceParts; docs?: { folder: string } }
): Promise<GitSourceView> {
  return (await callRuntimeRpc<OneSource>(target, 'gitSources.add', input, DOWNLOAD_TIMEOUT)).source
}

export async function refreshGitSource(
  target: RuntimeClientTarget,
  id: string
): Promise<GitSourceView> {
  return (await callRuntimeRpc<OneSource>(target, 'gitSources.refresh', { id }, DOWNLOAD_TIMEOUT))
    .source
}

export function reviewGitSourceItem(
  target: RuntimeClientTarget,
  id: string,
  { kind, name }: GitSourceItem
): Promise<GitSourceReview> {
  return callRuntimeRpc(target, 'gitSources.review', { id, kind, name })
}

export async function applyGitSourceItems(
  target: RuntimeClientTarget,
  id: string,
  approved: readonly GitSourceItem[]
): Promise<GitSourceView> {
  const items = approved.map(({ kind, name, token }) => ({ kind, name, token }))
  return (
    await callRuntimeRpc<OneSource>(target, 'gitSources.apply', { id, items }, DOWNLOAD_TIMEOUT)
  ).source
}

export async function removeGitSource(target: RuntimeClientTarget, id: string): Promise<void> {
  await callRuntimeRpc(target, 'gitSources.remove', { id }, DOWNLOAD_TIMEOUT)
}

// The host itself waits 30 seconds for the model server.
const CHECK_TIMEOUT = { timeoutMs: 45_000, responseTimeoutMs: 45_000 }

export const readWikiSearchStatus = (target: RuntimeClientTarget): Promise<WikiSearchStatus> =>
  callRuntimeRpc(target, 'gitSources.wiki.model.status', {})

export const checkWikiModel = (
  target: RuntimeClientTarget,
  input: WikiModelInput
): Promise<WikiModelCheck> =>
  callRuntimeRpc(target, 'gitSources.wiki.model.check', input, CHECK_TIMEOUT)

/** Null once saved; else why the host refused it. */
export async function saveWikiModel(
  target: RuntimeClientTarget,
  input: WikiModelInput
): Promise<WikiModelCheck | null> {
  return (
    await callRuntimeRpc<{ refused: WikiModelCheck | null }>(
      target,
      'gitSources.wiki.model.save',
      input,
      CHECK_TIMEOUT
    )
  ).refused
}

export async function clearWikiModel(target: RuntimeClientTarget): Promise<void> {
  await callRuntimeRpc(target, 'gitSources.wiki.model.clear', {})
}
