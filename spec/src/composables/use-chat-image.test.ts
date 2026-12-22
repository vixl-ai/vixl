import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, shallowRef } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import useChatImage from '@/composables/use-chat-image'
import { chatImageOwnerKey } from '@/services/chat/images'

const state = vi.hoisted(() => ({
  readChatImage: vi.fn<
    (args: { projectSlug: string; chatId: string; id: string }) => Promise<{
      base64: string
      mediaType: string
    }>
  >(),
  toastError: vi.fn<(message: string, options?: { description?: string }) => void>(),
}))

vi.mock('@/services/chat/images', () => ({
  chatImageOwnerKey: Symbol('chatImageOwner'),
  readChatImage: state.readChatImage,
}))

const session = (id: string) => shallowRef<{ projectSlug: string; id: string } | null>({ projectSlug: 'proj', id })
const displayed = shallowRef({ meta: session('chat-1') })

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

const mountImage = (id: string) => mount(Harness, {
  props: { id },
  global: { provide: { [chatImageOwnerKey]: () => displayed.value.meta } },
})

const text = (wrapper: ReturnType<typeof mountImage>, testId: string): string =>
  wrapper.get(`[data-testid="${testId}"]`).text()

describe('useChatImage', () => {
  beforeEach(() => {
    displayed.value = { meta: session('chat-1') }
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
    displayed.value.meta.value = null

    const wrapper = mountImage('sha-three.png')
    await flushPromises()

    expect(state.readChatImage).not.toHaveBeenCalled()
    expect(text(wrapper, 'data-url')).toBe('')

    state.readChatImage.mockResolvedValue({ base64: 'QUJD', mediaType: 'image/png' })
    displayed.value.meta.value = { projectSlug: 'proj', id: 'chat-1' }
    await flushPromises()
    expect(text(wrapper, 'data-url')).toBe('data:image/png;base64,QUJD')
  })

  it('does not reload mounted thumbnails when another session is selected', async () => {
    state.readChatImage.mockResolvedValue({ base64: 'QUJD', mediaType: 'image/png' })
    const first = mountImage('first.png')
    const second = mountImage('second.png')
    await flushPromises()
    displayed.value = { meta: session('chat-2') }
    await flushPromises()
    expect(state.readChatImage).toHaveBeenCalledTimes(2)
    expect(state.toastError).not.toHaveBeenCalled()
    first.unmount()
    second.unmount()
  })

  it('ignores a late success without populating the next session cache', async () => {
    state.readChatImage.mockResolvedValue({ base64: 'QUJD', mediaType: 'image/png' })
    const previous = mountImage('late.png')
    displayed.value = { meta: session('chat-2') }
    await flushPromises()
    expect(text(previous, 'data-url')).toBe('')
    previous.unmount()
    mountImage('late.png')
    await flushPromises()
    expect(state.readChatImage).toHaveBeenLastCalledWith({
      projectSlug: 'proj', chatId: 'chat-2', id: 'late.png',
    })
  })

  it('ignores read failures after a switch or unmount', async () => {
    state.readChatImage.mockRejectedValue(new Error('missing'))
    const previous = mountImage('switch.png')
    displayed.value = { meta: session('chat-2') }
    mountImage('unmounted.png').unmount()
    await flushPromises()
    expect(state.readChatImage).toHaveBeenCalledTimes(2)
    expect(state.toastError).not.toHaveBeenCalled()
    expect(text(previous, 'error')).toBe('')
    previous.unmount()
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
