import type { McpConnectionConfig } from './interactive.js';
import { mcpAuthType, type McpCredentialStore } from './mcp-oauth.js';

export type ConnectorCategory = 'productivity' | 'coding' | 'design' | 'social' | 'other';

export type ConnectorAuthKind = 'oauth' | 'api_key' | 'none';

export type ConnectorCatalogEntry = {
  id: string;
  name: string;
  tagline: string;
  category: ConnectorCategory;
  featured?: boolean;
  endpoint: string;
  authKind: ConnectorAuthKind;
  keyLabel?: string;
  keyHint?: string;
  accentColor: string;
  iconKey: string;
  websiteUrl?: string;
};

export type ConnectorView = ConnectorCatalogEntry & {
  source: 'catalog' | 'custom';
  connected: boolean;
  configured: boolean;
  enabled: boolean;
  credentialPresent: boolean;
  authType: 'oauth' | 'bearer' | 'none';
  allowedTools: string[];
  pendingOAuth?: boolean;
};

export const CONNECTOR_CATALOG: readonly ConnectorCatalogEntry[] = [
  {
    id: 'notion',
    name: 'Notion',
    tagline: 'Search and update pages, docs, and databases',
    category: 'productivity',
    featured: true,
    endpoint: 'https://mcp.notion.com/mcp',
    authKind: 'oauth',
    keyLabel: 'Integration Token',
    keyHint: 'ntn_... or secret_...',
    accentColor: '#111827',
    iconKey: 'notion',
    websiteUrl: 'https://notion.so',
  },
  {
    id: 'github',
    name: 'GitHub',
    tagline: 'Inspect repos, issues, pull requests, and code',
    category: 'coding',
    featured: true,
    endpoint: 'https://api.githubcopilot.com/mcp/',
    authKind: 'api_key',
    keyLabel: 'Personal Access Token',
    keyHint: 'ghp_... or github_pat_...',
    accentColor: '#24292F',
    iconKey: 'github',
    websiteUrl: 'https://github.com',
  },
  {
    id: 'linear',
    name: 'Linear',
    tagline: 'Track issues, cycles, projects, and roadmaps',
    category: 'productivity',
    featured: true,
    endpoint: 'https://mcp.linear.app/mcp',
    authKind: 'oauth',
    keyLabel: 'API Key',
    keyHint: 'lin_api_...',
    accentColor: '#5E6AD2',
    iconKey: 'linear',
    websiteUrl: 'https://linear.app',
  },
  {
    id: 'dropbox',
    name: 'Dropbox',
    tagline: 'Browse and retrieve files from your Dropbox folders',
    category: 'productivity',
    featured: true,
    endpoint: 'https://mcp.dropbox.com/mcp',
    authKind: 'oauth',
    accentColor: '#0061FF',
    iconKey: 'dropbox',
    websiteUrl: 'https://dropbox.com',
  },
  {
    id: 'atlassian',
    name: 'Atlassian',
    tagline: 'Access Jira issues and Confluence knowledge pages',
    category: 'productivity',
    endpoint: 'https://mcp.atlassian.com/v1/mcp',
    authKind: 'oauth',
    accentColor: '#0052CC',
    iconKey: 'atlassian',
    websiteUrl: 'https://atlassian.com',
  },
  {
    id: 'todoist',
    name: 'Todoist',
    tagline: 'Manage tasks, projects, labels, and due dates',
    category: 'productivity',
    endpoint: 'https://ai.todoist.net/mcp',
    authKind: 'oauth',
    accentColor: '#E44332',
    iconKey: 'todoist',
    websiteUrl: 'https://todoist.com',
  },
  {
    id: 'intercom',
    name: 'Intercom',
    tagline: 'Search customer conversations, contacts, and help articles',
    category: 'productivity',
    endpoint: 'https://mcp.intercom.com/mcp',
    authKind: 'oauth',
    accentColor: '#1F8DED',
    iconKey: 'intercom',
    websiteUrl: 'https://intercom.com',
  },
  {
    id: 'paypal',
    name: 'PayPal',
    tagline: 'Inspect invoices, transactions, and payment activity',
    category: 'productivity',
    endpoint: 'https://mcp.paypal.com/mcp',
    authKind: 'oauth',
    accentColor: '#003087',
    iconKey: 'paypal',
    websiteUrl: 'https://paypal.com',
  },
  {
    id: 'context7',
    name: 'Context7',
    tagline: 'Up-to-date library documentation and code examples',
    category: 'coding',
    endpoint: 'https://mcp.context7.com/mcp',
    authKind: 'none',
    keyLabel: 'API Key (optional)',
    keyHint: 'ctx7sk-...',
    accentColor: '#10B981',
    iconKey: 'context7',
    websiteUrl: 'https://context7.com',
  },
  {
    id: 'cloudflare-docs',
    name: 'Cloudflare Docs',
    tagline: 'Search Cloudflare Workers, Pages, and platform docs',
    category: 'coding',
    endpoint: 'https://docs.mcp.cloudflare.com/mcp',
    authKind: 'none',
    accentColor: '#F38020',
    iconKey: 'cloudflare',
    websiteUrl: 'https://developers.cloudflare.com',
  },
  {
    id: 'sentry',
    name: 'Sentry',
    tagline: 'Investigate error traces, issues, and release health',
    category: 'coding',
    endpoint: 'https://mcp.sentry.dev/mcp',
    authKind: 'oauth',
    accentColor: '#362D59',
    iconKey: 'sentry',
    websiteUrl: 'https://sentry.io',
  },
  {
    id: 'supabase',
    name: 'Supabase',
    tagline: 'Query databases, manage tables, and inspect projects',
    category: 'coding',
    endpoint: 'https://mcp.supabase.com/mcp',
    authKind: 'oauth',
    accentColor: '#3ECF8E',
    iconKey: 'supabase',
    websiteUrl: 'https://supabase.com',
  },
  {
    id: 'vercel',
    name: 'Vercel',
    tagline: 'Inspect deployments, build logs, and project settings',
    category: 'coding',
    endpoint: 'https://mcp.vercel.com',
    authKind: 'oauth',
    accentColor: '#111827',
    iconKey: 'vercel',
    websiteUrl: 'https://vercel.com',
  },
  {
    id: 'neon',
    name: 'Neon',
    tagline: 'Manage serverless Postgres branches, schemas, and queries',
    category: 'coding',
    endpoint: 'https://mcp.neon.tech/mcp',
    authKind: 'oauth',
    accentColor: '#00E599',
    iconKey: 'neon',
    websiteUrl: 'https://neon.tech',
  },
  {
    id: 'posthog',
    name: 'PostHog',
    tagline: 'Explore product analytics, feature flags, and insights',
    category: 'coding',
    endpoint: 'https://mcp.posthog.com/mcp',
    authKind: 'oauth',
    accentColor: '#F54E00',
    iconKey: 'posthog',
    websiteUrl: 'https://posthog.com',
  },
  {
    id: 'figma',
    name: 'Figma',
    tagline: 'Inspect frames, design tokens, and component specs',
    category: 'design',
    endpoint: 'https://mcp.figma.com/mcp',
    authKind: 'oauth',
    accentColor: '#F24E1E',
    iconKey: 'figma',
    websiteUrl: 'https://figma.com',
  },
  {
    id: 'canva',
    name: 'Canva',
    tagline: 'Search, generate, and export Canva designs',
    category: 'design',
    endpoint: 'https://mcp.canva.com/mcp',
    authKind: 'oauth',
    accentColor: '#00C4CC',
    iconKey: 'canva',
    websiteUrl: 'https://canva.com',
  },
  {
    id: 'webflow',
    name: 'Webflow',
    tagline: 'Manage sites, CMS collections, and published pages',
    category: 'design',
    endpoint: 'https://mcp.webflow.com/mcp',
    authKind: 'oauth',
    accentColor: '#146EF5',
    iconKey: 'webflow',
    websiteUrl: 'https://webflow.com',
  },
];

