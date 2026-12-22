import { noteBotPictureChoice } from './bot-picture-ops'
import { useBotAvatarIntakeState, type BotAvatarIntake } from './use-bot-avatar-intake'
import type { NewBotPicture } from './use-new-bot-picture'
/** For an intake's `onTake`: a picture taken in is a choice for the dialog's bot from the moment it
 *  starts being read. */
function draftPictureTake(pictureKey: string): () => () => void {
  return () => {
    noteBotPictureChoice(pictureKey)
    return () => {}
  }
}

export function useNewBotDialogPicture(
  picture: NewBotPicture,
  creating: boolean
): { intake: BotAvatarIntake } {
  const intake = useBotAvatarIntakeState({
    onPicture: picture.placeUpload,
    undoable: false,
    onTake: draftPictureTake(picture.choiceKey),
    disabled: creating
  })
  return { intake }
}
