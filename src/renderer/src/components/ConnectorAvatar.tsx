import { useState } from 'react'
import { cn } from '@/lib/class-names'

function initialsForName(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (words.length === 0) {
    return '?'
  }
  return words.length === 1
    ? words[0].slice(0, 2).toUpperCase()
    : `${words[0][0] ?? ''}${words.at(-1)?.[0] ?? ''}`.toUpperCase()
}

export function ConnectorAvatar({
  avatarUrl,
  name,
  className,
  fallback
}: {
  avatarUrl: string | null | undefined
  name: string
  className?: string
  fallback?: React.ReactNode
}): React.JSX.Element {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const src = avatarUrl?.trim() || null
  if (src && failedSrc !== src) {
    return (
      <img
        src={src}
        alt=""
        aria-hidden
        className={cn('shrink-0 rounded-full object-cover', className)}
        onError={() => setFailedSrc(src)}
      />
    )
  }
  if (fallback) {
    return <>{fallback}</>
  }
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full bg-muted text-3xs font-medium text-muted-foreground',
        className
      )}
    >
      {initialsForName(name)}
    </span>
  )
}
