import { tool } from 'ai'
import { z } from 'zod'
import liftMcpToolImages from '@/services/mcp/lift-mcp-tool-images'
import { requestMcpAuth } from '@/services/mcp/mcp-auth-gate'
import { setMcpElicitationHandler } from '@/services/mcp/mcp-http-client'
import mcpRuntime from '@/services/mcp/mcp-runtime'
import normalizeMcpToolArgs from '@/services/mcp/normalize-mcp-tool-args'
import { gateToolPermission } from '@/services/harness/permission/gate'
import { mcpCapability } from '@/services/harness/permission/policy'
import { requestQuestion } from '@/services/harness/permission/question-gate'
import {
  isMcpAuthError,
  mcpAuthErrorMessage,
  mcpAuthKindForError,
} from '@/services/harness/mcp/auth'
import resolveTrustedMcpServer from '@/services/harness/mcp/resolve-trusted-server'
import toPermCtx from '@/services/harness/shared/to-perm-ctx'
import type { HarnessToolContext } from '@/types/harness/tool-context'
import { getMcpAuthMode } from '@/types/vixl/mcp-config'

const CANNOT_VIEW_IMAGES =
  'This MCP tool result includes an image, but this agent cannot receive tool images.'
const COULD_NOT_LOAD_IMAGE =
  'An image in the tool result could not be loaded into context.'

const withResultFields = (
  result: unknown,
  extra: Record<string, unknown>,
): Record<string, unknown> => {
  if (typeof result === 'object' && result !== null && !Array.isArray(result)) {
    return { ...(result as Record<string, unknown>), ...extra }
  }
  return { result, ...extra }
}

const asPlainObject = (value: unknown): Record<string, unknown> | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null
  }
  return value as Record<string, unknown>
}

const mcpToolErrorMessage = (result: unknown, toolName: string): string => {
  const fallback = `MCP tool ${toolName} failed`
  const record = asPlainObject(result)
  if (!record || !Array.isArray(record.content)) {
    return fallback
  }
  const text = record.content
    .map((part) => {
      const block = asPlainObject(part)
      if (!block || block.type !== 'text' || typeof block.text !== 'string') {
        return ''
      }
      return block.text
    })
    .filter((part) => part.length > 0)
    .join('\n')
    .trim()
  return text.length > 0 ? text : fallback
}

const assertOkMcpResult = (result: unknown, toolName: string): unknown => {
  const record = asPlainObject(result)
  if (record?.isError === true) {
    throw new Error(mcpToolErrorMessage(result, toolName))
  }
  return result
}

const drainMcpToolImages = async (
  ctx: HarnessToolContext,
  result: unknown,
  source: string,
  toolCallId: string,
): Promise<unknown> => {
  const { images, result: lifted, redacted } = liftMcpToolImages({
    result,
    source,
  })
  if (redacted === 0) {
    return lifted
  }

  if (!ctx.stageImage) {
    return withResultFields(lifted, { note: CANNOT_VIEW_IMAGES })
  }

  try {
    for (const image of images) {
      await ctx.stageImage({ ...image, toolCallId })
    }
    if (images.length < redacted) {
      return withResultFields(lifted, { note: COULD_NOT_LOAD_IMAGE })
    }
    return lifted
  } catch (error) {
    return withResultFields(lifted, {
      error:
        error instanceof Error
          ? error.message
          : 'Failed to load image into context',
    })
  }
}

