import type { Repo } from '../../../shared/repository/repo-types'
import type { RuntimeStore } from '../construction/runtime-store-contract'

export class RuntimeRepositoryForkBackfill {
  constructor(
    _getStore: () => RuntimeStore | null,
    _notifyChanged: () => void
  ) {}

  start(): void {}

  run(): Promise<void> {
    return Promise.resolve()
  }

  enqueue(_repos: readonly Repo[]): Promise<void> {
    return Promise.resolve()
  }

  resolve(_repo: Repo): Promise<boolean> {
    return Promise.resolve(false)
  }
}
