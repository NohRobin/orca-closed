// Settings › MCP servers › Team repositories: Git repositories the host pulls from. A refresh
// only downloads; the review dialog is the one way anything gets installed.
import React, { useState } from 'react'
import { Loader2, RefreshCw } from 'lucide-react'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { Button } from '@/components/ui/button'
import { INSTALLED_AGENT_SKILLS_CHANGED_EVENT } from '@/hooks/skills/discovery/installed-agent-skills-change-event'
import { useTranslate } from '@/i18n/use-translate'
import { removeGitSource, restoreDefaultGitSources } from '@/runtime/git-sources/git-sources-client'
import type { GitSourceView } from '../../../../../shared/git-sources/git-sources'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { McpAddServerRow } from '../mcp-servers/McpServerRows'
import { useStableMcpTarget } from '../mcp-servers/use-mcp-servers'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { GitSourceAddDialog } from './GitSourceAddDialog'
import { GitSourceReviewDialog } from './GitSourceReviewDialog'
import { GitSourceRow } from './GitSourceRow'
import { WikiSearchGroup } from './WikiSearchGroup'
import { isPendingGitSourceItem } from './git-source-words'
import { useGitSources } from './use-git-sources'

/** Stands beside the source ids that are busy. */
const DEFAULTS = 'defaults'

export function GitSourcesGroup({
  target: given
}: {
  target: RuntimeClientTarget
}): React.JSX.Element | null {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const target = useStableMcpTarget(given)
  const { sources, removedDefaults, error, unsupported, busy, load, show, run, refresh, apply } =
    useGitSources(target)
  const [adding, setAdding] = useState(false)
  const [reviewing, setReviewing] = useState<string | null>(null)

  if (unsupported) {
    return null
  }

  const remove = async (source: GitSourceView): Promise<void> => {
    const ok = await confirm({
      title: t('settings.gitSources.remove.title', 'Remove {{name}}?', { name: source.name }),
      description: t(
        'settings.gitSources.remove.description',
        'Orca uninstalls what this repository installed. Anything you edited stays on this computer.'
      ),
      confirmLabel: t('settings.gitSources.remove.confirm', 'Remove'),
      confirmVariant: 'destructive'
    })
    if (ok) {
      await run(source.id, async () => {
        await removeGitSource(target, source.id)
        await load()
        window.dispatchEvent(new Event(INSTALLED_AGENT_SKILLS_CHANGED_EVENT))
      })
    }
  }

  const restoreDefaults = (): Promise<void> =>
    run(DEFAULTS, async () => {
      await restoreDefaultGitSources(target)
      await load()
    })

  const reviewed = sources?.find(({ id }) => id === reviewing)
  return (
    <>
      <SettingsGroup
        id="git-sources"
        title={t('settings.gitSources.title', 'Team repositories')}
        description={t(
          'settings.gitSources.description',
          'Get skills, MCP servers, wiki pages and documents from a Git repository on your company network. Skills and MCP servers are installed only after you review and approve them.'
        )}
        action={
          sources && sources.length > 1 ? (
            <Button
              variant="ghost"
              size="xs"
              disabled={busy.size > 0}
              onClick={() => sources.forEach(({ id }) => void refresh(id))}
            >
              <RefreshCw className="size-3.5" />
              {t('settings.gitSources.refreshAll', 'Refresh all')}
            </Button>
          ) : undefined
        }
      >
        {error ? (
          <div data-settings-row="" className="flex items-center gap-3" role="alert">
            <p className="min-w-0 flex-1 text-sm text-destructive">{error}</p>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              {t('settings.mcpServers.retry', 'Retry')}
            </Button>
          </div>
        ) : null}
        {!sources && !error ? (
          <div data-settings-row="" role="status">
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          </div>
        ) : null}
        {sources?.map((source) => (
          <GitSourceRow
            key={source.id}
            source={source}
            busy={busy.has(source.id)}
            onRefresh={() => void refresh(source.id)}
            onReview={() => setReviewing(source.id)}
            onRemove={() => void remove(source)}
          />
        ))}
        {removedDefaults.length > 0 ? (
          <div data-settings-row="" className="flex items-center gap-3">
            <p className="min-w-0 flex-1 text-xs break-words text-muted-foreground">
              {t(
                'settings.gitSources.defaults.removed',
                'Set by your administrator, removed here: {{names}}',
                { names: removedDefaults.join(', ') }
              )}
            </p>
            <Button
              variant="outline"
              size="sm"
              disabled={busy.has(DEFAULTS)}
              onClick={() => void restoreDefaults()}
            >
              {t('settings.gitSources.defaults.restore', 'Add default repositories again')}
            </Button>
          </div>
        ) : null}
        <McpAddServerRow
          label={t('settings.gitSources.add.open', 'Add a repository')}
          disabled={!sources}
          onOpen={() => setAdding(true)}
        />
      </SettingsGroup>
      <WikiSearchGroup target={target} />
      {adding ? (
        <GitSourceAddDialog
          target={target}
          onClose={() => setAdding(false)}
          onAdded={(source) => {
            setAdding(false)
            show(source)
            setReviewing(source.items.some(isPendingGitSourceItem) ? source.id : null)
          }}
        />
      ) : null}
      {reviewed && reviewed.items.some(isPendingGitSourceItem) ? (
        <GitSourceReviewDialog
          target={target}
          source={reviewed}
          busy={busy.has(reviewed.id)}
          onApply={(items) => void apply(reviewed.id, items, () => setReviewing(null))}
          onStale={() => void load()}
          onClose={() => setReviewing(null)}
        />
      ) : null}
    </>
  )
}
