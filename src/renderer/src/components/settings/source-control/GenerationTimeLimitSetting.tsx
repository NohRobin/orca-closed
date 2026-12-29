import type React from 'react'
import type { SourceControlAiSettings } from '../../../../../shared/source-control/ai/settings/source-control-ai-settings-types'
import {
  GENERATION_TIME_LIMIT_CHOICES,
  generationTimeLimitSeconds
} from '../../../../../shared/source-control/ai/generation/generation-time-limit'
import { useIntlLocale } from '@/i18n/use-translate'
import { formatMinutesDuration } from '@/i18n/ui-intl-formatters'
import { Label } from '../../ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { getGenerationTimeLimitSearchEntry } from './commit-message-ai-search'

/** How long a commit message or pull request text may take before Orca stops waiting. */
export function GenerationTimeLimitSetting({
  config,
  onChange
}: {
  config: Pick<SourceControlAiSettings, 'generationTimeLimitSeconds'>
  onChange: (seconds: number) => void
}): React.JSX.Element {
  const intlLocale = useIntlLocale()
  const { title, description, keywords } = getGenerationTimeLimitSearchEntry()
  const value = generationTimeLimitSeconds(config.generationTimeLimitSeconds)
  // A value typed into the settings file stays selectable instead of showing blank.
  const choices = [...new Set<number>([...GENERATION_TIME_LIMIT_CHOICES, value])].sort(
    (left, right) => left - right
  )
  return (
    <SearchableSetting
      title={title}
      description={description}
      keywords={keywords}
      className="flex items-center justify-between gap-4 py-3"
    >
      <div className="space-y-1">
        <Label htmlFor="source-control-ai-time-limit">{title}</Label>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      <Select value={String(value)} onValueChange={(next) => onChange(Number(next))}>
        <SelectTrigger id="source-control-ai-time-limit" size="sm" className="w-32 shrink-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {choices.map((seconds) => (
            <SelectItem key={seconds} value={String(seconds)}>
              {formatMinutesDuration(seconds / 60, intlLocale)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </SearchableSetting>
  )
}
