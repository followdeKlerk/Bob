import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  Client,
  StreamableHTTPClientTransport,
  auth,
  extractWWWAuthenticateParams,
  type AuthProvider,
  type FetchLike,
  type OAuthClientInformationContext,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from '@modelcontextprotocol/client';

export type McpCredentialStore = {
  get<T>(key: string): T | undefined;
  set?(key: string, value: unknown): void;
  delete?(key: string): void;
};

export type StoredMcpOAuthState = {
  endpoint: string;
  redirectUrl?: string;
  clients?: Record<string, StoredOAuthClientInformation>;
  latestClient?: StoredOAuthClientInformation;
  tokensByIssuer?: Record<string, StoredOAuthTokens>;
  latestTokens?: StoredOAuthTokens;
  codeVerifier?: string;
  discoveryState?: OAuthDiscoveryState;
};

const OAUTH_KEY_PREFIX = 'mcpOAuth:';
const BEARER_KEY_PREFIX = 'mcpKey:';

export const mcpOAuthKey = (id: string) => `${OAUTH_KEY_PREFIX}${id}`;
export const mcpBearerKey = (id: string) => `${BEARER_KEY_PREFIX}${id}`;

export function readMcpOAuthState(
  store: McpCredentialStore,
  id: string,
  endpoint?: string,
): StoredMcpOAuthState | undefined {
  const raw = store.get<StoredMcpOAuthState>(mcpOAuthKey(id));
  if (!raw || typeof raw !== 'object' || typeof raw.endpoint !== 'string') return undefined;
  if (endpoint && raw.endpoint !== endpoint) return undefined;
  return raw;
}

export function clearMcpCredentials(store: McpCredentialStore, id: string): void {
  store.delete?.(mcpBearerKey(id));
  store.delete?.(mcpOAuthKey(id));
}

export function mcpAuthType(
  store: McpCredentialStore,
  id: string,
  endpoint?: string,
): 'oauth' | 'bearer' | 'none' {
  const oauth = readMcpOAuthState(store, id, endpoint);
  if (oauth?.latestTokens?.access_token) return 'oauth';
  if (store.get<string>(mcpBearerKey(id))) return 'bearer';
  return 'none';
}

export function hasMcpCredential(
  store: McpCredentialStore,
  id: string,
  endpoint?: string,
): boolean {
  return mcpAuthType(store, id, endpoint) !== 'none';
}

export type StaticOAuthClient = {
  client_id: string;
  client_secret?: string;
};

export function resolveStaticOAuthClientFromEnv(serverId: string): StaticOAuthClient | undefined {
  const upperSnake = serverId.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  const clientId = process.env[`BOB_CONNECTOR_${upperSnake}_CLIENT_ID`]?.trim();
  if (!clientId) return undefined;
  const clientSecret = process.env[`BOB_CONNECTOR_${upperSnake}_CLIENT_SECRET`]?.trim();
  return clientSecret ? { client_id: clientId, client_secret: clientSecret } : { client_id: clientId };
}

export type BobMcpOAuthProviderOptions = {
  serverId: string;
  endpoint: string;
  store: McpCredentialStore;
  redirectUrl?: string;
  stateNonce?: string;
  staticClient?: StaticOAuthClient;
  onRedirect?: (authorizationUrl: URL) => void | Promise<void>;
};

/**
 * Persistent OAuthClientProvider backed by Bob's 0600 State SQLite store.
 * - Runtime mode (no onRedirect): supplies stored tokens and transparently refreshes
 *   expired tokens on 401; fails with an explicit owner-action message if interactive
 *   browser re-authorization is required.
 * - Interactive mode (with onRedirect): handles RFC 9728/8414 discovery, dynamic client
 *   registration, PKCE S256 verifier storage, and authorization-code exchange.
 */
export class BobMcpOAuthProvider implements OAuthClientProvider {
  private readonly key: string;
  private readonly staticClient?: StaticOAuthClient;

  constructor(private readonly opts: BobMcpOAuthProviderOptions) {
    this.key = mcpOAuthKey(opts.serverId);
    this.staticClient = opts.staticClient ?? resolveStaticOAuthClientFromEnv(opts.serverId);
  }

  private read(): StoredMcpOAuthState {
    const existing = readMcpOAuthState(this.opts.store, this.opts.serverId, this.opts.endpoint);
    return existing ?? { endpoint: this.opts.endpoint };
  }

