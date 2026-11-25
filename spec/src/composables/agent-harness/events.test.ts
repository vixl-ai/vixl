import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref, shallowRef } from 'vue'
import type { AgentHarnessState, AttentionHelpers } from '@/composables/agent-harness/types'
import type { BillableUsageRecord } from '@/types/billing/billable-usage-record'

vi.mock('vue-sonner', () => ({
  toast: { error: vi.fn<(...args: unknown[]) => void>(), success: vi.fn<(...args: unknown[]) => void>() },
}))

vi.mock('@/services/harness/orchestrator', () => ({
  mapMetaStatusToChatStatus: (status: string) => status,
}))

const routerReplace = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<void>>().mockResolvedValue(undefined),
)

vi.mock('@/router', () => ({
  default: {
    replace: (...args: unknown[]) => routerReplace(...args),
  },
}))

const rekeyAgentHarness = vi.hoisted(() => vi.fn<(...args: unknown[]) => void>())

vi.mock('@/composables/agent-harness/cache', () => ({
  rekeyAgentHarness: (...args: unknown[]) => rekeyAgentHarness(...args),
}))

vi.mock('@/services/harness/plan-execution-session', () => ({
  rekeyPlanExecutionSession: vi.fn<(...args: unknown[]) => void>(),
  getPlanExecutionSession: vi
    .fn<(...args: unknown[]) => { activePlanPath: string | null }>()
    .mockReturnValue({ activePlanPath: null }),
}))

import { toast } from 'vue-sonner'
import createEvents from '@/composables/agent-harness/events'
import { revealedProjectSlug } from '@/composables/fleet-project-reveal'
import { closeRunningTools, createStep } from '@/composables/chat-store/message-parsing'

const buildState = (): AgentHarnessState =>
  ({
    options: { projectSlug: 'proj', chatId: 'chat-1' },
    session: {
      upsertLocalToolRun: vi.fn<(...args: unknown[]) => void>(),
      appendLocalTextDelta: vi.fn<(...args: unknown[]) => void>(),
      appendLocalReasoningDelta: vi.fn<(...args: unknown[]) => void>(),
      setLocalReasoningSeconds: vi.fn<(...args: unknown[]) => void>(),
      appendLocalTodoUpdate: vi.fn<(...args: unknown[]) => void>(),
      upsertLocalSubagentStart: vi.fn<(...args: unknown[]) => void>(),
      appendLocalSubagentToolEvent: vi.fn<(...args: unknown[]) => void>(),
      setLocalSubagentPrompt: vi.fn<(...args: unknown[]) => void>(),
      completeLocalSubagent: vi.fn<(...args: unknown[]) => void>(),
      setAgentTurnStop: vi.fn<(...args: unknown[]) => void>(),
      setPendingQuestion: vi.fn<(...args: unknown[]) => void>(),
      startAgentStep: vi.fn<(...args: unknown[]) => void>(),
      finishAgentStep: vi.fn<(...args: unknown[]) => void>(),
      patchMeta: vi.fn<(...args: unknown[]) => void>(),
      appendLocalCompaction: vi.fn<(...args: unknown[]) => void>(),
      clearPendingQuestion: vi.fn<(...args: unknown[]) => void>(),
      finishAgentTurn: vi.fn<(...args: unknown[]) => void>(),
      closeRunningToolsOnTurn: vi.fn<(...args: unknown[]) => void>(),
      activeTurnId: ref<string | null>(null),
      turnIdRemap: new Map<string, string>(),
    },
    status: ref('ready'),
    toolRuns: shallowRef([]),
    subagents: shallowRef([]),
    pendingApprovals: shallowRef([]),
    billableUsageRecords: shallowRef([]),
    turnUsageByTurnId: shallowRef({}),
    contextUsage: {
      setBudget: vi.fn<(...args: unknown[]) => void>(),
      setLastStepUsage: vi.fn<(...args: unknown[]) => void>(),
      clearLastStepUsage: vi.fn<(...args: unknown[]) => void>(),
    },
    contextBudgetSync: {
      refreshContextBudget: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    },
    compacting: ref(false),
    disposed: ref(false),
    suppressQueueDrainAfterStop: ref(false),
    holdBackgroundResume: ref(false),
    chatStore: {
      isSessionActive: vi.fn<() => boolean>().mockReturnValue(true),
    },
  }) as unknown as AgentHarnessState

