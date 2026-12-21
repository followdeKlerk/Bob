import { useCallback, useEffect, useState } from 'react';

type StorageLike = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
};

function getStorage(): StorageLike | undefined {
  try {
    const mod = require('@react-native-async-storage/async-storage');
    return (mod?.default ?? mod) as StorageLike | undefined;
  } catch {
    return undefined;
  }
}

export type UsageTrackerPrefs = {
  enabled: boolean;
  autoHideMissing?: boolean;
  hideCodex?: boolean;
  hideAgy?: boolean;
};

const STORAGE_KEY = 'bob:usage-trackers:v1';
const DEFAULT_PREFS: UsageTrackerPrefs = { enabled: true };

let currentPrefs: UsageTrackerPrefs = DEFAULT_PREFS;
let loaded = false;
const listeners = new Set<(prefs: UsageTrackerPrefs) => void>();

function normalize(raw: unknown): UsageTrackerPrefs {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return DEFAULT_PREFS;
  const obj = raw as Record<string, unknown>;
  return {
    enabled: obj.enabled !== false,
    ...(obj.autoHideMissing === true ? { autoHideMissing: true } : {}),
    ...(obj.hideCodex === true ? { hideCodex: true } : {}),
    ...(obj.hideAgy === true ? { hideAgy: true } : {}),
  };
}

function notify() {
  for (const listener of listeners) listener(currentPrefs);
}

export async function loadUsageTrackerPrefs(): Promise<UsageTrackerPrefs> {
  if (loaded) return currentPrefs;
  try {
    const storage = getStorage();
    const raw = storage ? await storage.getItem(STORAGE_KEY) : null;
    if (raw) currentPrefs = normalize(JSON.parse(raw));
  } catch {
    // Keep defaults on unreadable storage.
  }
  loaded = true;
  notify();
  return currentPrefs;
}

export async function saveUsageTrackerPrefs(next: UsageTrackerPrefs): Promise<UsageTrackerPrefs> {
  const clean = normalize(next);
  currentPrefs = clean;
  loaded = true;
  notify();
  const storage = getStorage();
  if (storage) await storage.setItem(STORAGE_KEY, JSON.stringify(clean));
  return clean;
}

export function resetUsageTrackerPrefsForTests() {
  currentPrefs = DEFAULT_PREFS;
  loaded = false;
  listeners.clear();
}

export function useUsageTrackerPrefs() {
  const [prefs, setPrefs] = useState<UsageTrackerPrefs>(currentPrefs);

  useEffect(() => {
    listeners.add(setPrefs);
    if (!loaded) {
      void loadUsageTrackerPrefs();
    } else {
      setPrefs(currentPrefs);
    }
    return () => {
      listeners.delete(setPrefs);
    };
  }, []);

  const update = useCallback(async (patch: Partial<UsageTrackerPrefs>) => {
    await saveUsageTrackerPrefs({ ...currentPrefs, ...patch });
  }, []);

  return { prefs, update };
}
