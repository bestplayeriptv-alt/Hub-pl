import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import type { HubUser, SyncSnapshot } from '../types/hub';
import type { OfflineMutation } from '../utils/offlineQueue';

const AUTH_TOKEN_KEY = 'hub_plataformas_auth_token';
const AUTH_USER_KEY = 'hub_plataformas_auth_user';
const API_BASE_URL_KEY = 'hub_plataformas_api_base_url';
const SNAPSHOT_CACHE_PREFIX = 'hub_plataformas_snapshot_v1_';
const OFFLINE_QUEUE_PREFIX = 'hub_plataformas_offline_queue_v1_';
const PUSH_TOKEN_KEY = 'hub_plataformas_push_token';

export async function saveAuthToken(token: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(AUTH_TOKEN_KEY, token);
  } catch {
    // fallback silencioso se Keystore falhar em ROMs Android Go restritas
  }
}

export async function loadAuthToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function clearAuthToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(AUTH_TOKEN_KEY);
  } catch {
    // ignore cleanup failures
  }
}

export async function saveCachedUser(user: HubUser): Promise<void> {
  try {
    await AsyncStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
  } catch {
    // ignore cache write failure
  }
}

export async function loadCachedUser(): Promise<HubUser | null> {
  try {
    const raw = await AsyncStorage.getItem(AUTH_USER_KEY);
    return raw ? (JSON.parse(raw) as HubUser) : null;
  } catch {
    return null;
  }
}

export async function clearCachedUser(): Promise<void> {
  try {
    await AsyncStorage.removeItem(AUTH_USER_KEY);
  } catch {
    // ignore cleanup failures
  }
}

export async function saveCustomApiBaseUrl(url: string): Promise<void> {
  try {
    const cleaned = url.trim().replace(/\/+$/, '');
    if (!cleaned) {
      await AsyncStorage.removeItem(API_BASE_URL_KEY);
      return;
    }
    await AsyncStorage.setItem(API_BASE_URL_KEY, cleaned);
  } catch {
    // ignore storage write failure
  }
}

export async function loadCustomApiBaseUrl(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(API_BASE_URL_KEY);
  } catch {
    return null;
  }
}

export interface CachedSnapshotRecord {
  snapshot: SyncSnapshot;
  cachedAt: string;
}

export async function saveSnapshotCache(userId: string, snapshot: SyncSnapshot): Promise<string> {
  const cachedAt = new Date().toISOString();
  try {
    const payload: CachedSnapshotRecord = { snapshot, cachedAt };
    await AsyncStorage.setItem(`${SNAPSHOT_CACHE_PREFIX}${userId}`, JSON.stringify(payload));
  } catch {
    // ignore cache write failure
  }
  return cachedAt;
}

export async function loadSnapshotCache(userId: string): Promise<CachedSnapshotRecord | null> {
  try {
    const raw = await AsyncStorage.getItem(`${SNAPSHOT_CACHE_PREFIX}${userId}`);
    return raw ? (JSON.parse(raw) as CachedSnapshotRecord) : null;
  } catch {
    return null;
  }
}

export async function clearSnapshotCache(userId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(`${SNAPSHOT_CACHE_PREFIX}${userId}`);
  } catch {
    // ignore cleanup failures
  }
}

export async function saveOfflineQueue(userId: string, queue: OfflineMutation[]): Promise<void> {
  try {
    await AsyncStorage.setItem(`${OFFLINE_QUEUE_PREFIX}${userId}`, JSON.stringify(queue));
  } catch {
    // ignore storage write failure
  }
}

export async function loadOfflineQueue(userId: string): Promise<OfflineMutation[]> {
  try {
    const raw = await AsyncStorage.getItem(`${OFFLINE_QUEUE_PREFIX}${userId}`);
    return raw ? (JSON.parse(raw) as OfflineMutation[]) : [];
  } catch {
    return [];
  }
}

export async function clearOfflineQueue(userId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(`${OFFLINE_QUEUE_PREFIX}${userId}`);
  } catch {
    // ignore cleanup failures
  }
}

export async function saveStoredPushToken(token: string): Promise<void> {
  try {
    await AsyncStorage.setItem(PUSH_TOKEN_KEY, token);
  } catch {
    // ignore storage write failure
  }
}

export async function loadStoredPushToken(): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(PUSH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function clearStoredPushToken(): Promise<void> {
  try {
    await AsyncStorage.removeItem(PUSH_TOKEN_KEY);
  } catch {
    // ignore cleanup failures
  }
}