const buildAttention = (): AttentionHelpers =>
  ({
    refreshSidebar: vi.fn<(...args: unknown[]) => void>(),
    setChatAttention: vi.fn<(...args: unknown[]) => void>(),
    maybeClearAttentionWhenGatesEmpty: vi.fn<(...args: unknown[]) => void>(),
    applyTurnEndAttention: vi.fn<(...args: unknown[]) => void>(),
    isParentBusy: () => false,
    isWaitingOnBackground: () => false,
    isFullyIdle: () => true,
  }) as unknown as AttentionHelpers

const deps = {
  startMcpAuthPolling: vi.fn<() => void>(),
  syncPendingMcpAuth: vi.fn<() => void>(),
  maybeFlushBackgroundSubagentResume: vi.fn<() => void>(),
}

describe('agent-harness events partial tool path', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('holds write_file until a path is known', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'tool-input-start',
      toolCallId: 'call-1',
      name: 'write_file',
    })

    expect(state.toolRuns.value).toEqual([])
    expect(state.session.upsertLocalToolRun).not.toHaveBeenCalled()
    expect(state.status.value).toBe('streaming')
  })

  it('upserts write_file once a path arrives and keeps that path', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'tool-input-start',
      toolCallId: 'call-1',
      name: 'edit_file',
    })
    handleEvent({
      type: 'tool-input-delta',
      toolCallId: 'call-1',
      name: 'edit_file',
      args: { path: 'src/a.ts' },
    })
    handleEvent({
      type: 'tool-start',
      toolCallId: 'call-1',
      name: 'edit_file',
      args: { content: 'hello' },
    })

    expect(state.toolRuns.value).toEqual([
      {
        toolCallId: 'call-1',
        name: 'edit_file',
        status: 'running',
        args: { path: 'src/a.ts', content: 'hello' },
        started: true,
      },
    ])
    expect(state.session.upsertLocalToolRun).toHaveBeenCalledTimes(2)
  })

  it('still shows other tools on tool-input-start', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'tool-input-start',
      toolCallId: 'call-2',
      name: 'read_file',
    })

    expect(state.toolRuns.value).toEqual([
      {
        toolCallId: 'call-2',
        name: 'read_file',
        status: 'running',
        args: undefined,
      },
    ])
    expect(state.session.upsertLocalToolRun).toHaveBeenCalledTimes(1)
    expect(state.toolRuns.value[0]?.started).toBeUndefined()
  })

  it('marks a tool-input-start that never started as cut off when the step closes', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'tool-input-start',
      toolCallId: 'call-plan',
      name: 'create_plan',
    })

    const closed = closeRunningTools({
      ...createStep('step-1'),
      tools: [...state.toolRuns.value],
    })
    expect(closed.tools[0]).toMatchObject({
      toolCallId: 'call-plan',
      name: 'create_plan',
      status: 'error',
      result: { error: 'Tool call was cut off before it finished' },
    })
    expect(closed.tools[0]?.status).not.toBe('done')
  })

  it('keeps a started tool as done with stopped when the step closes', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'tool-input-start',
      toolCallId: 'call-3',
      name: 'read_file',
    })
    handleEvent({
      type: 'tool-start',
      toolCallId: 'call-3',
      name: 'read_file',
      args: { path: 'a.ts' },
    })

    expect(state.toolRuns.value[0]?.started).toBe(true)
    const closed = closeRunningTools({
      ...createStep('step-1'),
      tools: [...state.toolRuns.value],
    })
    expect(closed.tools[0]).toMatchObject({
      toolCallId: 'call-3',
      name: 'read_file',
      status: 'done',
      result: { stopped: true },
      started: true,
    })
  })

  it('treats a tool-result as started', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'tool-input-start',
      toolCallId: 'call-4',
      name: 'read_file',
    })
    handleEvent({
      type: 'tool-result',
      toolCallId: 'call-4',
      result: { content: 'ok' },
    })

    expect(state.toolRuns.value[0]).toMatchObject({
      toolCallId: 'call-4',
      status: 'done',
      started: true,
      result: { content: 'ok' },
    })
  })
})

