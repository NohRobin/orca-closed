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
  onStale: () => void
  onClose: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const pending = source.items.filter(isPendingGitSourceItem)
  // By token, so an item whose content changed is asked about again.
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  const chosen = pending.filter(({ token }) => !excluded.has(token))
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
              target={target}
              sourceId={source.id}
              item={item}
              checked={!excluded.has(item.token)}
              initiallyOpen={pending.length <= OPEN_ITEM_LIMIT}
              disabled={busy}
              onStale={onStale}
              onCheckedChange={(checked) =>
                setExcluded((current) => {
                  const next = new Set(current)
                  if (checked) {
                    next.delete(item.token)
                  } else {
                    next.add(item.token)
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
          <Button disabled={busy || chosen.length === 0} onClick={() => onApply(chosen)}>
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
