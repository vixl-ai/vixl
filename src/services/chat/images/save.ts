import { call } from '@/services/vixl/vixl-tauri/helpers'
import type { SavedChatImage } from '@/types/chat/chat-image'

/**
 * Persist tool-loaded image bytes under the chat directory. The returned id is
 * "<sha256hex>.<ext>", so identical bytes dedupe to the same file.
 */
export default (args: {
  projectSlug: string
  chatId: string
  mediaType: string
  base64: string
}): Promise<SavedChatImage> => call('save_chat_image', args)
