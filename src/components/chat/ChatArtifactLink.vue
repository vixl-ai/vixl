<script setup lang="ts">
import { useRoute } from 'vue-router'
import { FileCodeIcon, FileTextIcon } from '@lucide/vue'
import { toast } from 'vue-sonner'
import type { ChatArtifact } from '@/types/chat/chat-artifact'
import { Button } from '@/components/shadcn/ui/button'
import { isHomeChatSlug } from '@/constants/home-chat'
import { fsStat, getUserHomeDir } from '@/services/vixl/vixl-tauri'
import useChatProjectId from '@/composables/use-chat-project-id'
import useFleetRegistry from '@/composables/use-fleet-registry'
import useWorkbenchStore from '@/composables/use-workbench-store'
import openAtLine from '@/utils/open-at-line'
import {
  hasGroupMembers,
  isLiveMemberRoot,
  membersFromDeclaredSlugs,
  parseMemberQualifiedPath,
} from '@/utils/parse-member-qualified-name'
import type { HarnessWorkspaceMember } from '@/types/harness/harness-workspace'

const PLAN_ID_RE = /(?:^|[\\/])\.vixl[\\/]plans[\\/]([^\\/]+)[\\/]/

const props = defineProps<{
  artifact: ChatArtifact
  workspaceCitation?: boolean
}>()

const route = useRoute()
const fleet = useFleetRegistry()
const workbench = useWorkbenchStore()
const fallbackProjectId = useChatProjectId()

const opening = ref(false)
const workspaceMembers = computed((): HarnessWorkspaceMember[] | undefined => {
  const slug = String(route.params.slug ?? '')
  const group = (fleet.groups?.value ?? []).find((entry) => entry.slug === slug)
  if (!group) {
    return undefined
  }
  const members = membersFromDeclaredSlugs(group.memberSlugs, fleet.projects.value)
  return members.length > 0 ? members : undefined
})

const lineSuffix = computed(() => {
  const start = props.artifact.startLine
  if (typeof start !== 'number' || start < 1) {
    return ''
  }
  const end = props.artifact.endLine
  if (typeof end === 'number' && end > start) {
    return `:${start}-${end}`
  }
  return `:${start}`
})

const displayLabel = computed(() => {
  if (props.artifact.label) {
    return props.artifact.label
  }
  if (props.artifact.kind === 'plan') {
    const match = props.artifact.path.match(PLAN_ID_RE)
    if (match?.[1]) {
      return match[1]
    }
  }
  const segments = props.artifact.path.split('/')
  const base = segments[segments.length - 1] ?? props.artifact.path
  return `${base}${lineSuffix.value}`
})

const icon = computed(() => {
  if (props.artifact.kind === 'plan') {
    return FileTextIcon
  }
  return FileCodeIcon
})

const handleOpen = async (event: MouseEvent): Promise<void> => {
  event.preventDefault()
  event.stopPropagation()
  if (opening.value) {
    return
  }

  const qualified =
    props.artifact.kind === 'file'
      ? parseMemberQualifiedPath(props.artifact.path, workspaceMembers.value)
      : null
  if (props.workspaceCitation && hasGroupMembers(workspaceMembers.value) && !qualified) {
    toast.error('Project not found', {
      description: 'This citation needs a workspace member slug.',
    })
    return
  }
  if (qualified && !isLiveMemberRoot(qualified.member.rootPath)) {
    toast.error('Project not found', {
      description: `Project ${qualified.member.slug} is no longer available.`,
    })
    return
  }
  const memberProject = qualified
    ? fleet.projects.value.find((entry) => entry.slug === qualified.member.slug)
    : undefined
  if (qualified && !memberProject) {
    toast.error('Project not found', {
      description: `Project ${qualified.member.slug} is no longer available.`,
    })
    return
  }
  const id = memberProject?.id ?? fallbackProjectId.value
  if (!id) {
    toast.error('Project not found', {
      description: 'Could not resolve the active project for this chat.',
    })
    return
  }

  try {
    if (props.artifact.kind === 'plan') {
      const planId =
        props.artifact.id ??
        props.artifact.path.match(PLAN_ID_RE)?.[1] ??
        displayLabel.value
      await workbench.openPlan(id, planId, props.artifact.path, props.artifact.label)
      return
    }

    const path = qualified?.path ?? props.artifact.path
    const startLine = props.artifact.startLine
    if (props.workspaceCitation) {
      opening.value = true
      const root = isHomeChatSlug(id) ? await getUserHomeDir() : workbench.getProject(id)?.rootPath
      if (!root) {
        throw new Error('The workspace project is no longer available')
      }
      const stat = await fsStat(root, path)
      if (stat.exists !== true || stat.kind !== 'file') {
        throw new Error('The citation does not point to an existing workspace file')
      }
    }
    await openAtLine(id, path, startLine)
  } catch (error) {
    toast.error(props.workspaceCitation ? 'Failed to open cited file' : 'Failed to open artifact', {
      description: error instanceof Error ? error.message : 'Unknown error',
    })
  } finally {
    opening.value = false
  }
}
</script>

<template>
  <Button
    type="button"
    variant="link"
    size="xs"
    :class="workspaceCitation
      ? 'inline-flex h-auto max-w-full px-0 py-0 align-baseline text-sm font-normal underline'
      : 'h-auto max-w-[18rem] shrink-0 px-0 py-0 text-xs font-normal'"
    :disabled="opening"
    @click="handleOpen"
  >
    <component :is="icon" class="size-3 shrink-0" />
    <span class="min-w-0 truncate"><slot>{{ displayLabel }}</slot></span>
  </Button>
</template>
