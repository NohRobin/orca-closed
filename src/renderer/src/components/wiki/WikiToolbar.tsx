import React, { useEffect, useState } from 'react'
import { ArrowLeft, ExternalLink, List, Loader2, RefreshCw, Waypoints } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { openWikiWeb } from '@/runtime/git-sources/wiki-client'

export function WikiToolbar({
  listButton,
  hasPages,
  title,
  pageUrl,
  onList,
  onBack,
  map,
  onRefresh,
  refreshEnabled,
  busy,
  error,
  outlineControl,
  refreshedAt
}: {
  listButton: React.RefObject<HTMLButtonElement | null>
  hasPages: boolean
  title?: string
  pageUrl: string | null
  onList: () => void
  onBack?: () => void
  map?: { open: boolean; returning: boolean; onToggle: () => void }
  onRefresh: () => void
  refreshEnabled: boolean
  busy: boolean
  error: string | null
  outlineControl?: React.ReactNode
  refreshedAt?: string
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const refreshLabel = busy
    ? t('wiki.refreshing', 'Refreshing…')
    : t('wiki.refresh', 'Refresh wiki')
  return (
    <>
      <header className="flex h-10 shrink-0 items-center gap-1 border-b px-2">
        {hasPages ? (
          <Button
            ref={listButton}
            variant="ghost"
            size="icon-sm"
            className="@min-[680px]/wiki:hidden"
            aria-label={t('wiki.list.label', 'Wiki pages')}
            onClick={onList}
          >
            <List aria-hidden />
          </Button>
        ) : null}
        {onBack ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('wiki.previous', 'Previous page')}
            title={t('wiki.previous', 'Previous page')}
            onClick={onBack}
          >
            <ArrowLeft aria-hidden />
          </Button>
        ) : null}
        <span className="min-w-0 flex-1 truncate px-2 text-xs font-medium" title={title}>
          {title ?? t('wiki.title', 'Wiki')}
        </span>
        {map ? (
          <Button
            variant={map.open ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={map.open}
            data-wiki-map-toggle=""
            onClick={map.onToggle}
          >
            <Waypoints aria-hidden />
            {map.returning ? t('wiki.map.return', 'Back to map') : t('wiki.map.button', 'Map')}
          </Button>
        ) : null}
        {pageUrl ? (
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('wiki.openGitea', 'Open in Gitea')}
            onClick={() => openWikiWeb(pageUrl)}
          >
            <ExternalLink aria-hidden />
            <span className="hidden @min-[320px]/reading:inline">
              {t('wiki.openGitea', 'Open in Gitea')}
            </span>
          </Button>
        ) : null}
        {refreshedAt ? (
          <span className="hidden px-1 text-2xs text-muted-foreground @min-[720px]/reading:inline">
            {t('wiki.lastRefresh', 'Last refreshed {{time}}', {
              time: new Intl.DateTimeFormat(locale, {
                dateStyle: 'medium',
                timeStyle: 'short'
              }).format(new Date(refreshedAt))
            })}
          </span>
        ) : null}
        {outlineControl}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              aria-label={refreshLabel}
              variant="ghost"
              size="icon-sm"
              disabled={busy || !refreshEnabled}
              onClick={onRefresh}
            >
              <RefreshCw aria-hidden className={cn('size-4', busy && 'motion-safe:animate-spin')} />
            </Button>
          </TooltipTrigger>
          <TooltipContent>{refreshLabel}</TooltipContent>
        </Tooltip>
      </header>
      {error ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 border-b px-4 py-2 text-xs text-muted-foreground"
        >
          <span>{error}</span>
          <Button variant="link" size="inline" disabled={busy} onClick={onRefresh}>
            {t('wiki.retry', 'Try again')}
          </Button>
        </div>
      ) : null}
    </>
  )
}

export function WikiLoading(): React.JSX.Element | null {
  const t = useTranslate()
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(true), 200)
    return () => window.clearTimeout(timer)
  }, [])
  return visible ? (
    <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
      <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />
      {t('wiki.loading', 'Loading the wiki…')}
    </div>
  ) : null
}
