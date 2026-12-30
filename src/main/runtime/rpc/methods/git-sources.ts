import {
  GitSourcesAdd,
  GitSourcesApply,
  GitSourcesList,
  GitSourcesReview,
  GitSourcesTarget,
  GitSourcesWikiImage,
  GitSourcesWikiModel,
  GitSourcesWikiPage,
  GitSourcesWikiRead,
  GitSourcesWikiSearch
} from '../../../../shared/rpc-contract/git-sources-params'
import {
  registerDefaultGitSources,
  removedDefaultGitSources
} from '../../../git-sources/default-git-sources'
import { gitSourceRuntimeOf } from '../../../git-sources/git-source-runtime'
import {
  addGitSource,
  applyGitSourceItems,
  listGitSources,
  refreshGitWikiSkill,
  refreshGitSource,
  removeGitSource,
  reviewGitSourceItem
} from '../../../git-sources/git-sources-service'
import {
  listGitWikis,
  readGitWikiImage,
  readGitWikiPage,
  readGitWikiPageView,
  searchGitWikis
} from '../../../git-sources/git-wiki-reader'
import {
  checkWikiModel,
  clearWikiSearch,
  saveWikiSearch,
  wikiSearchStatus
} from '../../../git-sources/wiki-search/wiki-search-settings'
import { defineMethod, notShared } from '../core'
import { onHost } from './mcp-servers'

export const GIT_SOURCE_METHODS = [
  defineMethod({
    name: 'gitSources.list',
    ...notShared('workspace'),
    params: GitSourcesList,
    handler: async (_params, { runtime }) => ({
      sources: await listGitSources(gitSourceRuntimeOf(runtime)),
      removedDefaults: await removedDefaultGitSources()
    })
  }),
  defineMethod({
    name: 'gitSources.restoreDefaults',
    ...notShared('skills-admin'),
    params: GitSourcesList,
    handler: async (_params, { runtime }) => {
      // The list shows the downloads as they finish.
      await registerDefaultGitSources(gitSourceRuntimeOf(runtime), { restore: true })
      return { restored: true }
    }
  }),
  defineMethod({
    name: 'gitSources.add',
    ...notShared('skills-admin'),
    params: GitSourcesAdd,
    handler: async (params, { runtime }) => ({
      source: await addGitSource(gitSourceRuntimeOf(runtime), params)
    })
  }),
  defineMethod({
    name: 'gitSources.refresh',
    ...notShared('workspace'),
    params: GitSourcesTarget,
    handler: async ({ id }, { runtime }) => ({
      source: await refreshGitSource(gitSourceRuntimeOf(runtime), id)
    })
  }),
  defineMethod({
    name: 'gitSources.review',
    ...notShared('workspace'),
    params: GitSourcesReview,
    handler: (params, { runtime }) => reviewGitSourceItem(gitSourceRuntimeOf(runtime), params)
  }),
  defineMethod({
    name: 'gitSources.apply',
    ...notShared('skills-admin'),
    params: GitSourcesApply,
    handler: ({ id, items }, context) =>
      onHost(
        context,
        async () => ({
          source: await applyGitSourceItems(gitSourceRuntimeOf(context.runtime), id, items)
        }),
        'written'
      )
  }),
  defineMethod({
    name: 'gitSources.remove',
    ...notShared('skills-admin'),
    params: GitSourcesTarget,
    handler: ({ id }, context) =>
      onHost(
        context,
        async () => {
          await removeGitSource(gitSourceRuntimeOf(context.runtime), id)
          return { removed: true }
        },
        'written'
      )
  }),
  defineMethod({
    name: 'gitSources.wiki.search',
    ...notShared('workspace'),
    params: GitSourcesWikiSearch,
    handler: ({ query, places }) => searchGitWikis(query, places)
  }),
  defineMethod({
    name: 'gitSources.wiki.list',
    ...notShared('workspace'),
    params: GitSourcesList,
    handler: async () => ({ wikis: await listGitWikis() })
  }),
  defineMethod({
    name: 'gitSources.wiki.page',
    ...notShared('workspace'),
    params: GitSourcesWikiPage,
    handler: ({ id, path }) => readGitWikiPageView(id, path)
  }),
  defineMethod({
    name: 'gitSources.wiki.image',
    ...notShared('workspace'),
    params: GitSourcesWikiImage,
    handler: ({ id, version, path, offset }) => readGitWikiImage(id, version, path, offset)
  }),
  defineMethod({
    name: 'gitSources.wiki.model.status',
    ...notShared('workspace'),
    params: GitSourcesList,
    handler: () => wikiSearchStatus()
  }),
  defineMethod({
    name: 'gitSources.wiki.model.check',
    ...notShared('skills-admin'),
    params: GitSourcesWikiModel,
    handler: (params) => checkWikiModel(params)
  }),
  defineMethod({
    name: 'gitSources.wiki.model.save',
    ...notShared('skills-admin'),
    params: GitSourcesWikiModel,
    handler: async (params, { runtime }) => {
      const refused = await saveWikiSearch(params)
      if (!refused) {
        await refreshGitWikiSkill(gitSourceRuntimeOf(runtime))
      }
      return { refused }
    }
  }),
  defineMethod({
    name: 'gitSources.wiki.model.clear',
    ...notShared('skills-admin'),
    params: GitSourcesList,
    handler: async () => {
      await clearWikiSearch()
      return { cleared: true }
    }
  }),
  defineMethod({
    name: 'gitSources.wiki.read',
    ...notShared('workspace'),
    params: GitSourcesWikiRead,
    handler: ({ page, offset }) => readGitWikiPage(page, offset)
  })
] as const