describe('agent-harness events tool-result images', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('copies image refs onto the live run', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'tool-input-start',
      toolCallId: 'call-img',
      name: 'read_file',
    })
    handleEvent({
      type: 'tool-result',
      toolCallId: 'call-img',
      result: { path: 'shot.png', loadedIntoContext: true },
      images: [{ id: 'abc123.png', mediaType: 'image/png', source: 'shot.png' }],
    })

    expect(state.toolRuns.value[0]?.images).toEqual([
      { id: 'abc123.png', mediaType: 'image/png', source: 'shot.png' },
    ])
    expect(state.session.upsertLocalToolRun).toHaveBeenLastCalledWith(
      expect.objectContaining({
        toolCallId: 'call-img',
        images: [{ id: 'abc123.png', mediaType: 'image/png', source: 'shot.png' }],
      }),
    )
  })

  it('leaves images off the run when the tool staged none', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'tool-input-start',
      toolCallId: 'call-text',
      name: 'grep',
    })
    handleEvent({
      type: 'tool-result',
      toolCallId: 'call-text',
      result: { matches: 1 },
    })

    expect(state.toolRuns.value[0]?.images).toBeUndefined()
    expect(state.toolRuns.value[0]).not.toHaveProperty('images')
  })
})

const billableRecord = (
  patch: Partial<BillableUsageRecord> & Pick<BillableUsageRecord, 'id' | 'source'>,
): BillableUsageRecord => ({
  chatId: 'chat-1',
  turnId: 'turn-a',
  at: '2026-01-01T00:00:00.000Z',
  providerId: 'openai',
  modelId: 'gpt-4o',
  costUSD: 0.01,
  pricingSource: 'user_configured',
  usage: {
    inputTokens: 40,
    outputTokens: 8,
    cacheReadTokens: 3,
    cacheWriteTokens: 1,
  },
  ...patch,
})

describe('agent-harness events billable-usage last-step', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('sets last-step from a main billable-usage row', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'billable-usage',
      record: billableRecord({ id: 'row-1', source: 'main' }),
    })

    expect(state.contextUsage.setLastStepUsage).toHaveBeenCalledTimes(1)
    expect(state.contextUsage.setLastStepUsage).toHaveBeenCalledWith({
      promptTokens: 40,
      inputTokens: 40,
      outputTokens: 8,
      cacheReadTokens: 3,
      cacheWriteTokens: 1,
    })
  })

  it('does not set last-step from a subagent billable-usage row', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'billable-usage',
      record: billableRecord({
        id: 'row-sub',
        source: 'subagent',
        subagentId: 'sub-1',
      }),
    })

    expect(state.billableUsageRecords.value).toHaveLength(1)
    expect(state.contextUsage.setLastStepUsage).not.toHaveBeenCalled()
  })

  it('applies last-step again when the same main row is re-emitted', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)
    const first = billableRecord({ id: 'row-1', source: 'main' })
    const enriched = billableRecord({
      id: 'row-1',
      source: 'main',
      costUSD: 0.02,
      usage: {
        inputTokens: 41,
        outputTokens: 8,
        cacheReadTokens: 3,
        cacheWriteTokens: 1,
      },
    })

    handleEvent({ type: 'billable-usage', record: first })
    handleEvent({ type: 'billable-usage', record: enriched })

    expect(state.billableUsageRecords.value).toHaveLength(1)
    expect(state.contextUsage.setLastStepUsage).toHaveBeenCalledTimes(2)
    expect(state.contextUsage.setLastStepUsage).toHaveBeenLastCalledWith({
      promptTokens: 41,
      inputTokens: 41,
      outputTokens: 8,
      cacheReadTokens: 3,
      cacheWriteTokens: 1,
    })
  })

  it('does not clear last-step when applying a context-budget event', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'context-budget',
      modelId: 'gpt-4o',
      used: 100,
      promptUsed: 100,
      limit: 128_000,
      reservedOutput: 8_192,
      safetyBuffer: 2_000,
      free: 117_708,
      buckets: [],
    })

    expect(state.contextUsage.setBudget).toHaveBeenCalledTimes(1)
    expect(state.contextUsage.setBudget).toHaveBeenCalledWith({
      modelId: 'gpt-4o',
      used: 100,
      promptUsed: 100,
      limit: 128_000,
      reservedOutput: 8_192,
      safetyBuffer: 2_000,
      free: 117_708,
      buckets: [],
    })
    expect(state.contextUsage.clearLastStepUsage).not.toHaveBeenCalled()
  })
})

