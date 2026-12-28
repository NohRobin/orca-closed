import type React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'

export function GeneralAppVersion(): React.JSX.Element {
  const t = useTranslate()
  return (
    <SettingsGroup title={t('settings.general.appVersion.title', 'About')}>
      <SettingsRow
        label={t('settings.general.appVersion.label', 'Orca version')}
        control={
          <span className="font-mono text-sm text-muted-foreground select-text">
            {ORCA_RELEASE_VERSION}
          </span>
        }
      />
    </SettingsGroup>
  )
}
