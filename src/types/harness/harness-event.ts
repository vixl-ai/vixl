import type { ModelMessage } from 'ai'
import type { AgentStop } from '@/types/chat/agent-stop'
import type { ChatArtifact } from '@/types/chat/chat-artifact'
import type { ContextBucket } from '@/types/harness/context-bucket'
import type { FileDiff } from '@/types/harness/file-diff'
import type { ApprovalKind, PermissionScope } from '@/types/harness/permission'
import type { QuestionItem } from '@/types/harness/question-item'
import type { SideTaskKind } from '@/types/harness/side-task-kind'
import type { ToolRunImage } from '@/types/harness/tool-run-image'
import type { SubagentWorkspace } from '@/types/harness/subagent-record'
import type { ChatMeta } from '@/types/chat/chat-meta'
import type { BillableUsageRecord } from '@/types/billing/billable-usage-record'
import type { TurnUsageAggregate } from '@/types/billing/turn-usage-aggregate'

export type TodoItem = {
  id: string
  content: string
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled'
}

export type HarnessEvent =
  | { type: 'text-delta'; delta: string; messageId?: string; stepId?: string }
  | { type: 'reasoning-delta'; delta: string; messageId?: string; stepId?: string }
  | { type: 'reasoning-duration'; stepId: string; seconds: number }
  | { type: 'tool-input-start'; toolCallId: string; name: string }
  | { type: 'tool-input-delta'; toolCallId: string; name: string; args: unknown }
  | { type: 'tool-start'; toolCallId: string; name: string; args: unknown }
  | {
      type: 'tool-pending-approval'
      toolCallId: string
      name: string
      kind: ApprovalKind
      title: string
      detail?: string
      unsandboxed?: boolean
      needsNetwork?: boolean
      allowedScopes: PermissionScope[]
      diff: FileDiff[]
      subagentId?: string
      subagentLabel?: string
      runsAt?: string
    }
  | {
      type: 'tool-result'
      toolCallId: string
      result: unknown
      isError?: boolean
      artifact?: ChatArtifact
      diffs?: FileDiff[]
      images?: ToolRunImage[]
    }
  | { type: 'step-start'; stepId: string }
  | { type: 'step-finish'; stepId: string }
  | {
      type: 'step-content'
      stepId: string
      reasoning: string
      reasoningSeconds: number
      text: string
    }
  | { type: 'step-drop-unsealed'; stepIds: string[] }
  | { type: 'tool-rejected'; toolCallId: string; reason: string }
  | { type: 'todo-update'; todos: TodoItem[] }
  | { type: 'plan-write'; planPath: string }
  | {
      type: 'subagent-start'
      subagentId: string
      toolCallId: string
      name: string
      blocking: boolean
      prompt?: string
      model?: string
      capabilities?: 'read-only' | 'write'
      workspace?: SubagentWorkspace
    }
  | {
      type: 'subagent-event'
      subagentId: string
      parentToolCallId: string
      event: HarnessEvent
    }
  | {
      type: 'subagent-result'
      subagentId: string
      summary: string
      blocking: boolean
      outcome?: 'completed' | 'failed' | 'aborted'
      stop?: AgentStop
    }
  | {
      type: 'pending-subagent'
      toolCallId: string
      subagentId: string
      agentName: string
      prompt: string
    }
  | { type: 'side-task-start'; taskId: string; kind: SideTaskKind }
  | { type: 'side-task-complete'; taskId: string; kind: SideTaskKind; result: unknown }
  | { type: 'chat-meta-changed'; projectSlug: string; chatId: string; patch: Partial<ChatMeta> }
  | { type: 'context-budget'; modelId: string; used: number; promptUsed: number; limit: number; reservedOutput: number; safetyBuffer: number; free: number; buckets: ContextBucket[] }
  | {
      type: 'context-usage'
      modelId: string
      promptTokens: number
      inputTokens: number
      outputTokens: number
      cacheReadTokens: number
      cacheWriteTokens: number
    }
  | { type: 'billable-usage'; record: BillableUsageRecord }
  | { type: 'turn-usage'; aggregate: TurnUsageAggregate }
  | { type: 'terminal-output'; shellId: string; stream: 'stdout' | 'stderr'; data: string }
  | { type: 'shell-complete'; shellId: string; exitCode: number }
  | { type: 'chat-status-changed'; projectSlug: string; chatId: string; status: 'idle' | 'running' }
  | {
      type: 'turn-aborted'
      reason: 'user-stop' | 'error'
      partialSteps: number
      assistantId: string
    }
  | {
      type: 'turn-ended'
      turnId: string
      stop: AgentStop
    }
  | {
      type: 'question-request'
      toolCallId: string
      question: string
      options?: string[]
      questions?: QuestionItem[]
    }
  | {
      type: 'workspace-moved'
      fromProjectSlug: string
      chatId: string
      project: { id: string; name: string; slug: string; rootPath: string }
      projectSlug: string
      projectRoot: string
    }
  | { type: 'compaction-started' }
  | { type: 'compaction-ended' }
  | { type: 'compaction'; summary: string; focus: string | null }
  | { type: 'subagent-steer'; message: string }
  | { type: 'subagent-history'; messages: unknown[]; capturedAt?: string }
  | {
      type: 'subagent-resume'
      subagentId: string
      toolCallId: string
      agentName: string
      blocking: boolean
      prompt: string
      model: string
      capabilities: 'read-only' | 'write'
      workspace?: SubagentWorkspace
      messages: ModelMessage[]
    }
