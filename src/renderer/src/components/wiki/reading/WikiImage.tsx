import React, { createContext, useContext, useEffect, useState } from 'react'
import { ExternalLink, ImageIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openWikiWeb, readWikiImage } from '@/runtime/git-sources/wiki-client'
import { cn } from '@/lib/class-names'
import type { WikiPageImage } from '../../../../../shared/git-sources/git-wiki'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

// An empty drawing holds the picture's place until it's near.
const BLANK = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22/%3E'

export const WikiImageLinkContext = createContext(false)

/** True while the element is within a screen of being seen. */
function useNearScreen(element: Element | null): boolean {
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (!element) {
      return
    }
    const observer = new IntersectionObserver(
      (entries) => setNear(entries.at(-1)?.isIntersecting ?? false),
      { root: element.closest('[data-wiki-scroller]'), rootMargin: '100% 0px' }
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [element])
  return near
}

export function WikiImage({
  target,
  id,
  version,
  image,
  alt,
  pageUrl,
  onGone
}: {
  target: RuntimeClientTarget
  id: string
  version: string
  image: WikiPageImage | null
  alt: string
  pageUrl: string | null
  /** The host no longer has the picture, as after a refresh made elsewhere. */
  onGone: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const insideLink = useContext(WikiImageLinkContext)
  const [box, setBox] = useState<Element | null>(null)
  const [address, setAddress] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const { path, width, height } = image ?? {}
  const near = useNearScreen(box)
  // One of unknown size stays, or the page would jump as it goes.
  const wanted = near || (address !== null && !width)
  useEffect(() => {
    if (!path || !wanted) {
      return
    }
    const stop = new AbortController()
    let url: string | null = null
    void readWikiImage(target, { id, version, path }, stop.signal).then(
      (read) => {
        url = read
        if (stop.signal.aborted) {
          URL.revokeObjectURL(read ?? '')
        } else if (read) {
          setAddress(read)
        } else {
          setFailed(true)
          onGone()
        }
      },
      () => stop.signal.aborted || setFailed(true)
    )
    return () => {
      stop.abort()
      setAddress(null)
      URL.revokeObjectURL(url ?? '')
    }
  }, [id, onGone, path, target, version, wanted])

  // Only ever an `img`: there an SVG runs no script and loads nothing.
  return path && !failed ? (
    <img
      ref={setBox}
      src={address ?? BLANK}
      alt={address ? alt : ''}
      width={width}
      height={height}
      decoding="async"
      className={cn('block h-auto max-w-full rounded-md', !address && 'bg-muted/40')}
      onError={() => setFailed(true)}
    />
  ) : (
    <span className="my-1 inline-flex max-w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-3 py-1.5 align-middle text-xs text-muted-foreground">
      <ImageIcon aria-hidden className="size-4 shrink-0" />
      <span>{alt || t('wiki.image.unavailable', 'Image unavailable')}</span>
      {pageUrl && !insideLink ? (
        <Button variant="link" size="inline" onClick={() => openWikiWeb(pageUrl)}>
          {t('wiki.image.gitea', 'View in Gitea')}
          <ExternalLink aria-hidden />
        </Button>
      ) : null}
    </span>
  )
}
