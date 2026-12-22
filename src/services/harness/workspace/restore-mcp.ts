import { isMcpServerEnabled, parseMcpConfig } from '@/schemas/mcp-config'
import { loadEffectiveSettings } from '@/services/config/vixl-config'
import connectionKey from '@/services/mcp/connection-key'
import mcpRuntime from '@/services/mcp/mcp-runtime'
import { mcpServerFingerprint } from '@/services/mcp/mcp-server-fingerprint'
import { isMcpTrusted, sessionTrusts } from '@/services/mcp/mcp-trust'
import { gitWorktreeList, readMcpConfig } from '@/services/vixl/vixl-tauri'
import { isInternalMcpServer } from '@/types/codegraph/managed-codegraph'
import type { HarnessToolContext } from '@/types/harness/tool-context'
import { pathsEqualCanonical } from '@/utils/paths-equal'
import { isSshProjectRoot, parseSshProjectRoot } from '@/utils/ssh-project-root'

const isLinkedCheckout = async (source: string, destination: string): Promise<boolean> => {
  let path = destination
  if (isSshProjectRoot(source) || isSshProjectRoot(destination)) {
    if (!isSshProjectRoot(source) || !isSshProjectRoot(destination)) return false
    const from = parseSshProjectRoot(source)
    const to = parseSshProjectRoot(destination)
    if (from.user !== to.user || from.hostname !== to.hostname || from.port !== to.port) return false
    path = to.remotePath
  }
  const entries = await gitWorktreeList(source)
  return entries.some((entry) => !entry.bare && pathsEqualCanonical(entry.path, path))
}

const projectServers = async (root: string) => {
  const parsed = parseMcpConfig(await readMcpConfig('project', root))
  if (!parsed.ok) throw new Error(parsed.error)
  return new Map(Object.entries(parsed.config.servers))
}

export default async (
  source: string,
  ctx: Pick<HarnessToolContext, 'projectRoot' | 'settings'>,
): Promise<string[]> => {
  const scopeKey = ctx.projectRoot
  if (source === scopeKey) return []

  // Only replace MCP trust for this turn. Never carry source workspace grants across roots.
  ctx.settings = { ...ctx.settings, 'agent.mcp.trust': [] }
  const settings = await loadEffectiveSettings(scopeKey)
  ctx.settings['agent.mcp.trust'] = settings['agent.mcp.trust'] ?? []

  const statuses = await mcpRuntime.listStatuses(source)
  const connected = Object.entries(statuses).filter(([key, state]) =>
    state.status === 'connected' && !isInternalMcpServer(state.serverId) &&
    key === connectionKey(source, state.serverId),
  )
  if (!connected.length || !(await isLinkedCheckout(source, scopeKey))) return []

  const [previous, current, running] = await Promise.all([
    projectServers(source), projectServers(scopeKey), mcpRuntime.listStatuses(scopeKey),
  ])
  const mcp = useMcpServers()
  const results = await Promise.all(connected.map(async ([, { serverId: id }]) => {
    const before = previous.get(id)
    if (!before || !isMcpServerEnabled(before)) return null
    const config = current.get(id)
    if (!config) return `${id}: missing configuration`
    if (!isMcpServerEnabled(config)) return `${id}: disabled`
    const fingerprint = mcpServerFingerprint(config, scopeKey)
    if (!isMcpTrusted(settings, id, fingerprint, sessionTrusts, scopeKey)) {
      return `${id}: trust required`
    }
    const key = connectionKey(scopeKey, id)
    if (running[key]?.status === 'connected') return null
    // Transport fingerprints omit environment and header overrides. Check those too.
    if (JSON.stringify({ ...before, enabled: true }) !== JSON.stringify({ ...config, enabled: true })) {
      return `${id}: configuration changed`
    }
    try {
      await mcp.startServer(id, config, { scopeKey, settings, quiet: true })
      const status = mcp.serverStates.value[key]?.status
      return status === 'connected' ? null : `${id}: ${status ?? 'not connected'}`
    } catch (error) {
      return error instanceof Error && error.message.startsWith('auth_required')
        ? `${id}: authentication required`
        : `${id}: start failed`
    }
  }))
  return results.filter((issue) => issue !== null)
}
