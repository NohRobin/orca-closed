import React, { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { GitWikiListed, WikiRelation } from '../../../../../shared/git-sources/git-wiki'
import { wikiExcerpt } from '../list/wiki-excerpt'
import { findWikiPage, wikiPageName, type WikiJump, type WikiPlace } from '../wiki-place'

export type WikiOutline = { label: string; depth: number; offset: number }
const INITIAL_LINKS = 8

function RelatedRow({
  link,
  wiki,
  onOpen
}: {
  link: WikiRelation
  wiki: GitWikiListed
  onOpen: (page: WikiPlace, jump?: WikiJump) => void
}): React.JSX.Element {
  const t = useTranslate()
  const top = t('wiki.search.pageTop', 'Top of the page')
  const evidence = link.evidence
  const page = findWikiPage([wiki], { id: wiki.id, path: link.path }) ?? link
  const jump =
    link.kind === 'incoming'
      ? { offset: link.evidence.offset }
      : link.kind === 'similar'
        ? { offset: link.evidence.to.offset }
        : undefined
  return (
    <li className="min-w-0">
      <Button
        variant="ghost-inset"
        size="menu"
        title={link.path}
        className="h-auto w-full justify-start whitespace-normal text-left"
        onClick={() => onOpen({ id: wiki.id, path: link.path }, jump)}
      >
        <span className="line-clamp-2 break-all">{wikiPageName(page)}</span>
      </Button>
      <p className="line-clamp-2 px-2 pb-1 text-2xs leading-relaxed break-words text-muted-foreground">
        {'from' in evidence
          ? t('wiki.related.sectionPair', '{{from}} ↔ {{to}}', {
              from: evidence.from.heading || top,
              to: evidence.to.heading || top
            })
          : wikiExcerpt(evidence.excerpt)}
      </p>
    </li>
  )
}

export function WikiDocumentNav({
  wiki,
  outline,
  active,
  relations,
  onJump,
  onOpen
}: {
  wiki: GitWikiListed
  outline: readonly WikiOutline[]
  active: number | null
  relations: readonly WikiRelation[]
  onJump: (jump: WikiJump) => void
  onOpen: (page: WikiPlace, jump?: WikiJump) => void
}): React.JSX.Element {
  const t = useTranslate()
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const groups = [
    { kind: 'incoming', label: t('wiki.related.incoming', 'Links to this page') },
    { kind: 'outgoing', label: t('wiki.related.outgoing', 'Links from this page') },
    { kind: 'similar', label: t('wiki.related.similar', 'Similar pages') }
  ]
  return (
    <div className="space-y-5">
      {outline.length > 0 ? (
        <nav aria-label={t('wiki.outline', 'Contents')}>
          <h2 className="mb-2 px-2 text-xs font-semibold">{t('wiki.outline', 'Contents')}</h2>
          <ul>
            {outline.map(({ label, depth, offset }) => (
              <li key={offset}>
                <button
                  type="button"
                  aria-current={active === offset ? 'location' : undefined}
                  className={cn(
                    'w-full rounded-r-sm border-l px-2 py-1 text-left text-xs break-words hover:bg-accent focus-visible:outline-ring',
                    active === offset
                      ? 'border-foreground font-medium'
                      : 'border-border text-muted-foreground',
                    depth === 3 && 'pl-4'
                  )}
                  onClick={() => onJump({ offset })}
                >
                  {label}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      {groups.map(({ kind, label }) => {
        const links = relations.filter((relation) => relation.kind === kind)
        if (!links.length) {
          return null
        }
        const render = (link: WikiRelation): React.JSX.Element => (
          <RelatedRow key={link.path} wiki={wiki} link={link} onOpen={onOpen} />
        )
        return (
          <section key={kind} aria-label={label}>
            <h2 className="mb-1 px-2 text-xs font-semibold">{label}</h2>
            <ul>{links.slice(0, INITIAL_LINKS).map(render)}</ul>
            {links.length > INITIAL_LINKS ? (
              <details
                onToggle={({ currentTarget }) => {
                  const open = currentTarget.open
                  setExpanded((previous) => {
                    const next = new Set(previous)
                    if (open) {
                      next.add(kind)
                    } else {
                      next.delete(kind)
                    }
                    return next
                  })
                }}
              >
                <summary className="cursor-pointer px-2 py-1 text-xs text-muted-foreground">
                  {t('wiki.related.more', '{{count}} more', {
                    count: links.length - INITIAL_LINKS
                  })}
                </summary>
                {expanded.has(kind) ? <ul>{links.slice(INITIAL_LINKS).map(render)}</ul> : null}
              </details>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}
