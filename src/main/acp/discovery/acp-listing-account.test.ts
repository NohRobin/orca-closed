import { expect, it, vi } from 'vitest'
import { directoryAccountBinding } from '../launch/acp-account-binding'
import { AcpListingRefused, prepareAcpListingAccount } from './acp-listing-account'

const binding = directoryAccountBinding('AGENT_HOME', (home) => home)
const failingWith = (error: Error) => ({
  launchAccount: { atLaunch: async () => '', current: () => null, target: () => null },
  account: {
    ...binding,
    prepare: async () => {
      throw error
    }
  }
})

it('lists anyway when the account files fail, but not on an account that refuses the listing', async () => {
  const assertCurrent = vi.fn()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  const failing = failingWith(new Error('disk full'))
  await expect(prepareAcpListingAccount(failing, {}, assertCurrent)).resolves.toBeUndefined()
  expect(warn).toHaveBeenCalled()
  const refused = new AcpListingRefused('no key')
  const refusing = failingWith(refused)
  await expect(prepareAcpListingAccount(refusing, {}, assertCurrent)).rejects.toBe(refused)
  expect(assertCurrent).toHaveBeenCalledTimes(1)
  warn.mockRestore()
})
