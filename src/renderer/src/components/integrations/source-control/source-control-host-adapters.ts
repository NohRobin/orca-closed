import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'

import type { PreflightStatus } from '../../../../../preload/api/preflight/preflight-api'

import type { PreflightAdapter } from './use-host-preflight'

const PREFLIGHT_TIMEOUT_MS = 15_000

export const PREFLIGHT_ADAPTER: PreflightAdapter<PreflightStatus | null> = {
  refreshOnReconnect: true,
  notConnected: null,
  readStatus: async (target, signal, fresh = false) =>
    target.kind === 'environment'
      ? callRuntimeRpc<PreflightStatus>(
          target,
          'preflight.check',
          { force: fresh },
          { signal, timeoutMs: PREFLIGHT_TIMEOUT_MS }
        )
      : window.api.preflight.check({ force: fresh }),
  hostUnreachable: (t, host) =>
    t('components.integrations.hostUnreachable', "Couldn't reach {{host}}.", { host })
}
