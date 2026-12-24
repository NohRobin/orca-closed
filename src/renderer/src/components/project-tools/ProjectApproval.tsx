import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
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
          <DialogTitle>프로젝트 스크립트를 신뢰하시겠습니까?</DialogTitle>
          <DialogDescription className="break-all">
            {view.root} — 스크립트는 사용자 권한으로 파일과 네트워크에 접근할 수 있습니다. 이
            세션에서 아래 목록을 신뢰하며 선택한 항목만 실행합니다.
          </DialogDescription>
        </DialogHeader>
        {view.commands
          .filter((c) => !c.blocked)
          .map((c) => (
            <div key={c.name} className="break-all text-sm">
              <strong>
                {pending?.includes(c.name) ? '실행 · ' : ''}
                {c.script}
              </strong>
              <pre className="whitespace-pre-wrap">{c.body}</pre>
              {c.server && '로컬 전용 자동 포트 적용'}
            </div>
          ))}
        <DialogFooter>
          <Button data-dialog-cancel variant="ghost" onClick={() => cancel()}>
            취소
          </Button>
          <Button disabled={busy} onClick={() => approve()}>
            신뢰하고 실행
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