describe('agent-harness events workspace-moved', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    revealedProjectSlug.value = null
  })

  it('sets standalone false and activates the destination project', async () => {
    const refresh = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    const setActiveProject = vi
      .fn<(id: string) => Promise<void>>()
      .mockResolvedValue(undefined)
    const refreshAll = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    const rekeySession = vi.fn<(...args: unknown[]) => void>()
    const loadedThreadKey = ref<string | null>('_home_:chat-1')

    const state = {
      ...buildState(),
      options: {
        projectSlug: '_home_',
        chatId: 'chat-1',
        projectRoot: '/home',
        projectName: 'Home',
        standalone: true,
        loadedThreadKey,
      },
      fleet: {
        refresh,
        setActiveProject,
      },
      fleetSidebar: {
        refreshAll,
      },
      chatStore: {
        rekeySession,
      },
    } as unknown as AgentHarnessState

    const { handleEvent } = createEvents(state, buildAttention(), deps)

    await handleEvent({
      type: 'workspace-moved',
      fromProjectSlug: '_home_',
      chatId: 'chat-1',
      project: {
        id: 'proj-1',
        name: 'Dest',
        slug: 'dest',
        rootPath: '/tmp/dest',
      },
      projectSlug: 'dest',
      projectRoot: '/tmp/dest',
    })

    expect(state.options.standalone).toBe(false)
    expect(state.options.projectSlug).toBe('dest')
    expect(state.options.projectRoot).toBe('/tmp/dest')
    expect(state.options.projectName).toBe('Dest')
    expect(loadedThreadKey.value).toBe('dest:chat-1')
    expect(rekeySession).toHaveBeenCalledWith('_home_', 'chat-1', {
      projectSlug: 'dest',
      projectRoot: '/tmp/dest',
    })
    expect(rekeyAgentHarness).toHaveBeenCalledWith('_home_', 'chat-1', 'dest')
    expect(setActiveProject).toHaveBeenCalledWith('proj-1')
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(routerReplace).toHaveBeenCalledWith('/project/dest/chat/chat-1')
    expect(refreshAll).toHaveBeenCalledTimes(1)
    expect(revealedProjectSlug.value).toBe('dest')
  })

  it('rekeys sync, toasts, and still opens the sidebar when activation fails', async () => {
    const refresh = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    const setActiveProject = vi
      .fn<(id: string) => Promise<void>>()
      .mockRejectedValue(new Error('no graph'))
    const refreshAll = vi.fn<() => Promise<void>>().mockResolvedValue(undefined)
    const rekeySession = vi.fn<(...args: unknown[]) => void>()

    const state = {
      ...buildState(),
      options: {
        projectSlug: '_home_',
        chatId: 'chat-1',
        projectRoot: '/home',
        projectName: 'Home',
        standalone: true,
      },
      fleet: {
        refresh,
        setActiveProject,
      },
      fleetSidebar: {
        refreshAll,
      },
      chatStore: {
        rekeySession,
      },
    } as unknown as AgentHarnessState

    const { handleEvent } = createEvents(state, buildAttention(), deps)

    await handleEvent({
      type: 'workspace-moved',
      fromProjectSlug: '_home_',
      chatId: 'chat-1',
      project: {
        id: 'proj-1',
        name: 'Dest',
        slug: 'dest',
        rootPath: '/tmp/dest',
      },
      projectSlug: 'dest',
      projectRoot: '/tmp/dest',
    })

    expect(state.options.projectSlug).toBe('dest')
    expect(rekeySession).toHaveBeenCalled()
    expect(rekeyAgentHarness).toHaveBeenCalledWith('_home_', 'chat-1', 'dest')
    expect(toast.error).toHaveBeenCalledWith('Failed to rebind workspace', {
      description: 'no graph',
    })
    expect(refreshAll).toHaveBeenCalledTimes(1)
    expect(revealedProjectSlug.value).toBe('dest')
    expect(routerReplace).toHaveBeenCalledWith('/project/dest/chat/chat-1')
  })
})

