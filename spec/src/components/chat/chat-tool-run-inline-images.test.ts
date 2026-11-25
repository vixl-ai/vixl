import { describe, expect, it, vi } from 'vitest'
import { shallowMount } from '@vue/test-utils'
import ChatToolRun from '@/components/chat/ChatToolRun.vue'
import ChatToolRunImages from '@/components/chat/ChatToolRunImages.vue'
import { Collapsible } from '@/components/shadcn/ui/collapsible'
import type { ToolRun } from '@/types/harness/tool-run'
import type { ToolRunImage } from '@/types/harness/tool-run-image'

vi.mock('@/utils/open-at-line', () => ({
  default: () => undefined,
}))

const images: ToolRunImage[] = [
  {
    id: 'sha-shot.png',
    mediaType: 'image/png',
    source: 'https://example.com/shot.png',
  },
]

const mountRun = (run: ToolRun) =>
  shallowMount(ChatToolRun, {
    props: { run },
    global: {
      renderStubDefaultSlot: true,
    },
  })

const stripComponents = (wrapper: ReturnType<typeof mountRun>) => {
  const byRef = wrapper.findAllComponents(ChatToolRunImages)
  if (byRef.length > 0) {
    return byRef
  }
  return wrapper.findAllComponents({ name: 'ChatToolRunImages' })
}

const collapsibleCount = (wrapper: ReturnType<typeof mountRun>): number => {
  const byRef = wrapper.findAllComponents(Collapsible)
  if (byRef.length > 0) {
    return byRef.length
  }
  return wrapper.findAllComponents({ name: 'Collapsible' }).length
}

describe('ChatToolRun inline images', () => {
  it('renders the image strip for runs that loaded images', () => {
    const wrapper = mountRun({
      toolCallId: 'tc-image',
      name: 'read_file',
      status: 'done',
      images,
    })

    const strip = stripComponents(wrapper)
    expect(strip).toHaveLength(1)
    expect(strip[0]?.props('images')).toEqual(images)
  })

  it('keeps the collapsible branch for image-only runs', () => {
    const wrapper = mountRun({
      toolCallId: 'tc-image-only',
      name: 'web_fetch',
      status: 'done',
      images,
    })

    expect(collapsibleCount(wrapper)).toBe(1)
    expect(stripComponents(wrapper)).toHaveLength(1)
  })

  it('renders no strip when the run has no images', () => {
    const wrapper = mountRun({
      toolCallId: 'tc-text-only',
      name: 'read_file',
      status: 'done',
      result: { content: 'plain text' },
    })

    expect(stripComponents(wrapper)).toHaveLength(0)
  })
})
