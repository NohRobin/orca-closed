import { ipcRenderer } from 'electron'
import { subscribeToIpc } from '../subscribe-to-ipc'
import type { ModelConnectionApi } from './model-connection-api'

export const modelConnectionApi: ModelConnectionApi = {
  check: (args) => ipcRenderer.invoke('modelConnection:check', args),
  cancel: (requestId) => ipcRenderer.invoke('modelConnection:cancel', requestId),
  onStep: (callback) =>
    subscribeToIpc('modelConnection:step', (_event, progress) => callback(progress))
}
