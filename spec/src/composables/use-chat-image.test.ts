import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import useChatImage from '@/composables/use-chat-image'

const state = vi.hoisted(() => ({
  meta: { projectSlug: 'proj', id: 'chat-1' } as { projectSlug: string; id: string } | null,
  readChatImage: vi.fn<
    (args: { projectSlug: string; chatId: string; id: string }) => Promise<{
      base64: string
      mediaType: string
    }>
  >(),
  toastError: vi.fn<(message: string, options?: { description?: string }) => void>(),
}))

vi.mock('@/services/chat/images', () => ({
  readChatImage: state.readChatImage,
}))

vi.mock('@/composables/use-chat-store', () => ({
  default: () => ({ meta: { value: state.meta } }),
}))

vi.mock('vue-sonner', () => ({
  toast: {
    error: state.toastError,
  },
}))

const Harness = defineComponent({
  props: {
    id: {
      type: String,
      required: true,
    },
  },
  setup(props) {
    const image = useChatImage({ id: props.id })
    const handleRefresh = async (): Promise<void> => {
      await image.refresh()
    }
    return { image, handleRefresh }
  },
  template: `
    <div>
      <span data-testid="data-url">{{ image.dataUrl ?? '' }}</span>
      <span data-testid="pending">{{ image.pending }}</span>
      <span data-testid="error">{{ image.error ?? '' }}</span>
      <button type="button" @click="handleRefresh">refresh</button>
    </div>
  `,
})

const mountImage = (id: string) => mount(Harness, { props: { id } })

const text = (wrapper: ReturnType<typeof mountImage>, testId: string): string =>
  wrapper.get(`[data-testid="${testId}"]`).text()

describe('useChatImage', () => {
  beforeEach(() => {
    state.meta = { projectSlug: 'proj', id: 'chat-1' }
    state.readChatImage.mockReset()
    state.toastError.mockReset()
  })

  it('builds a data URL from the stored bytes', async () => {
    state.readChatImage.mockResolvedValue({ base64: 'QUJD', mediaType: 'image/png' })

    const wrapper = mountImage('sha-one.png')
    await flushPromises()

    expect(text(wrapper, 'data-url')).toBe('data:image/png;base64,QUJD')
    expect(text(wrapper, 'error')).toBe('')
    expect(state.readChatImage).toHaveBeenCalledWith({
      projectSlug: 'proj',
      chatId: 'chat-1',
      id: 'sha-one.png',
    })
  })

  it('reuses the cached data URL for a second mount', async () => {
    state.readChatImage.mockResolvedValue({ base64: 'QUJD', mediaType: 'image/png' })

    const first = mountImage('sha-two.png')
    await flushPromises()
    first.unmount()

    const second = mountImage('sha-two.png')
    await flushPromises()

    expect(text(second, 'data-url')).toBe('data:image/png;base64,QUJD')
    expect(state.readChatImage).toHaveBeenCalledTimes(1)
  })

  it('skips the read when the chat meta is not available yet', async () => {
    state.meta = null

    const wrapper = mountImage('sha-three.png')
    await flushPromises()

    expect(state.readChatImage).not.toHaveBeenCalled()
    expect(text(wrapper, 'data-url')).toBe('')
  })

  it('reports a read failure and recovers on refresh', async () => {
    state.readChatImage.mockRejectedValueOnce(new Error('image missing'))
    state.readChatImage.mockResolvedValueOnce({ base64: 'QUJD', mediaType: 'image/png' })

    const wrapper = mountImage('sha-four.png')
    await flushPromises()

    expect(text(wrapper, 'error')).toBe('image missing')
    expect(state.toastError).toHaveBeenCalledWith('Could not load tool image', {
      description: 'image missing',
    })

    await wrapper.get('button').trigger('click')
    await flushPromises()

    expect(text(wrapper, 'data-url')).toBe('data:image/png;base64,QUJD')
    expect(text(wrapper, 'error')).toBe('')
  })

  it('stays pending until the read resolves', async () => {
    let resolveRead: ((value: { base64: string; mediaType: string }) => void) | undefined
    state.readChatImage.mockReturnValue(
      new Promise((resolve) => {
        resolveRead = resolve
      }),
    )

    const wrapper = mountImage('sha-five.png')
    await nextTick()

    expect(text(wrapper, 'pending')).toBe('true')

    resolveRead?.({ base64: 'QUJD', mediaType: 'image/webp' })
    await flushPromises()

    expect(text(wrapper, 'pending')).toBe('false')
    expect(text(wrapper, 'data-url')).toBe('data:image/webp;base64,QUJD')
  })
})
