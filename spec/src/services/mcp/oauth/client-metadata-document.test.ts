import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mockVixlTauri } from '../../../test-utils/mocks/vixl-tauri'

const { getSecret, setSecret, deleteSecret } = vi.hoisted(() => {
  const store = new Map<string, string>()
  return {
    getSecret: vi.fn<(key: string) => Promise<string | null>>(async (key) =>
      store.get(key) ?? null,
    ),
    setSecret: vi.fn<(key: string, value: string) => Promise<void>>(async (key, value) => {
      store.set(key, value)
    }),
    deleteSecret: vi.fn<(key: string) => Promise<void>>(async (key) => {
      store.delete(key)
    }),
  }
})

vi.mock('@/services/vixl/vixl-tauri', () => mockVixlTauri({ getSecret, setSecret, deleteSecret }))

vi.mock('@/services/mcp/mcp-oauth-fetch', () => ({
  mcpOAuthFetch: vi.fn<(...args: unknown[]) => Promise<Response>>(),
}))

import { auth } from '@ai-sdk/mcp'
import type { OAuthClientProvider } from '@ai-sdk/mcp'
import { createVixlOAuthProvider } from '@/services/mcp/vixl-oauth-provider'
import { readClientMetadataDocumentSupported } from '@/services/mcp/oauth'
import {
  CLIENT_METADATA_REDIRECT_PORT,
  CLIENT_METADATA_REDIRECT_URL,
  CLIENT_METADATA_URL,
} from '@/services/mcp/oauth'
import { mcpOAuthClientKey } from '@/services/mcp/mcp-keychain-keys'
import { mcpOAuthFetch } from '@/services/mcp/mcp-oauth-fetch'

const fetchMock = vi.mocked(mcpOAuthFetch)

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const serverUrl = 'https://mcp.example/mcp'

const serverAsArgs = () => ({ serverUrl })

describe('readClientMetadataDocumentSupported', () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it('reads the flag from the authorization server metadata', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('oauth-authorization-server')) {
        return jsonResponse({ client_id_metadata_document_supported: true })
      }
      return jsonResponse({}, 404)
    })
    await expect(
      readClientMetadataDocumentSupported(serverAsArgs()),
    ).resolves.toBe(true)
  })

  it('returns false when the flag is absent', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('oauth-authorization-server')) {
        return jsonResponse({ issuer: serverUrl })
      }
      return jsonResponse({}, 404)
    })
    await expect(
      readClientMetadataDocumentSupported(serverAsArgs()),
    ).resolves.toBe(false)
  })

  it('follows protected resource metadata to the authorization server', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('oauth-protected-resource')) {
        return jsonResponse({
          resource: serverUrl,
          authorization_servers: ['https://auth.example'],
        })
      }
      if (url.startsWith('https://auth.example/.well-known/oauth-authorization-server')) {
        return jsonResponse({ client_id_metadata_document_supported: true })
      }
      return jsonResponse({}, 404)
    })
    await expect(
      readClientMetadataDocumentSupported(serverAsArgs()),
    ).resolves.toBe(true)
  })

  it('reads a configured metadata URL directly', async () => {
    fetchMock.mockClear()
    fetchMock.mockResolvedValue(
      jsonResponse({ client_id_metadata_document_supported: true }),
    )
    await expect(
      readClientMetadataDocumentSupported({
        serverUrl,
        oauth: { authServerMetadataUrl: 'https://auth.example/metadata' },
      }),
    ).resolves.toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://auth.example/metadata')
  })

  it('returns false when discovery fails', async () => {
    fetchMock.mockRejectedValue(new Error('offline'))
    await expect(
      readClientMetadataDocumentSupported(serverAsArgs()),
    ).resolves.toBe(false)
  })

  it('rethrows a rejected authorization server origin', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 404))
    await expect(
      readClientMetadataDocumentSupported({
        ...serverAsArgs(),
        validateAuthorizationServerUrl: async () => {
          throw new Error('Authorization server origin was not confirmed')
        },
      }),
    ).rejects.toThrow('was not confirmed')
  })
})

describe('vixl oauth client metadata document', () => {
  it('uses the metadata URL as the client id and skips registration', async () => {
    const openUrl = vi.fn<(url: string, origin: string) => Promise<void>>()
    const provider = createVixlOAuthProvider({
      serverId: 'cimd',
      serverUrl,
      redirectUrl: CLIENT_METADATA_REDIRECT_URL,
      clientMetadataUrl: CLIENT_METADATA_URL,
      openUrl,
    })
    const validate = vi.fn<(input: RequestInfo | URL) => Promise<Response>>(async (input) => {
      const url = String(input)
      if (url.includes('oauth-authorization-server')) {
        return jsonResponse({
          issuer: serverUrl,
          authorization_endpoint: 'https://mcp.example/authorize',
          token_endpoint: 'https://mcp.example/token',
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          code_challenge_methods_supported: ['S256'],
          client_id_metadata_document_supported: true,
        })
      }
      return jsonResponse({}, 404)
    })
    fetchMock.mockImplementation(validate)

    await expect(
      auth(provider, { serverUrl, fetchFn: fetchMock }),
    ).resolves.toBe('REDIRECT')
    expect(openUrl).toHaveBeenCalledTimes(1)
    const redirect = new URL(openUrl.mock.calls[0]?.[0] ?? '')
    expect(redirect.searchParams.get('client_id')).toBe(CLIENT_METADATA_URL)
    expect(redirect.searchParams.get('code_challenge_method')).toBe('S256')
    expect(await getSecret(mcpOAuthClientKey('cimd'))).toBeNull()
  })

  it('prefers a configured static client over the metadata URL', async () => {
    const provider = createVixlOAuthProvider({
      serverId: 'static',
      serverUrl,
      redirectUrl: CLIENT_METADATA_REDIRECT_URL,
      clientId: 'configured-client',
      clientMetadataUrl: CLIENT_METADATA_URL,
      openUrl: async () => {},
    })
    await expect(provider.clientInformation()).resolves.toEqual({
      client_id: 'configured-client',
    })
  })

  it('resolves the metadata URL lazily', async () => {
    const enabled = { value: undefined as string | undefined }
    const provider = createVixlOAuthProvider({
      serverId: 'lazy',
      serverUrl,
      redirectUrl: () => CLIENT_METADATA_REDIRECT_URL,
      clientMetadataUrl: () => enabled.value,
      openUrl: async () => {},
    })
    await expect(provider.clientInformation()).resolves.toBeUndefined()
    enabled.value = CLIENT_METADATA_URL
    await expect(provider.clientInformation()).resolves.toEqual({
      client_id: CLIENT_METADATA_URL,
    })
  })

  it('publishes a redirect URI on the fixed loopback port', () => {
    expect(CLIENT_METADATA_REDIRECT_URL).toBe(
      `http://127.0.0.1:${CLIENT_METADATA_REDIRECT_PORT}/callback`,
    )
    const provider = createVixlOAuthProvider({
      serverId: 'doc',
      serverUrl,
      redirectUrl: CLIENT_METADATA_REDIRECT_URL,
      openUrl: async () => {},
    }) as OAuthClientProvider
    expect(provider.clientMetadata.token_endpoint_auth_method).toBe('none')
    expect(provider.clientMetadata.redirect_uris).toEqual([
      CLIENT_METADATA_REDIRECT_URL,
    ])
  })
})
