// Telemetry transport is permanently disabled for air-gapped builds; all exports are local no-ops.

import type * as events from '../../shared/telemetry/telemetry-event-classification'
import type { OptInVia } from '../../shared/telemetry/schemas/telemetry-property-schemas'
import type { Store } from '../persistence/loading-store/store'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type { ConsentState } from './consent'

// NOTE: config/scripts/verify-telemetry-constants.mjs greps `const TELEMETRY_ENABLED = true|false`; keep that shape.
const TELEMETRY_ENABLED = false

let storeRef: Store | null = null

export type StartScheduler = (start: () => void) => void

export function shouldOptOutSdkAtInit(_consent: ConsentState): boolean {
  return true
}

export function initTelemetry(store: Store, _scheduleStart?: StartScheduler): void {
  storeRef = store
}

export const isTelemetryInitialized = (): boolean => storeRef !== null

export const telemetrySettings = (): GlobalSettings['telemetry'] | undefined =>
  storeRef?.getSettings().telemetry

export function isTelemetryEnabled(): boolean {
  return TELEMETRY_ENABLED
}

export function onTelemetryAvailable(_listener: () => void): () => void {
  return () => {}
}

export function track<N extends events.EventName>(_name: N, _props: events.EventProps<N>): boolean {
  return false
}

export async function setOptIn(_via: OptInVia, _optedIn: boolean): Promise<void> {}

export async function persistBannerAcknowledgeWithoutEmitting(): Promise<void> {}

export function trackAppOpenedOnce(): void {}

export async function shutdownTelemetry(): Promise<void> {}

export function _setStoreForTests(store: Store | null): void {
  storeRef = store
}