describe('agent-harness events visible context gating', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const fireVisibleContextEvents = (state: AgentHarnessState): void => {
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'context-budget',
      modelId: 'gpt-4o',
      used: 999,
      promptUsed: 999,
      limit: 128_000,
      reservedOutput: 8_192,
      safetyBuffer: 2_000,
      free: 0,
      buckets: [],
    })
    handleEvent({
      type: 'context-usage',
      modelId: 'gpt-4o',
      promptTokens: 50,
      inputTokens: 50,
      outputTokens: 5,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    })
    handleEvent({
      type: 'billable-usage',
      record: billableRecord({ id: 'row-bg', source: 'main' }),
    })
    handleEvent({
      type: 'compaction',
      summary: 'recap',
      focus: null,
    })
  }

  it('does not let an inactive harness overwrite visible context', () => {
    const state = buildState()
    vi.mocked(state.chatStore.isSessionActive).mockReturnValue(false)

    fireVisibleContextEvents(state)

    expect(state.billableUsageRecords.value).toHaveLength(1)
    expect(state.session.appendLocalCompaction).toHaveBeenCalledWith('recap', null)
    expect(state.compacting.value).toBe(false)
    expect(state.contextUsage.setBudget).not.toHaveBeenCalled()
    expect(state.contextUsage.setLastStepUsage).not.toHaveBeenCalled()
    expect(state.contextUsage.clearLastStepUsage).not.toHaveBeenCalled()
    expect(state.contextBudgetSync.refreshContextBudget).not.toHaveBeenCalled()
  })

  it('does not let a disposed harness write visible context', () => {
    const state = buildState()
    state.disposed.value = true

    fireVisibleContextEvents(state)

    expect(state.billableUsageRecords.value).toHaveLength(1)
    expect(state.session.appendLocalCompaction).toHaveBeenCalledWith('recap', null)
    expect(state.contextUsage.setBudget).not.toHaveBeenCalled()
    expect(state.contextUsage.setLastStepUsage).not.toHaveBeenCalled()
    expect(state.contextUsage.clearLastStepUsage).not.toHaveBeenCalled()
    expect(state.contextBudgetSync.refreshContextBudget).not.toHaveBeenCalled()
  })
})

describe('agent-harness events reasoning-duration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('applies sealed seconds onto the step', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'reasoning-duration',
      stepId: 'step-1',
      seconds: 4,
    })

    expect(state.session.setLocalReasoningSeconds).toHaveBeenCalledWith('step-1', 4)
  })
})

