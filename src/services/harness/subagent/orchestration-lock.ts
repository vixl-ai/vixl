import type { HarnessToolContext } from '@/types/harness/tool-context'
import { getPlanExecutionSession } from '@/services/harness/plan-execution-session'

// Preferences persist across turns, but only the current parent mode can apply them.
const orchestrationLock = (ctx: Pick<HarnessToolContext, 'mode' | 'projectSlug' | 'chatId'>) => {
  if (ctx.mode !== 'orchestrator') return null

  const { subagentModel, subagentReasoning } = getPlanExecutionSession(ctx.projectSlug, ctx.chatId)
  return { model: subagentModel, reasoning: subagentReasoning }
}

export default orchestrationLock
