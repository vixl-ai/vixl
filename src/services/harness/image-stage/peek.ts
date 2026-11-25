import type { StagedImage } from '@/types/harness/staged-image'
import imageStageStore from './store'

/**
 * Read the images staged by one tool call without draining them, so the
 * model delivery path still owns the turn's images.
 */
export default (args: {
  chatId: string
  turnId: string
  toolCallId: string
}): StagedImage[] =>
  imageStageStore.getForTool(args.chatId, args.turnId, args.toolCallId)
