import React, { useCallback, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useRailPageSearchShortcut } from '@/components/rail-page/rail-page-search-shortcut'
import { openMcpServersSettings } from '@/components/settings/navigation/open-mcp-servers-settings'
import { gitSourceErrorText } from '@/components/settings/git-sources/git-source-words'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import { appStoreActions } from '@/store/actions'
import { useAppStoreFields, useAppStoreKey } from '@/store/use-app-store-keys'
import { wikiPageWebAddress, wikiWebAddress } from '../../../../shared/git-sources/wiki-links'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { focusWikiResult, WikiSearchResults } from './list/WikiSearchResults'
import { WikiTree } from './list/WikiTree'
import { useWikiSearch } from './list/use-wiki-search'
import { useWikiFolders } from './list/use-wiki-folders'
import { wikiTree } from './list/wiki-tree'
import { WikiLeftOutNote } from './WikiLeftOutNote'
import { WikiLoading, WikiToolbar } from './WikiToolbar'
import { WikiReading } from './reading/WikiReading'
import { useWikiVisits } from './use-wiki-visits'
import { useWikiDocument, useWikiLibrary } from './use-wiki-library'
import {
  findWikiPage,
  homeWikiPage,
  wikiPageName,
  wikiPlaceKey,
  type WikiJump,
  type WikiPlace
} from './wiki-place'

