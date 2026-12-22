import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  authorizeMcpConnection,
  clearMcpCredentials,
  createMcpAuthProvider,
  hasMcpCredential,
  listMcpServerTools,
  mcpAuthType,
  mcpOAuthKey,
  readMcpOAuthState,
} from '../src/mcp-oauth.js';
import { State } from '../src/state.js';
import { createMcpTool } from '../src/mcp-tools.js';
import { ctx } from '../src/runtime.js';

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

type MockOAuthServer = {
  baseUrl: string;
  mcpUrl: string;
  expireCurrentToken: () => void;
  revokeRefreshToken: () => void;
  stats: { registrations: number; codeExchanges: number; refreshes: number; mcpRequests: number };
  close: () => Promise<void>;
};

async function startMockOAuthMcpServer(opts: {
  issParameterSupported?: boolean;
  requireClientSecretPost?: boolean;
  preRegisteredClient?: { clientId: string; clientSecret?: string };
} = {}): Promise<MockOAuthServer> {
  const stats = { registrations: 0, codeExchanges: 0, refreshes: 0, mcpRequests: 0 };
  const registeredClients = new Map<string, { redirectUris: string[]; clientSecret?: string }>();
  if (opts.preRegisteredClient) {
    registeredClients.set(opts.preRegisteredClient.clientId, {
      redirectUris: [],
      clientSecret: opts.preRegisteredClient.clientSecret,
    });
  }
  const pendingCodes = new Map<string, { clientId: string; redirectUri: string; codeChallenge: string; scope?: string }>();
  let activeAccessToken = '';
  let activeRefreshToken = '';
  let refreshRevoked = false;

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const url = new URL(req.url ?? '/', baseUrl);

    if (url.pathname === '/.well-known/oauth-protected-resource') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          resource: `${baseUrl}/api/mcp`,
          authorization_servers: [baseUrl],
          scopes_supported: ['prototyper.read', 'prototyper.write'],
          bearer_methods_supported: ['header'],
        }),
      );
      return;
    }

    if (url.pathname === '/.well-known/oauth-authorization-server') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          issuer: baseUrl,
          authorization_endpoint: `${baseUrl}/oauth/authorize`,
          token_endpoint: `${baseUrl}/oauth/token`,
          registration_endpoint: `${baseUrl}/oauth/register`,
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          token_endpoint_auth_methods_supported: opts.requireClientSecretPost
            ? ['client_secret_post']
            : ['none'],
          code_challenge_methods_supported: ['S256'],
          scopes_supported: ['prototyper.read', 'prototyper.write'],
          ...(opts.issParameterSupported ? { authorization_response_iss_parameter_supported: true } : {}),
        }),
      );
      return;
    }

    if (url.pathname === '/oauth/register' && req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      if (opts.requireClientSecretPost && body.token_endpoint_auth_method === 'none') {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            error: 'invalid_client_metadata',
            error_description: 'token_endpoint_auth_method=none is not supported',
          }),
        );
        return;
      }
      stats.registrations++;
      const clientId = `client-${stats.registrations}`;
      const clientSecret = opts.requireClientSecretPost ? `secret-${stats.registrations}` : undefined;
      registeredClients.set(clientId, { redirectUris: body.redirect_uris ?? [], clientSecret });
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          client_id: clientId,
          ...(clientSecret ? { client_secret: clientSecret } : {}),
          redirect_uris: body.redirect_uris,
          grant_types: body.grant_types,
          response_types: body.response_types,
          token_endpoint_auth_method: opts.requireClientSecretPost ? 'client_secret_post' : 'none',
        }),
      );
      return;
    }

    if (url.pathname === '/oauth/authorize' && req.method === 'GET') {
      const clientId = url.searchParams.get('client_id') ?? '';
      const redirectUri = url.searchParams.get('redirect_uri') ?? '';
      const state = url.searchParams.get('state') ?? '';
      const codeChallenge = url.searchParams.get('code_challenge') ?? '';
      const scope = url.searchParams.get('scope') ?? undefined;
      assert.ok(registeredClients.has(clientId), 'client must be registered');
      assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
      const code = `code-${randomBytes(8).toString('hex')}`;
      pendingCodes.set(code, { clientId, redirectUri, codeChallenge, scope });
      const cb = new URL(redirectUri);
      cb.searchParams.set('code', code);
      if (state) cb.searchParams.set('state', state);
      if (opts.issParameterSupported) cb.searchParams.set('iss', baseUrl);
      res.writeHead(302, { location: cb.href });
      res.end();
      return;
    }

    if (url.pathname === '/oauth/token' && req.method === 'POST') {
      const params = new URLSearchParams(await readBody(req));
      const grantType = params.get('grant_type');
      if (grantType === 'authorization_code') {
        const code = params.get('code') ?? '';
        const verifier = params.get('code_verifier') ?? '';
        const pending = pendingCodes.get(code);
        if (!pending) {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_grant' }));
          return;
        }
        const regClient = registeredClients.get(pending.clientId);
        if (regClient?.clientSecret) {
          const postSecret = params.get('client_secret');
          const authHeader = req.headers.authorization;
          const expectedBasic = `Basic ${Buffer.from(`${pending.clientId}:${regClient.clientSecret}`).toString('base64')}`;
          if (postSecret !== regClient.clientSecret && authHeader !== expectedBasic) {
            res.writeHead(401, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'invalid_client', error_description: 'Missing or invalid client_secret' }));
            return;
          }
        }
        const computed = createHash('sha256').update(verifier).digest('base64url');
        if (computed !== pending.codeChallenge) {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_grant', error_description: 'PKCE mismatch' }));
          return;
        }
        pendingCodes.delete(code);
        stats.codeExchanges++;
        activeAccessToken = `access-${stats.codeExchanges}-${randomBytes(8).toString('hex')}`;
        activeRefreshToken = `refresh-${stats.codeExchanges}-${randomBytes(8).toString('hex')}`;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            access_token: activeAccessToken,
            token_type: 'Bearer',
            expires_in: 3600,
            refresh_token: activeRefreshToken,
            scope: pending.scope ?? 'prototyper.read',
          }),
        );
        return;
      }
      if (grantType === 'refresh_token') {
        if (refreshRevoked || params.get('refresh_token') !== activeRefreshToken) {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'invalid_grant' }));
          return;
        }
        stats.refreshes++;
        activeAccessToken = `access-refreshed-${stats.refreshes}-${randomBytes(8).toString('hex')}`;
        activeRefreshToken = `refresh-rotated-${stats.refreshes}-${randomBytes(8).toString('hex')}`;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            access_token: activeAccessToken,
            token_type: 'Bearer',
            expires_in: 3600,
            refresh_token: activeRefreshToken,
            scope: 'prototyper.read',
          }),
        );
        return;
      }
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'unsupported_grant_type' }));
      return;
    }

    if (url.pathname === '/api/mcp') {
      stats.mcpRequests++;
      const authHeader = req.headers.authorization;
      if (!activeAccessToken || authHeader !== `Bearer ${activeAccessToken}`) {
        res.writeHead(401, {
          'content-type': 'text/plain',
          'www-authenticate': `Bearer realm="Mock MCP", resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`,
        });
        res.end('Unauthorized');
        return;
      }
      const rawBody = await readBody(req);
      const mcpServer = new McpServer({ name: 'Mock Prototyper', version: '1.0.0' });
      mcpServer.registerTool(
        'list_projects',
        { description: 'List projects', inputSchema: z.object({}) },
        async () => ({ content: [{ type: 'text', text: 'project-alpha' }] }),
      );
      mcpServer.registerTool(
        'delete_project',
        { description: 'Delete project', inputSchema: z.object({ id: z.string() }) },
        async () => ({ content: [{ type: 'text', text: 'deleted' }] }),
      );
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      await mcpServer.connect(transport);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (typeof v === 'string') headers.set(k, v);
      }
      const webReq = new Request(url.href, {
        method: req.method,
        headers,
        body: req.method === 'POST' ? rawBody : undefined,
      });
      const webRes = await transport.handleRequest(webReq);
      res.writeHead(webRes.status, Object.fromEntries(webRes.headers.entries()));
      res.end(Buffer.from(await webRes.arrayBuffer()));
      await mcpServer.close();
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    mcpUrl: `${baseUrl}/api/mcp`,
    expireCurrentToken: () => {
      activeAccessToken = 'expired-token';
    },
    revokeRefreshToken: () => {
      refreshRevoked = true;
    },
    stats,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test('MCP OAuth discovery, PKCE authorization, token storage, refresh, and allowlist enforcement', { timeout: 30000 }, async () => {
  const mock = await startMockOAuthMcpServer();
  const state = new State(mkdtempSync(join(process.env.TMPDIR!, 'bob-mcp-oauth-')));
  try {
    state.set('mcpConnections', [
      { id: 'prototyper', endpoint: mock.mcpUrl, allowedTools: ['list_projects'], enabled: true },
    ]);

    const result = await authorizeMcpConnection({
      serverId: 'prototyper',
      endpoint: mock.mcpUrl,
      store: state,
      onAuthorizationUrl: async (authUrl) => {
        // Simulate owner approving in browser (follow the 302 to our loopback callback).
        const r = await fetch(authUrl.href, { redirect: 'manual' });
        assert.equal(r.status, 302);
        const location = r.headers.get('location');
        assert.ok(location?.startsWith('http://127.0.0.1:'));
        const cbRes = await fetch(location!);
        assert.equal(cbRes.status, 200);
      },
    });

    assert.equal(result.authorized, true);
    assert.equal(result.hasRefreshToken, true);
    assert.equal(mock.stats.registrations, 1);
    assert.equal(mock.stats.codeExchanges, 1);
    assert.equal(hasMcpCredential(state, 'prototyper', mock.mcpUrl), true);
    assert.equal(mcpAuthType(state, 'prototyper', mock.mcpUrl), 'oauth');

    const stored = readMcpOAuthState(state, 'prototyper', mock.mcpUrl);
    assert.ok(stored?.latestTokens?.access_token);
    assert.equal(stored?.codeVerifier, undefined, 'PKCE verifier must be cleared after exchange');
    assert.equal(JSON.stringify(result).includes(stored!.latestTokens!.access_token), false);

    // 1. Direct authenticated tool listing returns both server tools.
    const listed = await listMcpServerTools({ serverId: 'prototyper', endpoint: mock.mcpUrl, store: state });
    assert.deepEqual(
      listed.map((t) => t.name).sort(),
      ['delete_project', 'list_projects'],
    );

    // 2. Expire the access token and verify mcp_tool automatically refreshes and enforces allowlist.
    const oldToken = stored!.latestTokens!.access_token;
    mock.expireCurrentToken();
    const mcpTool = createMcpTool(state);
    const listRes = await mcpTool.execute!(
      { action: 'list', serverId: 'prototyper' },
      { taskId: 'list-1', conversationId: 1 } as any,
      ctx,
    );
    assert.equal(mock.stats.refreshes, 1);
    const refreshed = readMcpOAuthState(state, 'prototyper', mock.mcpUrl);
    assert.notEqual(refreshed?.latestTokens?.access_token, oldToken);
    const parsed = JSON.parse((listRes.output[0] as any).text);
    assert.deepEqual(
      parsed.tools.map((t: any) => t.name),
      ['list_projects'],
      'mcp_tool must still enforce Bob explicit allowlist',
    );

    // 3. When both access and refresh tokens are invalid, runtime fails cleanly asking for owner auth.
    mock.expireCurrentToken();
    mock.revokeRefreshToken();
    await assert.rejects(
      listMcpServerTools({ serverId: 'prototyper', endpoint: mock.mcpUrl, store: state }),
      /requires owner browser authorization/,
    );

    // 4. Endpoint binding: tokens stored for mock.mcpUrl must NOT be handed to a different endpoint.
    assert.equal(createMcpAuthProvider(state, 'prototyper', 'https://other.invalid/mcp'), undefined);
    clearMcpCredentials(state, 'prototyper');
    assert.equal(state.get(mcpOAuthKey('prototyper')), undefined);
  } finally {
    state.close();
    await mock.close();
  }
});

