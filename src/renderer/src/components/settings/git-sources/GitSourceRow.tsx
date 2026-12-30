import React, { useState } from 'react'
import { ChevronRight, Ellipsis, RefreshCw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  isFirstGitDownload,
  type GitSourceItem,
  type GitSourceView
} from '../../../../../shared/git-sources/git-sources'
import { GitSourceWikiLines } from './GitSourceWikiLines'
import {
  gitSourceApplySummary,
  gitSourceChangeText,
  gitSourceErrorText,
  gitSourceKindText,
  gitSourceMissingEnvText,
  gitSourceReasonText,
  readableGitSourceUrl,
  isPendingGitSourceItem
} from './git-source-words'

const MUTED = 'text-xs text-muted-foreground'

function ItemLine({ item }: { item: GitSourceItem }): React.JSX.Element {
  const t = useTranslate()
  const missing = gitSourceMissingEnvText(item, t)
  const attention = item.change === 'skipped' || item.change === 'invalid'
  return (
    <li className="flex items-baseline gap-2 text-xs">
      <span className="min-w-0 shrink-0 font-medium break-all">{item.name}</span>
      <span className="shrink-0 text-muted-foreground">{gitSourceKindText(item.kind, t)}</span>
      <span
        className={cn(
          'min-w-0 break-words',
          attention ? 'text-status-warning-text' : 'text-muted-foreground'
        )}
      >
        {gitSourceChangeText(item.change, t)}
        {item.reason ? ` · ${gitSourceReasonText(item.reason, t)}` : ''}
        {missing ? <span className="text-status-warning-text"> · {missing}</span> : null}
      </span>
    </li>
  )
}

export function GitSourceRow({
  source,
  busy,
  onRefresh,
  onReview,
  onRemove
}: {
  source: GitSourceView
  busy: boolean
  onRefresh: () => void
  onReview: () => void
  onRemove: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const [open, setOpen] = useState(false)
  const when = (iso: string): string =>
    new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const pending = source.items.filter(isPendingGitSourceItem).length
  const count = (change: GitSourceItem['change']): number =>
    source.items.filter((item) => item.change === change).length
  const { repository, lastApply, parts, docs } = source
  const branch = source.ref || docs?.revision?.name
  const address = readableGitSourceUrl(source.url)
  const failures = lastApply?.results.filter(
    ({ outcome, reason }) => outcome === 'failed' || (outcome === 'skipped' && reason)
  )
  return (
    <div data-settings-row="" className="space-y-2">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" title={source.name}>
            {source.name}
          </p>
          <p className={cn(MUTED, 'truncate')} title={address}>
            {address}
            {branch ? ` · ${branch}` : ''}
            {docs
              ? ` · ${docs.folder || t('settings.gitSources.docs.whole', 'Whole repository')}`
              : ''}
          </p>
        </div>
        {pending > 0 ? (
          <Button variant="secondary" size="pill" disabled={busy} onClick={onReview}>
            {t('settings.gitSources.reviewChanges', 'Review {{count}} changes', {
              count: pending,
              defaultValue_one: 'Review {{count}} change'
            })}
          </Button>
        ) : null}
        <Button variant="ghost" size="xs" disabled={busy} onClick={onRefresh}>
          <RefreshCw className={cn('size-3.5', busy && 'animate-spin')} />
          {t('settings.gitSources.refresh', 'Refresh')}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              disabled={busy}
              aria-label={t('settings.gitSources.more', 'More actions for {{name}}', {
                name: source.name
              })}
            >
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem variant="destructive" onSelect={onRemove}>
              <Trash2 />
              {t('settings.gitSources.remove.action', 'Remove repository…')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="space-y-1">
        {isFirstGitDownload(source) ? (
          <p className={MUTED} role="status">
            {t('settings.gitSources.firstDownload', 'Downloading for the first time…')}
          </p>
        ) : parts.skills || parts.mcp ? (
          <p className={MUTED}>
            {repository.refreshedAt
              ? t('settings.gitSources.refreshedAt', 'Last refreshed {{when}} · {{commit}}', {
                  when: when(repository.refreshedAt),
                  commit: repository.commit?.slice(0, 8) ?? ''
                })
              : t('settings.gitSources.neverRefreshed', 'Not downloaded yet')}
          </p>
        ) : null}
        {repository.error ? (
          <p className="text-xs text-destructive" role="alert">
            {gitSourceErrorText(repository.error, t)}
            {repository.refreshedAt
              ? ` ${t('settings.gitSources.keptCopy', 'The last downloaded copy stays in use.')}`
              : ''}
          </p>
        ) : null}
        {lastApply ? (
          <p className={MUTED}>
            {t('settings.gitSources.applied.at', 'Last applied {{when}}: {{summary}}', {
              when: when(lastApply.at),
              summary: gitSourceApplySummary(lastApply.results, t)
            })}
          </p>
        ) : null}
        {failures?.map(({ kind, name, reason, detail }) => (
          <p key={`${kind}:${name}`} className="text-xs break-words text-status-warning-text">
            {`${name}: ${[reason ? gitSourceReasonText(reason, t) : null, detail].filter(Boolean).join(' · ')}`}
          </p>
        ))}
        {source.items.length > 0 ? (
          <button
            type="button"
            aria-expanded={open}
            className={cn(
              MUTED,
              'flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50'
            )}
            onClick={() => setOpen((current) => !current)}
          >
            <ChevronRight
              aria-hidden
              className={cn('size-3.5 transition-transform', open && 'rotate-90')}
            />
            {t(
              'settings.gitSources.itemSummary',
              '{{total}} items: {{current}} up to date, {{add}} to add, {{update}} to update, {{remove}} to remove, {{skipped}} skipped, {{invalid}} can’t be used',
              {
                total: source.items.length,
                current: count('current'),
                add: count('add'),
                update: count('update'),
                remove: count('remove'),
                skipped: count('skipped'),
                invalid: count('invalid')
              }
            )}
          </button>
        ) : repository.refreshedAt ? (
          <p className={MUTED}>
            {t('settings.gitSources.empty', 'No skills under skills/ and no servers in .mcp.json.')}
          </p>
        ) : null}
        {open ? (
          <ul className="space-y-1 pl-4.5">
            {source.items.map((item) => (
              <ItemLine key={`${item.kind}:${item.name}`} item={item} />
            ))}
          </ul>
        ) : null}
        {parts.wiki ? (
          <GitSourceWikiLines
            wiki={source.wiki}
            docs={docs !== undefined}
            only={!parts.skills && !parts.mcp}
            when={when}
          />
        ) : null}
      </div>
    </div>
  )
}