describe('agent-harness events subagent nested deltas', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('forwards reasoning-delta without replacing the subagents array', () => {
    const state = buildState()
    const events: AgentHarnessState['subagents']['value'][number]['events'] = []
    state.subagents.value = [
      {
        subagentId: 'sub-1',
        name: 'explorer',
        blocking: false,
        status: 'running',
        events,
      },
    ]
    const subagentsRef = state.subagents.value
    const { handleEvent } = createEvents(state, buildAttention(), deps)
    const nested = { type: 'reasoning-delta' as const, delta: 'think', stepId: 's1' }

    handleEvent({
      type: 'subagent-event',
      subagentId: 'sub-1',
      parentToolCallId: 'call-1',
      event: nested,
    })

    expect(state.subagents.value).toBe(subagentsRef)
    expect(state.subagents.value[0]?.events).toBe(events)
    expect(state.subagents.value[0]?.events).toEqual([])
    expect(state.session.appendLocalSubagentToolEvent).toHaveBeenCalledTimes(1)
    expect(state.session.appendLocalSubagentToolEvent).toHaveBeenCalledWith(
      'sub-1',
      nested,
    )
  })

  it('still appends non-delta nested events onto the subagents log', () => {
    const state = buildState()
    state.subagents.value = [
      {
        subagentId: 'sub-1',
        name: 'explorer',
        blocking: false,
        status: 'running',
        events: [],
      },
    ]
    const subagentsRef = state.subagents.value
    const { handleEvent } = createEvents(state, buildAttention(), deps)
    const nested = {
      type: 'tool-start' as const,
      toolCallId: 'tc-1',
      name: 'read_file',
      args: { path: 'a.ts' },
    }

    handleEvent({
      type: 'subagent-event',
      subagentId: 'sub-1',
      parentToolCallId: 'call-1',
      event: nested,
    })

    expect(state.subagents.value).not.toBe(subagentsRef)
    expect(state.subagents.value[0]?.events).toEqual([nested])
    expect(state.session.appendLocalSubagentToolEvent).toHaveBeenCalledWith(
      'sub-1',
      nested,
    )
  })
})

describe('agent-harness events subagent start', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('re-adds a done subagent as running so the pill count picks it up', () => {
    const state = buildState()
    state.subagents.value = [
      {
        subagentId: 'sub-1',
        name: 'explorer',
        blocking: false,
        status: 'done',
        events: [{ type: 'text-delta', delta: 'old' }],
      },
    ]
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'subagent-start',
      subagentId: 'sub-1',
      toolCallId: 'tc-1',
      name: 'explorer',
      blocking: false,
      prompt: 'first task',
      model: 'local::qwen',
      capabilities: 'read-only',
    })

    expect(state.subagents.value).toEqual([
      {
        subagentId: 'sub-1',
        name: 'explorer',
        blocking: false,
        status: 'running',
        events: [],
      },
    ])
    expect(state.session.upsertLocalSubagentStart).toHaveBeenCalledWith({
      subagentId: 'sub-1',
      toolCallId: 'tc-1',
      name: 'explorer',
      blocking: false,
      prompt: 'first task',
      model: 'local::qwen',
    })
  })

  it('adds a missing subagent as running so the pill count picks it up', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'subagent-start',
      subagentId: 'sub-2',
      toolCallId: 'tc-2',
      name: 'reviewer',
      blocking: false,
    })

    expect(state.subagents.value).toEqual([
      {
        subagentId: 'sub-2',
        name: 'reviewer',
        blocking: false,
        status: 'running',
        events: [],
      },
    ])
  })
})

