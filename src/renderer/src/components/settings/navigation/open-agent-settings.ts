import { useAppStore } from '@/store/index'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export const MODEL_CONNECTION_SETTINGS_SECTION_ID = 'agents-model-connection'

/** Opens Settings › Agents on `host`, where each agent's Command setting lives, or one section of it. */
export function openAgentSettingsAction(
  host: RuntimeClientTarget | undefined,
  t: Translate = translate,
  sectionId?: string
): { label: string; disabled: false; onClick: () => void } {
  return {
    label: t('components.native-chat.install.openAgentSettings', 'Open Settings'),
    disabled: false,
    onClick: () => {
      const { openSettingsTarget, openSettingsPage } = useAppStore.getState()
      openSettingsTarget({
        pane: 'agents',
        repoId: null,
        ...(host ? { hostScope: host } : {}),
        ...(sectionId ? { sectionId } : {})
      })
      openSettingsPage()
    }
  }
}
