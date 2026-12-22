import { translate } from '@/i18n/i18n'

export type BotConnectorTitle = {
  service: string
  name?: string
}

/** The text between service and name, also drawn as the end of the service part. */
export function botConnectorTitleSeparator(): string {
  return translate('bots.connector.titleSeparator', ' · ')
}

export function botConnectorTitleText(title: BotConnectorTitle): string {
  return title.name ? `${title.service}${botConnectorTitleSeparator()}${title.name}` : title.service
}