test('MCP OAuth rejects CSRF state mismatch and user denial without storing tokens', { timeout: 30000 }, async () => {
  const mock = await startMockOAuthMcpServer();
  const state = new State(mkdtempSync(join(process.env.TMPDIR!, 'bob-mcp-oauth-fail-')));
  try {
    // Case A: State mismatch on callback.
    await assert.rejects(
      authorizeMcpConnection({
        serverId: 'prototyper',
        endpoint: mock.mcpUrl,
        store: state,
        onAuthorizationUrl: async (authUrl) => {
          const redirectUri = authUrl.searchParams.get('redirect_uri')!;
          const badCb = new URL(redirectUri);
          badCb.searchParams.set('code', 'fake-code');
          badCb.searchParams.set('state', 'wrong-state');
          const res = await fetch(badCb.href);
          assert.equal(res.status, 400);
        },
      }),
      /state mismatch/,
    );
    assert.equal(hasMcpCredential(state, 'prototyper', mock.mcpUrl), false);

    // Case B: User denies authorization.
    await assert.rejects(
      authorizeMcpConnection({
        serverId: 'prototyper',
        endpoint: mock.mcpUrl,
        store: state,
        onAuthorizationUrl: async (authUrl) => {
          const redirectUri = authUrl.searchParams.get('redirect_uri')!;
          const deniedCb = new URL(redirectUri);
          deniedCb.searchParams.set('error', 'access_denied');
          deniedCb.searchParams.set('error_description', 'Owner declined');
          const res = await fetch(deniedCb.href);
          assert.equal(res.status, 400);
        },
      }),
      /access_denied/,
    );
    assert.equal(hasMcpCredential(state, 'prototyper', mock.mcpUrl), false);
  } finally {
    state.close();
    await mock.close();
  }
});

