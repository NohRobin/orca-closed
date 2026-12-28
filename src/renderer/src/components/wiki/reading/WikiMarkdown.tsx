import React, { memo, useMemo } from 'react'
import Markdown, { type Components } from 'react-markdown'
import rehypeSlug from 'rehype-slug'
import { ExternalLink } from 'lucide-react'
import { MarkdownGitHubCallout } from '@/components/comment-markdown/markdown-github-callout'
import { readGitHubCalloutKind } from '../../../../../shared/github/markdown/github-callouts'
import { remarkGitHubCallouts } from '../../../../../shared/markdown/remark-github-callouts'
import CodeBlockCopyButton from '@/components/editor/markdown-preview/render-tree/CodeBlockCopyButton'
import { useTranslate } from '@/i18n/use-translate'
import type { GitWikiListed, GitWikiPageView } from '../../../../../shared/git-sources/git-wiki'
import { wikiLinks } from '../../../../../shared/git-sources/wiki-links'
import {
  wikiMarkdownLink,
  wikiMarkdownPlugins
} from '../../../../../shared/git-sources/wiki-markdown'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { WikiJump, WikiPageRef, WikiPlace } from '../wiki-place'
import { openWikiWeb } from '@/runtime/git-sources/wiki-client'
import { WikiImage, WikiImageLinkContext } from './WikiImage'

const remarkPlugins = [...wikiMarkdownPlugins, remarkGitHubCallouts]

function childText(child: React.ReactNode): string {
  if (typeof child === 'string' || typeof child === 'number') {
    return String(child)
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(child)) {
    return childText(child.props.children)
  }
  return Array.isArray(child) ? child.map(childText).join('') : ''
}

function heading(Tag: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6', title: string) {
  const Heading: NonNullable<Components['h1']> = ({ node, id, children }) => {
    const offset = node?.position?.start.offset
    if (Tag === 'h1' && node?.position?.start.line === 1 && childText(children).trim() === title) {
      return <span id={id} aria-hidden />
    }
    return (
      <Tag id={id} data-wiki-offset={offset} tabIndex={-1} className="scroll-mt-5 rounded-sm">
        {children}
      </Tag>
    )
  }
  return Heading
}

export const WikiMarkdown = memo(function WikiMarkdown({
  target,
  wiki,
  page,
  view,
  pageUrl,
  onOpen
}: {
  target: RuntimeClientTarget
  wiki: GitWikiListed
  page: WikiPageRef
  view: GitWikiPageView
  pageUrl: string | null
  onOpen: (page: WikiPlace, jump?: WikiJump) => void
}): React.JSX.Element {
  const t = useTranslate()
  const links = useMemo(() => wikiLinks(wiki.pages, wiki.url), [wiki.pages, wiki.url])
  const components = useMemo<Components>(() => {
    const saved = new Set(view.images)
    return {
      h1: heading('h1', page.title.split('/').at(-1) ?? page.title),
      h2: heading('h2', page.title),
      h3: heading('h3', page.title),
      h4: heading('h4', page.title),
      h5: heading('h5', page.title),
      h6: heading('h6', page.title),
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
        const path = links.imagePath(src ?? '')
        return (
          <WikiImage
            key={`${view.version}:${path}`}
            target={target}
            id={page.id}
            version={view.version}
            path={path && saved.has(path) ? path : null}
            alt={alt ?? ''}
            pageUrl={pageUrl}
          />
        )
      },
      a: ({ node, href, children }) => {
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
            data-wiki-link={link.kind === 'page' ? link.path : undefined}
            data-wiki-link-offset={node?.position?.start.offset}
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
  }, [links, onOpen, page, pageUrl, t, target, view.images, view.version])

  return (
    <Markdown
      remarkPlugins={remarkPlugins}
      rehypePlugins={[rehypeSlug]}
      skipHtml
      urlTransform={(url) => url}
      components={components}
    >
      {view.text}
    </Markdown>
  )
})
