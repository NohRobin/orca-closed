import { BookOpen, Clock, Info } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'

import type { BotTemplate } from '../../../../../shared/bots/bot-templates'
import { botTemplatePartWords } from '../../../../../shared/bots/bot-template-text'

export function BotTemplateComesWithHeading(): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="mb-1.5 flex items-center gap-1 text-xs font-medium text-muted-foreground">
      <h3>{t('bots.templates.comesWith', 'Comes with')}</h3>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t('bots.templates.comesWithHelp', 'About template schedules and setup')}
          >
            <Info className="size-3.5" aria-hidden />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4} className="max-w-xs">
          {t('bots.templates.comesWithNote', 'Schedules start turned off.')}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

function Row({
  icon,
  title,
  line,
  state,
  mono
}: {
  icon: React.ReactNode
  title: string
  line?: string | null
  state?: React.ReactNode
  mono?: boolean
}): React.JSX.Element {
  return (
    <li className="grid grid-cols-[16px_minmax(0,1fr)_auto] items-start gap-x-3 border-b border-border/60 py-2.5 last:border-b-0">
      <span className="mt-0.5 text-muted-foreground" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0">
        <span className={cn('block text-sm text-foreground', mono && 'font-mono text-xs')}>
          {title}
        </span>
        {line ? <span className="block text-xs text-muted-foreground">{line}</span> : null}
      </span>
      {state ? <span className="text-xs">{state}</span> : null}
    </li>
  )
}

export function BotTemplateComesWith({ template }: { template: BotTemplate }): React.JSX.Element {
  const t = useTranslate()
  const muted = (text: string) => <span className="text-muted-foreground">{text}</span>
  const words = botTemplatePartWords(template, t)
  return (
    <ul>
      {words.skills.map(({ skill, name, line }) => (
        <Row
          key={skill}
          // The folder name reads as code; a translated name reads as words.
          mono={name === skill}
          icon={<BookOpen className="size-4" />}
          title={name}
          line={line}
        />
      ))}
      {words.schedules.map((schedule) => (
        <Row
          key={schedule.id}
          icon={<Clock className="size-4" />}
          title={schedule.when}
          line={schedule.what}
          state={muted(t('bots.templates.stateOff', 'Off'))}
        />
      ))}
    </ul>
  )
}
