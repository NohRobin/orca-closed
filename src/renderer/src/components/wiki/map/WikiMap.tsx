import React, { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useTranslate } from '@/i18n/use-translate'
import { readWikiSearchStatus } from '@/runtime/git-sources/git-sources-client'
import type { GitWikiListed } from '../../../../../shared/git-sources/git-wiki'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { WikiJump, WikiPlace } from '../wiki-place'
import { WikiLoading } from '../WikiToolbar'
import { useWikiGraph, useWikiMapRelations } from './use-wiki-map'
import { filterMapRelations, relationDirection, sortMapRelations } from './wiki-map-relations'
import { wikiMapView, type WikiMapView } from './wiki-map-view'
import { WikiMapChart } from './WikiMapChart'
import { WikiMapDetails } from './WikiMapDetails'
import { MAX_WIRES } from './WikiMapScene'

export function WikiMap({
  target,
  wiki,
  view,
  onView,
  onFollow,
  onRead,
  reload
}: {
  target: RuntimeClientTarget
  wiki: GitWikiListed
  view: WikiMapView
  onView: (view: WikiMapView) => void
  /** Selects a page so that going back returns to this view. */
  onFollow: (path: string) => void
  onRead: (place: WikiPlace, jump?: WikiJump) => void
  reload: () => Promise<boolean>
}): React.JSX.Element {
  const t = useTranslate()
  const root = useRef<HTMLDivElement>(null)
  const restore = useRef(Boolean(view.path))
  const [similar, setSimilar] = useState(false)
  const [hasModel, setHasModel] = useState(false)
  const { layout, version, linkCount, error, retry } = useWikiGraph(target, wiki, reload)
  const selected = view.path ? layout?.byPath.get(view.path) : undefined
  const relations = useWikiMapRelations(
    target,
    wiki.id,
    version,
    selected?.path ?? null,
    similar,
    reload
  )
  const { failed, pending, estimated } = relations
  const titleOf = (path: string): string => layout?.byPath.get(path)?.title ?? path
  const rows = sortMapRelations(relations.rows.map((row) => ({ ...row, title: titleOf(row.path) })))
  const visible = filterMapRelations(rows, view.filter)
  const relation = visible.find(({ path }) => path === view.relation)

  useEffect(() => {
    let current = true
    void readWikiSearchStatus(target).then(
      ({ settings }) => current && setHasModel(settings !== null),
      () => undefined
    )
    return () => {
      current = false
    }
  }, [target])

  useEffect(() => {
    if (!restore.current || !selected || pending) {
      return
    }
    restore.current = false
    root.current
      ?.querySelector<HTMLElement>(
        view.relation ? '[data-wiki-map-relation][aria-expanded=true]' : '[data-wiki-map-detail]'
      )
      ?.focus()
  }, [pending, selected, view.relation])

  const inspect = (path: string): void => {
    const row = rows.find((one) => one.path === path)
    if (row) {
      onView({
        ...view,
        relation: view.relation === path ? null : path,
        direction: relationDirection(row, view.filter)
      })
    }
  }
  const follow = (path: string): void => {
    restore.current = true
    onFollow(path)
  }
  const pick = (path: string): void => {
    if (path === view.path) {
      return
    }
    if (path === relation?.path) {
      onFollow(path)
    } else if (visible.some((row) => row.path === path)) {
      inspect(path)
    } else {
      onView(wikiMapView(wiki.id, path))
    }
  }

  if (!layout || !version) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-4 text-center text-sm text-muted-foreground">
        {error ? (
          <>
            <p role="alert">
              {error === 'unsupported'
                ? t('wiki.oldHost', 'Update Orca on this host to open its wiki.')
                : t('wiki.map.loadFailed', 'Couldn’t load the connection map.')}
            </p>
            <Button size="sm" variant="outline" onClick={retry}>
              {t('wiki.retry', 'Try again')}
            </Button>
          </>
        ) : (
          <WikiLoading />
        )}
      </div>
    )
  }
  return (
    <div
      ref={root}
      className="flex min-h-0 flex-1 flex-col overflow-y-auto scrollbar-sleek @min-[850px]/reading:flex-row @min-[850px]/reading:overflow-hidden"
    >
      <section
        aria-label={t('wiki.map.title', 'Connection map')}
        className="flex min-w-0 shrink-0 flex-col p-2 @min-[850px]/reading:min-h-0 @min-[850px]/reading:flex-1"
      >
        <div className="relative aspect-4/3 max-h-[60vh] min-h-64 @min-[850px]/reading:aspect-auto @min-[850px]/reading:max-h-none @min-[850px]/reading:min-h-0 @min-[850px]/reading:flex-1">
          <WikiMapChart
            layout={layout}
            selected={selected?.path ?? null}
            relations={visible}
            selectedRelation={relation}
            direction={view.direction}
            filter={view.filter}
            onPick={pick}
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-1 pt-2 text-xs text-muted-foreground">
          <span>
            {t('wiki.map.counts', '{{pages}} pages · {{links}} links', {
              pages: layout.nodes.length,
              links: linkCount
            })}
          </span>
          <label className="flex items-center gap-1.5">
            <Checkbox
              size="sm"
              checked={similar}
              disabled={!hasModel}
              onCheckedChange={(checked) => setSimilar(checked === true)}
            />
            <svg aria-hidden className="h-2 w-6" stroke="currentColor" strokeDasharray="4 3">
              <path d="M0 4H24" />
            </svg>
            {t('wiki.map.showEstimates', 'Estimated connections (similar content)')}
          </label>
          {!hasModel ? (
            <span>{t('wiki.map.needsModel', 'Needs search by meaning to be set up')}</span>
          ) : null}
          {visible.length > MAX_WIRES ? (
            <span>
              {t('wiki.map.wireLimit', 'The map draws the first {{count}} connections', {
                count: MAX_WIRES
              })}
            </span>
          ) : null}
        </div>
      </section>
      <WikiMapDetails
        key={selected?.path}
        selected={selected}
        removed={Boolean(view.path) && !selected}
        rows={rows}
        visible={visible}
        pending={pending}
        failed={failed}
        noEstimates={estimated && !rows.some((row) => row.similar)}
        filter={view.filter}
        relation={relation}
        direction={view.direction}
        version={version}
        titleOf={titleOf}
        onFilter={(filter) => {
          const row = rows.find(({ path }) => path === view.relation)
          onView({
            ...view,
            filter,
            ...(row ? { direction: relationDirection(row, filter) } : {})
          })
        }}
        onInspect={inspect}
        onDirection={(direction) => onView({ ...view, direction })}
        onRead={(path, jump) => onRead({ id: wiki.id, path }, jump)}
        onFollow={follow}
        onClear={() => onView(wikiMapView(wiki.id))}
      />
    </div>
  )
}