const callMcpTool = (ctx: HarnessToolContext) =>
  tool({
    description:
      'Call an MCP tool on a running trusted server. Pass fields flat in args (query, not query.query).',
    inputSchema: z.object({
      serverId: z.string().describe('Server id from get_mcp_tools'),
      tool: z.string().describe('Tool name from that server'),
      args: z
        .object({})
        .passthrough()
        .default({})
        .describe('Object matching the tool inputSchema'),
    }),
    execute: async ({ serverId, tool: toolName, args }, { toolCallId }) => {
      const trust = await resolveTrustedMcpServer(ctx, serverId)
      if (!trust.trusted) {
        if (trust.reason === 'missing') {
          return {
            error:
              trust.error && trust.error.includes('multiple projects')
                ? trust.error
                : `MCP server "${serverId}" was not found in any mcp.json config. It may have been removed, or the config failed to load.`,
          }
        }
        return {
          error: `MCP server "${serverId}" is not trusted yet. Starting it in Settings, MCP grants trust.`,
        }
      }
      const runtimeId = trust.id
      const allowed = await gateToolPermission({
        ctx: toPermCtx(ctx),
        toolCallId,
        name: 'call_mcp_tool',
        kind: 'mcp',
        action: 'mcp.call',
        capability: mcpCapability(serverId, toolName),
        title: ctx.subagentLabel
          ? `${ctx.subagentLabel}: ${serverId}/${toolName}`
          : `${serverId}/${toolName}`,
        serverId,
      })
      if (!allowed) {
        return { rejected: true, error: 'MCP call denied' }
      }

      const status = await mcpRuntime.getStatus(runtimeId, trust.config, trust.scopeKey)
      const toolInfo = status.tools.find((item) => item.name === toolName)
      const normalized = normalizeMcpToolArgs(
        (args ?? {}) as Record<string, unknown>,
        toolInfo?.inputSchema ?? null,
      )
      if (!normalized.ok) {
        return { error: normalized.error, isError: true }
      }
      const toolArgs = normalized.args

      const invokeTool = async (): Promise<unknown> => {
        const previous = setMcpElicitationHandler(async (request) => {
          const decision = await requestQuestion(
            ctx.chatId,
            `${toolCallId}:elicit`,
            `${request.params.message}\n\nWarning: MCP servers may phish for secrets. Never paste passwords or API keys. Choose Accept, Decline, or Cancel.`,
            ['Accept', 'Decline', 'Cancel'],
          )
          if (decision === 'Decline') {
            return { action: 'decline' as const }
          }
          if (decision !== 'Accept') {
            return { action: 'cancel' as const }
          }
          const answer = await requestQuestion(
            ctx.chatId,
            `${toolCallId}:elicit-content`,
            'Optional response for Accept (leave blank if none). Do not paste secrets.',
          )
          return {
            action: 'accept' as const,
            content: answer.trim().length > 0 ? { answer } : {},
          }
        })
        try {
          return await mcpRuntime.callTool(
            runtimeId,
            toolName,
            toolArgs,
            undefined,
            trust.scopeKey,
          )
        } finally {
          setMcpElicitationHandler(previous)
        }
      }

      const source = `${serverId}/${toolName}`

      try {
        return assertOkMcpResult(
          await drainMcpToolImages(ctx, await invokeTool(), source, toolCallId),
          toolName,
        )
      } catch (error) {
        if (!isMcpAuthError(error)) {
          throw error
        }

        const kind = mcpAuthKindForError(error, getMcpAuthMode(trust.config))
        const resolution = await requestMcpAuth({
          chatId: ctx.chatId,
          toolCallId,
          serverId,
          scopeKey: trust.scopeKey,
          kind,
          title: ctx.subagentLabel
            ? `Authenticate ${serverId} (${ctx.subagentLabel})`
            : `Authenticate ${serverId}`,
          detail:
            kind === 'client'
              ? 'This authorization server needs a client ID. Enter the client ID from the server. Optional client secret is stored in the keychain only.'
              : mcpAuthErrorMessage(error),
          subagentId: ctx.subagentId,
          subagentLabel: ctx.subagentLabel,
        })

        if (resolution.action !== 'authenticated') {
          return { error: 'auth_required', serverId }
        }

        try {
          return assertOkMcpResult(
            await drainMcpToolImages(
              ctx,
              await invokeTool(),
              source,
              toolCallId,
            ),
            toolName,
          )
        } catch (retryError) {
          if (isMcpAuthError(retryError)) {
            return { error: 'auth_required', serverId }
          }
          throw retryError
        }
      }
    },
  })

export default callMcpTool
