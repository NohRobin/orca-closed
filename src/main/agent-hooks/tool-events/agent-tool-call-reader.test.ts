import { describe, expect, it } from 'vitest'
import { createPluginWorkerRuntime } from '../../plugins/workers/child-runtime/plugin-host-runtime'
import {
  pluginCancel,
  pluginEvent,
  pluginRequest,
  pluginResult,
  type PluginEnvelope
} from '../../../shared/plugins/frames/plugin-protocol'

describe('readAgentToolCall', () => {
  it('cancels descendant host calls when a plugin worker hook invocation is cancelled', async () => {
    const sent: PluginEnvelope[] = []
    const runtime = createPluginWorkerRuntime({
      send: (message) => sent.push(message),
      importModule: async () => ({
        default(api: {
          hooks: { on: (event: string, fn: (event: unknown) => Promise<void>) => void }
          host: { call: (method: string, params: unknown) => Promise<unknown> }
        }) {
          api.hooks.on('agent.tool.after', async (event) => {
            await api.host.call('workspace.list', event)
          })
        }
      }),
      exit: () => {
        throw new Error('unexpected worker exit')
      }
    })
    await runtime.handleMessage(
      pluginEvent('init', {
        pluginId: 'test.cancel',
        pluginRoot: '/virtual',
        mainEntry: 'index.js',
        grantedCapabilities: []
      })
    )

    const first = runtime.handleMessage(
      pluginRequest(1, 'hook.run', { event: 'agent.tool.after', payload: { callId: 'c1' } })
    )
    await runtime.handleMessage(pluginCancel(1))
    await first

    const hostReq = sent.find((m) => m.kind === 'req')
    expect(hostReq?.kind).toBe('req')
    expect(
      sent.some((m) => m.kind === 'cancel' && hostReq?.kind === 'req' && m.id === hostReq.id)
    ).toBe(true)

    // Subsequent valid invocation still completes cleanly.
    const second = runtime.handleMessage(
      pluginRequest(2, 'hook.run', { event: 'agent.tool.after', payload: { callId: 'c2' } })
    )
    const secondHostReq = sent.filter((m) => m.kind === 'req')[1]
    expect(secondHostReq?.kind).toBe('req')
    if (secondHostReq?.kind === 'req') {
      await runtime.handleMessage(pluginResult(secondHostReq.id, []))
    }
    await second
    expect(sent.some((m) => m.kind === 'res' && m.id === 2 && !m.error)).toBe(true)
  })
})