  private write(next: StoredMcpOAuthState): void {
    this.opts.store.set?.(this.key, next);
  }

  get redirectUrl(): string | undefined {
    return this.opts.redirectUrl ?? this.read().redirectUrl;
  }

  get clientMetadata(): OAuthClientMetadata {
    const redirect = this.redirectUrl;
    return {
      client_name: 'Bob',
      redirect_uris: redirect ? [redirect] : [],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    };
  }

  state(): string {
    return this.opts.stateNonce ?? randomBytes(32).toString('base64url');
  }

  clientInformation(ctx?: OAuthClientInformationContext): StoredOAuthClientInformation | undefined {
    if (this.staticClient) {
      return {
        ...this.staticClient,
        ...(ctx?.issuer ? { issuer: ctx.issuer } : {}),
      };
    }
    const data = this.read();
    if (ctx?.issuer && data.clients?.[ctx.issuer]) return data.clients[ctx.issuer];
    return data.latestClient;
  }

  saveClientInformation(
    clientInformation: StoredOAuthClientInformation,
    ctx?: OAuthClientInformationContext,
  ): void {
    const data = this.read();
    const issuer = ctx?.issuer ?? clientInformation.issuer;
    const clients = { ...(data.clients ?? {}) };
    if (issuer) clients[issuer] = clientInformation;
    this.write({
      ...data,
      endpoint: this.opts.endpoint,
      redirectUrl: this.opts.redirectUrl ?? data.redirectUrl,
      clients,
      latestClient: clientInformation,
    });
  }

  tokens(ctx?: OAuthClientInformationContext): StoredOAuthTokens | undefined {
    const data = this.read();
    if (ctx?.issuer && data.tokensByIssuer?.[ctx.issuer]) return data.tokensByIssuer[ctx.issuer];
    return data.latestTokens;
  }

  saveTokens(tokens: StoredOAuthTokens, ctx?: OAuthClientInformationContext): void {
    const data = this.read();
    const issuer = ctx?.issuer ?? tokens.issuer;
    const tokensByIssuer = { ...(data.tokensByIssuer ?? {}) };
    if (issuer) tokensByIssuer[issuer] = tokens;
    this.write({
      ...data,
      endpoint: this.opts.endpoint,
      redirectUrl: this.opts.redirectUrl ?? data.redirectUrl,
      tokensByIssuer,
      latestTokens: tokens,
    });
  }

  saveCodeVerifier(codeVerifier: string): void {
    const data = this.read();
    this.write({ ...data, endpoint: this.opts.endpoint, codeVerifier });
  }

  codeVerifier(): string {
    const verifier = this.read().codeVerifier;
    if (!verifier) throw new Error(`Missing PKCE code verifier for MCP server "${this.opts.serverId}"`);
    return verifier;
  }

  saveDiscoveryState(discoveryState: OAuthDiscoveryState): void {
    const data = this.read();
    this.write({ ...data, endpoint: this.opts.endpoint, discoveryState });
  }

  discoveryState(): OAuthDiscoveryState | undefined {
    return this.read().discoveryState;
  }

  invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier' | 'discovery'): void {
    const data = this.read();
    if (scope === 'all') {
      this.opts.store.delete?.(this.key);
      return;
    }
    const next: StoredMcpOAuthState = { ...data };
    if (scope === 'tokens') {
      delete next.latestTokens;
      delete next.tokensByIssuer;
    } else if (scope === 'client') {
      delete next.latestClient;
      delete next.clients;
    } else if (scope === 'verifier') {
      delete next.codeVerifier;
    } else if (scope === 'discovery') {
      delete next.discoveryState;
    }
    this.write(next);
  }

  async redirectToAuthorization(authorizationUrl: URL): Promise<void> {
    if (this.opts.onRedirect) {
      await this.opts.onRedirect(authorizationUrl);
      return;
    }
    throw new Error(
      `MCP server "${this.opts.serverId}" requires owner browser authorization. Run: bob mcp auth ${this.opts.serverId}`,
    );
  }
}

/**
 * Returns the appropriate authProvider for StreamableHTTPClientTransport:
 * - OAuth provider (with automatic token refresh) when OAuth credentials exist for this endpoint.
 * - Static bearer token provider when a legacy mcpKey:<id> exists.
 * - undefined when no credential is stored.
 */
