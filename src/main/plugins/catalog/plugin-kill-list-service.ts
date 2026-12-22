import type {
  PluginKillList,
  PluginKillListEntry
} from '../../../shared/plugins/catalog/plugin-kill-list'
import type { PluginKillListStore } from './plugin-kill-list-store'

export const PLUGIN_KILL_LIST_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000
export const PLUGIN_KILL_LIST_RETRY_MS = 15 * 60 * 1000

type PluginKillListFetcher = () => Promise<PluginKillList>

function emptyKillList(): PluginKillList {
  return { version: 1, generatedAt: '1970-01-01T00:00:00Z', plugins: [] }
}

export class PluginKillListService {
  constructor(_options: {
    pluginsDataDir: string
    store?: PluginKillListStore
    fetcher?: PluginKillListFetcher
  }) {}

  async initialize(): Promise<void> {}

  onChanged(_listener: () => void): () => void {
    return () => {}
  }

  find(_pluginKey: string): PluginKillListEntry | null {
    return null
  }

  reason(_pluginKey: string): string | null {
    return null
  }

  snapshot(): PluginKillList | null {
    return null
  }

  async refresh(): Promise<PluginKillList> {
    return emptyKillList()
  }

  syncPeriodicRefresh(_enabled: boolean, _intervalMs = PLUGIN_KILL_LIST_REFRESH_INTERVAL_MS): void {}

  dispose(): void {}
}

export async function fetchPluginKillList(
  _fetcher?: typeof fetch,
  _url?: string
): Promise<PluginKillList> {
  return emptyKillList()
}
