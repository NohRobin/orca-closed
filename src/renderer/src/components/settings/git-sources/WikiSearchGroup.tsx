// Settings › MCP servers › Wiki search by meaning: the model that embeds wiki pages, and its index.
import React, { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import { readWikiSearchStatus } from '@/runtime/git-sources/git-sources-client'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import type {
  WikiIndexStatus,
  WikiSearchStatus
} from '../../../../../shared/git-sources/wiki-search-model'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { WikiSearchModelDialog } from './WikiSearchModelDialog'
import { wikiModelFailureText } from './wiki-search-words'

const MUTED = 'text-xs text-muted-foreground'
const POLL_INDEXING_MS = 1_500
const POLL_IDLE_MS = 5_000

function IndexLines({ index }: { index: WikiIndexStatus }): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const { state, done, total, failure, retryAt } = index
  const counts = { done: done.toLocaleString(locale), total: total.toLocaleString(locale) }
  if (state === 'ready') {
    return (
      <p className={MUTED}>
        {t('settings.wikiSearch.ready', 'Ready · {{total}} sections indexed', counts)}
      </p>
    )
  }
  return (
    <div className="space-y-1.5">
      {state === 'indexing' ? (
        <>
          <p className={MUTED}>
            {total > 0
              ? t(
                  'settings.wikiSearch.indexing',
                  'Indexing {{done}} of {{total}} sections. Until it’s done, agents search by keywords.',
                  counts
                )
              : t('settings.wikiSearch.preparing', 'Reading the wiki to index…')}
          </p>
          <Progress
            className="h-1"
            value={total > 0 ? (done / total) * 100 : 0}
            aria-label={t('settings.wikiSearch.progress', 'Wiki indexing progress')}
          />
        </>
      ) : null}
      {failure ? (
        <>
          <p className="text-xs text-destructive" role="alert">
            {wikiModelFailureText(failure, t)}
          </p>
          <p className={MUTED}>
            {t(
              'settings.wikiSearch.waiting',
              'Stopped at {{done}} of {{total}} sections and goes on from there at {{when}}. Until then, agents search by keywords.',
              {
                ...counts,
                when: retryAt
                  ? new Date(retryAt).toLocaleTimeString(locale, { timeStyle: 'short' })
                  : ''
              }
            )}
          </p>
        </>
      ) : null}
    </div>
  )
}

export function WikiSearchGroup({
  target
}: {
  target: RuntimeClientTarget
}): React.JSX.Element | null {
  const t = useTranslate()
  const mountedRef = useMountedRef()
  const [status, setStatus] = useState<WikiSearchStatus | null>(null)
  const [unsupported, setUnsupported] = useState(false)
  const [editing, setEditing] = useState(false)

  const load = useCallback(async (): Promise<void> => {
    try {
      const read = await readWikiSearchStatus(target)
      if (mountedRef.current) {
        setStatus(read)
      }
    } catch (error) {
      if (
        mountedRef.current &&
        error instanceof RuntimeRpcCallError &&
        error.code === 'method_not_found'
      ) {
        setUnsupported(true)
      }
    }
  }, [mountedRef, target])

  const interval = status?.index?.state === 'indexing' ? POLL_INDEXING_MS : POLL_IDLE_MS
  useEffect(() => {
    if (unsupported) {
      return
    }
    return installWindowVisibilityInterval({
      run: () => void load(),
      intervalMs: interval,
      slowWhileUnfocused: true
    })
  }, [interval, load, unsupported])

  if (unsupported) {
    return null
  }
  const settings = status?.settings
  return (
    <>
      <SettingsGroup
        id="wiki-search"
        title={t('settings.wikiSearch.title', 'Wiki search by meaning')}
        description={t(
          'settings.wikiSearch.description',
          'Finds wiki pages that say the same in other words, using an embedding model on your company network. Without one, agents search by keywords.'
        )}
      >
        <div data-settings-row="" className="space-y-2 py-3">
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              {settings ? (
                <>
                  <p className="truncate text-sm font-medium" title={settings.model}>
                    {settings.model}
                  </p>
                  <p className={`${MUTED} truncate`} title={settings.baseUrl}>
                    {settings.baseUrl}
                  </p>
                </>
              ) : status ? (
                <p className="text-sm">
                  {status.unreadable
                    ? t(
                        'settings.wikiSearch.failure.settingsUnreadable',
                        'Orca can’t open the saved model settings. Enter them again.'
                      )
                    : t('settings.wikiSearch.off', 'No model set. Agents search by keywords.')}
                </p>
              ) : (
                <Loader2 className="size-4 animate-spin text-muted-foreground" />
              )}
            </div>
            <Button variant="outline" size="sm" disabled={!status} onClick={() => setEditing(true)}>
              {settings
                ? t('settings.wikiSearch.change', 'Change')
                : t('settings.wikiSearch.setUp', 'Set up')}
            </Button>
          </div>
          {status?.sessionOnly ? (
            <p className="text-xs text-status-warning-foreground" role="status">
              {t(
                'settings.wikiSearch.sessionOnlyNotice',
                'OS encryption is unavailable, so the settings and API key were not saved to disk. They stay active only while Orca stays open and must be entered again after a restart.'
              )}
            </p>
          ) : null}
          {status?.index ? <IndexLines index={status.index} /> : null}
          {settings && !status?.index ? (
            <p className={MUTED}>
              {t(
                'settings.wikiSearch.noWiki',
                'Indexing starts once a repository’s wiki is added.'
              )}
            </p>
          ) : null}
        </div>
      </SettingsGroup>
      {editing && status ? (
        <WikiSearchModelDialog
          target={target}
          saved={status.settings}
          onClose={() => setEditing(false)}
          onChanged={() => {
            setEditing(false)
            void load()
          }}
        />
      ) : null}
    </>
  )
}
