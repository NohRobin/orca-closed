import React, { memo, useCallback, useMemo, useRef } from 'react'
import Markdown, { type Components } from 'react-markdown'
import rehypeSlug from 'rehype-slug'
import remarkGfm from 'remark-gfm'
import type { PluggableList } from 'unified'
import { ExternalLink } from 'lucide-react'
import { MarkdownGitHubCallout } from '@/components/comment-markdown/markdown-github-callout'
import { readGitHubCalloutKind } from '../../../../../shared/github/markdown/github-callouts'
import { remarkGitHubCallouts } from '../../../../../shared/markdown/remark-github-callouts'
import CodeBlockCopyButton from '@/components/editor/markdown-preview/render-tree/CodeBlockCopyButton'
import { useTranslate } from '@/i18n/use-translate'
import type { GitWikiListed, GitWikiPageView } from '../../../../../shared/git-sources/git-wiki'
import { wikiFileWebAddress, wikiLinks } from '../../../../../shared/git-sources/wiki-links'
import { wikiMarkdownLink, remarkWikiMarkup } from '../../../../../shared/git-sources/wiki-markdown'
import { hideFrontMatter } from '../../../../../shared/git-sources/wiki-shown-text'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { WikiJump, WikiPageRef, WikiPlace } from '../wiki-place'
import { openWikiWeb } from '@/runtime/git-sources/wiki-client'
import { WikiImage, WikiImageLinkContext } from './WikiImage'

const wikiPlugins = [remarkGfm, remarkWikiMarkup, remarkGitHubCallouts]
const docsPlugins: PluggableList = [
  remarkGfm,
  [remarkWikiMarkup, { names: false }],
  remarkGitHubCallouts
]

function heading(Tag: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6') {
  const Heading: NonNullable<Components['h1']> = ({ node, id, children }) => (
    <Tag
      id={id}
      data-wiki-offset={node?.position?.start.offset}
      tabIndex={-1}
      className="scroll-mt-5 rounded-sm"
    >
      {children}
    </Tag>
  )
  return Heading
}

const headings = {
  h1: heading('h1'),
  h2: heading('h2'),
  h3: heading('h3'),
  h4: heading('h4'),
  h5: heading('h5'),
  h6: heading('h6')
}

export const WikiMarkdown = memo(function WikiMarkdown({
  target,
  wiki,
  page,
  view,
  pageUrl,
  onOpen,
  onStale
}: {
  target: RuntimeClientTarget
  wiki: GitWikiListed
  page: WikiPageRef
  view: GitWikiPageView
  pageUrl: string | null
  onOpen: (page: WikiPlace, jump?: WikiJump) => void
  /** Asks for the wiki again, as this copy of it may have been replaced. */
  onStale: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const links = useMemo(() => wikiLinks(wiki.pages, wiki), [wiki])
  const asked = useRef('')
  const onGone = useCallback(() => {
    // Once per copy: a picture missing from the newest one too would ask forever.
    if (asked.current !== view.version) {
      asked.current = view.version
      onStale()
    }
  }, [onStale, view.version])
  const components = useMemo<Components>(() => {
    const saved = new Map(view.images?.map((image) => [image.path, image]))
    return {
      ...headings,
      table: ({ node: _node, ...props }) => (
        <div className="max-w-full overflow-x-auto scrollbar-sleek">
          <table {...props} />
        </div>
      ),
      pre: ({ node: _node, ...props }) => <CodeBlockCopyButton {...props} />,
      blockquote: ({ node, children }) => {
        const kind = readGitHubCalloutKind(node?.properties.dataCallout)
        return kind ? (
          <MarkdownGitHubCallout kind={kind}>{children}</MarkdownGitHubCallout>
        ) : (
          <blockquote>{children}</blockquote>
        )
      },
      img: ({ src, alt }) => {
        const path = links.imagePath(src ?? '', page)
        return (
          <WikiImage
            key={`${view.version}:${path}`}
            target={target}
            id={page.id}
            version={view.version}
            image={(path && saved.get(path)) || null}
            alt={alt ?? ''}
            pageUrl={(path && wikiFileWebAddress(wiki, path)) || pageUrl}
            onGone={onGone}
          />
        )
      },
      a: ({ href, children }) => {
        const link = wikiMarkdownLink(links, page, href ?? '')
        let action: (() => void) | undefined
        let title: string | undefined
        if (link.kind === 'page') {
          action = () =>
            onOpen(
              { id: page.id, path: link.path },
              link.anchor ? { anchor: link.anchor } : undefined
            )
        } else if (link.kind === 'anchor') {
          action = () => onOpen(page, { anchor: link.anchor })
        } else if (link.kind === 'web') {
          action = () => openWikiWeb(link.url)
          title = new URL(link.url).host
        }
        return action ? (
          <button
            type="button"
            className="inline cursor-pointer text-left underline decoration-muted-foreground underline-offset-2 hover:decoration-current"
            title={title}
            onClick={action}
          >
            <WikiImageLinkContext.Provider value>{children}</WikiImageLinkContext.Provider>
            {link.kind === 'web' ? (
              <ExternalLink aria-hidden className="ml-1 inline size-3" />
            ) : null}
          </button>
        ) : (
          <span
            title={t('wiki.link.unavailable', 'Link unavailable')}
            className="text-muted-foreground underline decoration-dashed underline-offset-2"
          >
            {children}
          </span>
        )
      }
    }
  }, [links, onGone, onOpen, page, pageUrl, t, target, view.images, view.version, wiki])

  const text = useMemo(() => hideFrontMatter(view.text ?? ''), [view.text])
  return (
    <Markdown
      remarkPlugins={wiki.docs ? docsPlugins : wikiPlugins}
      rehypePlugins={[rehypeSlug]}
      skipHtml
      urlTransform={(url) => url}
      components={components}
    >
      {text}
    </Markdown>
  )
})