export function createMcpAuthProvider(
  store: McpCredentialStore,
  serverId: string,
  endpoint: string,
): AuthProvider | OAuthClientProvider | undefined {
  const oauth = readMcpOAuthState(store, serverId, endpoint);
  if (oauth?.latestTokens?.access_token) {
    return new BobMcpOAuthProvider({ serverId, endpoint, store });
  }
  const bearer = store.get<string>(mcpBearerKey(serverId));
  if (bearer) {
    return { token: async () => bearer };
  }
  return undefined;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export async function probeMcpAuthChallenge(
  serverUrl: URL,
  fetchFn: FetchLike = fetch,
): Promise<{ resourceMetadataUrl?: URL; scope?: string }> {
  try {
    const response = await fetchFn(serverUrl.href, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'Bob', version: '0.3.0' },
        },
      }),
    });
    // Cancel/drain body so sockets don't hang.
    await response.body?.cancel().catch(() => {});
    if (response.status === 401 || response.status === 403) {
      const params = extractWWWAuthenticateParams(response);
      return {
        resourceMetadataUrl: params.resourceMetadataUrl,
        scope: params.scope,
      };
    }
  } catch {
    // Fall back to standard well-known discovery inside auth().
  }
  return {};
}

export type AuthorizeMcpOptions = {
  serverId: string;
  endpoint: string;
  store: McpCredentialStore;
  scope?: string;
  timeoutMs?: number;
  port?: number;
  fetchFn?: FetchLike;
  onAuthorizationUrl: (url: URL) => void | Promise<void>;
};

export type AuthorizeMcpResult = {
  serverId: string;
  authorized: true;
  scope?: string;
  hasRefreshToken: boolean;
  expiresAt?: number;
};

/**
 * Runs a browser-based OAuth 2.0 + PKCE S256 authorization flow with a loopback-only
 * callback listener (127.0.0.1). Pauses for the owner to approve in their browser,
 * verifies the anti-CSRF state parameter, exchanges the code for tokens, and stores
 * credentials securely in Bob's State store.
 */
