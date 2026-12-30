// One item of the review dialog: what it is, and every line it would change.
import React, { useState } from 'react'
import { ChevronRight, Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Checkbox } from '@/components/ui/checkbox'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type {
  GitSourceFileReview,
  GitSourceItem
} from '../../../../../shared/git-sources/git-sources'
import { gitSourceChangeText, gitSourceKindText, gitSourceMissingEnvText } from './git-source-words'
import type { GitSourceItemDetail } from './use-git-source-item-details'

const LINE_CLASS = {
  context: '',
  gap: 'text-muted-foreground',
  added: 'bg-[var(--diff-added-background)]',
  removed: 'bg-[var(--diff-removed-background)]'
}
const LINE_MARK = { context: ' ', gap: '⋯', added: '+', removed: '-' }

export function GitSourceFileLines({ file }: { file: GitSourceFileReview }): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="overflow-hidden rounded-md border border-border">
      <div className="flex items-center gap-2 border-b border-border bg-muted/40 px-3 py-1.5 text-xs">
        <span className="min-w-0 flex-1 truncate font-mono" title={file.path}>
          {file.path}
        </span>
        {file.executable ? (
          <span className="shrink-0 text-status-warning-text">
            {t('settings.gitSources.review.executable', 'Runs as a program')}
          </span>
        ) : null}
        <span className="shrink-0 text-muted-foreground">
          {file.status === 'added'
            ? t('settings.gitSources.review.fileAdded', 'New file')
            : file.status === 'removed'
              ? t('settings.gitSources.review.fileRemoved', 'Deleted file')
              : t('settings.gitSources.review.fileChanged', 'Changed file')}
        </span>
      </div>
      {file.lines === null ? (
        <p className="px-3 py-2 text-xs text-muted-foreground">
          {t('settings.gitSources.review.binary', 'This isn’t a text file, so it can’t be shown.')}
        </p>
      ) : (
        <div
          className="scrollbar-sleek max-h-72 overflow-auto py-1 font-mono text-xs leading-5"
          tabIndex={0}
          role="group"
          aria-label={file.path}
        >
          <div className="w-max min-w-full">
            {file.lines.map((line, index) => (
              <div
                // oxlint-disable-next-line react-doctor/no-array-index-as-key -- a diff's lines never reorder and repeat text.
                key={index}
                className={cn('flex px-3 whitespace-pre select-text', LINE_CLASS[line.type])}
              >
                <span aria-hidden className="w-4 shrink-0 text-muted-foreground select-none">
                  {LINE_MARK[line.type]}
                </span>
                <span>{line.text || ' '}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {file.truncated ? (
        <p className="border-t border-border px-3 py-2 text-xs text-status-warning-text">
          {t(
            'settings.gitSources.review.truncated',
            'This file is long, so only its start is shown. Read the rest in the repository before you approve it.'
          )}
        </p>
      ) : null}
    </div>
  )
}

export function GitSourceItemReview({
  item,
  detail,
  checked,
  changed,
  initiallyOpen,
  disabled,
  onCheckedChange
}: {
  item: GitSourceItem
  /** Absent while it's being read. */
  detail: GitSourceItemDetail | undefined
  checked: boolean
  /** Not what the user saw when the review opened. */
  changed: boolean
  initiallyOpen: boolean
  disabled: boolean
  onCheckedChange: (checked: boolean) => void
}): React.JSX.Element {
  const t = useTranslate()
  const missing = gitSourceMissingEnvText(item, t)
  const [open, setOpen] = useState(initiallyOpen)
  const error = detail && 'error' in detail ? detail.error : null
  const expanded = open || error !== null

  return (
    <div className="space-y-2 border-t border-border py-3 first:border-t-0">
      <div className="flex items-start gap-3">
        <Checkbox
          className="mt-0.5"
          checked={checked}
          disabled={disabled || error !== null}
          aria-label={t('settings.gitSources.review.include', 'Include {{name}}', {
            name: item.name
          })}
          onCheckedChange={(next) => onCheckedChange(next === true)}
        />
        <button
          type="button"
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-start gap-2 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          onClick={() => setOpen((current) => !current)}
        >
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2 text-sm font-medium">
              <span className="min-w-0 break-all">{item.name}</span>
              <Badge variant={item.change === 'remove' ? 'destructive' : 'secondary'}>
                {gitSourceChangeText(item.change, t)}
              </Badge>
              <span className="text-xs font-normal text-muted-foreground">
                {gitSourceKindText(item.kind, t)}
              </span>
              {changed ? (
                <span className="text-xs font-normal text-status-warning-text">
                  {t('settings.gitSources.review.changed', 'Changed since you opened this')}
                </span>
              ) : null}
            </span>
            {item.detail ? (
              <span className="mt-0.5 block text-xs break-words text-muted-foreground">
                {item.detail}
              </span>
            ) : null}
            {missing ? (
              <span className="mt-0.5 block text-xs text-status-warning-text">{missing}</span>
            ) : null}
          </span>
          <ChevronRight
            aria-hidden
            className={cn(
              'mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform',
              expanded && 'rotate-90'
            )}
          />
        </button>
      </div>
      {expanded ? (
        <div className="space-y-2 pl-7">
          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {t(
                'settings.gitSources.review.unread',
                '{{reason}} It can’t be applied without being read. Close this and open it again to retry.',
                { reason: error }
              )}
            </p>
          ) : detail && 'files' in detail ? (
            detail.files.map((file) => <GitSourceFileLines key={file.path} file={file} />)
          ) : (
            <Loader2 className="size-4 animate-spin text-muted-foreground" />
          )}
        </div>
      ) : null}
    </div>
  )
}
