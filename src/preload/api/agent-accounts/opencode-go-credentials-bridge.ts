import { ipcRenderer } from 'electron'
import type { OpenCodeGoCredentialStatus } from '../../../shared/secure-storage/session-only-credential'
import type { PreloadApi } from '../../api-types'

export const opencodeGoCredentialsApi = {
  getStatus: (): Promise<OpenCodeGoCredentialStatus> =>
    ipcRenderer.invoke('opencodeGoCredentials:getStatus'),
  saveApiKey: (key: string): Promise<OpenCodeGoCredentialStatus> =>
    ipcRenderer.invoke('opencodeGoCredentials:saveApiKey', key),
  clearApiKey: (): Promise<OpenCodeGoCredentialStatus> =>
    ipcRenderer.invoke('opencodeGoCredentials:clearApiKey')
} satisfies PreloadApi['opencodeGoCredentials']
