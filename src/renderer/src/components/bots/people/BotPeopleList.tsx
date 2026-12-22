import { Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
export function BotPeopleList({
  title,
  onAdd,
  page = null,
  notices,
  children
}: {
  title: string
  onAdd: (() => void) | null
  page?: string | null
  /** Between the title and the card. */
  notices?: React.ReactNode
  children: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      {page === null ? (
        <>
          {/* pl-3.25: the rows' logos sit 13 px in (the list's 1 px border, p-1 and a row's px-2). */}
          <div className="flex items-center justify-between gap-2 pr-1 pb-1 pl-3.25">
            <h3 className="text-sm font-semibold">{title}</h3>
            {onAdd ? (
              <Button variant="ghost" size="xs" onClick={onAdd}>
                <Plus />
                {t('bots.sharedActions.add', 'Add')}
              </Button>
            ) : null}
          </div>
          {notices}
        </>
      ) : null}
      {/* The same rows either way, so a page and its dialogs keep their state. */}
      <div
        data-page={page !== null}
        className="rounded-[10px] border border-border bg-card p-1 data-[page=true]:rounded-none data-[page=true]:border-0 data-[page=true]:bg-transparent data-[page=true]:p-0"
      >
        {children}
      </div>
    </>
  )
}
