import { getAppEnvironment, hasAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { isDeviceManaged } from '../managed-policy/managed-policy-state'

export type OrcaCloudAuthConfig = {
  apiBaseUrl: string
  authorizeEndpoint: string
  sessionEndpoint: string
  refreshEndpoint: string
  capabilitiesEndpoint: string
  profileEndpoint: string
  orgEndpoint: string
  logoutEndpoint: string
  relayTokenEndpoint: string
  connectorTokenEndpoint: string
  relayDirectorUrl: string
  clientId: string
  scope: string
}

export function isPackagedOrcaBuild(): boolean {
  return hasAppEnvironment() && getAppEnvironment().isPackaged()
}

export function getOrcaCloudAuthConfig(
  _env: NodeJS.ProcessEnv = process.env,
  _packaged: boolean = isPackagedOrcaBuild(),
  _managed: boolean = isDeviceManaged()
): { configured: true; config: OrcaCloudAuthConfig } | { configured: false; setupMessage: string } {
  return {
    configured: false,
    setupMessage: 'Orca Cloud sign-in is disabled in this build.'
  }
}

export function allowsPlaintextOrcaCloudSession(
  _env: NodeJS.ProcessEnv = process.env,
  _packaged: boolean = isPackagedOrcaBuild()
): boolean {
  return false
}

export function isOrcaCloudDevAuthEnabled(
  _env: NodeJS.ProcessEnv = process.env,
  _packaged: boolean = isPackagedOrcaBuild()
): boolean {
  return false
}
