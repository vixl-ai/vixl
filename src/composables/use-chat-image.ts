import { toast } from 'vue-sonner'
import { chatImageOwnerKey, readChatImage } from '@/services/chat/images'

const dataUrlCache = new Map<string, string>()

export default ({ id }: { id: string }) => {
  // Capture the rendered session once. Its metadata may arrive after mount.
  const currentOwner = inject(chatImageOwnerKey)
  const owner = currentOwner?.()
  const dataUrl = ref<string | null>(null)
  const pending = ref(false)
  const error = ref<string | null>(null)
  let generation = 0

  const cacheKey = computed(() => {
    const meta = owner?.value
    return meta?.projectSlug && meta.id ? `${meta.projectSlug}/${meta.id}/${id}` : null
  })

  const load = async (): Promise<void> => {
    const request = ++generation
    const key = cacheKey.value
    const meta = owner?.value
    dataUrl.value = null
    error.value = null
    pending.value = false
    if (!key || !meta || currentOwner?.() !== owner) {
      return
    }

    const cached = dataUrlCache.get(key)
    if (cached) {
      dataUrl.value = cached
      return
    }

    const isCurrent = () =>
      request === generation && key === cacheKey.value && currentOwner?.() === owner
    pending.value = true
    try {
      const content = await readChatImage({ projectSlug: meta.projectSlug, chatId: meta.id, id })
      if (!isCurrent()) {
        return
      }
      const url = `data:${content.mediaType};base64,${content.base64}`
      dataUrlCache.set(key, url)
      dataUrl.value = url
    } catch (caught) {
      if (!isCurrent()) {
        return
      }
      error.value = caught instanceof Error ? caught.message : 'Unknown error'
      toast.error('Could not load tool image', { description: error.value })
    } finally {
      if (isCurrent()) {
        pending.value = false
      }
    }
  }

  const refresh = async (): Promise<void> => {
    if (cacheKey.value) {
      dataUrlCache.delete(cacheKey.value)
    }
    await load()
  }

  onMounted(() => {
    watch(cacheKey, load, { immediate: true })
  })
  onScopeDispose(() => {
    generation++
  })

  return { dataUrl, pending, error, refresh }
}
