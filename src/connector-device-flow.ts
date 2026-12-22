import type { PendingDeviceCodeInfo } from './connector-catalog.js';

export type StartConnectorDeviceFlowOptions = {
  serverId: string;
  endpoint: string;
  deviceAuthorizationEndpoint: string;
  tokenEndpoint: string;
  clientId: string;
  scope?: string;
  onAuthorized: (accessToken: string) => void | Promise<void>;
  fetchImpl?: typeof fetch;
};

type ActiveDeviceFlow = {
  serverId: string;
  endpoint: string;
  deviceCode: string;
  tokenEndpoint: string;
  clientId: string;
  info: PendingDeviceCodeInfo;
  intervalMs: number;
  consecutiveErrors: number;
  cancelled: boolean;
  timer?: ReturnType<typeof setTimeout>;
  onAuthorized: (accessToken: string) => void | Promise<void>;
  fetchFn: typeof fetch;
};

const MAX_ACTIVE_DEVICE_FLOWS = 32;
const DEFAULT_EXPIRES_IN_SEC = 900;
const MAX_EXPIRES_IN_SEC = 3600;
const DEFAULT_INTERVAL_SEC = 5;
const MIN_INTERVAL_SEC = 0.02;
const MAX_INTERVAL_SEC = 60;
const SLOW_DOWN_INCREMENT_MS = 5000;
const MAX_CONSECUTIVE_TRANSIENT_ERRORS = 10;

const activeFlows = new Map<string, ActiveDeviceFlow>();

function stopFlow(flow: ActiveDeviceFlow): void {
  flow.cancelled = true;
  if (flow.timer !== undefined) {
    clearTimeout(flow.timer);
    flow.timer = undefined;
  }
  if (activeFlows.get(flow.serverId) === flow) {
    activeFlows.delete(flow.serverId);
  }
}

function pruneExpiredFlows(now = Date.now()): void {
  for (const flow of activeFlows.values()) {
    if (flow.info.expiresAt <= now) {
      stopFlow(flow);
    }
  }
}

function scheduleNextPoll(flow: ActiveDeviceFlow): void {
  if (flow.cancelled || activeFlows.get(flow.serverId) !== flow) return;
  const remainingMs = flow.info.expiresAt - Date.now();
  if (remainingMs <= 0) {
    stopFlow(flow);
    return;
  }
  const delayMs = Math.min(flow.intervalMs, remainingMs);
  flow.timer = setTimeout(() => {
    flow.timer = undefined;
    void pollOnce(flow);
  }, delayMs);
  flow.timer.unref?.();
}

async function pollOnce(flow: ActiveDeviceFlow): Promise<void> {
  if (flow.cancelled || activeFlows.get(flow.serverId) !== flow) return;
  if (Date.now() >= flow.info.expiresAt) {
    stopFlow(flow);
    return;
  }

  try {
    const params = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      device_code: flow.deviceCode,
      client_id: flow.clientId,
    });
    const res = await flow.fetchFn(flow.tokenEndpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
      body: params.toString(),
    });

    if (flow.cancelled || activeFlows.get(flow.serverId) !== flow) return;

    const rawText = await res.text();
    let payload: Record<string, unknown> = {};
    try {
      payload = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    } catch {
      payload = {};
    }

    const accessToken =
      typeof payload.access_token === 'string' ? payload.access_token.trim() : '';
    if (accessToken) {
      stopFlow(flow);
      try {
        await flow.onAuthorized(accessToken);
      } catch {
        // Authorization callback errors are non-fatal to the background poller.
      }
      return;
    }

    const errorCode = typeof payload.error === 'string' ? payload.error : '';
    if (errorCode === 'authorization_pending') {
      flow.consecutiveErrors = 0;
      scheduleNextPoll(flow);
      return;
    }

    if (errorCode === 'slow_down') {
      flow.consecutiveErrors = 0;
      flow.intervalMs = Math.min(
        flow.intervalMs + SLOW_DOWN_INCREMENT_MS,
        MAX_INTERVAL_SEC * 1000,
      );
      flow.info = {
        ...flow.info,
        intervalSec: Math.max(1, Math.round(flow.intervalMs / 1000)),
      };
      scheduleNextPoll(flow);
      return;
    }

    if (
      errorCode === 'access_denied' ||
      errorCode === 'expired_token' ||
      errorCode === 'bad_verification_code' ||
      errorCode === 'incorrect_device_code' ||
      errorCode === 'invalid_client' ||
      errorCode === 'unsupported_grant_type'
    ) {
      stopFlow(flow);
      return;
    }

    // Transient server error or unexpected response: retry up to a bound.
    flow.consecutiveErrors += 1;
    if (flow.consecutiveErrors >= MAX_CONSECUTIVE_TRANSIENT_ERRORS) {
      stopFlow(flow);
      return;
    }
    scheduleNextPoll(flow);
  } catch {
    if (flow.cancelled || activeFlows.get(flow.serverId) !== flow) return;
    flow.consecutiveErrors += 1;
    if (flow.consecutiveErrors >= MAX_CONSECUTIVE_TRANSIENT_ERRORS) {
      stopFlow(flow);
      return;
    }
    scheduleNextPoll(flow);
  }
}

