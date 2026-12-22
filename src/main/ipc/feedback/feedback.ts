import { ipcMain } from 'electron'
import type { IpcHandleRegistrar } from '../lazy-ipc-handle-group'
import type {
  FeedbackSubmitArgs,
  FeedbackSubmitResult
} from '../../../shared/feedback/feedback-submit-contract'

const FEEDBACK_DISABLED_RESULT: FeedbackSubmitResult = {
  ok: false,
  status: null,
  error: 'External feedback upload is disabled in this build.'
}

export async function submitFeedback(_args: FeedbackSubmitArgs): Promise<FeedbackSubmitResult> {
  return FEEDBACK_DISABLED_RESULT
}

export function registerFeedbackHandlers(ipc: IpcHandleRegistrar = ipcMain): void {
  if (ipc === ipcMain) {
    ipcMain.removeHandler('feedback:submit')
  }
  ipc.handle('feedback:submit', (): Promise<FeedbackSubmitResult> =>
    Promise.resolve(FEEDBACK_DISABLED_RESULT)
  )
}
