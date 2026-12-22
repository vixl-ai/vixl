import { tool } from 'ai'
import { z } from 'zod'
import { toast } from 'vue-sonner'
import { moveChatToWorkspace, updateChatMeta } from '@/services/vixl/vixl-tauri'
import { gateWorkspaceMovePermission } from '@/services/harness/permission'
import {
  isAbsolutePath,
  joinOntoProjectRoot,
} from '@/services/harness/tool-roots'
import toPermCtx from '@/services/harness/shared/to-perm-ctx'
import filePathBasename from '@/utils/file-path-basename'
import {
  isSshProjectRoot,
  resolveSshMoveRoot,
} from '@/utils/ssh-project-root'
import type { HarnessToolContext } from '@/types/harness/tool-context'
import restoreMcp from './restore-mcp'

const isWindowsDrivePath = (value: string): boolean => /^[A-Za-z]:[/\\]/.test(value)

const resolveRootPath = (
  rootPath: string,
  projectRoot: string,
): { error: string } | { resolved: string } => {
  const trimmed = rootPath.trim()
  if (!trimmed) {
    return { error: 'rootPath is required' }
  }
  if (
    isSshProjectRoot(trimmed) ||
    (isSshProjectRoot(projectRoot) && !isWindowsDrivePath(trimmed))
  ) {
    try {
      const base = isSshProjectRoot(projectRoot) ? projectRoot : trimmed
      return { resolved: resolveSshMoveRoot(base, trimmed) }
    } catch (error) {
      return {
        error: error instanceof Error ? error.message : 'Invalid SSH project root',
      }
    }
  }
  if (isAbsolutePath(trimmed)) {
    return { resolved: trimmed }
  }
  return { resolved: joinOntoProjectRoot(projectRoot, trimmed) }
}

const moveWorkspace = (ctx: HarnessToolContext) =>
  tool({
    description:
      'Move this chat onto a different project folder (always user-approved).',
    inputSchema: z.object({
      rootPath: z
        .string()
        .describe('Absolute or workspace-relative folder that should become this chat\'s project'),
    }),
    execute: async ({ rootPath }, { toolCallId }) => {
      if (ctx.subagentId) {
        return { error: 'move_workspace can only run on the parent chat' }
      }

      const resolvedPath = resolveRootPath(rootPath, ctx.projectRoot)
      if ('error' in resolvedPath) {
        return { error: resolvedPath.error }
      }
      const resolved = resolvedPath.resolved
      const basename = filePathBasename(resolved) || resolved

      const allowed = await gateWorkspaceMovePermission({
        ctx: toPermCtx(ctx),
        toolCallId,
        name: 'move_workspace',
        title: `Move this chat to ${basename}?`,
        detail: resolved,
      })
      if (!allowed) {
        return { rejected: true, error: 'User declined moving the workspace' }
      }

      const fromProjectSlug = ctx.projectSlug
      const sourceRoot = ctx.projectRoot
      const moved = await moveChatToWorkspace({
        fromProjectSlug,
        chatId: ctx.chatId,
        rootPath: resolved,
      })

      ctx.projectRoot = moved.chat.projectRoot
      ctx.projectSlug = moved.chat.projectSlug
      ctx.members = undefined

      let mcpIssues: string[]
      try {
        mcpIssues = await restoreMcp(sourceRoot, ctx)
        if (mcpIssues.length) {
          toast.error('Some MCP servers are unavailable', { description: mcpIssues.join(', ') })
        }
      } catch (error) {
        const message = 'Could not verify MCP connections in the new workspace'
        mcpIssues = [message]
        toast.error(message, {
          description: error instanceof Error ? error.message : 'Unknown error',
        })
      }

      try {
        await updateChatMeta(moved.chat.projectSlug, ctx.chatId, {
          prefixSnapshot: null,
        })
      } catch (error) {
        toast.error('Failed to clear chat prefix', {
          description: error instanceof Error ? error.message : 'Unknown error',
        })
      }

      try {
        await ctx.onHarnessEvent?.({
          type: 'workspace-moved',
          fromProjectSlug,
          chatId: ctx.chatId,
          project: {
            id: moved.project.id,
            name: moved.project.name,
            slug: moved.project.slug,
            rootPath: moved.project.rootPath,
          },
          projectSlug: moved.chat.projectSlug,
          projectRoot: moved.chat.projectRoot,
        })
      } catch (error: unknown) {
        return {
          error:
            error instanceof Error
              ? `Moved workspace files, but failed to rebind the session: ${error.message}`
              : 'Moved workspace files, but failed to rebind the session',
        }
      }

      return {
        ok: true,
        message: `Moved workspace to ${moved.chat.projectRoot}.`,
        ...(mcpIssues.length ? { mcpIssues } : {}),
        projectSlug: moved.chat.projectSlug,
        projectRoot: moved.chat.projectRoot,
      }
    },
  })

export default moveWorkspace
