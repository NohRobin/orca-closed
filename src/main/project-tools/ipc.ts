import { app, ipcMain } from 'electron'
import { isAbsolute } from 'node:path'
import { isRepoOnCatalogHost } from '../../shared/execution-host/execution-host'
import { splitWorktreeIdForFilesystem } from '../../shared/worktree/id'
import type { ProjectRequest } from '../../shared/project-tools'
import { isFullTrustWindowSender } from '../window/app-window-registry'
import { resolveRegisteredWorktreePath } from '../ipc/worktrees/removal/registered-worktree-roots-cache'
import { resolveRepoForExecutionHost } from '../ipc/worktrees/repo-host-ownership'
import type { Store } from '../persistence/loading-store/store'
import { closeProjects, projectRequest } from './runner'

export function registerProjectTools(store: Store) {
  app.off('before-quit', closeProjects)
  app.on('before-quit', closeProjects)
  ipcMain.removeHandler('projectTools:request')
  ipcMain.handle('projectTools:request', async (event, request: ProjectRequest) => {
    if (!isFullTrustWindowSender(event.sender) || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('접근이 거부되었습니다.')
    }
    const parts = splitWorktreeIdForFilesystem(request.worktreeId)
    const repo = parts && resolveRepoForExecutionHost(store, parts.repoId)
    if (
      !parts ||
      !repo ||
      !isRepoOnCatalogHost(repo) ||
      !isAbsolute(parts.worktreePath) ||
      /^[\\/]{2}/.test(parts.worktreePath)
    ) {
      throw new Error('이 기능은 로컬 프로젝트에서만 사용할 수 있습니다.')
    }
    const root = await resolveRegisteredWorktreePath(parts.worktreePath, store)
    return projectRequest(root, request)
  })
}
