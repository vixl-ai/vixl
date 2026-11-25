import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import ChatToolRunImages from '@/components/chat/ChatToolRunImages.vue'
import type { ToolRunImage } from '@/types/harness/tool-run-image'

type ImageState = {
  dataUrl: string | null
  pending: boolean
  error: string | null
}

const state = vi.hoisted(() => ({
  images: new Map<string, { dataUrl: string | null; pending: boolean; error: string | null }>(),
  refresh: vi.fn<(id: string) => Promise<void>>(),
}))

vi.mock('@/composables/use-chat-image', async () => {
  const { ref } = await import('vue')
  return {
    default: (args: { id: string }) => {
      const entry: ImageState = state.images.get(args.id) ?? {
        dataUrl: null,
        pending: false,
        error: null,
      }
      return {
        dataUrl: ref(entry.dataUrl),
        pending: ref(entry.pending),
        error: ref(entry.error),
        refresh: async (): Promise<void> => {
          await state.refresh(args.id)
        },
      }
    },
  }
})

const shot: ToolRunImage = {
  id: 'sha-shot.png',
  mediaType: 'image/png',
  source: 'https://example.com/shot.png',
}

const fileShot: ToolRunImage = {
  id: 'sha-file.png',
  mediaType: 'image/png',
  source: '/tmp/project/diagram.png',
}

const setImage = (id: string, image: Partial<ImageState>): void => {
  state.images.set(id, {
    dataUrl: null,
    pending: false,
    error: null,
    ...image,
  })
}

const mountImages = (images: ToolRunImage[]) =>
  mount(ChatToolRunImages, {
    props: { images },
    attachTo: document.body,
  })

const dialogImage = (): HTMLImageElement | null =>
  document.body.querySelector('[role="dialog"] img')

describe('ChatToolRunImages', () => {
  beforeEach(() => {
    state.images.clear()
    state.refresh.mockReset()
    document.body.innerHTML = ''
  })

  it('renders one labeled thumbnail per image', async () => {
    setImage('sha-shot.png', { dataUrl: 'data:image/png;base64,QQ==' })
    setImage('sha-file.png', { dataUrl: 'data:image/png;base64,Qg==' })

    const wrapper = mountImages([shot, fileShot])
    await flushPromises()

    const buttons = wrapper.findAll('button[aria-label]')
    expect(buttons).toHaveLength(2)
    expect(buttons[0]?.attributes('aria-label')).toBe(
      'Open image from https://example.com/shot.png',
    )
    expect(buttons[1]?.attributes('aria-label')).toBe('Open image from /tmp/project/diagram.png')
    expect(wrapper.findAll('img').map((image) => image.attributes('src'))).toEqual([
      'data:image/png;base64,QQ==',
      'data:image/png;base64,Qg==',
    ])
  })

  it('shows a skeleton while an image is loading', async () => {
    setImage('sha-shot.png', { pending: true })

    const wrapper = mountImages([shot])
    await flushPromises()

    expect(wrapper.find('.animate-pulse').exists()).toBe(true)
    expect(wrapper.findAll('img')).toHaveLength(0)
  })

  it('opens the full image in a dialog when a thumbnail is clicked', async () => {
    setImage('sha-shot.png', { dataUrl: 'data:image/png;base64,QQ==' })

    const wrapper = mountImages([shot])
    await flushPromises()

    await wrapper.get('button[aria-label]').trigger('click')
    await flushPromises()
    await nextTick()

    const dialog = document.body.querySelector('[role="dialog"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.textContent).toContain('https://example.com/shot.png')
    expect(dialogImage()?.getAttribute('src')).toBe('data:image/png;base64,QQ==')
    expect(dialogImage()?.className).toContain('object-contain')
  })

  it('shows an inline error state with a retry affordance', async () => {
    setImage('sha-shot.png', { error: 'Image not found' })

    const wrapper = mountImages([shot])
    await flushPromises()

    expect(wrapper.text()).toContain('Image not found')
    expect(wrapper.findAll('img')).toHaveLength(0)

    await wrapper
      .get('button[aria-label="Retry loading image from https://example.com/shot.png"]')
      .trigger('click')
    await flushPromises()

    expect(state.refresh).toHaveBeenCalledWith('sha-shot.png')
  })
})
