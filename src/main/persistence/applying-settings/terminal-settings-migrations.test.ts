import { expect, it } from 'vitest'
import { stripRetiredGlobalSettings } from './terminal-settings-migrations'

it('drops the retired first-bot card skip flag and keeps Enable bots as saved', () => {
  for (const botsEnabled of [true, false]) {
    const stored = { botsEnabled, botsOnboardingCardHidden: true }
    expect(stripRetiredGlobalSettings(stored)).toEqual({ botsEnabled })
  }
})

it('drops the removed phone and emulator settings and keeps the rest', () => {
  const stored = {
    botsEnabled: true,
    experimentalMobile: true,
    mobileEmulatorEnabled: true,
    mobileEmulatorRecentDevices: [{ id: 'udid' }],
    androidSdkPath: '/opt/android',
    mobilePairingCustomAddresses: ['100.64.0.1']
  }
  expect(stripRetiredGlobalSettings(stored)).toEqual({ botsEnabled: true })
})
