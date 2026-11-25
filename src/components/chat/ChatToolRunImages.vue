<script setup lang="ts">
import type { ToolRunImage } from '@/types/harness/tool-run-image'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'

defineProps<{
  images: ToolRunImage[]
}>()

type SelectedImage = {
  image: ToolRunImage
  dataUrl: string
}

const selected = ref<SelectedImage | null>(null)

const isOpen = computed(() => selected.value !== null)
const caption = computed(() => selected.value?.image.source ?? '')

const handleOpen = (image: ToolRunImage, dataUrl: string): void => {
  selected.value = { image, dataUrl }
}

const handleOpenChange = (open: boolean): void => {
  if (!open) {
    selected.value = null
  }
}
</script>

<template>
  <div class="flex flex-wrap gap-2">
    <TooltipProvider>
      <ChatToolRunImageThumb
        v-for="image in images"
        :key="image.id"
        :image="image"
        @open="handleOpen"
      />
    </TooltipProvider>
    <Dialog :open="isOpen" @update:open="handleOpenChange">
      <DialogContent
        v-if="selected"
        class="max-w-[calc(100vw-4rem)] gap-2 p-3 sm:max-w-[calc(100vw-6rem)]"
      >
        <DialogTitle class="sr-only">Image from {{ caption }}</DialogTitle>
        <DialogDescription class="sr-only">
          Full size preview of the image this tool loaded into context
        </DialogDescription>
        <img
          :src="selected.dataUrl"
          :alt="caption"
          class="mx-auto max-h-[80vh] w-auto max-w-full object-contain"
        />
        <p class="truncate text-center text-xs text-muted-foreground">{{ caption }}</p>
      </DialogContent>
    </Dialog>
  </div>
</template>
