import { call } from '@/services/vixl/vixl-tauri/helpers'
import type { ChatImageContent } from '@/types/chat/chat-image'

/** Read back image bytes that a tool run references by id. */
export default (args: {
  projectSlug: string
  chatId: string
  id: string
}): Promise<ChatImageContent> => call('read_chat_image', args)
