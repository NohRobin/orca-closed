import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { ProjectSnapshot } from '../../../../shared/project-tools'

export function ProjectApproval({
  view,
  pending,
  busy,
  cancel,
  approve
}: {
  view: ProjectSnapshot
  pending: string[]
  busy: boolean
  cancel: () => void
  approve: () => void
}) {
  const t = useTranslate()
  return (
    <Dialog
      open={!!pending}
      onOpenChange={(value) => {
        if (!value) {
          cancel()
        }
      }}
    >
      <DialogContent surface="security" scrollable initialFocus="cancel">
        <DialogHeader>
          <DialogTitle>{t('projectTools.trustTitle', 'Trust this project’s scripts?')}</DialogTitle>
          <DialogDescription className="break-all">
            {t(
              'projectTools.trustDescription',
              '{{value0}} — scripts can use files and the network with your permissions. This session trusts the list below and runs only the ones you selected.',
              { value0: view.root }
            )}
          </DialogDescription>
        </DialogHeader>
        {view.commands
          .filter((c) => !c.blocked)
          .map((c) => (
            <div key={c.name} className="break-all text-sm">
              <strong>
                {pending.includes(c.name)
                  ? t('projectTools.willRun', 'Run · {{value0}}', { value0: c.script })
                  : c.script}
              </strong>
              <pre className="whitespace-pre-wrap">{c.body}</pre>
              {c.server && t('projectTools.localPort', 'Local only, with an automatic port')}
            </div>
          ))}
        <DialogFooter>
          <Button data-dialog-cancel variant="ghost" onClick={() => cancel()}>
            {t('projectTools.cancel', 'Cancel')}
          </Button>
          <Button disabled={busy} onClick={() => approve()}>
            {t('projectTools.trustRun', 'Trust and run')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
