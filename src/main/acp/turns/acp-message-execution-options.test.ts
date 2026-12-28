import { expect, it } from 'vitest'
import type { SessionConfigOption } from '../generated/acp-protocol.generated'
import { acpLaunchSpecFor } from '../launch/acp-launch-registry'
import { writeAcpSessionOption } from '../options/acp-session-option-write'
import { AcpStructuredOptions } from '../options/acp-structured-options'
import type { AcpStructuredSession } from '../session/acp-structured-session-contract'
import { applyAcpMessageOptions } from './acp-message-execution-options'

const FLASH = 'opencode-go/deepseek-v4.1-flash'
const MIMO = 'opencode-go/mimo-v2'

function configFor(model: string, effort: string): SessionConfigOption[] {
  const select = (id: string, category: string, currentValue: string, values: string[]) => ({
    id,
    name: id,
    category,
    type: 'select' as const,
    currentValue,
    options: values.map((value) => ({ value, name: value }))
  })
  return [
    select('model', 'model', model, [FLASH, MIMO]),
    select('effort', 'thought_level', effort, ['high', 'default'])
  ]
}

it('trusts a matching OpenCode model only after it belongs to the session', () => {
  const options = new AcpStructuredOptions(acpLaunchSpecFor('opencode')!.dialect)
  const session = { configOptions: configFor(FLASH, 'default') }
  const satisfied = () =>
    options.adoptSatisfiedWrite('model', FLASH, options.write('model', FLASH)!)

  options.adoptSession(session, 'new')
  options.adoptConfigOptions(session.configOptions)
  expect(satisfied()).toBe(false)

  options.adoptOwnWrite('model', FLASH)
  options.invalidateInput('effort')
  options.adoptConfigOptions(configFor(FLASH, 'high'))
  expect(satisfied()).toBe(true)

  // After a restart, OpenCode reports another chat's last pick for a chat that never set a model.
  options.adoptSession(session, 'loaded')
  options.adoptConfigOptions(session.configOptions)
  expect(options.matchesNativeRestoredOption('model', FLASH)).toBe(false)
  expect(satisfied()).toBe(false)

  options.adoptOwnWrite('model', FLASH)
  expect(satisfied()).toBe(true)
})

it.each(['opencode', 'opencode2'])(
  '%s writes a #variant model once, not on every send',
  async (agent) => {
    const spec = acpLaunchSpecFor(agent)!
    const options = new AcpStructuredOptions(spec.dialect)
    options.adoptSession({ configOptions: configFor(MIMO, 'default') }, 'new')
    const writes: string[] = []
    // OpenCode's ACP server takes `provider/model/variant` and reports the variant as the effort.
    const connection = {
      setConfigOption: async (configId: string, value: string) => {
        writes.push(`${configId}=${value}`)
        return { configOptions: configFor(FLASH, 'high') }
      },
      setModel: async () => {
        throw new Error('OpenCode lists a model option')
      }
    }
    const setOption = async (key: string, value: string): Promise<void> => {
      options.notePick(key)
      const bound = { agent: spec.agent, timeoutMs: 1000, key, value }
      await writeAcpSessionOption(connection, options, options.write(key, value)!, bound)
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: option application reads only spec and options
    const session = { spec, options } as AcpStructuredSession
    for (let turn = 0; turn < 3; turn += 1) {
      await expect(
        applyAcpMessageOptions(session, { model: `${FLASH}#high` }, setOption, () => true)
      ).resolves.toBe(true)
    }
    expect(writes).toEqual([`model=${FLASH}/high`])
    expect(options.reported()).toEqual({ model: FLASH, effort: 'high' })
    // Switching back from a split #variant to plain model still writes to reset the variant.
    await expect(
      applyAcpMessageOptions(session, { model: FLASH }, setOption, () => true)
    ).resolves.toBe(true)
    expect(writes).toEqual([`model=${FLASH}/high`, `model=${FLASH}`])
  }
)
