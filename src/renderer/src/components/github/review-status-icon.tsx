import type React from 'react'
import { createElement } from 'react'
import type { HostedReviewProvider } from '../../../../shared/source-control/hosted-review/hosted-review-contracts'
import { cn } from '@/lib/class-names'
import { PullRequestIcon } from '@/components/sidebar/workspace-card/identity/worktree-card-glyphs'
import {
  getReviewIconTone,
  getReviewStateIcon,
  type ReviewIconToneInput
} from './review-state-presentation'

export type ReviewIconReview = ReviewIconToneInput & {
  provider?: HostedReviewProvider
}

export function ReviewIcon({
  review,
  className,
  showChecks = true,
  'aria-hidden': ariaHidden
}: {
  review: ReviewIconReview
  className?: string
  variant?: 'provider' | 'generic'
  showChecks?: boolean
  'aria-hidden'?: React.AriaAttributes['aria-hidden']
}): React.JSX.Element {
  const Icon = getReviewStateIcon(review.state) ?? PullRequestIcon
  return createElement(Icon, {
    className: cn(className, getReviewIconTone(review, { showChecks })),
    ...(ariaHidden !== undefined ? { 'aria-hidden': ariaHidden } : {})
  })
}
