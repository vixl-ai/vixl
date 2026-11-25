import { computed, effectScope, ref, shallowRef } from 'vue'
import type { ChatStatus } from 'ai'
import type { AgentHarnessOptions } from '@/types/harness/agent-harness-options'
import type { SubagentEntry } from '@/types/harness/subagent-entry'
import type { ToolRun } from '@/types/harness/tool-run'
import type { BillableUsageRecord } from '@/types/billing/billable-usage-record'
import type { TurnUsageAggregate } from '@/types/billing/turn-usage-aggregate'
import type { PermissionLevel } from '@/types/harness/permission'
import type { PendingApprovalView } from '@/services/harness/permission/gate'
import type { PendingMcpAuthView } from '@/types/chat/pending-mcp-auth'
import useChatStore from '@/composables/use-chat-store'
import useContextUsage from '@/composables/use-context-usage'
import useChatContextBudgetSync from '@/composables/use-chat-context-budget-sync'
import useVixlConfig from '@/composables/use-vixl-config'
import useFleetRegistry from '@/composables/use-fleet-registry'
import useFleetSidebar from '@/composables/use-fleet-sidebar'
import useWorkbenchStore from '@/composables/use-workbench-store'
import useMcpServers from '@/composables/use-mcp-servers'
import useMessageQueue from '@/composables/use-message-queue'
import aggregatesBySubagentId from '@/services/billing/aggregates-by-subagent-id'
import createApprovals from './approvals'
import createEvents from './events'
import createHelpers from './helpers'
import {
  dropAgentHarness,
  getCachedAgentHarness,
  rekeyAgentHarness,
  resetAgentHarnessCacheForTests,
  setCachedAgentHarness,
} from './cache'
import createLifecycle from './lifecycle'
import createPersistence from './persistence'
import createRestoreUsage from './restore-usage'
import createSessionOps from './session-ops'
import createSteer from './steer'
import createTurnLoop from './turn-loop'
import type { AgentHarnessState, LastRunConfig } from './types'

type AgentHarness = ReturnType<typeof createAgentHarness>

export {
  dropAgentHarness,
  getCachedAgentHarness,
  rekeyAgentHarness,
  resetAgentHarnessCacheForTests,
}

