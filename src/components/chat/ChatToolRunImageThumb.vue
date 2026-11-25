<script setup lang="ts">
import type { ToolRunImage } from '@/types/harness/tool-run-image'
import { RefreshCwIcon } from '@lucide/vue'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

const props = defineProps<{
  image: ToolRunImage
}>()

const emit = defineEmits<{
  open: [image: ToolRunImage, dataUrl: string]
}>()

const { dataUrl, pending, error, refresh } = useChatImage({ id: props.image.id })

const openLabel = computed(() => `Open image from ${props.image.source}`)
const retryLabel = computed(() => `Retry loading image from ${props.image.source}`)

const handleOpen = (): void => {
  const url = dataUrl.value
  if (!url) {
    return
  }
  emit('open', props.image, url)
}

const handleRetry = async (): Promise<void> => {
  await refresh()
}
</script>

<template>
  <div
    class="h-24 w-32 shrink-0 overflow-hidden rounded-md border border-border/60 bg-muted/30"
    :aria-busy="pending"
  >
    <Tooltip v-if="dataUrl">
      <TooltipTrigger as-child>
        <button
          type="button"
          class="block size-full cursor-pointer transition-opacity hover:opacity-85"
          :aria-label="openLabel"
          @click="handleOpen"
        >
          <img :src="dataUrl" :alt="image.source" class="size-full object-cover" />
        </button>
      </TooltipTrigger>
      <TooltipContent class="max-w-xs">
        {{ image.source }}
      </TooltipContent>
    </Tooltip>
    <div
      v-else-if="error"
      class="flex size-full flex-col items-center justify-center gap-1 px-1.5 text-center text-[10px] text-muted-foreground"
    >
      <span class="line-clamp-2">{{ error }}</span>
      <Tooltip>
        <TooltipTrigger as-child>
          <button
            type="button"
            class="cursor-pointer text-foreground/70 transition-colors hover:text-foreground"
            :aria-label="retryLabel"
            @click="handleRetry"
          >
            <RefreshCwIcon class="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent>{{ retryLabel }}</TooltipContent>
      </Tooltip>
    </div>
    <div v-else class="size-full animate-pulse bg-muted" />
  </div>
</template>
