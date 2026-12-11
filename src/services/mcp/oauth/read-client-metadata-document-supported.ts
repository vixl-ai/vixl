import type { OAuthClientProvider } from '@ai-sdk/mcp'
import type { McpOAuthConfig } from '@/types/vixl/mcp-config'
import { mcpOAuthFetch } from '@/services/mcp/mcp-oauth-fetch'

type FetchFn = typeof mcpOAuthFetch

type ReadSupportedArgs = {
  serverUrl: string
  oauth?: McpOAuthConfig
  resourceMetadataUrl?: URL
  fetchFn?: FetchFn
  validateAuthorizationServerUrl?: OAuthClientProvider['validateAuthorizationServerURL']
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

/** Fetches JSON metadata, treating an unreachable or non-OK endpoint as absent. */
const fetchJsonOrUnavailable = async (
  url: URL | string,
  fetchFn: FetchFn,
): Promise<unknown> => {
  try {
    const response = await fetchFn(url, {
      headers: { Accept: 'application/json' },
    })
    return response.ok ? await response.json() : undefined
  } catch {
    return undefined
  }
}

const firstString = (value: unknown): string | undefined =>
  Array.isArray(value) && typeof value[0] === 'string' && value[0].length > 0
    ? value[0]
    : undefined

/** Path-aware well-known first, then the root location. */
const wellKnownUrls = (kind: string, target: URL): URL[] => {
  const path = target.pathname.endsWith('/')
    ? target.pathname.slice(0, -1)
    : target.pathname
  if (path === '') {
    return [new URL(`/.well-known/${kind}`, target.origin)]
  }
  return [
    new URL(`/.well-known/${kind}${path}`, target.origin),
    new URL(`/.well-known/${kind}`, target.origin),
  ]
}

/** Mirrors the library: protected resource metadata names the AS, else the server is its own AS. */
const selectAuthorizationServerUrl = async (
  args: ReadSupportedArgs,
): Promise<string> => {
  const fetchFn = args.fetchFn ?? mcpOAuthFetch
  const server = new URL(args.serverUrl)
  const urls = args.resourceMetadataUrl
    ? [args.resourceMetadataUrl]
    : wellKnownUrls('oauth-protected-resource', server)
  for (const url of urls) {
    const body = await fetchJsonOrUnavailable(url, fetchFn)
    if (isRecord(body) && typeof body.resource === 'string') {
      return firstString(body.authorization_servers) ?? args.serverUrl
    }
  }
  return args.serverUrl
}

const flagFromBody = (body: unknown): boolean | undefined =>
  isRecord(body) && typeof body.client_id_metadata_document_supported === 'boolean'
    ? body.client_id_metadata_document_supported
    : undefined

const readFlagFromMetadata = async (
  metadataUrl: string,
  args: ReadSupportedArgs,
): Promise<boolean> => {
  const flag = flagFromBody(
    await fetchJsonOrUnavailable(metadataUrl, args.fetchFn ?? mcpOAuthFetch),
  )
  return flag ?? false
}

const readFlagFromAuthorizationServer = async (
  authorizationServerUrl: string,
  args: ReadSupportedArgs,
): Promise<boolean> => {
  const fetchFn = args.fetchFn ?? mcpOAuthFetch
  const target = new URL(authorizationServerUrl)
  const urls = [
    ...wellKnownUrls('oauth-authorization-server', target),
    ...wellKnownUrls('openid-configuration', target),
  ]
  for (const url of urls) {
    const flag = flagFromBody(await fetchJsonOrUnavailable(url, fetchFn))
    if (flag !== undefined) {
      return flag
    }
  }
  return false
}

/**
 * Reads whether the authorization server supports Client ID Metadata
 * Documents. It must run before the loopback listener binds, because the
 * published document lists one fixed redirect URI.
 *
 * An unconfirmed or disallowed authorization server origin is rethrown: it is
 * the same decision the library makes later in the flow. Discovery failures
 * return false and leave the flow on dynamic registration.
 */
const readClientMetadataDocumentSupported = async (
  args: ReadSupportedArgs,
): Promise<boolean> => {
  if (args.oauth?.authServerMetadataUrl) {
    return readFlagFromMetadata(args.oauth.authServerMetadataUrl, args)
  }
  const authorizationServerUrl = await selectAuthorizationServerUrl(args)
  if (args.validateAuthorizationServerUrl) {
    await args.validateAuthorizationServerUrl(args.serverUrl, authorizationServerUrl)
  }
  return readFlagFromAuthorizationServer(authorizationServerUrl, args)
}

export default readClientMetadataDocumentSupported
