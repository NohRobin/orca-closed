import React from 'react'
import { Maximize, Minus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'

function ChartButton({
  title,
  icon,
  onClick,
  disabled
}: {
  title: string
  icon: React.ReactNode
  onClick: () => void
  disabled?: boolean
}): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={title}
          disabled={disabled}
          onClick={onClick}
        >
          {icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  )
}

export function WikiMapZoom({
  canZoomOut,
  canZoomIn,
  onZoom,
  onFit
}: {
  canZoomOut: boolean
  canZoomIn: boolean
  onZoom: (factor: number) => void
  onFit: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="absolute bottom-2 left-2 flex rounded-md border bg-background">
      <ChartButton
        title={t('wiki.map.zoomOut', 'Zoom out')}
        icon={<Minus aria-hidden />}
        disabled={!canZoomOut}
        onClick={() => onZoom(1 / 1.4)}
      />
      <ChartButton
        title={t('wiki.map.zoomIn', 'Zoom in')}
        icon={<Plus aria-hidden />}
        disabled={!canZoomIn}
        onClick={() => onZoom(1.4)}
      />
      <ChartButton
        title={t('wiki.map.fit', 'Fit map')}
        icon={<Maximize aria-hidden />}
        onClick={onFit}
      />
    </div>
  )
}
