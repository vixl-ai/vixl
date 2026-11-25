import type { StagedImage } from '@/types/harness/staged-image'
import { toast } from 'vue-sonner'
import saveChatImage from '@/services/chat/images/save'
import formatUnknownError from '@/utils/format-unknown-error'
import normalizeImageDataUrl from '@/utils/normalize-image-data-url'
import assertImageBytes from './assert-image-bytes'
import imageStageStore from './store'

const SAVE_FAILED_TITLE = 'Could not save tool image'

// The normalizer always emits base64 data URLs; the command takes raw base64.
const base64Payload = (dataUrl: string): string => {
  const comma = dataUrl.indexOf(',')
  const payload = comma < 0 ? '' : dataUrl.slice(comma + 1)
  if (!payload) {
    throw new Error('Normalized image was missing base64 data')
  }
  return payload
}

const persistImage = async (args: {
  projectSlug: string
  chatId: string
  mediaType: string
  base64: string
}): Promise<string | undefined> => {
  try {
    const saved = await saveChatImage({
      projectSlug: args.projectSlug,
      chatId: args.chatId,
      mediaType: args.mediaType,
      base64: args.base64,
    })
    return saved.id
  } catch (error) {
    // Persisting is a bonus for the timeline: the model path must not break,
    // so the image stays staged without an id when the write fails.
    toast.error(SAVE_FAILED_TITLE, {
      description: formatUnknownError(error),
    })
    return undefined
  }
}

export default async (args: {
  projectSlug: string
  chatId: string
  turnId: string
  image: StagedImage
}): Promise<void> => {
  assertImageBytes({
    dataUrl: args.image.dataUrl,
    mediaType: args.image.mediaType,
    source: args.image.source,
  })
  const normalized = await normalizeImageDataUrl({
    dataUrl: args.image.dataUrl,
    mediaType: args.image.mediaType,
  })
  const imageId = await persistImage({
    projectSlug: args.projectSlug,
    chatId: args.chatId,
    mediaType: normalized.mediaType,
    base64: base64Payload(normalized.dataUrl),
  })
  const existing = imageStageStore.get(args.chatId, args.turnId)
  imageStageStore.set(args.chatId, args.turnId, [
    ...existing,
    {
      dataUrl: normalized.dataUrl,
      mediaType: normalized.mediaType,
      source: args.image.source,
      ...(args.image.toolCallId ? { toolCallId: args.image.toolCallId } : {}),
      ...(imageId ? { imageId } : {}),
    },
  ])
}
