import { expect, it } from 'vitest'
import { getOpenCodeCliCapabilities } from './opencode-cli-version'

it.each([
  ['opencode v2.2.5\n', '2.2.5', 'v2'],
  ['\u001b[1mopencode\u001b[0m \u001b[2mv\u001b[0m\u001b[1m2.2.5\u001b[0m\n', '2.2.5', 'v2'],
  ['1.3.0\n', '1.3.0', 'v1'],
  ['command not found', null, 'unknown'],
  [null, null, 'unknown']
])('reads %j as %s', (output, version, pluginApi) => {
  expect(getOpenCodeCliCapabilities(output)).toMatchObject({ version, pluginApi })
})
