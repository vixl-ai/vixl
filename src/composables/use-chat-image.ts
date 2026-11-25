import { computed, onMounted, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import useChatStore from '@/composables/use-chat-store'
import { readChatImage } from '@/services/chat/images'

/**
 * Data URLs keyed `projectSlug/chatId/imageId`, so repeated renders of the same
 * thumbnail, scrolling remounts, and reopening the chat reuse one disk read.
 */
const dataUrlCache = new Map<string, string>()

/** Load one tool-run image from the chat directory as a data URL. */
export default (args: { id: string }) => {
  const chatStore = useChatStore()

  const dataUrl = ref<string | null>(null)
  const pending = ref(false)
  const error = ref<string | null>(null)

  const projectSlug = computed(() => chatStore.meta.value?.projectSlug ?? '')
  const chatId = computed(() => chatStore.meta.value?.id ?? '')
  const cacheKey = computed(() => `${projectSlug.value}/${chatId.value}/${args.id}`)

  const load = async (): Promise<void> => {
    const slug = projectSlug.value
    const activeChatId = chatId.value
    if (!slug || !activeChatId) {
      return
    }

    const cached = dataUrlCache.get(cacheKey.value)
    if (cached) {
      dataUrl.value = cached
      error.value = null
      return
    }

    pending.value = true
    error.value = null
    try {
      const content = await readChatImage({
        projectSlug: slug,
        chatId: activeChatId,
        id: args.id,
      })
      const url = `data:${content.mediaType};base64,${content.base64}`
      dataUrlCache.set(cacheKey.value, url)
      dataUrl.value = url
    } catch (caught) {
      dataUrl.value = null
      error.value = caught instanceof Error ? caught.message : 'Unknown error'
      toast.error('Could not load tool image', { description: error.value })
    } finally {
      pending.value = false
    }
  }

  const refresh = async (): Promise<void> => {
    dataUrlCache.delete(cacheKey.value)
    dataUrl.value = null
    await load()
  }

  watch(cacheKey, async () => {
    dataUrl.value = null
    await load()
  })

  onMounted(async () => {
    await load()
  })

  return { dataUrl, pending, error, refresh }
}
