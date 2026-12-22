import { defineFixture } from '../../../component-fixtures/component-fixture'
import { useAppStoreKey } from '@/store/use-app-store-keys'

import { LOCAL_SETTINGS_HOST_SCOPE } from '../host-scope/settings-host-scope'
import { ChatNamingSetting } from './ChatNamingSetting'
import { appStoreActions } from '@/store/actions'

function ChatNamingPreview(): React.JSX.Element | null {
  const settings = useAppStoreKey('settings')
  const updateSettings = appStoreActions.updateSettings
  return settings ? (
    <ChatNamingSetting
      settings={settings}
      updateSettings={updateSettings}
      writeSourceControlAiSettings={async () => {}}
      hostScope={LOCAL_SETTINGS_HOST_SCOPE}
      forceVisible
    />
  ) : null
}

export const off = defineFixture({ width: 720, render: () => <ChatNamingPreview /> })
