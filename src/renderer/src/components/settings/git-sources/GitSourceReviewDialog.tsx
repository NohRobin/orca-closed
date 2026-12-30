import React, { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import type { GitSourceItem, GitSourceView } from '../../../../../shared/git-sources/git-sources'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { GitSourceItemReview } from './GitSourceItemReview'
import { isPendingGitSourceItem } from './git-source-words'
import { useGitSourceItemDetails } from './use-git-source-item-details'

const OPEN_ITEM_LIMIT = 5

export function GitSourceReviewDialog({
  target,
  source,
  busy,
  onApply,
  onStale,
  onClose
}: {
  target: RuntimeClientTarget
  source: GitSourceView
  busy: boolean
  onApply: (items: GitSourceItem[]) => void
  onStale: () => unknown
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const pending = source.items.filter(isPendingGitSourceItem)
  // By token, so what appears or changes while this is open waits for the user to include it.
  const [shownFirst] = useState<ReadonlySet<string>>(
    () => new Set(pending.map(({ token }) => token))
  )
  const [included, setIncluded] = useState(shownFirst)
  const details = useGitSourceItemDetails(target, source.id, pending, onStale)
  const chosen = pending.filter(({ token }) => {
    const detail = details.get(token)
    return included.has(token) && !(detail && 'error' in detail)
  })
  const unread = chosen.some(({ token }) => !details.has(token))
  return (
    <Dialog open onOpenChange={(open) => (open || busy ? undefined : onClose())}>
      <DialogContent className="flex max-h-[calc(100vh-4rem)] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {t('settings.gitSources.review.title', 'Review changes from {{name}}', {
              name: source.name
            })}
          </DialogTitle>
          <DialogDescription>
            {t(
              'settings.gitSources.review.description',
              'Skills and MCP servers can run commands on this computer. Apply only what you’ve read and trust.'
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="scrollbar-sleek -mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          {pending.map((item) => (
            <GitSourceItemReview
              key={item.token}
              item={item}
              detail={details.get(item.token)}
              checked={chosen.includes(item)}
              changed={!shownFirst.has(item.token)}
              initiallyOpen={pending.length <= OPEN_ITEM_LIMIT}
              disabled={busy}
              onCheckedChange={(checked) =>
                setIncluded((current) => {
                  const next = new Set(current)
                  if (checked) {
                    next.add(item.token)
                  } else {
                    next.delete(item.token)
                  }
                  return next
                })
              }
            />
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={onClose}>
            {t('settings.gitSources.cancel', 'Cancel')}
          </Button>
          <Button disabled={busy || unread || chosen.length === 0} onClick={() => onApply(chosen)}>
            {busy ? <Loader2 className="animate-spin" /> : null}
            {t('settings.gitSources.review.apply', 'Apply {{count}} selected', {
              count: chosen.length
            })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
