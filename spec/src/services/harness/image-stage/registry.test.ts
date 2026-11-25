import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearStagedImages,
  drainStagedImages,
  peekStagedToolImages,
  resetImageStageForTests,
  stageImage,
} from '@/services/harness/image-stage'

const normalizeImageDataUrl = vi.hoisted(() =>
  vi.fn<
    (args: { dataUrl: string; mediaType: string }) => Promise<{
      dataUrl: string
      mediaType: string
    }>
  >(async (args) => ({
    dataUrl: `normalized:${args.dataUrl}`,
    mediaType: `normalized/${args.mediaType}`,
  })),
)

vi.mock('@/utils/normalize-image-data-url', () => ({
  default: (
    args: { dataUrl: string; mediaType: string },
  ): Promise<{ dataUrl: string; mediaType: string }> =>
    normalizeImageDataUrl(args),
}))

vi.mock('@/services/chat/images/save', () => ({
  default: async () => ({ id: 'saved.png' }),
}))

const pngDataUrl = (label: string): string => {
  const signature = String.fromCharCode(
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
  )
  return `data:image/png;base64,${btoa(`${signature}${label}`)}`
}

describe('image-stage registry', () => {
  beforeEach(() => {
    resetImageStageForTests()
    normalizeImageDataUrl.mockClear()
  })

  it('normalizes each image before storing', async () => {
    await stageImage({
      projectSlug: 'proj',
      chatId: 'chat-1',
      turnId: 'turn-1',
      image: {
        dataUrl: pngDataUrl('aaaa'),
        mediaType: 'image/png',
        source: 'shot.png',
      },
    })

    expect(normalizeImageDataUrl).toHaveBeenCalledWith({
      dataUrl: pngDataUrl('aaaa'),
      mediaType: 'image/png',
    })
    expect(drainStagedImages({ chatId: 'chat-1', turnId: 'turn-1' })).toEqual([
      {
        dataUrl: `normalized:${pngDataUrl('aaaa')}`,
        mediaType: 'normalized/image/png',
        source: 'shot.png',
        imageId: 'saved.png',
      },
    ])
  })

  it('drain returns staged images and empties the turn', async () => {
    await stageImage({
      projectSlug: 'proj',
      chatId: 'chat-1',
      turnId: 'turn-1',
      image: {
        dataUrl: pngDataUrl('one'),
        mediaType: 'image/png',
        source: 'a.png',
      },
    })
    await stageImage({
      projectSlug: 'proj',
      chatId: 'chat-1',
      turnId: 'turn-1',
      image: {
        dataUrl: pngDataUrl('bbbb'),
        mediaType: 'image/png',
        source: 'b.png',
      },
    })

    const first = drainStagedImages({ chatId: 'chat-1', turnId: 'turn-1' })
    expect(first).toHaveLength(2)
    expect(drainStagedImages({ chatId: 'chat-1', turnId: 'turn-1' })).toEqual([])
  })

  it('clear empties the turn without returning images', async () => {
    await stageImage({
      projectSlug: 'proj',
      chatId: 'chat-1',
      turnId: 'turn-1',
      image: {
        dataUrl: pngDataUrl('aaaa'),
        mediaType: 'image/png',
        source: 'a.png',
      },
    })

    clearStagedImages({ chatId: 'chat-1', turnId: 'turn-1' })
    expect(drainStagedImages({ chatId: 'chat-1', turnId: 'turn-1' })).toEqual([])
  })

  it('keys isolate chat and turn pairs', async () => {
    await stageImage({
      projectSlug: 'proj',
      chatId: 'chat-1',
      turnId: 'turn-1',
      image: {
        dataUrl: pngDataUrl('aaaa'),
        mediaType: 'image/png',
        source: 'a.png',
      },
    })
    await stageImage({
      projectSlug: 'proj',
      chatId: 'chat-1',
      turnId: 'turn-2',
      image: {
        dataUrl: pngDataUrl('bbbb'),
        mediaType: 'image/png',
        source: 'b.png',
      },
    })
    await stageImage({
      projectSlug: 'proj',
      chatId: 'chat-2',
      turnId: 'turn-1',
      image: {
        dataUrl: pngDataUrl('cccc'),
        mediaType: 'image/png',
        source: 'c.png',
      },
    })

    expect(drainStagedImages({ chatId: 'chat-1', turnId: 'turn-1' })).toEqual([
      {
        dataUrl: `normalized:${pngDataUrl('aaaa')}`,
        mediaType: 'normalized/image/png',
        source: 'a.png',
        imageId: 'saved.png',
      },
    ])
    expect(drainStagedImages({ chatId: 'chat-1', turnId: 'turn-2' })).toEqual([
      {
        dataUrl: `normalized:${pngDataUrl('bbbb')}`,
        mediaType: 'normalized/image/png',
        source: 'b.png',
        imageId: 'saved.png',
      },
    ])
    expect(drainStagedImages({ chatId: 'chat-2', turnId: 'turn-1' })).toEqual([
      {
        dataUrl: `normalized:${pngDataUrl('cccc')}`,
        mediaType: 'normalized/image/png',
        source: 'c.png',
        imageId: 'saved.png',
      },
    ])
  })
})

describe('image-stage store peek', () => {
  beforeEach(() => {
    resetImageStageForTests()
  })

  it('filters a turn by tool call without draining it', async () => {
    await stageImage({
      projectSlug: 'proj',
      chatId: 'chat-1',
      turnId: 'turn-1',
      image: {
        dataUrl: pngDataUrl('aaaa'),
        mediaType: 'image/png',
        source: 'a.png',
        toolCallId: 'call-1',
      },
    })
    await stageImage({
      projectSlug: 'proj',
      chatId: 'chat-1',
      turnId: 'turn-1',
      image: {
        dataUrl: pngDataUrl('bbbb'),
        mediaType: 'image/png',
        source: 'b.png',
        toolCallId: 'call-2',
      },
    })

    const first = peekStagedToolImages({
      chatId: 'chat-1',
      turnId: 'turn-1',
      toolCallId: 'call-1',
    })
    expect(first.map((image) => image.source)).toEqual(['a.png'])
    expect(
      peekStagedToolImages({
        chatId: 'chat-1',
        turnId: 'turn-1',
        toolCallId: 'call-missing',
      }),
    ).toEqual([])
    expect(drainStagedImages({ chatId: 'chat-1', turnId: 'turn-1' })).toHaveLength(2)
  })
})