test('Static bearer MCP credentials remain preserved alongside OAuth support', () => {
  const state = new State(mkdtempSync(join(process.env.TMPDIR!, 'bob-mcp-bearer-')));
  try {
    state.set('mcpKey:legacy', 'static-secret');
    assert.equal(mcpAuthType(state, 'legacy', 'https://legacy.invalid/mcp'), 'bearer');
    const provider = createMcpAuthProvider(state, 'legacy', 'https://legacy.invalid/mcp');
    assert.ok(provider && 'token' in provider);
  } finally {
    state.close();
  }
});

test('MCP OAuth forwards RFC 9207 iss and supports AS requiring client_secret_post when token_endpoint_auth_method is omitted', { timeout: 30000 }, async () => {
  const mock = await startMockOAuthMcpServer({
    issParameterSupported: true,
    requireClientSecretPost: true,
  });
  const state = new State(mkdtempSync(join(process.env.TMPDIR!, 'bob-mcp-oauth-iss-')));
  try {
    const result = await authorizeMcpConnection({
      serverId: 'strict-as',
      endpoint: mock.mcpUrl,
      store: state,
      onAuthorizationUrl: async (authUrl) => {
        const r = await fetch(authUrl.href, { redirect: 'manual' });
        assert.equal(r.status, 302);
        const location = r.headers.get('location')!;
        assert.equal(new URL(location).searchParams.get('iss'), mock.baseUrl);
        const cbRes = await fetch(location);
        assert.equal(cbRes.status, 200);
      },
    });
    assert.equal(result.authorized, true);
    assert.equal(mock.stats.registrations, 1);
    assert.equal(mock.stats.codeExchanges, 1);
    const stored = readMcpOAuthState(state, 'strict-as', mock.mcpUrl);
    assert.equal(stored?.latestClient?.token_endpoint_auth_method, 'client_secret_post');
    assert.ok(stored?.latestClient?.client_secret);
  } finally {
    state.close();
    await mock.close();
  }
});

