/**
 * Client ID Metadata Document (CIMD) identity for Vixl.
 *
 * The document is a static file at CLIENT_METADATA_URL, served by the docs
 * site. Keep it in sync with docs/public/oauth/client-metadata.json.
 */
export const CLIENT_METADATA_URL = 'https://vixl.app/oauth/client-metadata.json'

export const CLIENT_METADATA_REDIRECT_PORT = 53682

export const CLIENT_METADATA_REDIRECT_URL = `http://127.0.0.1:${CLIENT_METADATA_REDIRECT_PORT}/callback`

export type ClientMetadataDocument = {
  client_id: string
  client_name: string
  client_uri: string
  redirect_uris: string[]
  token_endpoint_auth_method: 'none'
  grant_types: string[]
  response_types: string[]
}

export const clientMetadataDocument: ClientMetadataDocument = {
  client_id: CLIENT_METADATA_URL,
  client_name: 'Vixl',
  client_uri: 'https://vixl.app',
  redirect_uris: [CLIENT_METADATA_REDIRECT_URL],
  token_endpoint_auth_method: 'none',
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
}
