// The wiki beside a chat, in the right sidebar: the same reader as the wiki's own screen.
import React, { useMemo } from 'react'
import {
  runtimeTargetEnvironmentId,
  runtimeTargetForOwnerEnvironment
} from '@/runtime/rpc/targets/runtime-client-target'
import { useActiveWorkspaceOwnerTarget } from '@/runtime/rpc/targets/use-worktree-runtime-target'
import { appStoreActions } from '@/store/actions'
import { useAppStoreEntry, useAppStoreKey } from '@/store/use-app-store-keys'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { WikiReader } from './WikiReader'

const LOCAL_TARGET: RuntimeClientTarget = { kind: 'local' }

export default function WikiPanel(): React.JSX.Element {
  const workspaceId = useAppStoreKey('activeWorktreeId')
  const link = useAppStoreEntry('wikiPanelLinkByWorkspace', workspaceId)
  const ownHost = runtimeTargetEnvironmentId(useActiveWorkspaceOwnerTarget(LOCAL_TARGET))
  // A group's members can be on other hosts, each with its own wikis.
  const host = link ? link.environmentId : ownHost
  const target = useMemo(() => runtimeTargetForOwnerEnvironment(host), [host])
  return (
    <WikiReader
      key={JSON.stringify([workspaceId, host])}
      host={host}
      target={target}
      citation={link}
      panel={{
        workspaceId: workspaceId ?? '',
        onLeaveHost:
          workspaceId && host !== ownHost
            ? () => appStoreActions.leaveWikiPanelLink(workspaceId)
            : undefined,
        onOpenFull: ({ id, path }, offset) =>
          appStoreActions.openWikiPage({
            id,
            path,
            environmentId: host,
            ...(offset ? { offset } : {})
          })
      }}
    />
  )
}