describe('agent-harness events subagent result flush', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('asks to flush background resume on each completed subagent', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'subagent-result',
      subagentId: 'sub-1',
      summary: 'first',
      blocking: false,
      outcome: 'completed',
    })
    handleEvent({
      type: 'subagent-result',
      subagentId: 'sub-2',
      summary: 'second',
      blocking: false,
      outcome: 'completed',
    })

    expect(deps.maybeFlushBackgroundSubagentResume).toHaveBeenCalledTimes(2)
  })

  it('still asks to flush on subagent completion while compacting', () => {
    const state = buildState()
    state.compacting.value = true
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'subagent-result',
      subagentId: 'sub-1',
      summary: 'first',
      blocking: false,
      outcome: 'completed',
    })

    expect(deps.maybeFlushBackgroundSubagentResume).toHaveBeenCalledTimes(1)
  })

  it('passes stop into completeLocalSubagent', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'subagent-result',
      subagentId: 'sub-1',
      summary: 'found it',
      blocking: true,
      outcome: 'completed',
      stop: { reason: 'completed', finish: 'stop' },
    })

    expect(state.session.completeLocalSubagent).toHaveBeenCalledWith(
      'sub-1',
      'found it',
      'done',
      { reason: 'completed', finish: 'stop' },
    )
  })
})

describe('agent-harness events idle resume flush', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('asks to flush background resume when chat becomes idle', () => {
    const state = buildState()
    const attention = buildAttention()
    const { handleEvent } = createEvents(state, attention, deps)

    handleEvent({
      type: 'chat-status-changed',
      projectSlug: 'proj',
      chatId: 'chat-1',
      status: 'idle',
    })

    expect(deps.maybeFlushBackgroundSubagentResume).toHaveBeenCalledTimes(1)
    expect(state.status.value).toBe('idle')
    expect(state.session.patchMeta).toHaveBeenCalledWith({ status: 'idle' })
    expect(attention.refreshSidebar).toHaveBeenCalled()
  })

  it('keeps a busy handoff status when a late idle event arrives', () => {
    const state = buildState()
    state.status.value = 'submitted'
    state.holdBackgroundResume.value = true
    const attention = buildAttention()
    const { handleEvent } = createEvents(state, attention, deps)

    handleEvent({
      type: 'chat-status-changed',
      projectSlug: 'proj',
      chatId: 'chat-1',
      status: 'idle',
    })

    // A force-send handoff owns the busy status; the stale idle write must
    // not demote it or flash the sidebar back to an idle row.
    expect(state.status.value).toBe('submitted')
    expect(state.session.patchMeta).toHaveBeenCalledWith({ status: 'idle' })
    expect(attention.refreshSidebar).toHaveBeenCalled()
  })

  it('does not flush background resume on idle while the force-send hold is set', () => {
    const state = buildState()
    state.holdBackgroundResume.value = true
    const attention = buildAttention()
    const { handleEvent } = createEvents(state, attention, deps)

    handleEvent({
      type: 'chat-status-changed',
      projectSlug: 'proj',
      chatId: 'chat-1',
      status: 'idle',
    })

    expect(deps.maybeFlushBackgroundSubagentResume).not.toHaveBeenCalled()
    expect(state.status.value).toBe('idle')
    expect(state.session.patchMeta).toHaveBeenCalledWith({ status: 'idle' })
    expect(attention.refreshSidebar).toHaveBeenCalled()
  })

  it('flushes on idle when the hold is clear even if queue drain is suppressed', () => {
    const state = buildState()
    state.suppressQueueDrainAfterStop.value = true
    const attention = buildAttention()
    const { handleEvent } = createEvents(state, attention, deps)

    handleEvent({
      type: 'chat-status-changed',
      projectSlug: 'proj',
      chatId: 'chat-1',
      status: 'idle',
    })

    expect(deps.maybeFlushBackgroundSubagentResume).toHaveBeenCalledTimes(1)
    expect(state.status.value).toBe('idle')
    expect(state.session.patchMeta).toHaveBeenCalledWith({ status: 'idle' })
    expect(attention.refreshSidebar).toHaveBeenCalled()
  })

  it('does not flush background resume on a non-idle chat status', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'chat-status-changed',
      projectSlug: 'proj',
      chatId: 'chat-1',
      status: 'running',
    })

    expect(deps.maybeFlushBackgroundSubagentResume).not.toHaveBeenCalled()
  })
})

