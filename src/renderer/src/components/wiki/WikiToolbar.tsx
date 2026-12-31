import React, { useEffect, useState } from 'react'
import { ArrowLeft, ExternalLink, List, Loader2, Maximize2, RefreshCw } from 'lucide-react'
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
  backToChat,
  onOpenFull,
  inPanel,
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
  backToChat: boolean
  onOpenFull?: () => void
  /** Beside a chat there is little room: icons, and the title keeps the rest. */
  inPanel: boolean
  onRefresh: () => void
  refreshEnabled: boolean
  busy: boolean
  error: string | null
  outlineControl?: React.ReactNode
  refreshedAt?: string
}): React.JSX.Element {
  const t = useTranslate()
  const locale = useIntlLocale()
  const backLabel = backToChat
    ? t('wiki.backToChat', 'Back to chat')
    : t('wiki.previous', 'Previous page')
  const refreshLabel = busy
    ? t('wiki.refreshing', 'Refreshing…')
    : t('wiki.refresh', 'Refresh wiki')
  const openFullLabel = t('wiki.openFull', 'Open in the full wiki')
  const refreshedText = refreshedAt
    ? t('wiki.lastRefresh', 'Last refreshed {{time}}', {
        time: new Intl.DateTimeFormat(locale, {
          dateStyle: 'medium',
          timeStyle: 'short'
        }).format(new Date(refreshedAt))
      })
    : null
  return (
    <>
      <header
        className={cn(
          'flex h-10 shrink-0 items-center border-b',
          inPanel ? 'px-1 @min-[300px]/reading:gap-1 @min-[300px]/reading:px-2' : 'gap-1 px-2'
        )}
      >
        {hasPages ? (
          <Button
            ref={listButton}
            variant="ghost"
            size="icon-sm"
            className="@min-[680px]/wiki:hidden"
            aria-label={t('wiki.list.label', 'Wiki pages')}
            title={t('wiki.list.label', 'Wiki pages')}
            onClick={onList}
          >
            <List aria-hidden />
          </Button>
        ) : null}
        {onBack ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={backLabel}
            title={backLabel}
            onClick={onBack}
          >
            <ArrowLeft aria-hidden />
          </Button>
        ) : null}
        <div className="min-w-0 flex-1">
          <span
            className={cn(
              'truncate px-2 text-xs font-medium',
              inPanel ? 'hidden @min-[300px]/reading:block' : 'block'
            )}
            title={title}
          >
            {title ?? t('wiki.title', 'Wiki')}
          </span>
        </div>
        {pageUrl ? (
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('wiki.openGitea', 'Open in Gitea')}
            title={t('wiki.openGitea', 'Open in Gitea')}
            onClick={() => openWikiWeb(pageUrl)}
          >
            <ExternalLink aria-hidden />
            <span
              className={cn(
                'hidden',
                inPanel ? '@min-[560px]/reading:inline' : '@min-[320px]/reading:inline'
              )}
            >
              {t('wiki.openGitea', 'Open in Gitea')}
            </span>
          </Button>
        ) : null}
        {onOpenFull ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={openFullLabel}
            title={openFullLabel}
            onClick={onOpenFull}
          >
            <Maximize2 aria-hidden />
          </Button>
        ) : null}
        {refreshedText ? (
          <span className="hidden px-1 text-2xs text-muted-foreground @min-[720px]/reading:inline">
            {refreshedText}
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
          <TooltipContent>
            {refreshLabel}
            {inPanel && refreshedText ? <div>{refreshedText}</div> : null}
          </TooltipContent>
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
