import { getDefaultSettings } from '../../../../../shared/orca-profiles/constants'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { getDeleteOrcaChatsSearchEntry } from './behavior/delete-agent-history-search'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { DeleteAgentHistoryWithWorkspaceSetting } from './behavior/DeleteAgentHistoryWithWorkspaceSetting'

const settings = getDefaultSettings('/Users/test')

function Setting(): React.JSX.Element {
  const current = useAppStoreKey('settings') ?? settings
  return (
    <SettingsGroup>
      <DeleteAgentHistoryWithWorkspaceSetting
        hostScope={{ target: { kind: 'local' }, available: true }}
        settings={current}
      />
    </SettingsGroup>
  )
}

export const off = defineFixture({
  width: 640,
  store: { settings },
  render: () => <Setting />
})

export const confirm = defineFixture({
  width: 640,
  store: { settings },
  render: () => <Setting />,
  interact: async (frame) => {
    frame
      .querySelector<HTMLElement>(
        `[role="switch"][aria-label="${CSS.escape(getDeleteOrcaChatsSearchEntry().title)}"]`
      )
      ?.click()
  }
})

function mockHistorySizes(): void {
  const call = window.api.runtime.call
  Object.assign(window.api, {
    runtime: {
      ...window.api.runtime,
      call: async ({ method }: { method: string }) => {
        if (method === 'workspaceCleanup.orcaChatHistoryDiskUsage') {
          return {
            id: 'fixture',
            ok: true,
            result: { bytes: 24_910_810_317 }
          }
        }
        return call({ method })
      }
    }
  })
}

export const orcaChatHistorySizeTooltip = defineFixture({
  width: 640,
  store: { settings },
  setup: mockHistorySizes,
  render: () => <Setting />,
  interact: async (frame) => {
    frame.ownerDocument.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }))
    frame.querySelector<HTMLElement>('[data-slot="tooltip-trigger"]')?.focus()
  }
})
