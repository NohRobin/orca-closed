// New bot on a WSL host with no Linux agent: how to install one there using the company installer.
import React, { useEffect } from 'react'
import { AlertCircle, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { useAppStoreEntry } from '@/store/use-app-store-keys'
import { getRuntimeAgentInventoryKey } from '@/store/slices/agent-inventory/runtime-agent-inventory-key'

function reprobeWslAgents(environmentId: string, userInitiated = false): void {
  void useAppStore
    .getState()
    .refreshRuntimeDetectedAgents(
      environmentId,
      null,
      userInitiated ? { userInitiated: true } : undefined
    )
    .catch(() => {})
}

/** Re-reads the host's agents when returning to Orca, so one installed in a terminal shows up. */
function useWslAgentReprobeOnReturn(environmentId: string): void {
  useEffect(() => {
    const onFocus = (): void => {
      reprobeWslAgents(environmentId)
    }
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') {
        reprobeWslAgents(environmentId)
      }
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [environmentId])
}

export function BotWslNoAgentHint({
  distro,
  environmentId
}: {
  distro: string
  environmentId: string
}): React.JSX.Element {
  const t = useTranslate()
  useWslAgentReprobeOnReturn(environmentId)
  const inventoryKey = getRuntimeAgentInventoryKey(environmentId)
  const isRefreshing = useAppStoreEntry(
    'isRefreshingRuntimeAgents',
    inventoryKey,
    (entry) => entry ?? false
  )
  return (
    <div
      data-bot-wsl-no-agent=""
      className="flex items-start gap-2.5 rounded-lg border border-border bg-muted/30 px-3 py-2.5"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="text-sm font-medium">
          {t('bots.new.wslNoAgent.title', 'Install an agent inside {{distro}}', { distro })}
        </p>
        <p className="text-xs text-muted-foreground">
          {t(
            'bots.new.wslNoAgent.body',
            'Agents installed on Windows can’t run inside WSL. Install Claude Code or OpenCode inside the distro using the company-provided installer, configure the internal model, and click Check again.'
          )}
        </p>
        <div className="flex items-center gap-2 pt-0.5">
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={isRefreshing}
            onClick={() => reprobeWslAgents(environmentId, true)}
          >
            {isRefreshing ? <LoadingSpinner className="size-3" /> : <RefreshCw />}
            {isRefreshing
              ? t('bots.new.wslNoAgent.checking', 'Checking again…')
              : t('bots.new.wslNoAgent.checkAgain', 'Check again')}
          </Button>
        </div>
      </div>
    </div>
  )
}
