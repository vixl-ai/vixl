import { beforeEach, describe, expect, it, vi } from 'vitest'
import restoreMcp from '@/services/harness/workspace/restore-mcp'
import connectionKey from '@/services/mcp/connection-key'
import { mcpServerFingerprint } from '@/services/mcp/mcp-server-fingerprint'
import { sessionTrusts } from '@/services/mcp/mcp-trust'
import type { VixlSettings } from '@/types/vixl/vixl-settings'

const mocks = vi.hoisted(() => ({
  list: vi.fn<(root: string) => Promise<{ path: string }[]>>(),
  read: vi.fn<(scope: string, root: string) => Promise<unknown>>(),
  statuses: vi.fn<(root: string) => Promise<Record<string, unknown>>>(),
  settings: vi.fn<(root: string) => Promise<VixlSettings>>(),
  start: vi.fn<(id: string, config: unknown, options: unknown) => Promise<unknown>>(),
}))
vi.mock('@/services/vixl/vixl-tauri', () => ({
  gitWorktreeList: mocks.list, readMcpConfig: mocks.read,
}))
vi.mock('@/services/config/vixl-config', () => ({ loadEffectiveSettings: mocks.settings }))
vi.mock('@/services/mcp/mcp-runtime', () => ({
  default: { listStatuses: mocks.statuses, start: mocks.start },
}))
vi.mock('@/composables/use-vixl-config', () => ({ default: () => ({ effectiveSettings: { value: {} } }) }))

const source = '/repo'
const destination = '/tree'
const config = { command: 'node', args: ['docs.js'] }
const state = (serverId: string) => ({ serverId, status: 'connected', tools: [], error: null })
const context = () => ({ projectRoot: destination, settings: { version: 1 } as VixlSettings })
const fingerprint = mcpServerFingerprint(config)
const trust = (id: string) => sessionTrusts.set(connectionKey(destination, id), fingerprint)

describe('worktree MCP continuity', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    sessionTrusts.clear()
    mocks.list.mockResolvedValue([{ path: destination }])
    mocks.settings.mockResolvedValue({ version: 1 })
    mocks.read.mockResolvedValue({ servers: { docs: config } })
    mocks.statuses.mockImplementation(async (root: string) => ({
      [connectionKey(source, 'docs')]: state('docs'),
      [connectionKey('personal', 'search')]: state('search'),
      [connectionKey(root, 'stopped')]: { ...state('stopped'), status: 'stopped' },
    }))
    mocks.start.mockImplementation(async (id: string) => state(id))
  })

  it('starts only connected project servers with destination trust and scope', async () => {
    const settings: VixlSettings = { version: 1, 'agent.mcp.trust': [{ serverId: 'docs', scope: 'workspace', fingerprint }] }
    mocks.settings.mockResolvedValue(settings)
    const ctx = context()
    expect(await restoreMcp(source, ctx)).toEqual([])
    expect(ctx.settings['agent.mcp.trust']).toEqual(settings['agent.mcp.trust'])
    expect(mocks.start).toHaveBeenCalledExactlyOnceWith('docs', config, { scopeKey: destination, settings })
  })

  it('does not transfer session trust', async () => {
    sessionTrusts.set(connectionKey(source, 'docs'), fingerprint)
    expect(await restoreMcp(source, context())).toEqual(['docs: trust required'])
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('does not start servers in unrelated repositories', async () => {
    trust('docs')
    mocks.list.mockResolvedValue([{ path: source }])
    expect(await restoreMcp(source, context())).toEqual([])
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('reuses a destination connection', async () => {
    trust('docs')
    mocks.statuses.mockImplementation(async (root: string) => ({ [connectionKey(root, 'docs')]: state('docs') }))
    expect(await restoreMcp(source, context())).toEqual([])
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it.each([
    [{}, 'missing configuration'],
    [{ docs: { ...config, enabled: false } }, 'disabled'],
    [{ docs: { ...config, env: { MODE: 'other' } } }, 'configuration changed'],
  ] as const)('skips incompatible destination config %o', async (servers, reason) => {
    trust('docs')
    mocks.read.mockImplementation(async (scope: string, root: string) => ({
      servers: scope === 'project' && root === source ? { docs: config } : servers,
    }))
    expect(await restoreMcp(source, context())).toEqual([`docs: ${reason}`])
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('awaits other starts when one server needs authentication', async () => {
    trust('docs')
    trust('other')
    mocks.read.mockResolvedValue({ servers: { docs: config, other: config } })
    mocks.statuses.mockResolvedValue({
      [connectionKey(source, 'docs')]: state('docs'),
      [connectionKey(source, 'other')]: state('other'),
    })
    mocks.start.mockRejectedValueOnce(new Error('auth_required:inputs'))
    expect(await restoreMcp(source, context())).toEqual(['docs: authentication required'])
    expect(mocks.start).toHaveBeenCalledTimes(2)
  })
})