test('MCP OAuth skips DCR when BOB_CONNECTOR_<ID>_CLIENT_ID static client env vars are configured', { timeout: 30000 }, async () => {
  const mock = await startMockOAuthMcpServer({
    issParameterSupported: true,
    requireClientSecretPost: true,
    preRegisteredClient: { clientId: 'static-cid-1', clientSecret: 'static-csec-1' },
  });
  const state = new State(mkdtempSync(join(process.env.TMPDIR!, 'bob-mcp-oauth-static-')));
  const prevId = process.env.BOB_CONNECTOR_MY_APP_CLIENT_ID;
  const prevSecret = process.env.BOB_CONNECTOR_MY_APP_CLIENT_SECRET;
  process.env.BOB_CONNECTOR_MY_APP_CLIENT_ID = 'static-cid-1';
  process.env.BOB_CONNECTOR_MY_APP_CLIENT_SECRET = 'static-csec-1';
  try {
    const result = await authorizeMcpConnection({
      serverId: 'my-app',
      endpoint: mock.mcpUrl,
      store: state,
      onAuthorizationUrl: async (authUrl) => {
        assert.equal(authUrl.searchParams.get('client_id'), 'static-cid-1');
        const r = await fetch(authUrl.href, { redirect: 'manual' });
        assert.equal(r.status, 302);
        const cbRes = await fetch(r.headers.get('location')!);
        assert.equal(cbRes.status, 200);
      },
    });
    assert.equal(result.authorized, true);
    assert.equal(mock.stats.registrations, 0, 'DCR must be skipped for static client');
    assert.equal(mock.stats.codeExchanges, 1);
  } finally {
    if (prevId === undefined) delete process.env.BOB_CONNECTOR_MY_APP_CLIENT_ID;
    else process.env.BOB_CONNECTOR_MY_APP_CLIENT_ID = prevId;
    if (prevSecret === undefined) delete process.env.BOB_CONNECTOR_MY_APP_CLIENT_SECRET;
    else process.env.BOB_CONNECTOR_MY_APP_CLIENT_SECRET = prevSecret;
    state.close();
    await mock.close();
  }
});
