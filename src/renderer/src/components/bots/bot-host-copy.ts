import { translate } from '@/i18n/i18n'

export function botHostNeedsBotMessage(host: string): string {
  return translate('bots.host.createBotToConnect', 'Create a bot on {{host}} to connect this.', {
    host
  })
}
