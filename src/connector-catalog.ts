import type { McpConnectionConfig } from './interactive.js';
import { mcpAuthType, type McpCredentialStore } from './mcp-oauth.js';

export type ConnectorCategory = 'productivity' | 'coding' | 'design' | 'automation' | 'other';

export type ConnectorAuthKind = 'oauth' | 'device_code' | 'api_key' | 'none';

export type ConnectorDeviceFlowConfig = {
  deviceAuthorizationEndpoint: string;
  tokenEndpoint: string;
  clientIdEnv: string;
  scope?: string;
};

export type PendingDeviceCodeInfo = {
  userCode: string;
  verificationUri: string;
  verificationUriComplete?: string;
  expiresAt: number;
  intervalSec: number;
};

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
  deviceFlow?: ConnectorDeviceFlowConfig;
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
  deviceCodeSupported?: boolean;
  deviceCodeReady?: boolean;
  pendingDeviceCode?: PendingDeviceCodeInfo;
};

export const CONNECTOR_CATALOG: readonly ConnectorCatalogEntry[] = [
  // Featured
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
    id: 'linear',
    name: 'Linear',
    tagline: 'Track issues, cycles, projects, and roadmaps',
    category: 'coding',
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
    tagline: 'Browse and retrieve files from your cloud folders',
    category: 'productivity',
    featured: true,
    endpoint: 'https://mcp.dropbox.com/mcp',
    authKind: 'oauth',
    accentColor: '#0061FF',
    iconKey: 'dropbox',
    websiteUrl: 'https://dropbox.com',
  },
  {
    id: 'canva',
    name: 'Canva',
    tagline: 'Search, create, and export visual designs',
    category: 'design',
    featured: true,
    endpoint: 'https://mcp.canva.com/mcp',
    authKind: 'oauth',
    accentColor: '#00C4CC',
    iconKey: 'canva',
    websiteUrl: 'https://canva.com',
  },

  // Productivity
  {
    id: 'atlassian',
    name: 'Atlassian',
    tagline: 'Access Jira issues and Confluence knowledge pages',
    category: 'productivity',
    endpoint: 'https://mcp.atlassian.com/v2/mcp',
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
    id: 'trello',
    name: 'Trello',
    tagline: 'Organize boards, lists, cards, and checklists',
    category: 'productivity',
    endpoint: 'https://mcp.trello.com/v1',
    authKind: 'oauth',
    accentColor: '#0052CC',
    iconKey: 'trello',
    websiteUrl: 'https://trello.com',
  },
  {
    id: 'clickup',
    name: 'ClickUp',
    tagline: 'Track workspace tasks, docs, sprints, and goals',
    category: 'productivity',
    endpoint: 'https://mcp.clickup.com/mcp',
    authKind: 'oauth',
    accentColor: '#7B68EE',
    iconKey: 'clickup',
    websiteUrl: 'https://clickup.com',
  },
  {
    id: 'monday',
    name: 'monday.com',
    tagline: 'Query project boards, items, and team workflows',
    category: 'productivity',
    endpoint: 'https://mcp.monday.com/mcp',
    authKind: 'oauth',
    accentColor: '#FF3D57',
    iconKey: 'monday',
    websiteUrl: 'https://monday.com',
  },
  {
    id: 'calendly',
    name: 'Calendly',
    tagline: 'Check scheduling links, availability, and booked events',
    category: 'productivity',
    endpoint: 'https://mcp.calendly.com',
    authKind: 'oauth',
    accentColor: '#006BFF',
    iconKey: 'calendly',
    websiteUrl: 'https://calendly.com',
  },
  {
    id: 'fastmail',
    name: 'Fastmail',
    tagline: 'Search, read, and organize email and calendars',
    category: 'productivity',
    endpoint: 'https://api.fastmail.com/mcp',
    authKind: 'oauth',
    accentColor: '#2E62C6',
    iconKey: 'fastmail',
    websiteUrl: 'https://fastmail.com',
  },
  {
    id: 'readwise',
    name: 'Readwise',
    tagline: 'Recall saved highlights, notes, and reading lists',
    category: 'productivity',
    endpoint: 'https://mcp2.readwise.io/mcp',
    authKind: 'oauth',
    accentColor: '#2563EB',
    iconKey: 'readwise',
    websiteUrl: 'https://readwise.io',
  },
  {
    id: 'evernote',
    name: 'Evernote',
    tagline: 'Find and manage notebooks, notes, and tags',
    category: 'productivity',
    endpoint: 'https://mcp.evernote.com/mcp',
    authKind: 'oauth',
    accentColor: '#00A82D',
    iconKey: 'evernote',
    websiteUrl: 'https://evernote.com',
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
    id: 'granola',
    name: 'Granola',
    tagline: 'Review structured meeting notes and action items',
    category: 'productivity',
    endpoint: 'https://mcp.granola.ai/mcp',
    authKind: 'oauth',
    accentColor: '#16A34A',
    iconKey: 'granola',
    websiteUrl: 'https://granola.ai',
  },
  {
    id: 'otter',
    name: 'Otter',
    tagline: 'Search meeting transcripts, summaries, and speakers',
    category: 'productivity',
    endpoint: 'https://mcp.otter.ai/mcp',
    authKind: 'oauth',
    accentColor: '#2563EB',
    iconKey: 'otter',
    websiteUrl: 'https://otter.ai',
  },
  {
    id: 'fireflies',
    name: 'Fireflies',
    tagline: 'Look up recorded calls, transcripts, and follow-ups',
    category: 'productivity',
    endpoint: 'https://api.fireflies.ai/mcp',
    authKind: 'oauth',
    accentColor: '#7C3AED',
    iconKey: 'fireflies',
    websiteUrl: 'https://fireflies.ai',
  },
  {
    id: 'ynab',
    name: 'YNAB',
    tagline: 'Inspect budgets, categories, accounts, and transactions',
    category: 'productivity',
    endpoint: 'https://api.ynab.com/mcp',
    authKind: 'oauth',
    accentColor: '#3B5EDA',
    iconKey: 'ynab',
    websiteUrl: 'https://ynab.com',
  },

  // Coding
  {
    id: 'github',
    name: 'GitHub',
    tagline: 'Inspect repos, issues, pull requests, and code',
    category: 'coding',
    endpoint: 'https://api.githubcopilot.com/mcp/',
    authKind: 'device_code',
    keyLabel: 'Personal Access Token',
    keyHint: 'ghp_... or github_pat_...',
    accentColor: '#24292F',
    iconKey: 'github',
    websiteUrl: 'https://github.com',
    deviceFlow: {
      deviceAuthorizationEndpoint: 'https://github.com/login/device/code',
      tokenEndpoint: 'https://github.com/login/oauth/access_token',
      clientIdEnv: 'BOB_GITHUB_CLIENT_ID',
      scope: 'read:user repo',
    },
  },
  {
    id: 'gitlab',
    name: 'GitLab',
    tagline: 'Browse projects, merge requests, issues, and pipelines',
    category: 'coding',
    endpoint: 'https://gitlab.com/api/v4/mcp',
    authKind: 'oauth',
    accentColor: '#FC6D26',
    iconKey: 'gitlab',
    websiteUrl: 'https://gitlab.com',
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
    id: 'cloudflare',
    name: 'Cloudflare',
    tagline: 'Manage Workers, KV, R2, DNS, and edge services',
    category: 'coding',
    endpoint: 'https://mcp.cloudflare.com/mcp',
    authKind: 'oauth',
    accentColor: '#F38020',
    iconKey: 'cloudflare',
    websiteUrl: 'https://cloudflare.com',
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
    id: 'netlify',
    name: 'Netlify',
    tagline: 'Inspect sites, deploys, functions, and environment vars',
    category: 'coding',
    endpoint: 'https://netlify-mcp.netlify.app/mcp',
    authKind: 'oauth',
    accentColor: '#00C7B7',
    iconKey: 'netlify',
    websiteUrl: 'https://netlify.com',
  },
  {
    id: 'railway',
    name: 'Railway',
    tagline: 'Check services, deployments, variables, and runtime logs',
    category: 'coding',
    endpoint: 'https://mcp.railway.com',
    authKind: 'oauth',
    accentColor: '#0B0D0E',
    iconKey: 'railway',
    websiteUrl: 'https://railway.com',
  },
  {
    id: 'postman',
    name: 'Postman',
    tagline: 'Explore API collections, specs, and environments',
    category: 'coding',
    endpoint: 'https://mcp.postman.com/mcp',
    authKind: 'oauth',
    accentColor: '#FF6C37',
    iconKey: 'postman',
    websiteUrl: 'https://postman.com',
  },
  {
    id: 'prisma',
    name: 'Prisma',
    tagline: 'Manage Prisma Postgres databases, migrations, and backups',
    category: 'coding',
    endpoint: 'https://mcp.prisma.io/mcp',
    authKind: 'oauth',
    accentColor: '#2D3748',
    iconKey: 'prisma',
    websiteUrl: 'https://prisma.io',
  },
  {
    id: 'datadog',
    name: 'Datadog',
    tagline: 'Query metrics, logs, traces, and monitor alerts',
    category: 'coding',
    endpoint: 'https://mcp.datadoghq.com/v1/mcp',
    authKind: 'oauth',
    accentColor: '#632CA6',
    iconKey: 'datadog',
    websiteUrl: 'https://datadoghq.com',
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
    id: 'deepwiki',
    name: 'DeepWiki',
    tagline: 'Read architecture guides and docs for public repos',
    category: 'coding',
    endpoint: 'https://mcp.deepwiki.com/mcp',
    authKind: 'none',
    accentColor: '#4F46E5',
    iconKey: 'deepwiki',
    websiteUrl: 'https://deepwiki.com',
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    tagline: 'Search models, datasets, Spaces, and research papers',
    category: 'coding',
    endpoint: 'https://huggingface.co/mcp',
    authKind: 'none',
    accentColor: '#FFD21E',
    iconKey: 'huggingface',
    websiteUrl: 'https://huggingface.co',
  },

  // Design
  {
    id: 'figma',
    name: 'Figma',
    tagline: 'Inspect frames, design tokens, and component specs',
    category: 'design',
    endpoint: 'https://mcp.figma.com/mcp',
    authKind: 'api_key',
    keyLabel: 'Personal Access Token',
    keyHint: 'figd_...',
    accentColor: '#F24E1E',
    iconKey: 'figma',
    websiteUrl: 'https://figma.com',
  },
  {
    id: 'miro',
    name: 'Miro',
    tagline: 'Read and collaborate on boards, diagrams, and stickies',
    category: 'design',
    endpoint: 'https://mcp.miro.com/',
    authKind: 'oauth',
    accentColor: '#050038',
    iconKey: 'miro',
    websiteUrl: 'https://miro.com',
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
  {
    id: 'wix',
    name: 'Wix',
    tagline: 'Build and update Wix sites, pages, and business tools',
    category: 'design',
    endpoint: 'https://mcp.wix.com/mcp',
    authKind: 'oauth',
    accentColor: '#0C6EFC',
    iconKey: 'wix',
    websiteUrl: 'https://wix.com',
  },
  {
    id: 'excalidraw',
    name: 'Excalidraw',
    tagline: 'Sketch diagrams, flowcharts, and whiteboard drawings',
    category: 'design',
    endpoint: 'https://mcp.excalidraw.com/mcp',
    authKind: 'none',
    accentColor: '#6965DB',
    iconKey: 'excalidraw',
    websiteUrl: 'https://excalidraw.com',
  },

  // Automation
  {
    id: 'stripe',
    name: 'Stripe',
    tagline: 'Inspect customers, invoices, subscriptions, and payments',
    category: 'automation',
    endpoint: 'https://mcp.stripe.com',
    authKind: 'oauth',
    accentColor: '#635BFF',
    iconKey: 'stripe',
    websiteUrl: 'https://stripe.com',
  },
  {
    id: 'paypal',
    name: 'PayPal',
    tagline: 'Inspect invoices, transactions, and payment activity',
    category: 'automation',
    endpoint: 'https://mcp.paypal.com/mcp',
    authKind: 'oauth',
    accentColor: '#003087',
    iconKey: 'paypal',
    websiteUrl: 'https://paypal.com',
  },
  {
    id: 'square',
    name: 'Square',
    tagline: 'Query catalog items, orders, customers, and payments',
    category: 'automation',
    endpoint: 'https://mcp.squareup.com/mcp',
    authKind: 'oauth',
    accentColor: '#111827',
    iconKey: 'square',
    websiteUrl: 'https://squareup.com',
  },
  {
    id: 'zapier',
    name: 'Zapier',
    tagline: 'Run connected Zaps and actions across thousands of apps',
    category: 'automation',
    endpoint: 'https://mcp.zapier.com/api/v1/connect',
    authKind: 'oauth',
    accentColor: '#FF4F00',
    iconKey: 'zapier',
    websiteUrl: 'https://zapier.com',
  },
  {
    id: 'make',
    name: 'Make',
    tagline: 'Trigger scenarios and inspect automated workflows',
    category: 'automation',
    endpoint: 'https://mcp.make.com/v2',
    authKind: 'oauth',
    accentColor: '#6D00CC',
    iconKey: 'make',
    websiteUrl: 'https://make.com',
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
  pendingDeviceCodes?: Map<string, PendingDeviceCodeInfo>,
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
    const deviceCodeSupported = Boolean(entry.deviceFlow);
    const deviceCodeReady = Boolean(
      entry.deviceFlow && process.env[entry.deviceFlow.clientIdEnv]?.trim(),
    );
    const pendingDeviceCode = pendingDeviceCodes?.get(entry.id);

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
      deviceCodeSupported,
      deviceCodeReady,
      ...(pendingOAuth ? { pendingOAuth } : {}),
      ...(pendingDeviceCode ? { pendingDeviceCode } : {}),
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
    const pendingDeviceCode = pendingDeviceCodes?.get(conn.id);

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
      ...(pendingDeviceCode ? { pendingDeviceCode } : {}),
    });
  }

  return views;
}
