import React from 'react'

import { useTranslate } from '@/i18n/use-translate'

import { BotAppRowButton } from './BotAppRow'

export function ManageButton({
  name,
  onClick
}: {
  name: string
  onClick: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <BotAppRowButton
      aria-label={t('bots.sharedActions.manageNamed', 'Manage {{name}}', { name })}
      onClick={onClick}
      className="min-w-0 shrink"
    >
      <span className="truncate">{t('bots.sharedActions.manage', 'Manage')}</span>
    </BotAppRowButton>
  )
}