const createAgentHarness = (options: AgentHarnessOptions) => {
  const chatStore = useChatStore()
  const session = chatStore.forChat(options.projectSlug, options.chatId)
  const config = useVixlConfig()
  const contextUsage = useContextUsage()
  const contextBudgetSync = useChatContextBudgetSync()
  const fleet = useFleetRegistry()
  const fleetSidebar = useFleetSidebar()
  const workbench = useWorkbenchStore()
  const mcpServers = useMcpServers()
  const messageQueue = useMessageQueue()

  const state: AgentHarnessState = {
    options,
    session,
    config,
    contextUsage,
    contextBudgetSync,
    fleet,
    fleetSidebar,
    workbench,
    mcpServers,
    messageQueue,
    chatStore,
    status: ref<ChatStatus>('ready'),
    error: ref<string | null>(null),
    pendingApprovals: shallowRef<PendingApprovalView[]>([]),
    pendingMcpAuth: shallowRef<PendingMcpAuthView[]>([]),
    toolRuns: shallowRef<ToolRun[]>([]),
    subagents: shallowRef<SubagentEntry[]>([]),
    abortController: ref<AbortController | null>(null),
    sessionPermissionLevel: ref<PermissionLevel | null>(null),
    permissionLevelFromSettings: ref(false),
    lastRunConfig: ref<LastRunConfig | null>(null),
    resumingBackgroundBatch: ref(false),
    compacting: ref(false),
    billableUsageRecords: shallowRef<BillableUsageRecord[]>([]),
    turnUsageByTurnId: shallowRef<Record<string, TurnUsageAggregate>>({}),
    mcpAuthPollTimer: { current: null },
    sessionAllows: new Set<string>(),
    sessionDenies: new Set<string>(),
    disposed: ref(false),
    suppressQueueDrainAfterStop: ref(false),
    holdBackgroundResume: ref(false),
    parentSendInFlight: { current: null },
  }

  const attention = createHelpers(state)
  const approvals = createApprovals(state, attention)

  const flushRef: { current: (() => void) | null } = { current: null }

  const events = createEvents(state, attention, {
    startMcpAuthPolling: approvals.startMcpAuthPolling,
    syncPendingMcpAuth: approvals.syncPendingMcpAuth,
    maybeFlushBackgroundSubagentResume: () => {
      flushRef.current?.()
    },
  })

  const turnLoop = createTurnLoop(state, attention, {
    handleEvent: events.handleEvent,
    persistPermission: approvals.persistPermission,
  })
  flushRef.current = turnLoop.maybeFlushBackgroundSubagentResume

  const persistence = createPersistence(state, {
    send: turnLoop.send,
  })
  const lifecycle = createLifecycle(state, attention, {
    send: turnLoop.send,
    stopMcpAuthPolling: approvals.stopMcpAuthPolling,
    syncPendingMcpAuth: approvals.syncPendingMcpAuth,
    maybeFlushBackgroundSubagentResume: turnLoop.maybeFlushBackgroundSubagentResume,
  })
  const sessionOps = createSessionOps(state, {
    handleEvent: events.handleEvent,
    maybeDrainQueue: turnLoop.maybeDrainQueue,
  })
  const restoreUsage = createRestoreUsage(state)
  const steer = createSteer(state, {
    handleEvent: events.handleEvent,
    persistPermission: approvals.persistPermission,
  })
  const usageBySubagentId = computed(() =>
    aggregatesBySubagentId(state.billableUsageRecords.value),
  )

  return {
    status: state.status,
    error: state.error,
    pendingApprovals: state.pendingApprovals,
    pendingMcpAuth: state.pendingMcpAuth,
    sessionPermissionLevel: state.sessionPermissionLevel,
    permissionLevelFromSettings: state.permissionLevelFromSettings,
    lastRunConfig: state.lastRunConfig,
    toolRuns: state.toolRuns,
    subagents: state.subagents,
    billableUsageRecords: state.billableUsageRecords,
    turnUsageByTurnId: state.turnUsageByTurnId,
    usageBySubagentId,
    queuedMessages: messageQueue.items,
    compacting: state.compacting,
    isWaitingOnBackground: attention.isWaitingOnBackground,
    send: turnLoop.send,
    steerSubagent: steer.steerSubagent,
    submitEditMessage: persistence.submitEditMessage,
    retryLastTurn: persistence.retryLastTurn,
    continueLastTurn: persistence.continueLastTurn,
    restoreAgentTurnFiles: persistence.restoreAgentTurnFiles,
    getFileMutationsAfterMessage: persistence.getFileMutationsAfterMessage,
    getLastTurnFileMutations: persistence.getLastTurnFileMutations,
    stop: lifecycle.stop,
    stopSubagent: lifecycle.stopSubagent,
    approve: approvals.approve,
    reject: approvals.reject,
    resolveApprovalDecision: approvals.resolveApprovalDecision,
    resolveMcpAuthDecision: approvals.resolveMcpAuthDecision,
    authenticatePendingMcpAuth: approvals.authenticatePendingMcpAuth,
    setPermissionLevel: approvals.setPermissionLevel,
    submitAnswer: approvals.submitAnswer,
    compactChat: sessionOps.compactChat,
    createHandoff: sessionOps.createHandoff,
    restorePendingApprovals: approvals.restorePendingApprovals,
    restoreUsageLedger: restoreUsage.restoreUsageLedger,
    forceSendQueued: lifecycle.forceSendQueued,
    cancelQueued: lifecycle.cancelQueued,
    editQueued: lifecycle.editQueued,
    dispose: lifecycle.dispose,
    markDisposed: lifecycle.markDisposed,
  }
}

export default (options: AgentHarnessOptions): AgentHarness => {
  const existing = getCachedAgentHarness<AgentHarness>(
    options.projectSlug,
    options.chatId,
  )
  if (existing) {
    return existing
  }
  const scope = effectScope(true)
  const created = scope.run(() => createAgentHarness(options))
  if (!created) {
    throw new Error('Failed to create agent harness')
  }

  const harness: AgentHarness = {
    ...created,
    markDisposed: () => {
      scope.stop()
      created.markDisposed()
    },
    dispose: async () => {
      scope.stop()
      await created.dispose()
    },
  }
  setCachedAgentHarness(options.projectSlug, options.chatId, harness)
  return harness
}

export type { AgentHarnessOptions } from '@/types/harness/agent-harness-options'
export type { ToolRun } from '@/types/harness/tool-run'
export type { ToolRunImage } from '@/types/harness/tool-run-image'
export type { SubagentEntry } from '@/types/harness/subagent-entry'
export type { ApprovalResolution } from '@/services/harness/permission/approval-gate'
export type { PendingApprovalView } from '@/services/harness/permission/gate'
export type { McpAuthResolution } from '@/services/mcp/mcp-auth-gate'
export type { PendingMcpAuthView } from '@/types/chat/pending-mcp-auth'
