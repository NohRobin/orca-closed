import React from 'react'

import { ChecksPanelUpdatedAtMetadata } from './checks-panel-updated-at-metadata'
import { resolveChecksPanelHostedReviewModifierDestination } from '../review-actions/checks-panel-hosted-review-click-routing'

import { useTranslate } from '@/i18n/use-translate'
import type { ChecksPanelActiveContentModel } from './active-content-props'
import { ChecksPanelReviewHeader } from './review-header'

import { CHECK_ICON, CHECK_COLOR } from './check-presentation'
export function ChecksPanelActiveContent({
  model,
  refreshError
}: {
  model: ChecksPanelActiveContentModel
  refreshError: string | null
  coldChecks: boolean
  coldComments: boolean
  commentsError: string | null
}): React.JSX.Element | null {
  const t = useTranslate()
  const {
    activeReview,
    activeWorktree,
    activeWorktreeId,
    handleRefresh,
    handleOpenPR,
    handleUnlinkReview,
    handleLinkAnotherReview,
    isRefreshing,
    settings,
    setChecksPanelContentRef
  } = model
  if (!activeReview || activeReview.provider !== 'gitea') {
    return null
  }
  const StatusIcon = CHECK_ICON[activeReview.status]
  return (
    <div
      ref={setChecksPanelContentRef}
      className="flex-1 space-y-2.5 overflow-auto px-3 py-3 scrollbar-sleek"
    >
      {refreshError ? (
        <div role="alert" className="text-xs text-destructive">
          {refreshError}
        </div>
      ) : null}
      <ChecksPanelReviewHeader
        review={activeReview}
        isRefreshing={isRefreshing}
        canUnlinkReview={activeWorktree?.linkedGiteaPR === activeReview.number}
        modifierHintDestination={resolveChecksPanelHostedReviewModifierDestination(
          settings,
          Boolean(activeWorktreeId)
        )}
        onRefresh={() => void handleRefresh()}
        onOpenReview={handleOpenPR}
        onUnlinkReview={handleUnlinkReview}
        onLinkAnotherReview={handleLinkAnotherReview}
      />
      <div className="text-xs text-foreground">{activeReview.title}</div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        {StatusIcon ? (
          <StatusIcon className={`size-3.5 ${CHECK_COLOR[activeReview.status]}`} />
        ) : null}
        {t('checksPanel.gitea.commitStatus', 'Commit status')} · {activeReview.status}
      </div>
      {activeReview.updatedAt ? (
        <ChecksPanelUpdatedAtMetadata reviewShortLabel="PR" updatedAt={activeReview.updatedAt} />
      ) : null}
    </div>
  )
}
