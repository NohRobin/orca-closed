import { createContext, useMemo, type ReactNode } from 'react'
import { useAppStore } from '@/store'

import { resolveOwnerOrLocal } from '@/lib/workspace/ownership/worktree-runtime-owner'
import type { NativeChatFileLinkContext } from '../actions/native-chat-file-link-context'
import { useNativeChatGitHubRepo, type NativeChatGitHubRepo } from './native-chat-github-repo'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import {
  authorityKey,
  type HostAuthorityKey
} from '../../../../../../shared/execution-host/host-authority'

export type NativeChatLinkPeek = {
  githubRepo: NativeChatGitHubRepo | null
  githubRoutingAuthorityKey: HostAuthorityKey | null
}

export const NativeChatLinkPeekContext = createContext<NativeChatLinkPeek>({
  githubRepo: null,
  githubRoutingAuthorityKey: null
})

/** Resolved once per chat; every message's links read it. */
export function NativeChatLinkPeekProvider({
  fileLinkContext,
  hostId,
  isVisible = true,
  children
}: {
  fileLinkContext: NativeChatFileLinkContext | null
  /** The workspace's host when the caller knows it, as a bot's folder does: a same-id twin the
   *  active selection names on another host must not answer its GitHub links. */
  hostId?: ExecutionHostId
  isVisible?: boolean
  children: ReactNode
}): React.JSX.Element {
  const githubRepo = useNativeChatGitHubRepo(fileLinkContext?.worktreeId, isVisible, hostId)
  const githubRoutingAuthorityKey = useAppStore((state) => {
    const match = fileLinkContext
      ? resolveOwnerOrLocal(state, { workspaceId: fileLinkContext.worktreeId, hostId })
      : null
    return match?.kind === 'resolved' ? authorityKey(match.owner) : null
  })
  const value = useMemo(
    () => ({
      githubRepo,
      githubRoutingAuthorityKey
    }),
    [githubRepo, githubRoutingAuthorityKey]
  )
  return (
    <NativeChatLinkPeekContext.Provider value={value}>
      {children}
    </NativeChatLinkPeekContext.Provider>
  )
}
