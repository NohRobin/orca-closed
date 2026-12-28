import React, { createContext, useContext, useEffect, useState } from 'react'
import { ExternalLink, ImageIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openWikiWeb, readWikiImage } from '@/runtime/git-sources/wiki-client'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export const WikiImageLinkContext = createContext(false)

export function WikiImage({
  target,
  id,
  version,
  path,
  alt,
  pageUrl
}: {
  target: RuntimeClientTarget
  id: string
  version: string
  path: string | null
  alt: string
  pageUrl: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const insideLink = useContext(WikiImageLinkContext)
  const [image, setImage] = useState<string | null>(null)
  useEffect(() => {
    if (!path) {
      return
    }
    let current = true
    void readWikiImage(target, id, version, path).then(
      (saved) => {
        if (
          current &&
          saved &&
          /^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(saved)
        ) {
          setImage(saved)
        }
      },
      () => undefined
    )
    return () => {
      current = false
    }
  }, [id, path, target, version])

  return image ? (
    <img
      src={image}
      alt={alt}
      decoding="async"
      className="block h-auto max-w-full rounded-md"
      onError={() => setImage(null)}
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
