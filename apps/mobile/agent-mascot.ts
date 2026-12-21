export const MASCOT_BODIES = ['blob', 'bot', 'cat', 'ghost', 'sprout', 'owl', 'frog', 'egg', 'mailbot'] as const;
export const MASCOT_EYES = ['dots', 'visor', 'happy', 'glasses', 'sleepy', 'focused'] as const;
export const MASCOT_HATS = ['none', 'antenna', 'beanie', 'leaf', 'headphones', 'crown', 'wizard', 'hardhat', 'envelope'] as const;
export const MASCOT_PALETTES = ['terracotta', 'sage', 'cobalt', 'amber', 'plum', 'silver', 'ink'] as const;
export const MASCOT_STATES = ['idle', 'thinking', 'working', 'writing', 'listening', 'waiting', 'done', 'error'] as const;

export type MascotBody = (typeof MASCOT_BODIES)[number];
export type MascotEyes = (typeof MASCOT_EYES)[number];
export type MascotHat = (typeof MASCOT_HATS)[number];
export type MascotPalette = (typeof MASCOT_PALETTES)[number];
export type MascotState = (typeof MASCOT_STATES)[number];

export type AgentMascot = {
  body: MascotBody;
  eyes: MascotEyes;
  hat: MascotHat;
  palette: MascotPalette;
};

export const DEFAULT_MASCOT: AgentMascot = {
  body: 'frog',
  eyes: 'dots',
  hat: 'leaf',
  palette: 'sage',
};

const BODY_SET: ReadonlySet<string> = new Set(MASCOT_BODIES);
const EYES_SET: ReadonlySet<string> = new Set(MASCOT_EYES);
const HAT_SET: ReadonlySet<string> = new Set(MASCOT_HATS);
const PALETTE_SET: ReadonlySet<string> = new Set(MASCOT_PALETTES);

/** Strict runtime validation for untrusted mascot payloads from network or cache. */
export function safeAgentMascot(value: unknown): AgentMascot | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const { body, eyes, hat, palette } = record;
  if (
    typeof body !== 'string' || !BODY_SET.has(body) ||
    typeof eyes !== 'string' || !EYES_SET.has(eyes) ||
    typeof hat !== 'string' || !HAT_SET.has(hat) ||
    typeof palette !== 'string' || !PALETTE_SET.has(palette)
  ) {
    return undefined;
  }
  return {
    body: body as MascotBody,
    eyes: eyes as MascotEyes,
    hat: hat as MascotHat,
    palette: palette as MascotPalette,
  };
}

export function sameAgentMascot(a?: AgentMascot | null, b?: AgentMascot | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.body === b.body && a.eyes === b.eyes && a.hat === b.hat && a.palette === b.palette;
}

function pickRandom<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]!;
}

export function randomMascot(): AgentMascot {
  return {
    body: pickRandom(MASCOT_BODIES),
    eyes: pickRandom(MASCOT_EYES),
    hat: pickRandom(MASCOT_HATS),
    palette: pickRandom(MASCOT_PALETTES),
  };
}

export function mascotStateFromPhase(phase?: string | null): MascotState {
  switch (phase) {
    case 'thinking':
    case 'preparing':
    case 'compaction':
      return 'thinking';
    case 'working':
    case 'sending':
    case 'finishing':
      return 'working';
    case 'writing':
    case 'speaking':
      return 'writing';
    case 'listening':
      return 'listening';
    case 'waiting':
    case 'question':
    case 'connecting':
    case 'retry':
      return 'waiting';
    case 'done':
    case 'replied':
      return 'done';
    case 'error':
    case 'failed':
    case 'connection':
    case 'stopping':
      return 'error';
    default:
      return 'idle';
  }
}
