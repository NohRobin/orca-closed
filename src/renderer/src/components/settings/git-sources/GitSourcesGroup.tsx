// Settings › MCP servers › Team repositories: Git repositories the host pulls from. A refresh
// only downloads; the review dialog is the one way anything gets installed.
import React, { useCallback, useEffect, useState } from 'react'
import { Loader2, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { Button } from '@/components/ui/button'
import { INSTALLED_AGENT_SKILLS_CHANGED_EVENT } from '@/hooks/skills/discovery/installed-agent-skills-change-event'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import {
  applyGitSourceItems,
  gitSourceFailure,
  listGitSources,
  refreshGitSource,
  removeGitSource
} from '@/runtime/git-sources/git-sources-client'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import type { GitSourceItem, GitSourceView } from '../../../../../shared/git-sources/git-sources'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { McpAddServerRow } from '../mcp-servers/McpServerRows'
import { useStableMcpTarget } from '../mcp-servers/use-mcp-servers'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { GitSourceAddDialog } from './GitSourceAddDialog'
import { GitSourceReviewDialog } from './GitSourceReviewDialog'
import { GitSourceRow } from './GitSourceRow'
import { WikiSearchGroup } from './WikiSearchGroup'
import {
  gitSourceApplySummary,
  gitSourceErrorText,
  isPendingGitSourceItem
} from './git-source-words'

const failureOf = (
  work: () => Promise<void>
): Promise<ReturnType<typeof gitSourceFailure> | null> => work().then(() => null, gitSourceFailure)

export function GitSourcesGroup({
  target: given
}: {
  target: RuntimeClientTarget
}): React.JSX.Element | null {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const target = useStableMcpTarget(given)
  const mountedRef = useMountedRef()
  const [sources, setSources] = useState<GitSourceView[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())
  const [adding, setAdding] = useState(false)
  const [reviewing, setReviewing] = useState<string | null>(null)

  const load = useCallback(async (): Promise<void> => {
    try {
      const listed = await listGitSources(target)
      if (mountedRef.current) {
        setSources(listed)
        setError(null)
      }
    } catch (caught) {
      if (!mountedRef.current) {
        return
      }
      if (caught instanceof RuntimeRpcCallError && caught.code === 'method_not_found') {
        setUnsupported(true)
        return
      }
      setError(gitSourceErrorText(gitSourceFailure(caught), t))
    }
  }, [mountedRef, t, target])

  useEffect(() => void load(), [load])

  if (unsupported) {
    return null
  }

  const show = (changed: GitSourceView): void =>
    setSources((current) =>
      current?.some(({ id }) => id === changed.id)
        ? current.map((source) => (source.id === changed.id ? changed : source))
        : [...(current ?? []), changed]
    )
  /** Runs one source's work with its buttons off; the outcome of the work is shown in its row. */
  const run = async (id: string, work: () => Promise<void>): Promise<void> => {
    setBusy((current) => new Set([...current, id]))
    const failure = await failureOf(work)
    if (failure) {
      toast.error(gitSourceErrorText(failure, t))
    }
    if (mountedRef.current) {
      setBusy((current) => new Set([...current].filter((other) => other !== id)))
    }
  }
  const refresh = (id: string): Promise<void> =>
    run(id, async () => show(await refreshGitSource(target, id)))
  const apply = (id: string, items: GitSourceItem[]): Promise<void> =>
    run(id, async () => {
      const changed = await applyGitSourceItems(target, id, items)
      show(changed)
      setReviewing(null)
      window.dispatchEvent(new Event(INSTALLED_AGENT_SKILLS_CHANGED_EVENT))
      const summary = gitSourceApplySummary(changed.lastApply?.results ?? [], t)
      if (changed.lastApply?.results.some(({ outcome }) => outcome === 'failed')) {
        toast.error(summary)
      } else {
        toast.success(summary)
      }
    })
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
        setSources((current) => current?.filter(({ id }) => id !== source.id) ?? null)
        window.dispatchEvent(new Event(INSTALLED_AGENT_SKILLS_CHANGED_EVENT))
      })
    }
  }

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
          onApply={(items) => void apply(reviewed.id, items)}
          onStale={() => void load()}
          onClose={() => setReviewing(null)}
        />
      ) : null}
    </>
  )
}
