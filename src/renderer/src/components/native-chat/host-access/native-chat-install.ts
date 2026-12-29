import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store/index'
import { readAgentInventoryForTarget } from '@/lib/agent-session/launch/inventory/agent-detection-target-inventory'
import { agentSessionSupportsInstallGuide } from '../../../../../shared/agent-session/lifecycle/launch/agent-session-setup-commands'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type NativeChatInstall = {
  /** `open-location` opens the admin-configured internal installer folder/URL; `recheck` re-reads installed agents. */
  phase: 'open-location' | 'recheck'
  busy: boolean
  run: () => void
}

type NativeChatInstallInput = {
  agent: string
  target: RuntimeClientTarget
  worktreeId: string | null
  onRechecked: () => void
}

/** Unified offline install flow for Claude Code and OpenCode: open internal location if configured, then re-check. */
export function useNativeChatInstall(input: NativeChatInstallInput): NativeChatInstall | null {
  const { agent, worktreeId, onRechecked } = input
  const environmentId = input.target.kind === 'environment' ? input.target.environmentId : null
  const supported = agentSessionSupportsInstallGuide(agent)
  const [hasConfiguredLocation, setHasConfiguredLocation] = useState(false)
  const [opened, setOpened] = useState(false)
  const [opening, setOpening] = useState(false)
  const [rechecking, setRechecking] = useState(false)

  useEffect(() => {
    setOpened(false)
    if (!supported || environmentId !== null) {
      setHasConfiguredLocation(false)
      return
    }
    const readLocation = window.api.shell.getAgentInstallerLocation
    if (!readLocation) {
      setHasConfiguredLocation(false)
      return
    }
    let active = true
    void readLocation(agent)
      .then((info) => {
        if (active) {
          setHasConfiguredLocation(info.configured)
        }
      })
      .catch(() => {
        if (active) {
          setHasConfiguredLocation(false)
        }
      })
    return () => {
      active = false
    }
  }, [agent, environmentId, supported])

  const openLocation = useCallback(() => {
    const open = window.api.shell.openAgentInstallerLocation
    if (!open) {
      setOpened(true)
      return
    }
    setOpening(true)
    void open(agent)
      .then((result) => {
        setOpened(true)
        if (result.ok) {
          toast.info(
            result.action === 'revealed-file'
              ? translate(
                  'components.native-chat.install.installerFileRevealed',
                  'Opened the folder containing the installer. Run it yourself, then click Check again.'
                )
              : translate(
                  'components.native-chat.install.installerLocationOpened',
                  'Opened the internal installer location. After installing, click Check again.'
                )
          )
          return
        }
        if (result.reason === 'external-address') {
          toast.error(
            translate(
              'components.native-chat.install.installerExternalBlocked',
              'The configured installer location is not an internal address, so Orca did not open it. Ask your administrator for the company installer, then click Check again.'
            )
          )
        } else if (result.reason === 'not-found') {
          toast.error(
            translate(
              'components.native-chat.install.installerNotFound',
              'The configured installer location could not be found. Ask your administrator for the company installer, then click Check again.'
            )
          )
        } else {
          toast.error(
            translate(
              'components.native-chat.install.installerOpenFailed',
              'Could not open the configured installer location. Ask your administrator for the company installer, then click Check again.'
            )
          )
        }
      })
      .catch(() => {
        setOpened(true)
        toast.error(
          translate(
            'components.native-chat.install.installerOpenFailed',
            'Could not open the configured installer location. Ask your administrator for the company installer, then click Check again.'
          )
        )
      })
      .finally(() => setOpening(false))
  }, [agent])

  const recheck = useCallback(() => {
    const state = useAppStore.getState()
    const reportFailure = () =>
      toast.error(
        translate(
          'components.native-chat.install.cliRecheckFailed',
          'Could not check installed agents on this host. Try again.'
        )
      )
    setRechecking(true)
    void (
      environmentId
        ? state.refreshRuntimeDetectedAgents(environmentId, worktreeId, { userInitiated: true })
        : state.refreshDetectedAgents(worktreeId, { wakeWslDistro: true, userInitiated: true })
    )
      .then(() => {
        // Refreshes can resolve with cached agents after failure; check their explicit outcome.
        const inventory = readAgentInventoryForTarget(
          useAppStore.getState(),
          environmentId
            ? { kind: 'runtime', environmentId, worktreeId }
            : { kind: 'local', worktreeId }
        )
        if (inventory.state === 'successful') {
          setOpened(false)
          onRechecked()
        } else {
          reportFailure()
        }
      })
      .catch(reportFailure)
      .finally(() => setRechecking(false))
  }, [environmentId, worktreeId, onRechecked])

  return useMemo(() => {
    if (!supported) {
      return null
    }
    const showOpenLocation = environmentId === null && hasConfiguredLocation && !opened
    return {
      phase: showOpenLocation ? ('open-location' as const) : ('recheck' as const),
      busy: opening || rechecking,
      run: showOpenLocation ? openLocation : recheck
    }
  }, [
    supported,
    environmentId,
    hasConfiguredLocation,
    opened,
    opening,
    rechecking,
    openLocation,
    recheck
  ])
}
