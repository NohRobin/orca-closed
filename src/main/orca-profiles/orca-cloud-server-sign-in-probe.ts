import type { OrcaCloudAuthConfig } from './cloud-auth/profile-cloud-auth-config'

/** Whether Orca Cloud accepts server sign-ins; disabled in air-gapped builds. */
export type OrcaServerSignInProbe = (
  config: Pick<OrcaCloudAuthConfig, 'apiBaseUrl'>,
  clientId: string
) => Promise<boolean>

export async function probeOrcaServerSignIn(
  _config: Pick<OrcaCloudAuthConfig, 'apiBaseUrl'>,
  _clientId: string
): Promise<boolean> {
  return false
}