export async function authorizeMcpConnection(
  opts: AuthorizeMcpOptions,
): Promise<AuthorizeMcpResult> {
  const serverUrl = new URL(opts.endpoint);
  const fetchFn = opts.fetchFn ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 5 * 60 * 1000;
  const expectedState = randomBytes(32).toString('base64url');

  let resolveCallback!: (value: { code: string; state: string | null; iss?: string }) => void;
  let rejectCallback!: (err: Error) => void;
  const callbackPromise = new Promise<{ code: string; state: string | null; iss?: string }>((resolve, reject) => {
    resolveCallback = resolve;
    rejectCallback = reject;
  });
  // Prevent unhandledRejection if callback settles before onAuthorizationUrl finishes.
  callbackPromise.catch(() => {});

  let settled = false;
  const finishOk = (value: { code: string; state: string | null; iss?: string }) => {
    if (settled) return;
    settled = true;
    resolveCallback(value);
  };
  const finishErr = (err: Error) => {
    if (settled) return;
    settled = true;
    rejectCallback(err);
  };

  const server: Server = createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (reqUrl.pathname !== '/callback') {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const oauthError = reqUrl.searchParams.get('error');
    const oauthErrorDesc = reqUrl.searchParams.get('error_description');
    if (oauthError) {
      const detail = oauthErrorDesc ? `${oauthError}: ${oauthErrorDesc}` : oauthError;
      res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        `<!doctype html><html><body style="font-family:sans-serif;padding:24px"><h2>Authorization denied</h2><p>${escapeHtml(detail)}</p><p>You may close this tab and return to Bob.</p></body></html>`,
      );
      finishErr(new Error(`OAuth authorization failed: ${detail}`));
      return;
    }
    const code = reqUrl.searchParams.get('code');
    const returnedState = reqUrl.searchParams.get('state');
    const iss = reqUrl.searchParams.get('iss') ?? undefined;
    if (!code) {
      res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><html><body style="font-family:sans-serif;padding:24px"><h2>Missing authorization code</h2><p>You may close this tab and return to Bob.</p></body></html>',
      );
      finishErr(new Error('OAuth callback did not include an authorization code'));
      return;
    }
    if (returnedState !== expectedState) {
      res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        '<!doctype html><html><body style="font-family:sans-serif;padding:24px"><h2>State verification failed</h2><p>Authorization response did not match this request.</p></body></html>',
      );
      finishErr(new Error('OAuth callback state mismatch'));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(
      '<!doctype html><html><body style="font-family:sans-serif;padding:24px"><h2>Authorization received</h2><p>You may close this tab and return to Bob.</p></body></html>',
    );
    finishOk({ code, state: returnedState, iss });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const timer = setTimeout(() => {
    finishErr(new Error('Timed out waiting for browser OAuth authorization'));
  }, timeoutMs);
  timer.unref?.();

  try {
    const addr = server.address() as AddressInfo;
    const redirectUrl = `http://127.0.0.1:${addr.port}/callback`;
    const challenge = await probeMcpAuthChallenge(serverUrl, fetchFn);
    const scope = opts.scope ?? challenge.scope;

    let capturedAuthUrl: URL | undefined;
    const provider = new BobMcpOAuthProvider({
      serverId: opts.serverId,
      endpoint: opts.endpoint,
      store: opts.store,
      redirectUrl,
      stateNonce: expectedState,
      onRedirect: async (url) => {
        capturedAuthUrl = url;
      },
    });

    // Clear stale client registration if redirectUrl changed (loopback ephemeral port).
    const existing = readMcpOAuthState(opts.store, opts.serverId, opts.endpoint);
    if (existing?.redirectUrl && existing.redirectUrl !== redirectUrl) {
      provider.invalidateCredentials('client');
    }

    const first = await auth(provider, {
      serverUrl,
      resourceMetadataUrl: challenge.resourceMetadataUrl,
      scope,
      fetchFn,
    });

    if (first === 'REDIRECT') {
      if (!capturedAuthUrl) {
        throw new Error('OAuth provider requested redirect without producing an authorization URL');
      }
      await opts.onAuthorizationUrl(capturedAuthUrl);
      const { code, iss } = await callbackPromise;
      const completed = await auth(provider, {
        serverUrl,
        authorizationCode: code,
        iss,
        resourceMetadataUrl: challenge.resourceMetadataUrl,
        scope,
        fetchFn,
      });
      if (completed !== 'AUTHORIZED') {
        throw new Error('OAuth token exchange did not complete authorization');
      }
    }

    // Clear PKCE verifier once token exchange succeeded; remove any stale static bearer key.
    provider.invalidateCredentials('verifier');
    opts.store.delete?.(mcpBearerKey(opts.serverId));

    const stored = provider.tokens();
    if (!stored?.access_token) {
      throw new Error('OAuth flow finished without storing an access token');
    }

    return {
      serverId: opts.serverId,
      authorized: true,
      scope: stored.scope,
      hasRefreshToken: Boolean(stored.refresh_token),
      expiresAt: stored.expires_in ? Date.now() + stored.expires_in * 1000 : undefined,
    };
  } finally {
    clearTimeout(timer);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

export type BeginMcpOAuthRedirectOptions = {
  serverId: string;
  endpoint: string;
  store: McpCredentialStore;
  redirectUrl: string;
  scope?: string;
  fetchImpl?: FetchLike;
};

export type BeginMcpOAuthRedirectResult =
  | { status: 'authorized' }
  | { status: 'redirect'; authorizationUrl: string; state: string };

/**
 * Starts a backend-hosted (mobile-friendly) OAuth 2.0 + PKCE S256 redirect flow
 * without opening a loopback listener. Returns either an immediate `'authorized'`
 * status (when valid/refreshable tokens already exist) or a `'redirect'` payload
 * containing the authorization URL and anti-CSRF `state` nonce.
 */
export async function beginMcpOAuthRedirect(
  opts: BeginMcpOAuthRedirectOptions,
): Promise<BeginMcpOAuthRedirectResult> {
  const serverUrl = new URL(opts.endpoint);
  const fetchFn = opts.fetchImpl ?? fetch;
  const stateNonce = randomBytes(32).toString('base64url');
  const challenge = await probeMcpAuthChallenge(serverUrl, fetchFn);
  const scope = opts.scope ?? challenge.scope;

  let capturedAuthUrl: URL | undefined;
  const provider = new BobMcpOAuthProvider({
    serverId: opts.serverId,
    endpoint: opts.endpoint,
    store: opts.store,
    redirectUrl: opts.redirectUrl,
    stateNonce,
    onRedirect: async (url) => {
      capturedAuthUrl = url;
    },
  });

  const existing = readMcpOAuthState(opts.store, opts.serverId, opts.endpoint);
  if (existing?.redirectUrl && existing.redirectUrl !== opts.redirectUrl) {
    provider.invalidateCredentials('client');
  }

  const result = await auth(provider, {
    serverUrl,
    resourceMetadataUrl: challenge.resourceMetadataUrl,
    scope,
    fetchFn,
  });

  if (result === 'AUTHORIZED') {
    provider.invalidateCredentials('verifier');
    opts.store.delete?.(mcpBearerKey(opts.serverId));
    return { status: 'authorized' };
  }

  if (result === 'REDIRECT' && capturedAuthUrl) {
    return {
      status: 'redirect',
      authorizationUrl: capturedAuthUrl.toString(),
      state: stateNonce,
    };
  }

  throw new Error('OAuth provider requested redirect without producing an authorization URL');
}

export type FinishMcpOAuthRedirectOptions = {
  serverId: string;
  endpoint: string;
  store: McpCredentialStore;
  redirectUrl: string;
  authorizationCode: string;
  iss?: string;
  scope?: string;
  fetchImpl?: FetchLike;
};

export type FinishMcpOAuthRedirectResult = {
  serverId: string;
  authorized: true;
  scope?: string;
  hasRefreshToken: boolean;
  expiresAt?: number;
};

/**
 * Completes a backend-hosted OAuth 2.0 redirect flow by exchanging the callback's
 * authorization code for tokens and storing them in Bob's State store.
 */
export async function finishMcpOAuthRedirect(
  opts: FinishMcpOAuthRedirectOptions,
): Promise<FinishMcpOAuthRedirectResult> {
  const serverUrl = new URL(opts.endpoint);
  const fetchFn = opts.fetchImpl ?? fetch;
  const provider = new BobMcpOAuthProvider({
    serverId: opts.serverId,
    endpoint: opts.endpoint,
    store: opts.store,
    redirectUrl: opts.redirectUrl,
  });

  const completed = await auth(provider, {
    serverUrl,
    authorizationCode: opts.authorizationCode,
    iss: opts.iss,
    scope: opts.scope,
    fetchFn,
  });

  if (completed !== 'AUTHORIZED') {
    throw new Error('OAuth token exchange did not complete authorization');
  }

  provider.invalidateCredentials('verifier');
  opts.store.delete?.(mcpBearerKey(opts.serverId));

  const stored = provider.tokens();
  if (!stored?.access_token) {
    throw new Error('OAuth flow finished without storing an access token');
  }

  return {
    serverId: opts.serverId,
    authorized: true,
    scope: stored.scope,
    hasRefreshToken: Boolean(stored.refresh_token),
    expiresAt: stored.expires_in ? Date.now() + stored.expires_in * 1000 : undefined,
  };
}

export type ListedMcpTool = {
  name: string;
  title?: string;
  description?: string;
};

/**
 * Connects to an MCP server using its stored credential (OAuth with automatic refresh,
 * or static bearer) and returns all server-advertised tools across paginated listTools().
 */
export async function listMcpServerTools(opts: {
  serverId: string;
  endpoint: string;
  store: McpCredentialStore;
  fetchFn?: FetchLike;
}): Promise<ListedMcpTool[]> {
  const client = new Client({ name: 'Bob', version: '0.3.0' });
  const authProvider = createMcpAuthProvider(opts.store, opts.serverId, opts.endpoint);
  const transport = new StreamableHTTPClientTransport(new URL(opts.endpoint), {
    requestInit: { redirect: 'error' },
    ...(opts.fetchFn ? { fetch: opts.fetchFn } : {}),
    ...(authProvider ? { authProvider } : {}),
  });
  try {
    await client.connect(transport);
    const tools: ListedMcpTool[] = [];
    let cursor: string | undefined;
    const seen = new Set<string>();
    do {
      const page = await client.listTools(cursor ? { cursor } : {});
      for (const tool of page.tools) {
        tools.push({
          name: tool.name,
          ...(tool.title ? { title: tool.title } : {}),
          ...(tool.description ? { description: tool.description } : {}),
        });
      }
      cursor = page.nextCursor;
      if (cursor) {
        if (seen.has(cursor) || seen.size >= 100) {
          throw new Error('MCP tool discovery pagination did not complete');
        }
        seen.add(cursor);
      }
    } while (cursor);
    return tools;
  } finally {
    await client.close();
  }
}
