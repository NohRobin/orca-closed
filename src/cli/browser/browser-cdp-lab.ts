import type { CommandHandler } from '../dispatch/dispatch'
import { isRecord } from '../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import { getOptionalStringFlagAllowingEmpty, getRequiredStringFlag } from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { normalizeBrowserPageReference } from '../tab-reference/copied-tab-reference'

export const browserCdpLabHandler: CommandHandler = async ({ flags, client, json }) => {
  if (client.isRemote) {
    throw new RuntimeClientError(
      'invalid_argument',
      '직접 연결 실험실은 이 컴퓨터의 Orca CLI에서만 사용할 수 있습니다.'
    )
  }
  const action = getRequiredStringFlag(flags, 'action')
  const result = await client.call<unknown>('browser.tabCdp', {
    action,
    ...(action === 'status'
      ? {}
      : { page: normalizeBrowserPageReference(getRequiredStringFlag(flags, 'page')) }),
    ...Object.fromEntries(
      ['element', 'value', 'key']
        .filter((flag) => flags.has(flag))
        .map((flag) => [flag, getOptionalStringFlagAllowingEmpty(flags, flag)])
    )
  })
  printResult(result, json, (value) =>
    isRecord(value) && typeof value.snapshot === 'string'
      ? [value.snapshot, value.blocked].filter(Boolean).join('\n\n')
      : JSON.stringify(value)
  )
}
