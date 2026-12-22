import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { HarnessToolContext } from '@/types/harness/tool-context'
import type { VixlChatMode, VixlSettings } from '@/types/vixl/vixl-settings'

const resolveAgentDefinition = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<null>>(),
)
const listAgentIndex = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<Array<{ name: string }>>>(),
)
const getPlanExecutionSession = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => { subagentModel: string | null }>(),
)
const registerSubagent = vi.hoisted(() => vi.fn<(...args: unknown[]) => void>())
const resolveSubagent = vi.hoisted(() => vi.fn<(...args: unknown[]) => void>())
const emitSubagentResult = vi.hoisted(() => vi.fn<(...args: unknown[]) => void>())
const finishSubagentWithError = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => void>(),
)
const resolveSpawnModel = vi.hoisted(() =>
  vi.fn<(...args: unknown[]) => Promise<string>>(),
)
const runSubagentGenerate = vi.hoisted(() =>
  vi.fn<
    (...args: unknown[]) => Promise<{ text: string; finishReason?: string }>
  >(),
)
const linkAbortSignal = vi.hoisted(() => vi.fn<(...args: unknown[]) => void>())

vi.mock('@/services/agents/resolve-agent-definition', () => ({
  default: (...args: unknown[]) => resolveAgentDefinition(...args),
  listAgentIndex: (...args: unknown[]) => listAgentIndex(...args),
}))

vi.mock('@/services/harness/plan-execution-session', () => ({
  getPlanExecutionSession: (...args: unknown[]) =>
    getPlanExecutionSession(...args),
}))

vi.mock('@/services/harness/subagent/registry', () => ({
  register: (...args: unknown[]) => registerSubagent(...args),
  resolve: (...args: unknown[]) => resolveSubagent(...args),
}))

vi.mock('@/services/harness/subagent/helpers', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/services/harness/subagent/helpers')
  >()
  return {
    ...actual,
    emitSubagentResult: (...args: unknown[]) => emitSubagentResult(...args),
    finishSubagentWithError: (...args: unknown[]) =>
      finishSubagentWithError(...args),
  }
})

vi.mock('@/services/harness/subagent/resolve-spawn-model', () => ({
  default: (...args: unknown[]) => resolveSpawnModel(...args),
}))

vi.mock('@/services/harness/subagent/run-generate', () => ({
  default: (...args: unknown[]) => runSubagentGenerate(...args),
}))

vi.mock('@/utils/link-abort-signal', () => ({
  default: (...args: unknown[]) => linkAbortSignal(...args),
}))

import spawnSubagent from '@/services/harness/subagent/spawn'
import { noPoll, visibleStatus } from '@/services/harness/guidance'

const writeError = (mode: VixlChatMode): string =>
  `Write-capable subagents are not allowed in ${mode} mode. Spawn with capabilities: "read-only" (the default).`

const baseCtx = (mode: VixlChatMode): HarnessToolContext => ({
  projectRoot: '/tmp/project',
  projectSlug: 'project',
  chatId: 'chat-1',
  mode,
  settings: { version: 1 } as VixlSettings,
  permissionLevel: 'ask',
  sessionAllows: new Set(),
  sessionDenies: new Set(),
  sandboxEnabled: true,
  supportsVision: false,
  onPendingApproval: () => {},
  onHarnessEvent: () => {},
})

const execute = async (
  mode: VixlChatMode,
  capabilities?: 'read-only' | 'write',
  spawnMode: 'blocking' | 'background' = 'blocking',
): Promise<unknown> => {
  const built = spawnSubagent(baseCtx(mode))
  const runner = built.execute as (
    value: Record<string, unknown>,
    options: { toolCallId: string },
  ) => Promise<unknown>
  const input: Record<string, unknown> = {
    agentName: 'Reading auth',
    prompt: 'Summarize the auth flow.',
    mode: spawnMode,
  }
  if (capabilities !== undefined) {
    input.capabilities = capabilities
  }
  return runner(input, { toolCallId: 'call-1' })
}

describe('spawn_subagent capability enforcement', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    resolveAgentDefinition.mockResolvedValue(null)
    listAgentIndex.mockResolvedValue([])
    getPlanExecutionSession.mockReturnValue({ subagentModel: null })
    resolveSpawnModel.mockResolvedValue('anthropic::claude-sonnet-4')
    runSubagentGenerate.mockResolvedValue({
      text: 'ok summary',
      finishReason: 'stop',
    })
  })

  const readOnlyModes: VixlChatMode[] = ['ask', 'plan']
  const writeAllowedModes: VixlChatMode[] = ['agent', 'orchestrator']

  it('only passes the saved model lock to orchestrator turns in the same chat', async () => {
    const subagentModel = 'openai::gpt-4o'
    getPlanExecutionSession.mockReturnValue({ subagentModel })

    for (const mode of ['orchestrator', 'agent', 'ask', 'plan', 'orchestrator'] as const) {
      await execute(mode)
      expect(resolveSpawnModel).toHaveBeenLastCalledWith(
        expect.objectContaining({ lockedModel: mode === 'orchestrator' ? subagentModel : null }),
      )
    }
  })

  it('rejects write capabilities in ask and plan', async () => {
    for (const mode of readOnlyModes) {
      runSubagentGenerate.mockClear()
      await expect(execute(mode, 'write')).rejects.toThrow(writeError(mode))
      expect(runSubagentGenerate).not.toHaveBeenCalled()
    }
  })

  it('allows read-only capabilities in ask and plan', async () => {
    for (const mode of readOnlyModes) {
      runSubagentGenerate.mockClear()
      await expect(execute(mode, 'read-only')).resolves.toMatchObject({
        name: 'Reading auth',
        summary: 'ok summary',
      })
      expect(runSubagentGenerate).toHaveBeenCalledTimes(1)
    }
  })

  it('allows omitted capabilities in ask and plan', async () => {
    for (const mode of readOnlyModes) {
      runSubagentGenerate.mockClear()
      await expect(execute(mode)).resolves.toMatchObject({
        summary: 'ok summary',
      })
      expect(runSubagentGenerate).toHaveBeenCalledTimes(1)
    }
  })

  it('allows write capabilities in agent and orchestrator', async () => {
    for (const mode of writeAllowedModes) {
      runSubagentGenerate.mockClear()
      await expect(execute(mode, 'write')).resolves.toMatchObject({
        name: 'Reading auth',
        summary: 'ok summary',
      })
      expect(runSubagentGenerate).toHaveBeenCalledTimes(1)
    }
  })

  it('tells the parent to leave a visible status before ending a background spawn', async () => {
    await expect(execute('agent', 'read-only', 'background')).resolves.toMatchObject({
      name: 'Reading auth',
      status: 'running',
      note: `${visibleStatus('spawned')} ${noPoll}`,
    })
  })

  it('describes read-only shell sandbox and write file edits on capabilities', () => {
    const built = spawnSubagent(baseCtx('agent'))
    const schema = built.inputSchema as unknown as {
      shape: { capabilities: { description?: string } }
    }
    expect(schema.shape.capabilities.description).toContain(
      'sandbox with the project read-only',
    )
    expect(schema.shape.capabilities.description).toContain('write can edit files')
    expect(schema.shape.capabilities.description).not.toContain('can only report')
  })
})