describe('agent-harness events turn-aborted', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('does not finish a newer turn when a late abort arrives for the old id', () => {
    const state = buildState()
    state.session.activeTurnId.value = 'turn-new'
    state.status.value = 'streaming'
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'turn-aborted',
      reason: 'user-stop',
      partialSteps: 1,
      assistantId: 'turn-old',
    })

    expect(state.session.finishAgentTurn).not.toHaveBeenCalled()
    expect(state.session.activeTurnId.value).toBe('turn-new')
    expect(state.status.value).toBe('streaming')
    expect(state.session.clearPendingQuestion).not.toHaveBeenCalled()
    expect(state.session.closeRunningToolsOnTurn).toHaveBeenCalledWith('turn-old')
  })

  it('sets ready when a late abort arrives and no turn is active', () => {
    const state = buildState()
    state.status.value = 'streaming'
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'turn-aborted',
      reason: 'user-stop',
      partialSteps: 1,
      assistantId: 'turn-old',
    })

    expect(state.session.finishAgentTurn).not.toHaveBeenCalled()
    expect(state.session.activeTurnId.value).toBeNull()
    expect(state.status.value).toBe('ready')
    expect(state.session.clearPendingQuestion).toHaveBeenCalledTimes(1)
    expect(state.session.closeRunningToolsOnTurn).toHaveBeenCalledWith('turn-old')
  })

  it('does not clobber submitted status when a late abort arrives with no active turn', () => {
    const state = buildState()
    state.status.value = 'submitted'
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'turn-aborted',
      reason: 'user-stop',
      partialSteps: 1,
      assistantId: 'turn-old',
    })

    expect(state.status.value).toBe('submitted')
    expect(state.session.clearPendingQuestion).not.toHaveBeenCalled()
    expect(state.session.finishAgentTurn).not.toHaveBeenCalled()
    expect(state.session.closeRunningToolsOnTurn).toHaveBeenCalledWith('turn-old')
  })

  it('finishes the turn when the aborted id is still active', () => {
    const state = buildState()
    state.session.activeTurnId.value = 'turn-1'
    state.status.value = 'streaming'
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'turn-aborted',
      reason: 'error',
      partialSteps: 2,
      assistantId: 'turn-1',
    })

    expect(state.session.finishAgentTurn).toHaveBeenCalledTimes(1)
    expect(state.status.value).toBe('ready')
    expect(state.session.clearPendingQuestion).toHaveBeenCalledTimes(1)
    expect(state.session.closeRunningToolsOnTurn).not.toHaveBeenCalled()
  })
})

describe('agent-harness events stale delta status', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('does not set streaming for a text delta on an older turn', () => {
    const state = buildState()
    state.session.activeTurnId.value = 'turn-new'
    state.status.value = 'ready'
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'text-delta',
      delta: 'late',
      messageId: 'turn-old',
      stepId: 'step-old',
    })

    expect(state.session.appendLocalTextDelta).toHaveBeenCalledWith(
      'late',
      'turn-old',
      'step-old',
    )
    expect(state.status.value).toBe('ready')
  })

  it('sets streaming for a text delta on the active turn', () => {
    const state = buildState()
    state.session.activeTurnId.value = 'turn-new'
    state.status.value = 'ready'
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'text-delta',
      delta: 'hello',
      messageId: 'turn-new',
      stepId: 'step-new',
    })

    expect(state.session.appendLocalTextDelta).toHaveBeenCalledWith(
      'hello',
      'turn-new',
      'step-new',
    )
    expect(state.status.value).toBe('streaming')
  })
})

describe('agent-harness events turn-ended', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('records the parent turn stop', () => {
    const state = buildState()
    const { handleEvent } = createEvents(state, buildAttention(), deps)

    handleEvent({
      type: 'turn-ended',
      turnId: 'turn-1',
      stop: { reason: 'user-stop', detail: 'stopped by user' },
    })

    expect(state.session.setAgentTurnStop).toHaveBeenCalledWith('turn-1', {
      reason: 'user-stop',
      detail: 'stopped by user',
    })
  })
})
