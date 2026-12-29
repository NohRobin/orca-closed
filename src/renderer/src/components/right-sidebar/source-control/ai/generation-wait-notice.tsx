import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useNow } from '@/lib/window-activity/use-now'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { generationTimeLimitSeconds } from '../../../../../../shared/source-control/ai/generation/generation-time-limit'

/** From here the wait is likely the model's queue rather than a normal answer. */
const SLOW_AFTER_SECONDS = 20

/** The agent hands its text over only once it is finished, so until then no answer has arrived. */
export function GenerationWaitNotice({
  startedAt,
  onCancel,
  className
}: {
  startedAt: number
  /** Omit where a Stop button already sits beside the notice. */
  onCancel?: () => void
  className?: string
}): React.JSX.Element {
  const t = useTranslate()
  const settings = useAppStoreKey('settings')
  const seconds = Math.max(0, Math.floor((useNow(1_000) - startedAt) / 1_000))
  const limit = generationTimeLimitSeconds(settings?.sourceControlAi?.generationTimeLimitSeconds)
  return (
    <div className={cn('text-[11px] text-muted-foreground', className)} data-generation-wait>
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0">
          {t('sourceControl.textGeneration.wait.firstAnswer', 'Waiting for the first answer')}
          <span className="block tabular-nums">
            {t(
              'sourceControl.textGeneration.wait.elapsed',
              '{{seconds}}s so far, stops at {{limit}}s',
              { seconds, limit }
            )}
          </span>
        </span>
        {onCancel ? (
          <Button type="button" variant="outline" size="xs" className="shrink-0" onClick={onCancel}>
            {t('sourceControl.textGeneration.wait.cancel', 'Cancel')}
          </Button>
        ) : null}
      </div>
      {seconds >= SLOW_AFTER_SECONDS ? (
        <p className="mt-1">
          {t(
            'sourceControl.textGeneration.wait.slow',
            'It can take longer while many people use the model. You can keep waiting without asking again.'
          )}
        </p>
      ) : null}
    </div>
  )
}