export async function startConnectorDeviceFlow(
  options: StartConnectorDeviceFlowOptions,
): Promise<PendingDeviceCodeInfo> {
  const fetchFn = options.fetchImpl ?? fetch;
  const params = new URLSearchParams({ client_id: options.clientId });
  if (options.scope?.trim()) {
    params.set('scope', options.scope.trim());
  }

  const res = await fetchFn(options.deviceAuthorizationEndpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body: params.toString(),
  });

  const rawText = await res.text();
  let payload: Record<string, unknown> = {};
  try {
    payload = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
  } catch {
    payload = {};
  }

  if (!res.ok) {
    const desc =
      (typeof payload.error_description === 'string' && payload.error_description) ||
      (typeof payload.error === 'string' && payload.error) ||
      `Device authorization request failed (${res.status})`;
    throw new Error(desc);
  }

  const deviceCode =
    typeof payload.device_code === 'string' ? payload.device_code.trim() : '';
  const userCode =
    typeof payload.user_code === 'string' ? payload.user_code.trim() : '';
  const verificationUri =
    typeof payload.verification_uri === 'string' ? payload.verification_uri.trim() : '';
  const verificationUriComplete =
    typeof payload.verification_uri_complete === 'string' &&
    payload.verification_uri_complete.trim().length > 0
      ? payload.verification_uri_complete.trim()
      : undefined;

  if (!deviceCode || !userCode || !verificationUri) {
    throw new Error(
      'Device authorization server returned an incomplete response (missing device_code, user_code, or verification_uri).',
    );
  }

  const rawExpiresIn = Number(payload.expires_in);
  const expiresInSec =
    Number.isFinite(rawExpiresIn) && rawExpiresIn > 0
      ? Math.min(rawExpiresIn, MAX_EXPIRES_IN_SEC)
      : DEFAULT_EXPIRES_IN_SEC;

  const rawInterval = Number(payload.interval);
  const intervalSec =
    Number.isFinite(rawInterval) && rawInterval > 0
      ? Math.max(MIN_INTERVAL_SEC, Math.min(rawInterval, MAX_INTERVAL_SEC))
      : DEFAULT_INTERVAL_SEC;

  const expiresAt = Date.now() + Math.round(expiresInSec * 1000);
  const info: PendingDeviceCodeInfo = {
    userCode,
    verificationUri,
    ...(verificationUriComplete ? { verificationUriComplete } : {}),
    expiresAt,
    intervalSec,
  };

  cancelConnectorDeviceFlow(options.serverId);
  pruneExpiredFlows();
  while (activeFlows.size >= MAX_ACTIVE_DEVICE_FLOWS) {
    const oldest = activeFlows.values().next().value;
    if (!oldest) break;
    stopFlow(oldest);
  }

  const flow: ActiveDeviceFlow = {
    serverId: options.serverId,
    endpoint: options.endpoint,
    deviceCode,
    tokenEndpoint: options.tokenEndpoint,
    clientId: options.clientId,
    info,
    intervalMs: Math.round(intervalSec * 1000),
    consecutiveErrors: 0,
    cancelled: false,
    onAuthorized: options.onAuthorized,
    fetchFn,
  };

  activeFlows.set(options.serverId, flow);
  scheduleNextPoll(flow);
  return { ...info };
}

export function getPendingConnectorDeviceCodes(): Map<string, PendingDeviceCodeInfo> {
  pruneExpiredFlows();
  const result = new Map<string, PendingDeviceCodeInfo>();
  for (const [serverId, flow] of activeFlows) {
    result.set(serverId, { ...flow.info });
  }
  return result;
}

export function cancelConnectorDeviceFlow(serverId: string): boolean {
  const flow = activeFlows.get(serverId);
  if (!flow) return false;
  stopFlow(flow);
  return true;
}

export function clearAllConnectorDeviceFlows(): void {
  for (const flow of [...activeFlows.values()]) {
    stopFlow(flow);
  }
  activeFlows.clear();
}
