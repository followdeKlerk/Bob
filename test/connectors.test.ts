import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { McpServer, createMcpHandler } from '@modelcontextprotocol/server';
import { z } from 'zod';
import {
  CONNECTOR_CATALOG,
  buildConnectorViews,
  type ConnectorCategory,
  type PendingDeviceCodeInfo,
} from '../src/connector-catalog.js';
import { clearAllConnectorDeviceFlows } from '../src/connector-device-flow.js';
import { McpConnection, validateMcpEndpoint, type McpConnectionConfig } from '../src/interactive.js';
import { mcpBearerKey, mcpOAuthKey, type McpCredentialStore } from '../src/mcp-oauth.js';
import { openRuntime } from '../src/runtime.js';
import { serve } from '../src/server.js';
import { State } from '../src/state.js';

function createMemoryStore(initial: Record<string, unknown> = {}): McpCredentialStore {
  const map = new Map<string, unknown>(Object.entries(initial));
  return {
    get<T>(key: string): T | undefined {
      return map.get(key) as T | undefined;
    },
    set(key: string, value: unknown) {
      map.set(key, value);
    },
    delete(key: string) {
      map.delete(key);
    },
  };
}

async function readBodyText(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

async function startSimpleMcpServer(opts: { expectedBearer?: string; tools?: string[] } = {}) {
  const toolNames = opts.tools ?? ['search_docs', 'fetch_item'];
  const handler = createMcpHandler(
    () => {
      const server = new McpServer({ name: 'Test Connector MCP', version: '1.0.0' });
      for (const name of toolNames) {
        server.registerTool(
          name,
          { description: `Tool ${name}`, inputSchema: z.object({}) },
          async () => ({ content: [{ type: 'text', text: `ok:${name}` }] }),
        );
      }
      return server;
    },
    { responseMode: 'json', keepAliveMs: 0 },
  );

  const httpServer = createServer(async (req, res) => {
    if (opts.expectedBearer && req.headers.authorization !== `Bearer ${opts.expectedBearer}`) {
      res.writeHead(401, { 'content-type': 'text/plain' });
      res.end('Unauthorized');
      return;
    }
    const addr = httpServer.address() as AddressInfo;
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (v === undefined) continue;
      for (const item of Array.isArray(v) ? v : [v]) headers.append(k, item);
    }
    const request = new Request(`http://127.0.0.1:${addr.port}/mcp`, {
      method: req.method,
      headers,
      ...(req.method === 'GET' || req.method === 'HEAD'
        ? {}
        : { body: new Uint8Array(Buffer.concat(chunks)) }),
    });
    const response = await handler.fetch(request);
    const body = Buffer.from(await response.arrayBuffer());
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(body);
  });

  httpServer.listen(0, '127.0.0.1');
  await once(httpServer, 'listening');
  const addr = httpServer.address() as AddressInfo;
  return {
    endpoint: `http://127.0.0.1:${addr.port}/mcp`,
    async close() {
      await handler.close();
      httpServer.closeAllConnections();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

async function startMockOAuthServer(opts: {
  omitRegistrationEndpoint?: boolean;
  issParameterSupported?: boolean;
  rejectRegistrationError?: { status?: number; error: string; error_description?: string };
} = {}) {
  const registeredClients = new Map<string, { redirectUris: string[] }>();
  const pendingCodes = new Map<string, { clientId: string; redirectUri: string; codeChallenge: string }>();
  let issuedAccessToken = '';
  let clientCounter = 0;

  const mcpHandler = createMcpHandler(
    () => {
      const server = new McpServer({ name: 'OAuth MCP', version: '1.0.0' });
      server.registerTool(
        'list_messages',
        { description: 'List messages', inputSchema: z.object({}) },
        async () => ({ content: [{ type: 'text', text: '[]' }] }),
      );
      return server;
    },
    { responseMode: 'json', keepAliveMs: 0 },
  );

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const url = new URL(req.url ?? '/', baseUrl);

    if (url.pathname === '/.well-known/oauth-protected-resource') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          resource: `${baseUrl}/mcp`,
          authorization_servers: [baseUrl],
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
          ...(opts.omitRegistrationEndpoint ? {} : { registration_endpoint: `${baseUrl}/oauth/register` }),
          response_types_supported: ['code'],
          grant_types_supported: ['authorization_code', 'refresh_token'],
          token_endpoint_auth_methods_supported: ['none'],
          code_challenge_methods_supported: ['S256'],
          ...(opts.issParameterSupported ? { authorization_response_iss_parameter_supported: true } : {}),
        }),
      );
      return;
    }

    if (url.pathname === '/oauth/register' && req.method === 'POST') {
      const payload = JSON.parse(await readBodyText(req));
      if (opts.rejectRegistrationError) {
        res.writeHead(opts.rejectRegistrationError.status ?? 400, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            error: opts.rejectRegistrationError.error,
            ...(opts.rejectRegistrationError.error_description
              ? { error_description: opts.rejectRegistrationError.error_description }
              : {}),
          }),
        );
        return;
      }
      const clientId = `client-${++clientCounter}`;
      registeredClients.set(clientId, { redirectUris: payload.redirect_uris ?? [] });
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          client_id: clientId,
          redirect_uris: payload.redirect_uris,
          grant_types: payload.grant_types,
          response_types: payload.response_types,
          token_endpoint_auth_method: 'none',
        }),
      );
      return;
    }

    if (url.pathname === '/oauth/authorize' && req.method === 'GET') {
      const clientId = url.searchParams.get('client_id') ?? '';
      const redirectUri = url.searchParams.get('redirect_uri') ?? '';
      const state = url.searchParams.get('state') ?? '';
      const codeChallenge = url.searchParams.get('code_challenge') ?? '';
      assert.ok(registeredClients.has(clientId));
      const code = `code-${randomBytes(8).toString('hex')}`;
      pendingCodes.set(code, { clientId, redirectUri, codeChallenge });
      const cb = new URL(redirectUri);
      cb.searchParams.set('code', code);
      if (state) cb.searchParams.set('state', state);
      if (opts.issParameterSupported) cb.searchParams.set('iss', baseUrl);
      res.writeHead(302, { location: cb.href });
      res.end();
      return;
    }

    if (url.pathname === '/oauth/token' && req.method === 'POST') {
      const params = new URLSearchParams(await readBodyText(req));
      const code = params.get('code') ?? '';
      const verifier = params.get('code_verifier') ?? '';
      const record = pendingCodes.get(code);
      if (!record) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_grant' }));
        return;
      }
      const expectedChallenge = createHash('sha256').update(verifier).digest('base64url');
      if (expectedChallenge !== record.codeChallenge) {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'invalid_grant' }));
        return;
      }
      pendingCodes.delete(code);
      issuedAccessToken = `access-${randomBytes(8).toString('hex')}`;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          access_token: issuedAccessToken,
          token_type: 'Bearer',
          expires_in: 3600,
          refresh_token: `refresh-${randomBytes(8).toString('hex')}`,
        }),
      );
      return;
    }

    if (url.pathname === '/mcp') {
      if (!issuedAccessToken || req.headers.authorization !== `Bearer ${issuedAccessToken}`) {
        res.writeHead(401, {
          'www-authenticate': `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`,
        });
        res.end('Unauthorized');
        return;
      }
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v === undefined) continue;
        for (const item of Array.isArray(v) ? v : [v]) headers.append(k, item);
      }
      const request = new Request(`${baseUrl}/mcp`, {
        method: req.method,
        headers,
        ...(req.method === 'GET' || req.method === 'HEAD'
          ? {}
          : { body: new Uint8Array(Buffer.concat(chunks)) }),
      });
      const response = await mcpHandler.fetch(request);
      const body = Buffer.from(await response.arrayBuffer());
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(body);
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const addr = server.address() as AddressInfo;
  return {
    endpoint: `http://127.0.0.1:${addr.port}/mcp`,
    async close() {
      await mcpHandler.close();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

test('CONNECTOR_CATALOG entries are valid and buildConnectorViews merges catalog and custom MCPs', () => {
  assert.equal(CONNECTOR_CATALOG.length, 43);
  const featuredIds = CONNECTOR_CATALOG.filter((c) => c.featured).map((c) => c.id);
  assert.deepEqual(featuredIds, ['notion', 'linear', 'dropbox', 'canva']);

  const categories = new Set<ConnectorCategory>(CONNECTOR_CATALOG.map((c) => c.category));
  assert.deepEqual(
    [...categories].sort(),
    ['automation', 'coding', 'design', 'productivity'],
  );

  const githubCatalog = CONNECTOR_CATALOG.find((c) => c.id === 'github')!;
  assert.equal(githubCatalog.authKind, 'device_code');
  assert.equal(githubCatalog.endpoint, 'https://api.githubcopilot.com/mcp/');
  assert.equal(githubCatalog.deviceFlow?.clientIdEnv, 'BOB_GITHUB_CLIENT_ID');

  const seenIds = new Set<string>();
  for (const entry of CONNECTOR_CATALOG) {
    assert.ok(!seenIds.has(entry.id), `duplicate catalog id: ${entry.id}`);
    seenIds.add(entry.id);
    assert.doesNotThrow(() => McpConnection.shape.id.parse(entry.id));
    const parsed = validateMcpEndpoint(entry.endpoint);
    assert.equal(parsed.protocol, 'https:');
    assert.ok(
      !entry.endpoint.includes('.mcp.claude.com'),
      `unexpected broken claude endpoint: ${entry.endpoint}`,
    );
  }

  const store = createMemoryStore({
    [mcpBearerKey('github')]: 'ghp_test_token',
    [mcpOAuthKey('notion')]: {
      endpoint: 'https://mcp.notion.com/mcp',
      latestTokens: { access_token: 'oauth_tok' },
    },
    [mcpBearerKey('my-custom')]: 'secret_custom',
  });

  const connections: McpConnectionConfig[] = [
    { id: 'github', endpoint: 'https://api.githubcopilot.com/mcp/', allowedTools: ['list_repos'], enabled: true },
    { id: 'notion', endpoint: 'https://mcp.notion.com/mcp', allowedTools: ['search'], enabled: false },
    { id: 'context7', endpoint: 'https://mcp.context7.com/mcp', allowedTools: ['query-docs'], enabled: true },
    { id: 'linear', endpoint: 'https://mcp.linear.app/mcp', allowedTools: [], enabled: true },
    { id: 'my-custom', endpoint: 'https://mcp.example.com/custom', allowedTools: ['ping'], enabled: true },
    { id: 'open-custom', endpoint: 'https://mcp.example.com/open', allowedTools: ['hello'], enabled: true },
  ];

  const prevClientId = process.env.BOB_GITHUB_CLIENT_ID;
  delete process.env.BOB_GITHUB_CLIENT_ID;
  try {
    const viewsWithoutEnv = buildConnectorViews(store, connections, new Set(['linear']));
    const ghWithoutEnv = viewsWithoutEnv.find((v) => v.id === 'github')!;
    assert.equal(ghWithoutEnv.deviceCodeSupported, true);
    assert.equal(ghWithoutEnv.deviceCodeReady, false);

    process.env.BOB_GITHUB_CLIENT_ID = 'test-gh-client-id';
    const pendingDeviceCodes = new Map<string, PendingDeviceCodeInfo>([
      [
        'github',
        {
          userCode: 'WXYZ-9876',
          verificationUri: 'https://github.com/login/device',
          expiresAt: Date.now() + 60_000,
          intervalSec: 5,
        },
      ],
    ]);

    const views = buildConnectorViews(store, connections, new Set(['linear']), pendingDeviceCodes);

    // Catalog items appear first, custom items appended at the end.
    assert.equal(views.length, CONNECTOR_CATALOG.length + 2);
    assert.equal(views[views.length - 2].id, 'my-custom');
    assert.equal(views[views.length - 1].id, 'open-custom');

    const github = views.find((v) => v.id === 'github')!;
    assert.equal(github.source, 'catalog');
    assert.equal(github.authKind, 'device_code');
    assert.equal(github.deviceCodeSupported, true);
    assert.equal(github.deviceCodeReady, true);
    assert.equal(github.pendingDeviceCode?.userCode, 'WXYZ-9876');
    assert.equal(github.configured, true);
    assert.equal(github.enabled, true);
    assert.equal(github.credentialPresent, true);
    assert.equal(github.authType, 'bearer');
    assert.equal(github.connected, true);
    assert.deepEqual(github.allowedTools, ['list_repos']);

    const notion = views.find((v) => v.id === 'notion')!;
    assert.equal(notion.configured, true);
    assert.equal(notion.enabled, false);
    assert.equal(notion.credentialPresent, true);
    assert.equal(notion.authType, 'oauth');
    assert.equal(notion.connected, false);
    assert.equal(notion.deviceCodeSupported, false);
    assert.equal(notion.deviceCodeReady, false);

    const context7 = views.find((v) => v.id === 'context7')!;
    assert.equal(context7.authKind, 'none');
    assert.equal(context7.authType, 'none');
    assert.equal(context7.credentialPresent, false);
    assert.equal(context7.connected, true);

    const linear = views.find((v) => v.id === 'linear')!;
    assert.equal(linear.configured, true);
    assert.equal(linear.enabled, true);
    assert.equal(linear.credentialPresent, false);
    assert.equal(linear.connected, false);
    assert.equal(linear.pendingOAuth, true);

    const figma = views.find((v) => v.id === 'figma')!;
    assert.equal(figma.authKind, 'api_key');
    assert.equal(figma.keyLabel, 'Personal Access Token');
    assert.equal(figma.keyHint, 'figd_...');
    assert.equal(figma.configured, false);
    assert.equal(figma.enabled, false);
    assert.equal(figma.connected, false);
    assert.equal(figma.authType, 'none');

    const custom = views.find((v) => v.id === 'my-custom')!;
    assert.equal(custom.source, 'custom');
    assert.equal(custom.category, 'other');
    assert.equal(custom.iconKey, 'custom');
    assert.equal(custom.accentColor, '#6B7280');
    assert.equal(custom.tagline, 'https://mcp.example.com/custom');
    assert.equal(custom.authType, 'bearer');
    assert.equal(custom.connected, true);

    const openCustom = views.find((v) => v.id === 'open-custom')!;
    assert.equal(openCustom.source, 'custom');
    assert.equal(openCustom.authKind, 'none');
    assert.equal(openCustom.connected, true);
  } finally {
    if (prevClientId === undefined) delete process.env.BOB_GITHUB_CLIENT_ID;
    else process.env.BOB_GITHUB_CLIENT_ID = prevClientId;
  }
});

test('connector HTTP endpoints manage API-key, open, tools, discovery, disconnect, and OAuth callbacks', { timeout: 25000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bob-connectors-http-'));
  const state = new State(dir);
  const runtime = await openRuntime(state);
  const app = await serve(state, { port: 0, runtime });
  const bearerMcp = await startSimpleMcpServer({ expectedBearer: 'secret-pat-123', tools: ['get_repo', 'list_issues'] });
  const openMcp = await startSimpleMcpServer({ tools: ['resolve_lib', 'query_docs'] });
  const oauthMcp = await startMockOAuthServer();

  const port = (app.server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  const device = state.pair(state.invite().token, 'Phone');
  const headers = {
    'content-type': 'application/json',
    authorization: `Bearer ${device.credential}`,
    'x-bob-backend': state.id,
  };

  try {
    // Auth fencing on authenticated routes.
    assert.equal((await fetch(`${base}/v1/connectors`)).status, 401);
    assert.equal(
      (await fetch(`${base}/v1/connectors`, { headers: { ...headers, 'x-bob-backend': randomUUID() } })).status,
      409,
    );

    // GET /v1/connectors returns catalog.
    const listRes = await fetch(`${base}/v1/connectors`, { headers });
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as { connectors: Array<{ id: string; connected: boolean }> };
    assert.equal(listJson.connectors.length, CONNECTOR_CATALOG.length);
    assert.ok(listJson.connectors.every((c) => !c.connected));

    // POST /v1/connectors/github/connect with API key + local mock MCP server.
    const connectKeyRes = await fetch(`${base}/v1/connectors/github/connect`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint: bearerMcp.endpoint, apiKey: 'secret-pat-123' }),
    });
    assert.equal(connectKeyRes.status, 200);
    const connectKeyJson = (await connectKeyRes.json()) as {
      status: string;
      connector: { id: string; connected: boolean; authType: string; allowedTools: string[] };
      discoveredTools?: Array<{ name: string }>;
    };
    assert.equal(connectKeyJson.status, 'connected');
    assert.equal(connectKeyJson.connector.connected, true);
    assert.equal(connectKeyJson.connector.authType, 'bearer');
    assert.deepEqual(connectKeyJson.connector.allowedTools, ['get_repo', 'list_issues']);
    assert.equal(connectKeyJson.discoveredTools?.length, 2);

    // POST /v1/connectors/context7/connect (open authKind: 'none' connector).
    const connectOpenRes = await fetch(`${base}/v1/connectors/context7/connect`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint: openMcp.endpoint }),
    });
    assert.equal(connectOpenRes.status, 200);
    const connectOpenJson = (await connectOpenRes.json()) as {
      status: string;
      connector: { id: string; connected: boolean; authType: string; allowedTools: string[] };
    };
    assert.equal(connectOpenJson.status, 'connected');
    assert.equal(connectOpenJson.connector.connected, true);
    assert.equal(connectOpenJson.connector.authType, 'none');
    assert.deepEqual(connectOpenJson.connector.allowedTools, ['resolve_lib', 'query_docs']);

    // POST /v1/connectors/github/discover returns tools + current allowedTools.
    const discoverRes = await fetch(`${base}/v1/connectors/github/discover`, {
      method: 'POST',
      headers,
    });
    assert.equal(discoverRes.status, 200);
    const discoverJson = (await discoverRes.json()) as {
      tools: Array<{ name: string }>;
      allowedTools: string[];
    };
    assert.deepEqual(discoverJson.tools.map((t) => t.name), ['get_repo', 'list_issues']);
    assert.deepEqual(discoverJson.allowedTools, ['get_repo', 'list_issues']);

    // PUT /v1/connectors/github/tools updates allowedTools and enabled.
    const toolsRes = await fetch(`${base}/v1/connectors/github/tools`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ allowedTools: ['get_repo'], enabled: true }),
    });
    assert.equal(toolsRes.status, 200);
    const toolsJson = (await toolsRes.json()) as {
      connector: { id: string; allowedTools: string[]; enabled: boolean; connected: boolean };
    };
    assert.deepEqual(toolsJson.connector.allowedTools, ['get_repo']);
    assert.equal(toolsJson.connector.enabled, true);
    assert.equal(toolsJson.connector.connected, true);

    // POST /v1/connectors/github/disconnect clears credentials and disables catalog connector.
    const disconnectRes = await fetch(`${base}/v1/connectors/github/disconnect`, {
      method: 'POST',
      headers,
    });
    assert.equal(disconnectRes.status, 200);
    const disconnectJson = (await disconnectRes.json()) as {
      status: string;
      connector: { id: string; connected: boolean; enabled: boolean; credentialPresent: boolean };
    };
    assert.equal(disconnectJson.status, 'disconnected');
    assert.equal(disconnectJson.connector.connected, false);
    assert.equal(disconnectJson.connector.enabled, false);
    assert.equal(disconnectJson.connector.credentialPresent, false);
    assert.equal(state.get(mcpBearerKey('github')), undefined);

    // Public OAuth callback rejects missing/invalid state without requiring auth.
    const missingStateRes = await fetch(`${base}/v1/connectors/oauth/callback`);
    assert.equal(missingStateRes.status, 400);
    assert.match(missingStateRes.headers.get('content-type') ?? '', /^text\/html/);
    assert.equal(
      missingStateRes.headers.get('content-security-policy'),
      "default-src 'none'; style-src 'unsafe-inline'",
    );

    const invalidStateRes = await fetch(`${base}/v1/connectors/oauth/callback?state=bogus&code=123`);
    assert.equal(invalidStateRes.status, 400);
    const invalidHtml = await invalidStateRes.text();
    assert.match(invalidHtml, /expired/i);

    // End-to-end OAuth redirect + callback flow + single-use state enforcement.
    const beginOAuthRes = await fetch(`${base}/v1/connectors/linear/connect`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint: oauthMcp.endpoint }),
    });
    assert.equal(beginOAuthRes.status, 200);
    const beginOAuthJson = (await beginOAuthRes.json()) as {
      status: string;
      authorizationUrl: string;
      connector: { id: string; pendingOAuth?: boolean; connected: boolean };
    };
    assert.equal(beginOAuthJson.status, 'authorize');
    assert.equal(beginOAuthJson.connector.pendingOAuth, true);
    assert.equal(beginOAuthJson.connector.connected, false);

    // Follow mock IdP authorize -> redirect to /v1/connectors/oauth/callback (no auth headers).
    const idpRes = await fetch(beginOAuthJson.authorizationUrl, { redirect: 'manual' });
    assert.equal(idpRes.status, 302);
    const callbackUrl = idpRes.headers.get('location')!;
    assert.ok(callbackUrl.startsWith(`${base}/v1/connectors/oauth/callback`));

    const callbackRes = await fetch(callbackUrl);
    assert.equal(callbackRes.status, 200);
    assert.equal(
      callbackRes.headers.get('content-security-policy'),
      "default-src 'none'; style-src 'unsafe-inline'",
    );
    const callbackHtml = await callbackRes.text();
    assert.match(callbackHtml, /Linear connected/);

    // Replaying the same callback state must fail (single-use).
    const replayRes = await fetch(callbackUrl);
    assert.equal(replayRes.status, 400);

    // Verify linear is now connected with OAuth and auto-discovered tools.
    const afterListRes = await fetch(`${base}/v1/connectors`, { headers });
    const afterList = (await afterListRes.json()) as {
      connectors: Array<{ id: string; connected: boolean; authType: string; allowedTools: string[]; pendingOAuth?: boolean }>;
    };
    const linearView = afterList.connectors.find((c) => c.id === 'linear')!;
    assert.equal(linearView.connected, true);
    assert.equal(linearView.authType, 'oauth');
    assert.equal(linearView.pendingOAuth, undefined);
    assert.deepEqual(linearView.allowedTools, ['list_messages']);

    // DCR-unsupported OAuth server returns friendly 400 error.
    const noDcrMcp = await startMockOAuthServer({ omitRegistrationEndpoint: true });
    try {
      const noDcrRes = await fetch(`${base}/v1/connectors/dropbox/connect`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ endpoint: noDcrMcp.endpoint }),
      });
      assert.equal(noDcrRes.status, 400);
      const noDcrJson = (await noDcrRes.json()) as { error: string };
      assert.equal(
        noDcrJson.error,
        'This server does not support automatic OAuth sign-in. Use an API token instead.',
      );
    } finally {
      await noDcrMcp.close();
    }

    // Unreachable endpoint returns friendly 502 error.
    const closedServer = createServer();
    closedServer.listen(0, '127.0.0.1');
    await once(closedServer, 'listening');
    const closedPort = (closedServer.address() as AddressInfo).port;
    await new Promise<void>((resolve) => closedServer.close(() => resolve()));

    const unreachableRes = await fetch(`${base}/v1/connectors/figma/connect`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint: `http://127.0.0.1:${closedPort}/mcp` }),
    });
    assert.equal(unreachableRes.status, 502);
    const unreachableJson = (await unreachableRes.json()) as { error: string };
    assert.equal(
      unreachableJson.error,
      'Could not reach the connector server. Check the endpoint URL or try again.',
    );

    // Error callback escapes HTML safely.
    const beginErrOAuth = await fetch(`${base}/v1/connectors/notion/connect`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint: oauthMcp.endpoint }),
    });
    const beginErrJson = (await beginErrOAuth.json()) as { authorizationUrl: string };
    const authState = new URL(beginErrJson.authorizationUrl).searchParams.get('state')!;
    const errCbRes = await fetch(
      `${base}/v1/connectors/oauth/callback?state=${encodeURIComponent(authState)}&error=access_denied&error_description=${encodeURIComponent('<script>alert(1)</script>')}`,
    );
    assert.equal(errCbRes.status, 400);
    const errCbHtml = await errCbRes.text();
    assert.ok(!errCbHtml.includes('<script>'));
    assert.ok(errCbHtml.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  } finally {
    await oauthMcp.close();
    await openMcp.close();
    await bearerMcp.close();
    await app.close();
    state.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('RFC 8628 Device Code flow transitions connector from pendingDeviceCode to connected and supports cancel', { timeout: 25000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bob-connectors-device-'));
  const state = new State(dir);
  const runtime = await openRuntime(state);
  const bearerMcp = await startSimpleMcpServer({
    expectedBearer: 'gho_device_flow_token_999',
    tools: ['list_repos', 'get_pull_request'],
  });

  let tokenPollCount = 0;
  let alwaysPending = false;
  const mockDeviceServer = createServer(async (req, res) => {
    const addr = mockDeviceServer.address() as AddressInfo;
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${addr.port}`);
    if (url.pathname === '/device/code' && req.method === 'POST') {
      const params = new URLSearchParams(await readBodyText(req));
      assert.equal(params.get('client_id'), 'test-device-client-id');
      assert.equal(params.get('scope'), 'read:user repo');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          device_code: 'dev-code-abc123',
          user_code: 'ABCD-1234',
          verification_uri: 'https://github.com/login/device',
          verification_uri_complete: 'https://github.com/login/device?user_code=ABCD-1234',
          expires_in: 600,
          interval: 0.05,
        }),
      );
      return;
    }

    if (url.pathname === '/token' && req.method === 'POST') {
      const params = new URLSearchParams(await readBodyText(req));
      assert.equal(params.get('grant_type'), 'urn:ietf:params:oauth:grant-type:device_code');
      assert.equal(params.get('device_code'), 'dev-code-abc123');
      assert.equal(params.get('client_id'), 'test-device-client-id');
      tokenPollCount += 1;
      if (alwaysPending || tokenPollCount === 1) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'authorization_pending' }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          access_token: 'gho_device_flow_token_999',
          token_type: 'bearer',
          scope: 'read:user repo',
        }),
      );
      return;
    }

    res.writeHead(404);
    res.end('Not found');
  });

  mockDeviceServer.listen(0, '127.0.0.1');
  await once(mockDeviceServer, 'listening');
  const mockDeviceBase = `http://127.0.0.1:${(mockDeviceServer.address() as AddressInfo).port}`;

  const app = await serve(state, {
    port: 0,
    runtime,
    deviceFlowEndpoints: {
      github: {
        deviceAuthorizationEndpoint: `${mockDeviceBase}/device/code`,
        tokenEndpoint: `${mockDeviceBase}/token`,
      },
    },
  });

  const port = (app.server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  const device = state.pair(state.invite().token, 'Phone');
  const headers = {
    'content-type': 'application/json',
    authorization: `Bearer ${device.credential}`,
    'x-bob-backend': state.id,
  };

  const prevClientId = process.env.BOB_GITHUB_CLIENT_ID;
  delete process.env.BOB_GITHUB_CLIENT_ID;

  try {
    // Missing BOB_GITHUB_CLIENT_ID returns 400 with helpful guidance.
    const unconfiguredRes = await fetch(`${base}/v1/connectors/github/connect`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint: bearerMcp.endpoint }),
    });
    assert.equal(unconfiguredRes.status, 400);
    const unconfiguredJson = (await unconfiguredRes.json()) as { error: string };
    assert.equal(
      unconfiguredJson.error,
      'Device code sign-in is not configured on this server (BOB_GITHUB_CLIENT_ID). Use an API token instead.',
    );

    // Configure client ID and start device flow.
    process.env.BOB_GITHUB_CLIENT_ID = 'test-device-client-id';

    const startRes = await fetch(`${base}/v1/connectors/github/connect`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint: bearerMcp.endpoint, mode: 'device_code' }),
    });
    assert.equal(startRes.status, 200);
    const startJson = (await startRes.json()) as {
      status: string;
      userCode: string;
      verificationUri: string;
      verificationUriComplete?: string;
      expiresAt: number;
      intervalSec: number;
      connector: {
        id: string;
        connected: boolean;
        deviceCodeReady?: boolean;
        pendingDeviceCode?: PendingDeviceCodeInfo;
      };
    };
    assert.equal(startJson.status, 'device_code');
    assert.equal(startJson.userCode, 'ABCD-1234');
    assert.equal(startJson.verificationUri, 'https://github.com/login/device');
    assert.equal(
      startJson.verificationUriComplete,
      'https://github.com/login/device?user_code=ABCD-1234',
    );
    assert.equal(startJson.connector.connected, false);
    assert.equal(startJson.connector.deviceCodeReady, true);
    assert.equal(startJson.connector.pendingDeviceCode?.userCode, 'ABCD-1234');

    // Poll GET /v1/connectors until background poller completes authorization.
    let finalGithub:
      | {
          id: string;
          connected: boolean;
          authType: string;
          allowedTools: string[];
          pendingDeviceCode?: PendingDeviceCodeInfo;
        }
      | undefined;
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const listRes = await fetch(`${base}/v1/connectors`, { headers });
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as {
        connectors: Array<{
          id: string;
          connected: boolean;
          authType: string;
          allowedTools: string[];
          pendingDeviceCode?: PendingDeviceCodeInfo;
        }>;
      };
      const gh = listJson.connectors.find((c) => c.id === 'github');
      if (gh?.connected && gh.allowedTools.length > 0) {
        finalGithub = gh;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }

    assert.ok(finalGithub, 'expected github connector to transition to connected');
    assert.equal(finalGithub.connected, true);
    assert.equal(finalGithub.authType, 'bearer');
    assert.equal(finalGithub.pendingDeviceCode, undefined);
    assert.deepEqual(finalGithub.allowedTools, ['list_repos', 'get_pull_request']);
    assert.equal(state.get(mcpBearerKey('github')), 'gho_device_flow_token_999');
    assert.ok(tokenPollCount >= 2, `expected at least 2 token polls, got ${tokenPollCount}`);

    // Verify POST /v1/connectors/github/device-cancel cancels an in-flight device flow.
    alwaysPending = true;
    const startCancelRes = await fetch(`${base}/v1/connectors/github/connect`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint: bearerMcp.endpoint, mode: 'device_code' }),
    });
    assert.equal(startCancelRes.status, 200);

    const cancelRes = await fetch(`${base}/v1/connectors/github/device-cancel`, {
      method: 'POST',
      headers,
    });
    assert.equal(cancelRes.status, 200);
    const cancelJson = (await cancelRes.json()) as {
      cancelled: boolean;
      connector: { pendingDeviceCode?: PendingDeviceCodeInfo } | null;
    };
    assert.equal(cancelJson.cancelled, true);
    assert.equal(cancelJson.connector?.pendingDeviceCode, undefined);
  } finally {
    clearAllConnectorDeviceFlows();
    if (prevClientId === undefined) delete process.env.BOB_GITHUB_CLIENT_ID;
    else process.env.BOB_GITHUB_CLIENT_ID = prevClientId;
    await app.close();
    mockDeviceServer.closeAllConnections();
    await new Promise<void>((resolve) => mockDeviceServer.close(() => resolve()));
    await bearerMcp.close();
    state.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OAuth loopback redirectUrl + POST /v1/connectors/oauth/exchange + RFC 9207 iss + registration error surfacing', { timeout: 25000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bob-connectors-loopback-'));
  const state = new State(dir);
  const runtime = await openRuntime(state);
  const app = await serve(state, { port: 0, runtime });
  const issOAuthMcp = await startMockOAuthServer({ issParameterSupported: true });
  const badRedirectMcp = await startMockOAuthServer({
    rejectRegistrationError: {
      status: 400,
      error: 'invalid_redirect_uri',
      error_description: 'Redirect URI must be loopback or HTTPS',
    },
  });
  const regNotSupportedMcp = await startMockOAuthServer({
    rejectRegistrationError: {
      status: 400,
      error: 'registration_not_supported',
      error_description: 'Dynamic registration disabled',
    },
  });

  const port = (app.server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  const device = state.pair(state.invite().token, 'Phone');
  const headers = {
    'content-type': 'application/json',
    authorization: `Bearer ${device.credential}`,
    'x-bob-backend': state.id,
  };

  try {
    // 1. Reject invalid / non-loopback redirectUrl values with 400.
    for (const badRedirect of [
      'https://evil.example:443/callback',
      'http://127.0.0.1/callback',
      'http://127.0.0.1:12345/other',
      'http://127.0.0.1:12345/callback?foo=1',
      'http://127.0.0.1:12345/callback#frag',
      'http://user:pass@127.0.0.1:12345/callback',
      'not-a-url',
    ]) {
      const badRes = await fetch(`${base}/v1/connectors/notion/connect`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ endpoint: issOAuthMcp.endpoint, redirectUrl: badRedirect }),
      });
      assert.equal(badRes.status, 400, `expected 400 for redirectUrl=${badRedirect}`);
      const badJson = (await badRes.json()) as { error: string };
      assert.equal(badJson.error, 'Invalid loopback redirectUrl');
    }

    // 2. Unauthenticated POST /v1/connectors/oauth/exchange is rejected with 401.
    const unauthExchange = await fetch(`${base}/v1/connectors/oauth/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state: 'abc', code: 'def' }),
    });
    assert.equal(unauthExchange.status, 401);

    // 3. Valid loopback redirectUrl + RFC 9207 iss validation failure when wrong iss is supplied.
    const loopbackRedirect = 'http://127.0.0.1:43210/callback';
    const beginBadIss = await fetch(`${base}/v1/connectors/notion/connect`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint: issOAuthMcp.endpoint, redirectUrl: loopbackRedirect }),
    });
    assert.equal(beginBadIss.status, 200);
    const beginBadIssJson = (await beginBadIss.json()) as { status: string; authorizationUrl: string };
    assert.equal(beginBadIssJson.status, 'authorize');
    assert.equal(new URL(beginBadIssJson.authorizationUrl).searchParams.get('redirect_uri'), loopbackRedirect);

    const idpBadIss = await fetch(beginBadIssJson.authorizationUrl, { redirect: 'manual' });
    assert.equal(idpBadIss.status, 302);
    const cbBadIssUrl = new URL(idpBadIss.headers.get('location')!);
    assert.equal(`${cbBadIssUrl.origin}${cbBadIssUrl.pathname}`, loopbackRedirect);
    assert.ok(cbBadIssUrl.searchParams.get('iss'), 'mock AS must include iss');

    const wrongIssRes = await fetch(`${base}/v1/connectors/oauth/exchange`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        state: cbBadIssUrl.searchParams.get('state'),
        code: cbBadIssUrl.searchParams.get('code'),
        iss: 'https://wrong-issuer.invalid',
      }),
    });
    assert.equal(wrongIssRes.status, 400);

    // 4. Valid loopback redirectUrl + POST /v1/connectors/oauth/exchange with matching iss succeeds.
    const beginRes = await fetch(`${base}/v1/connectors/notion/connect`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint: issOAuthMcp.endpoint, redirectUrl: loopbackRedirect }),
    });
    assert.equal(beginRes.status, 200);
    const beginJson = (await beginRes.json()) as { status: string; authorizationUrl: string };
    assert.equal(beginJson.status, 'authorize');

    const idpRes = await fetch(beginJson.authorizationUrl, { redirect: 'manual' });
    assert.equal(idpRes.status, 302);
    const cbUrl = new URL(idpRes.headers.get('location')!);
    const exchangeState = cbUrl.searchParams.get('state')!;
    const exchangeCode = cbUrl.searchParams.get('code')!;
    const exchangeIss = cbUrl.searchParams.get('iss')!;

    const exchangeRes = await fetch(`${base}/v1/connectors/oauth/exchange`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        state: exchangeState,
        code: exchangeCode,
        iss: exchangeIss,
      }),
    });
    assert.equal(exchangeRes.status, 200);
    const exchangeJson = (await exchangeRes.json()) as {
      status: string;
      serverId: string;
      connector: { id: string; connected: boolean; authType: string; allowedTools: string[]; pendingOAuth?: boolean };
    };
    assert.equal(exchangeJson.status, 'connected');
    assert.equal(exchangeJson.serverId, 'notion');
    assert.equal(exchangeJson.connector.id, 'notion');
    assert.equal(exchangeJson.connector.connected, true);
    assert.equal(exchangeJson.connector.authType, 'oauth');
    assert.equal(exchangeJson.connector.pendingOAuth, undefined);
    assert.deepEqual(exchangeJson.connector.allowedTools, ['list_messages']);

    // 5. OAuth error reported to POST /v1/connectors/oauth/exchange consumes state and returns 400.
    const beginCancel = await fetch(`${base}/v1/connectors/canva/connect`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint: issOAuthMcp.endpoint, redirectUrl: loopbackRedirect }),
    });
    const beginCancelJson = (await beginCancel.json()) as { authorizationUrl: string };
    const cancelState = new URL(beginCancelJson.authorizationUrl).searchParams.get('state')!;
    const errExchange = await fetch(`${base}/v1/connectors/oauth/exchange`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        state: cancelState,
        error: 'access_denied',
        errorDescription: 'User cancelled consent',
      }),
    });
    assert.equal(errExchange.status, 400);
    const errExchangeJson = (await errExchange.json()) as { error: string };
    assert.equal(errExchangeJson.error, 'User cancelled consent');

    // 6. invalid_redirect_uri from DCR is NOT masked as "does not support automatic OAuth sign-in".
    const invalidRedirectRes = await fetch(`${base}/v1/connectors/miro/connect`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint: badRedirectMcp.endpoint }),
    });
    assert.equal(invalidRedirectRes.status, 422);
    const invalidRedirectJson = (await invalidRedirectRes.json()) as { error: string };
    assert.ok(
      !invalidRedirectJson.error.includes('does not support automatic OAuth sign-in'),
      `unexpectedly masked error: ${invalidRedirectJson.error}`,
    );
    assert.match(invalidRedirectJson.error, /invalid_redirect_uri/);
    assert.match(invalidRedirectJson.error, /Redirect URI must be loopback or HTTPS/);

    // 7. registration_not_supported from DCR still maps to the friendly 400 message.
    const regNotSupportedRes = await fetch(`${base}/v1/connectors/webflow/connect`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ endpoint: regNotSupportedMcp.endpoint }),
    });
    assert.equal(regNotSupportedRes.status, 400);
    const regNotSupportedJson = (await regNotSupportedRes.json()) as { error: string };
    assert.equal(
      regNotSupportedJson.error,
      'This server does not support automatic OAuth sign-in. Use an API token instead.',
    );
  } finally {
    await regNotSupportedMcp.close();
    await badRedirectMcp.close();
    await issOAuthMcp.close();
    await app.close();
    state.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
