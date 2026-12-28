import {
  GitSourcesAdd,
  GitSourcesApply,
  GitSourcesList,
  GitSourcesReview,
  GitSourcesTarget
} from '../../../../shared/rpc-contract/git-sources-params'
import {
  addGitSource,
  applyGitSourceItems,
  listGitSources,
  refreshGitSource,
  removeGitSource,
  reviewGitSourceItem
} from '../../../git-sources/git-sources-service'
import { defineMethod, notShared } from '../core'

export const GIT_SOURCE_METHODS = [
  defineMethod({
    name: 'gitSources.list',
    ...notShared('workspace'),
    params: GitSourcesList,
    handler: async (_params, { runtime }) => ({ sources: await listGitSources(runtime) })
  }),
  defineMethod({
    name: 'gitSources.add',
    ...notShared('skills-admin'),
    params: GitSourcesAdd,
    handler: async (params, { runtime }) => ({ source: await addGitSource(runtime, params) })
  }),
  defineMethod({
    name: 'gitSources.refresh',
    ...notShared('workspace'),
    params: GitSourcesTarget,
    handler: async ({ id }, { runtime }) => ({ source: await refreshGitSource(runtime, id) })
  }),
  defineMethod({
    name: 'gitSources.review',
    ...notShared('workspace'),
    params: GitSourcesReview,
    handler: (params, { runtime }) => reviewGitSourceItem(runtime, params)
  }),
  defineMethod({
    name: 'gitSources.apply',
    ...notShared('skills-admin'),
    params: GitSourcesApply,
    handler: async ({ id, items }, { runtime }) => ({
      source: await applyGitSourceItems(runtime, id, items)
    })
  }),
  defineMethod({
    name: 'gitSources.remove',
    ...notShared('skills-admin'),
    params: GitSourcesTarget,
    handler: async ({ id }, { runtime }) => {
      await removeGitSource(runtime, id)
      return { removed: true }
    }
  })
] as const
