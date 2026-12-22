import type { WorkspaceAttachment } from '../../shared/worktree/types'
import type { RuntimeStatus } from '../../shared/remote-runtime/session-graph/runtime-session-contracts'
import { WORKTREE_LINKED_ITEMS_DELTA_RUNTIME_CAPABILITY } from '../../shared/workspace-attachments/workspace-attachment-capabilities'
import {
  getWorkspaceReferenceIdentity,
  parseWorkspaceReferenceUrl
} from '../../shared/workspace-attachments/workspace-reference-identity'

import type { HandlerContext } from '../dispatch/dispatch'
import type { RuntimeClient } from '../runtime/client'
import { RuntimeClientError } from '../runtime/connection/types'
import { getPresentNonBlankRepeatedStringFlag } from '../arguments/flags'

type ReferenceInput = { item: WorkspaceAttachment }

export function parseReferenceUrls(urls: string[]): WorkspaceAttachment[] {
  try {
    const references = urls.map((url) => parseWorkspaceReferenceUrl(url))
    return [
      ...new Map(references.map((item) => [getWorkspaceReferenceIdentity(item), item])).values()
    ]
  } catch (error) {
    throw new RuntimeClientError(
      'invalid_argument',
      error instanceof Error ? error.message : 'Pass a full issue or review URL.'
    )
  }
}

export function parseReferenceInputs(values: string[]): ReferenceInput[] {
  return values.map((value) => ({ item: parseReferenceUrls([value])[0] }))
}

export async function resolveReferenceInputs(
  _context: HandlerContext,
  inputs: ReferenceInput[]
): Promise<WorkspaceAttachment[]> {
  const references = new Map<string, WorkspaceAttachment>()
  for (const input of inputs) {
    const identity = getWorkspaceReferenceIdentity(input.item)
    references.set(identity, { ...references.get(identity), ...input.item })
  }
  return [...references.values()]
}

export async function assertReferenceWritesSupported(client: RuntimeClient): Promise<void> {
  const status = await client.call<RuntimeStatus>('status.get')
  if (!status.result.capabilities?.includes(WORKTREE_LINKED_ITEMS_DELTA_RUNTIME_CAPABILITY)) {
    throw new RuntimeClientError(
      'incompatible_runtime',
      'This Orca runtime does not support workspace reference updates yet.'
    )
  }
}

export function getCreateReferenceInputs(
  flags: Map<string, string | boolean>
): ReferenceInput[] | undefined {
  if (!flags.has('reference')) {
    return undefined
  }
  const legacy = ['issue', 'pr'].find((name) => flags.has(name))
  if (legacy) {
    throw new RuntimeClientError('invalid_argument', `Cannot combine --reference with --${legacy}.`)
  }
  const urls = getPresentNonBlankRepeatedStringFlag(flags, 'reference')
  return parseReferenceInputs(urls)
}

export function getRequiredReferenceFlag(flags: Map<string, string | boolean>): string[] {
  const values = getPresentNonBlankRepeatedStringFlag(flags, 'reference')
  if (!values || values.length === 0) {
    throw new RuntimeClientError('invalid_argument', 'Pass at least one --reference <url>.')
  }
  return values
}

export function getOptionalReferenceFlag(
  flags: Map<string, string | boolean>
): string[] | undefined {
  return getPresentNonBlankRepeatedStringFlag(flags, 'reference')
}
