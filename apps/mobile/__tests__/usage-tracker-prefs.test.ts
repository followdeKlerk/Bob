jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    getItem: jest.fn(async (k: string) => store.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => { store.set(k, v); }),
    removeItem: jest.fn(async (k: string) => { store.delete(k); }),
    clear: jest.fn(async () => { store.clear(); }),
  };
});
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  loadUsageTrackerPrefs,
  resetUsageTrackerPrefsForTests,
  saveUsageTrackerPrefs,
} from '../usage-tracker-prefs';

beforeEach(async () => {
  resetUsageTrackerPrefsForTests();
  await AsyncStorage.clear();
});

test('usage tracker prefs default to enabled and persist per-tracker overrides', async () => {
  expect(await loadUsageTrackerPrefs()).toEqual({ enabled: true });

  await saveUsageTrackerPrefs({ enabled: true, hideCodex: true });
  resetUsageTrackerPrefsForTests();
  expect(await loadUsageTrackerPrefs()).toEqual({ enabled: true, hideCodex: true });

  await saveUsageTrackerPrefs({ enabled: false });
  resetUsageTrackerPrefsForTests();
  expect(await loadUsageTrackerPrefs()).toEqual({ enabled: false });
});
