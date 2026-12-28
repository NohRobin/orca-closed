import {
  GitSourcesAdd,
  GitSourcesApply,
  GitSourcesList,
  GitSourcesReview,
  GitSourcesTarget,
  GitSourcesWikiGraph,
  GitSourcesWikiImage,
  GitSourcesWikiModel,
  GitSourcesWikiPage,
  GitSourcesWikiRead,
  GitSourcesWikiRelations,
  GitSourcesWikiSearch
} from '../../../../shared/rpc-contract/git-sources-params'
import {
  addGitSource,
  applyGitSourceItems,
  listGitSources,
  refreshGitWikiSkill,
  refreshGitSource,
  removeGitSource,
  reviewGitSourceItem,
  type GitSourceRuntime
} from '../../../git-sources/git-sources-service'
import {
  listGitWikis,
  readGitWikiGraph,
  readGitWikiImage,
  readGitWikiRelations,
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
import { agentOwnMcpConfig } from '../../../mcp-servers/agent-own-mcp-server-names'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { defineMethod, notShared } from '../core'
import { onHost } from './mcp-servers'

const hostOf = (runtime: OrcaRuntimeService): GitSourceRuntime => ({
  skills: runtime,
  agentMcpServerNames: async () => {
    const configs = await Promise.all(
      ['claude', 'opencode'].map((agent) => agentOwnMcpConfig(agent, process.env, null))
    )
    return new Set(
      configs.flatMap(({ names, orcaOwned }) => names.filter((name) => !orcaOwned.has(name)))
    )
  }
})

export const GIT_SOURCE_METHODS = [
  defineMethod({
    name: 'gitSources.list',
    ...notShared('workspace'),
    params: GitSourcesList,
    handler: async (_params, { runtime }) => ({ sources: await listGitSources(hostOf(runtime)) })
  }),
  defineMethod({
    name: 'gitSources.add',
    ...notShared('skills-admin'),
    params: GitSourcesAdd,
    handler: async (params, { runtime }) => ({
      source: await addGitSource(hostOf(runtime), params)
    })
  }),
  defineMethod({
    name: 'gitSources.refresh',
    ...notShared('workspace'),
    params: GitSourcesTarget,
    handler: async ({ id }, { runtime }) => ({
      source: await refreshGitSource(hostOf(runtime), id)
    })
  }),
  defineMethod({
    name: 'gitSources.review',
    ...notShared('workspace'),
    params: GitSourcesReview,
    handler: (params, { runtime }) => reviewGitSourceItem(hostOf(runtime), params)
  }),
  defineMethod({
    name: 'gitSources.apply',
    ...notShared('skills-admin'),
    params: GitSourcesApply,
    handler: ({ id, items }, context) =>
      onHost(
        context,
        async () => ({ source: await applyGitSourceItems(hostOf(context.runtime), id, items) }),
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
          await removeGitSource(hostOf(context.runtime), id)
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
    name: 'gitSources.wiki.graph',
    ...notShared('workspace'),
    params: GitSourcesWikiGraph,
    handler: ({ id, version }) => readGitWikiGraph(id, version)
  }),
  defineMethod({
    name: 'gitSources.wiki.relations',
    ...notShared('workspace'),
    params: GitSourcesWikiRelations,
    handler: ({ id, version, path, includeSimilar }) =>
      readGitWikiRelations(id, version, path, includeSimilar)
  }),
  defineMethod({
    name: 'gitSources.wiki.image',
    ...notShared('workspace'),
    params: GitSourcesWikiImage,
    handler: ({ id, version, path }) => readGitWikiImage(id, version, path)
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
        await refreshGitWikiSkill(hostOf(runtime))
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
