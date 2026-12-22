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
    id: 'gmail',
    name: 'Gmail',
    tagline: 'Search, read, draft, and organize email threads',
    category: 'productivity',
    featured: true,
    endpoint: 'https://gmail.mcp.claude.com/mcp',
    authKind: 'oauth',
    accentColor: '#EA4335',
    iconKey: 'gmail',
    websiteUrl: 'https://mail.google.com',
  },
  {
    id: 'github',
    name: 'GitHub',
    tagline: 'Inspect repos, issues, pull requests, and code',
    category: 'coding',
    featured: true,
    endpoint: 'https://api.githubcopilot.com/mcp/',
    authKind: 'oauth',
    keyLabel: 'Personal Access Token',
    keyHint: 'ghp_... or github_pat_...',
    accentColor: '#24292F',
    iconKey: 'github',
    websiteUrl: 'https://github.com',
  },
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
    id: 'google-calendar',
    name: 'Google Calendar',
    tagline: 'Check availability, view schedules, and create events',
    category: 'productivity',
    featured: true,
    endpoint: 'https://gcal.mcp.claude.com/mcp',
    authKind: 'oauth',
    accentColor: '#4285F4',
    iconKey: 'google-calendar',
    websiteUrl: 'https://calendar.google.com',
  },
  {
    id: 'google-drive',
    name: 'Google Drive',
    tagline: 'Find and read files stored across your Drive',
    category: 'productivity',
    endpoint: 'https://gdrive.mcp.claude.com/mcp',
    authKind: 'oauth',
    accentColor: '#0F9D58',
    iconKey: 'google-drive',
    websiteUrl: 'https://drive.google.com',
  },
  {
    id: 'google-sheets',
    name: 'Google Sheets',
    tagline: 'Read, analyze, and update spreadsheet data',
    category: 'productivity',
    endpoint: 'https://gsheets.mcp.claude.com/mcp',
    authKind: 'oauth',
    accentColor: '#34A853',
    iconKey: 'google-sheets',
    websiteUrl: 'https://sheets.google.com',
  },
  {
    id: 'google-docs',
    name: 'Google Docs',
    tagline: 'Read, draft, and edit collaborative documents',
    category: 'productivity',
    endpoint: 'https://gdocs.mcp.claude.com/mcp',
    authKind: 'oauth',
    accentColor: '#4285F4',
    iconKey: 'google-docs',
    websiteUrl: 'https://docs.google.com',
  },
  {
    id: 'outlook-mail',
    name: 'Outlook Mail',
    tagline: 'Read, search, and draft Microsoft Outlook email',
    category: 'productivity',
    endpoint: 'https://outlook.mcp.claude.com/mcp',
    authKind: 'oauth',
    accentColor: '#0078D4',
    iconKey: 'outlook-mail',
    websiteUrl: 'https://outlook.live.com',
  },
  {
    id: 'dropbox',
    name: 'Dropbox',
    tagline: 'Browse and retrieve files from your Dropbox folders',
    category: 'productivity',
    endpoint: 'https://mcp.dropbox.com/mcp',
    authKind: 'oauth',
    accentColor: '#0061FF',
    iconKey: 'dropbox',
    websiteUrl: 'https://dropbox.com',
  },
  {
    id: 'zoom',
    name: 'Zoom',
    tagline: 'Manage meetings, recordings, and transcripts',
    category: 'productivity',
    endpoint: 'https://mcp.zoom.us/mcp',
    authKind: 'oauth',
    accentColor: '#2D8CFF',
    iconKey: 'zoom',
    websiteUrl: 'https://zoom.us',
  },
  {
    id: 'slack',
    name: 'Slack',
    tagline: 'Read channels, search threads, and post updates',
    category: 'productivity',
    endpoint: 'https://mcp.slack.com/mcp',
    authKind: 'oauth',
    keyLabel: 'Bot or User Token',
    keyHint: 'xoxb-... or xoxp-...',
    accentColor: '#4A154B',
    iconKey: 'slack',
    websiteUrl: 'https://slack.com',
  },
  {
    id: 'linear',
    name: 'Linear',
    tagline: 'Track issues, cycles, projects, and roadmaps',
    category: 'productivity',
    endpoint: 'https://mcp.linear.app/mcp',
    authKind: 'oauth',
    keyLabel: 'API Key',
    keyHint: 'lin_api_...',
    accentColor: '#5E6AD2',
    iconKey: 'linear',
    websiteUrl: 'https://linear.app',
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
    id: 'facebook',
    name: 'Facebook',
    tagline: 'Inspect Facebook pages, campaigns, and ad insights',
    category: 'social',
    endpoint: 'https://mcp.facebook.com/ads',
    authKind: 'oauth',
    accentColor: '#1877F2',
    iconKey: 'facebook',
    websiteUrl: 'https://facebook.com',
  },
  {
    id: 'instagram',
    name: 'Instagram',
    tagline: 'Manage Instagram posts, insights, and messages',
    category: 'social',
    endpoint: 'https://mcp.instagram.com/mcp',
    authKind: 'oauth',
    accentColor: '#E1306C',
    iconKey: 'instagram',
    websiteUrl: 'https://instagram.com',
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