const catalogById = new Map<string, ConnectorCatalogEntry>(
  CONNECTOR_CATALOG.map((entry) => [entry.id, entry]),
);

export function findCatalogConnector(id: string): ConnectorCatalogEntry | undefined {
  return catalogById.get(id);
}

export function buildConnectorViews(
  store: McpCredentialStore,
  connections: McpConnectionConfig[],
  pendingIds?: Set<string>,
): ConnectorView[] {
  const byId = new Map<string, McpConnectionConfig>(connections.map((c) => [c.id, c]));
  const views: ConnectorView[] = [];

  for (const entry of CONNECTOR_CATALOG) {
    const conn = byId.get(entry.id);
    const endpoint = conn?.endpoint ?? entry.endpoint;
    const configured = Boolean(conn);
    const enabled = conn?.enabled ?? false;
    const authType = mcpAuthType(store, entry.id, endpoint);
    const credentialPresent = authType !== 'none';
    const connected = configured && enabled && (entry.authKind === 'none' || credentialPresent);
    const pendingOAuth = pendingIds?.has(entry.id) ? true : undefined;

    views.push({
      ...entry,
      endpoint,
      source: 'catalog',
      connected,
      configured,
      enabled,
      credentialPresent,
      authType,
      allowedTools: conn?.allowedTools ?? [],
      ...(pendingOAuth ? { pendingOAuth } : {}),
    });
  }

  for (const conn of connections) {
    if (catalogById.has(conn.id)) continue;
    const authType = mcpAuthType(store, conn.id, conn.endpoint);
    const credentialPresent = authType !== 'none';
    const authKind: ConnectorAuthKind =
      authType === 'bearer' ? 'api_key' : authType === 'oauth' ? 'oauth' : 'none';
    const connected = conn.enabled && (authKind === 'none' || credentialPresent);
    const pendingOAuth = pendingIds?.has(conn.id) ? true : undefined;

    views.push({
      id: conn.id,
      name: conn.id,
      tagline: conn.endpoint,
      category: 'other',
      endpoint: conn.endpoint,
      authKind,
      accentColor: '#6B7280',
      iconKey: 'custom',
      source: 'custom',
      connected,
      configured: true,
      enabled: conn.enabled,
      credentialPresent,
      authType,
      allowedTools: conn.allowedTools,
      ...(pendingOAuth ? { pendingOAuth } : {}),
    });
  }

  return views;
}
