import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import MessageResponse from '@/components/ai-elements/message/MessageResponse.vue'
import ChatMarkdownLink from '@/components/chat/chat-markdown-link'

vi.mock('@/components/chat/ChatArtifactLink.vue', () => ({
  default: { template: '<button><slot /></button>' },
}))

const mountResponse = (content: string, streaming = false) => mount(MessageResponse, {
  props: { content, streaming },
  attrs: { nodeRenderers: { link: ChatMarkdownLink } },
})

describe('agent response file citations', () => {
  it('renders a workspace citation as an inline file button', async () => {
    const wrapper = mountResponse('See [**config**](vixl-file:src/config.ts#L42) for details.')
    await flushPromises()

    expect(wrapper.get('button strong').text()).toBe('config')
    expect(wrapper.text()).toBe('See config for details.')
    wrapper.unmount()
  })

  it('does not create a file button for invalid, legacy, or web links', async () => {
    const wrapper = mountResponse([
      '[invalid](vixl-file:src/%2e%2e/a.ts)',
      '[legacy](file:///tmp/a.ts)',
      '[web](https://example.com)',
      '[unsafe](javascript:alert%281%29)',
    ].join(' '))
    await flushPromises()

    expect(wrapper.find('button').exists()).toBe(false)
    expect(wrapper.findAll('a').map((link) => link.text())).toEqual(['web'])
    expect(wrapper.text()).toContain('legacy [Blocked]')
    expect(wrapper.text()).toContain('unsafe [Blocked]')
    wrapper.unmount()
  })

  it('does not make an unfinished streaming citation clickable', async () => {
    const wrapper = mountResponse('[config](vixl-file:src/config.ts', true)
    await flushPromises()
    expect(wrapper.find('button').exists()).toBe(false)

    await wrapper.setProps({
      content: '[config](vixl-file:src/config.ts#L42)',
      streaming: false,
    })
    await flushPromises()
    expect(wrapper.get('button').text()).toBe('config')
    wrapper.unmount()
  })
})