function WikiHostPage({
  host,
  target,
  citation
}: {
  host: string | null
  target: RuntimeClientTarget
  citation?: WikiPlace
}): React.JSX.Element {
  const t = useTranslate()
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const toggleList = useRef<HTMLButtonElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const tree = useRef<HTMLDivElement>(null)
  const composing = useRef(false)
  const [query, setQuery] = useState('')
  const { wikis, error, busy, downloading, refresh, reload } = useWikiLibrary(target)
  const list = useMemo(() => wikis ?? [], [wikis])
  const home = useMemo(() => homeWikiPage(list), [list])
  const nodes = useMemo(() => wikiTree(list), [list])
  const visits = useWikiVisits(host, home, wikis !== null, citation)
  const { place, scroll, visit, open } = visits
  const [showList, setShowList] = useState(!visits.initial?.place)
  const current = useMemo(() => (place ? findWikiPage(list, place) : null), [list, place])
  const wiki = list.find(({ id }) => id === place?.id)
  const { view, failed, retry } = useWikiDocument(target, current, wiki?.version, reload)
  const search = useWikiSearch(
    target,
    query,
    list.map(({ id, version }) => `${id}:${version ?? ''}`).join(',')
  )
  const querying = Boolean(query.trim())
  const hasPages = nodes.some(({ children, page }) => children.length || page)
  const openSettings = (): void => openMcpServersSettings(target)
  const allLeftOut = !hasPages && list.some(({ leftOutPages }) => leftOutPages)
  const listError = wiki?.error ?? list.find((entry) => entry.error)?.error
  const { folders, toggle: toggleFolder } = useWikiFolders(current)
  const web = place ? wiki : list[0]
  const pageUrl =
    web && current ? wikiPageWebAddress(web, current.path) : web ? wikiWebAddress(web) : null

  const onOpen = useCallback(
    (next: WikiPlace, jump?: WikiJump): void => {
      open(next, jump)
      setShowList(false)
      if (!jump || 'scrollTop' in jump) {
        requestAnimationFrame(() =>
          root.current?.querySelector<HTMLElement>('article h1')?.focus({ preventScroll: true })
        )
      }
    },
    [open]
  )

  const focusSearch = useCallback((): void => {
    setShowList(true)
    requestAnimationFrame(() => {
      input.current?.focus()
      input.current?.select()
    })
  }, [])
  useRailPageSearchShortcut({
    rootRef: root,
    inputRef: input,
    triggerRef: toggleList,
    openForShortcut: focusSearch,
    enabled: true
  })

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (
      event.defaultPrevented ||
      composing.current ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229
    ) {
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (query) {
        setQuery('')
        focusSearch()
      } else if (!showList && toggleList.current?.checkVisibility()) {
        focusSearch()
      } else {
        appStoreActions.closeWikiPage()
      }
      return
    }
    const field = event.target === input.current
    if (event.key === 'Enter' && field && querying) {
      const first = results.current?.querySelector<HTMLButtonElement>('[data-wiki-result]')
      if (first) {
        first.click()
      } else {
        search.searchNow()
      }
      event.preventDefault()
    } else if (event.key === 'ArrowDown' && field) {
      const first = querying
        ? results.current?.querySelector<HTMLElement>('[data-wiki-result]')
        : tree.current?.querySelector<HTMLElement>('[role=treeitem][tabindex="0"], [role=treeitem]')
      first?.focus()
      event.preventDefault()
    } else if (
      querying &&
      event.target instanceof Node &&
      results.current?.contains(event.target) &&
      ['ArrowDown', 'ArrowUp'].includes(event.key)
    ) {
      if (
        !focusWikiResult(results.current, event.key === 'ArrowDown' ? 1 : -1) &&
        event.key === 'ArrowUp'
      ) {
        input.current?.focus()
      }
      event.preventDefault()
    }
  }

  const errorText =
    error === 'unsupported'
      ? t('wiki.oldHost', 'Update Orca on this host to open its wiki.')
      : error
        ? t('wiki.list.failed', 'Couldn’t load the wiki.')
        : listError?.code && listError.code !== 'failed'
          ? gitSourceErrorText(listError, t)
          : listError
            ? t('wiki.refreshFailed', 'Couldn’t refresh the wiki.')
            : null
  const onRefresh = (): void => {
    void (list.length ? refresh() : reload())
  }
  const header = (outlineControl?: React.ReactNode): React.JSX.Element => (
    <WikiToolbar
      listButton={toggleList}
      hasPages={hasPages}
      title={current ? wikiPageName(current) : undefined}
      pageUrl={pageUrl}
      onList={focusSearch}
      onBack={
        visits.canGoBack ? visits.goBack : citation ? appStoreActions.closeWikiPage : undefined
      }
      backToChat={Boolean(citation) && !visits.canGoBack}
      onRefresh={onRefresh}
      refreshEnabled={list.length > 0 || !!error}
      busy={busy}
      error={wikis ? errorText : null}
      outlineControl={outlineControl}
      refreshedAt={web?.refreshedAt}
    />
  )
  const content =
    current && wiki && view?.text != null ? (
      <WikiReading
        key={wikiPlaceKey(current)}
        target={target}
        wiki={wiki}
        page={current}
        view={view}
        visit={visit}
        scroll={scroll}
        onOpen={onOpen}
        onStale={reload}
        header={header}
      />
    ) : (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-4 text-center text-sm text-muted-foreground">
        {!wikis && !error ? <WikiLoading /> : null}
        {failed ? (
          <>
            <p role="alert">{t('wiki.page.failed', 'Couldn’t load this page.')}</p>
            <Button size="sm" variant="outline" onClick={retry}>
              {t('wiki.retry', 'Try again')}
            </Button>
          </>
        ) : current && !view ? (
          <WikiLoading />
        ) : null}
        {(wikis || error) && !failed && (!current || view?.text === null) ? (
          <>
            <p>
              {!wikis && error
                ? errorText
                : place
                  ? !wiki
                    ? t(
                        'wiki.page.sourceRemoved',
                        'This repository is no longer registered as a wiki.'
                      )
                    : wiki.leftOutPages
                      ? t(
                          'wiki.page.deletedOrLeftOut',
                          'This page was removed from the wiki, or was past the download limits. Check it in Gitea.'
                        )
                      : t('wiki.page.deleted', 'This page was removed from the wiki.')
                  : error
                    ? errorText
                    : !list.length
                      ? t(
                          'wiki.empty',
                          'Add a team repository with a wiki or a folder of Markdown files.'
                        )
                      : !hasPages
                        ? allLeftOut
                          ? t(
                              'wiki.allLeftOut',
                              'Orca couldn’t download any page of this wiki. Open it in Gitea to read it.'
                            )
                          : downloading
                            ? t('wiki.downloading', 'Downloading the wiki for the first time…')
                            : t(
                                'wiki.noWiki',
                                'The wiki is empty or you don’t have permission to read it.'
                              )
                        : t('wiki.choose', 'Choose a page to read.')}
            </p>
            {allLeftOut ? (
              // A wide page says it below the list.
              <div className="@min-[680px]/wiki:hidden">
                <WikiLeftOutNote wikis={list} searching={false} />
              </div>
            ) : null}
            {!wikis && error ? (
              <Button size="sm" variant="outline" onClick={onRefresh}>
                {t('wiki.retry', 'Try again')}
              </Button>
            ) : wikis && !list.length ? (
              <Button size="sm" onClick={openSettings}>
                {t('wiki.addSource', 'Add repository')}
              </Button>
            ) : null}
            {place && home && !current ? (
              <Button size="sm" variant="outline" onClick={() => onOpen(home)}>
                {wikiPageName(home)}
              </Button>
            ) : null}
          </>
        ) : null}
      </div>
    )

  return (
    <div
      ref={root}
      onKeyDown={onKeyDown}
      className="@container/wiki flex min-h-0 min-w-0 flex-1 overflow-hidden"
    >
      <aside
        className={cn(
          'min-h-0 min-w-0 flex-1 flex-col @min-[680px]/wiki:flex @min-[680px]/wiki:w-72 @min-[680px]/wiki:flex-none',
          showList && hasPages ? 'flex' : 'hidden'
        )}
      >
        <div className="space-y-2 px-3 py-2">
          <h1 className="px-1 text-sm font-semibold">{t('wiki.title', 'Wiki')}</h1>
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-2 left-2 size-4 text-muted-foreground"
            />
            <Input
              ref={input}
              data-rail-page-focus-target=""
              aria-label={t('wiki.search.placeholder', 'Search the wiki')}
              placeholder={t('wiki.search.placeholder', 'Search the wiki')}
              variant="sidebarSearch"
              inset="leadingIcon"
              adornment="trailing"
              className="h-8"
              value={query}
              maxLength={4000}
              disabled={!hasPages}
              onChange={(event) => setQuery(event.target.value)}
              onCompositionStart={() => {
                composing.current = true
              }}
              onCompositionEnd={() => {
                composing.current = false
              }}
            />
            {query ? (
              <Button
                size="icon-xs"
                variant="ghost"
                className="absolute top-1 right-1"
                aria-label={t('wiki.search.clear', 'Clear search')}
                onClick={() => {
                  setQuery('')
                  input.current?.focus()
                }}
              >
                <X aria-hidden />
              </Button>
            ) : null}
          </div>
        </div>
        <div ref={tree} className={cn('min-h-0 flex-1 flex-col', querying ? 'hidden' : 'flex')}>
          <WikiTree
            nodes={nodes}
            current={place}
            openFolders={folders}
            onToggleFolder={toggleFolder}
            onOpenPage={onOpen}
            onLeaveTop={() => input.current?.focus()}
          />
        </div>
        <WikiLeftOutNote wikis={list} searching={querying} />
        {querying ? (
          <WikiSearchResults
            listRef={results}
            wikis={list}
            query={query}
            search={search}
            onOpen={onOpen}
            onOpenSettings={openSettings}
          />
        ) : null}
        {showList && place ? (
          <Button
            variant="ghost"
            size="sm"
            className="m-2 self-start @min-[680px]/wiki:hidden"
            onClick={() => setShowList(false)}
          >
            {t('wiki.backToPage', 'Back to page')}
          </Button>
        ) : null}
      </aside>
      <section
        className={cn(
          '@container/reading min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-(--shell-card-radius) border border-sidebar-border bg-background @min-[680px]/wiki:flex',
          showList && hasPages ? 'hidden' : 'flex'
        )}
      >
        {current && wiki && view?.text != null ? (
          content
        ) : (
          <>
            {header()}
            {content}
          </>
        )}
      </section>
    </div>
  )
}

export default function WikiPage(): React.JSX.Element {
  const citation = useAppStoreKey('wikiCitationNavigation') ?? undefined
  const selectedHost = useAppStoreFields(
    ['settings'],
    ({ settings }) => settings?.activeRuntimeEnvironmentId ?? null
  )
  const host = citation ? citation.environmentId : selectedHost
  const target = useMemo(() => runtimeTargetForOwnerEnvironment(host), [host])
  return (
    <WikiHostPage
      key={JSON.stringify([host, citation?.id, citation?.path])}
      host={host}
      target={target}
      citation={citation}
    />
  )
}
