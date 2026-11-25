import { beforeEach, describe, expect, it, vi } from 'vitest'

const call = vi.hoisted(() =>
  vi.fn<(command: string, args?: Record<string, unknown>) => Promise<unknown>>(
    async () => ({ id: 'abc123.png' }),
  ),
)

vi.mock('@/services/vixl/vixl-tauri/helpers', () => ({
  call: (command: string, args?: Record<string, unknown>) =>
    call(command, args),
}))

import saveChatImage from '@/services/chat/images/save'
import readChatImage from '@/services/chat/images/read'

describe('chat image service wrappers', () => {
  beforeEach(() => {
    call.mockClear()
    call.mockResolvedValue({ id: 'abc123.png' })
  })

  it('saves through save_chat_image with flat args', async () => {
    const saved = await saveChatImage({
      projectSlug: 'proj',
      chatId: 'chat-1',
      mediaType: 'image/png',
      base64: 'aaaa',
    })

    expect(call).toHaveBeenCalledWith('save_chat_image', {
      projectSlug: 'proj',
      chatId: 'chat-1',
      mediaType: 'image/png',
      base64: 'aaaa',
    })
    expect(saved).toEqual({ id: 'abc123.png' })
  })

  it('reads through read_chat_image with flat args', async () => {
    call.mockResolvedValue({ base64: 'aaaa', mediaType: 'image/png' })

    const content = await readChatImage({
      projectSlug: 'proj',
      chatId: 'chat-1',
      id: 'abc123.png',
    })

    expect(call).toHaveBeenCalledWith('read_chat_image', {
      projectSlug: 'proj',
      chatId: 'chat-1',
      id: 'abc123.png',
    })
    expect(content).toEqual({ base64: 'aaaa', mediaType: 'image/png' })
  })
})
