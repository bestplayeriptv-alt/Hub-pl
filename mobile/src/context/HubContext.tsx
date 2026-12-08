import Constants from 'expo-constants';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, type AppStateStatus, Platform as RNPlatform } from 'react-native';
import type {
  HubCategory,
  HubFavoriteItem,
  HubNotification,
  HubPlatform,
  HubPreferences,
  HubUser,
  InspectedUrlMetadata,
  OpenMode,
  RecordStatus,
  SyncSnapshot,
} from '../types/hub';
import { createHubApiClient, HubApiError } from '../services/apiClient';
import {
  clearAuthToken,
  clearCachedUser,
  clearOfflineQueue,
  clearSnapshotCache,
  loadAuthToken,
  loadCachedUser,
  loadCustomApiBaseUrl,
  loadOfflineQueue,
  loadSnapshotCache,
  saveAuthToken,
  saveCachedUser,
  saveCustomApiBaseUrl,
  saveOfflineQueue,
  saveSnapshotCache,
  saveStoredPushToken,
} from '../services/storage';
import { moveIdInList } from '../utils/catalogFilters';
import {
  enqueueOfflineMutation,
  mergeSyncChanges,
  processOfflineQueue,
  resolveHeadConflictInQueue,
  type MutationExecutionResult,
  type OfflineConflictState,
  type OfflineMutation,
} from '../utils/offlineQueue';

interface HubContextValue {
  booting: boolean;
  apiBaseUrl: string;
  setApiBaseUrl: (url: string) => Promise<void>;
  user: HubUser | null;
  token: string | null;
  categories: HubCategory[];
  platforms: HubPlatform[];
  favorites: HubFavoriteItem[];
  preferences: HubPreferences | null;
  notifications: HubNotification[];
  unreadNotificationsCount: number;
  pushConfigured: boolean;
  notificationsLoading: boolean;
  syncVersion: number;
  lastSyncAt: string | null;
  isOffline: boolean;
  syncing: boolean;
  errorMessage: string | null;
  pendingQueueCount: number;
  offlineQueue: OfflineMutation[];
  activeConflict: OfflineConflictState | null;
  clearError: () => void;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  syncNow: () => Promise<void>;
  resolveConflict: (decision: 'reload' | 'overwrite') => Promise<void>;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (notificationId: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  registerDevicePushToken: (pushToken: string) => Promise<void>;
  updatePreferences: (prefs: Partial<HubPreferences>) => Promise<void>;
  toggleFavorite: (platform: HubPlatform) => Promise<void>;
  reorderFavoritesList: (platformId: string, direction: 'up' | 'down') => Promise<void>;
  inspectUrl: (url: string) => Promise<InspectedUrlMetadata>;
  createPlatform: (input: {
    name: string;
    url: string;
    icon?: string | null;
    color?: string;
    categoryId?: string | null;
    description?: string;
    openMode?: OpenMode;
    status?: RecordStatus;
  }) => Promise<void>;
  updatePlatform: (
    platformId: string,
    input: Partial<{
      name: string;
      url: string;
      icon: string | null;
      color: string;
      categoryId: string | null;
      description: string;
      openMode: OpenMode;
      status: RecordStatus;
      sortOrder: number;
      expectedVersion: number;
      forceOverwrite: boolean;
    }>
  ) => Promise<void>;
  deletePlatform: (platformId: string) => Promise<void>;
  reorderPlatformsList: (platformId: string, direction: 'up' | 'down') => Promise<void>;
  createCategory: (input: { name: string; description?: string; color?: string }) => Promise<void>;
  updateCategory: (
    categoryId: string,
    input: Partial<{
      name: string;
      description: string;
      color: string;
      expectedVersion: number;
      forceOverwrite: boolean;
    }>
  ) => Promise<void>;
  deleteCategory: (categoryId: string) => Promise<void>;
  reorderCategoriesList: (categoryId: string, direction: 'up' | 'down') => Promise<void>;
  clearLocalCache: () => Promise<void>;
}

const HubContext = createContext<HubContextValue | null>(null);

function getConfiguredDefaultBaseUrl(): string {
  try {
    const fromConfig = Constants.expoConfig?.extra?.apiBaseUrl;
    if (typeof fromConfig === 'string' && fromConfig.trim()) {
      return fromConfig.trim().replace(/\/+$/, '');
    }
    const manifest2Extra = (
      Constants.manifest2 as { extra?: { expoClient?: { extra?: { apiBaseUrl?: unknown } } } } | null
    )?.extra?.expoClient?.extra?.apiBaseUrl;
    if (typeof manifest2Extra === 'string' && manifest2Extra.trim()) {
      return manifest2Extra.trim().replace(/\/+$/, '');
    }
    const fromEnv = process.env.EXPO_PUBLIC_API_URL;
    if (typeof fromEnv === 'string' && fromEnv.trim()) {
      return fromEnv.trim().replace(/\/+$/, '');
    }
  } catch {
    // fallback seguro caso Constants falhe no boot
  }
  return '';
}

function createLocalId(): string {
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function HubProvider({ children }: { children: React.ReactNode }) {
  const [booting, setBooting] = useState(true);
  const [apiBaseUrl, setApiBaseUrlState] = useState<string>(getConfiguredDefaultBaseUrl);
  const [user, setUser] = useState<HubUser | null>(null);
  const [token, setToken] = useState<string | null>(null);

  const [categories, setCategories] = useState<HubCategory[]>([]);
  const [platforms, setPlatforms] = useState<HubPlatform[]>([]);
  const [favorites, setFavorites] = useState<HubFavoriteItem[]>([]);
  const [preferences, setPreferences] = useState<HubPreferences | null>(null);
  const [notifications, setNotifications] = useState<HubNotification[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState(0);
  const [pushConfigured, setPushConfigured] = useState(false);
  const [notificationsLoading, setNotificationsLoading] = useState(false);

  const [syncVersion, setSyncVersion] = useState(0);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [offlineQueue, setOfflineQueue] = useState<OfflineMutation[]>([]);
  const [activeConflict, setActiveConflict] = useState<OfflineConflictState | null>(null);

  const baseUrlRef = useRef(apiBaseUrl);
  const tokenRef = useRef(token);
  const userRef = useRef(user);
  const syncVersionRef = useRef(syncVersion);
  const snapshotRef = useRef<SyncSnapshot | null>(null);
  const offlineQueueRef = useRef(offlineQueue);
  const syncingRef = useRef(false);

  baseUrlRef.current = apiBaseUrl;
  tokenRef.current = token;
  userRef.current = user;
  syncVersionRef.current = syncVersion;
  offlineQueueRef.current = offlineQueue;

  const api = useMemo(
    () =>
      createHubApiClient({
        getBaseUrl: () => baseUrlRef.current,
        getToken: () => tokenRef.current,
      }),
    []
  );

  const applySnapshot = useCallback(
    async (activeUserId: string, snapshot: SyncSnapshot, persist = true) => {
      snapshotRef.current = snapshot;
      setCategories(snapshot.categories);
      setPlatforms(snapshot.platforms);
      setFavorites(snapshot.favorites);
      setPreferences(snapshot.preferences);
      setSyncVersion(snapshot.syncVersion);
      syncVersionRef.current = snapshot.syncVersion;
      setUnreadNotificationsCount(snapshot.unreadNotificationsCount ?? 0);
      if (persist) {
        const cachedAt = await saveSnapshotCache(activeUserId, snapshot);
        setLastSyncAt(cachedAt);
      }
    },
    []
  );

  const persistCurrentStateAsSnapshot = useCallback(
    async (
      activeUserId: string,
      next: {
        categories?: HubCategory[];
        platforms?: HubPlatform[];
        favorites?: HubFavoriteItem[];
        preferences?: HubPreferences | null;
      }
    ) => {
      const base: SyncSnapshot = snapshotRef.current ?? {
        syncVersion: syncVersionRef.current,
        upToDate: false,
        conflictPolicy: 'ADMIN_WINS_GLOBAL_OPTIMISTIC_LOCK',
        serverTimestamp: new Date().toISOString(),
        lastCatalogChangeAt: new Date().toISOString(),
        categories,
        platforms,
        favorites,
        preferences,
        unreadNotificationsCount,
      };
      const merged: SyncSnapshot = {
        ...base,
        categories: next.categories ?? base.categories,
        platforms: next.platforms ?? base.platforms,
        favorites: next.favorites ?? base.favorites,
        preferences: next.preferences !== undefined ? next.preferences : base.preferences,
      };
      snapshotRef.current = merged;
      await saveSnapshotCache(activeUserId, merged);
    },
    [categories, favorites, platforms, preferences, unreadNotificationsCount]
  );

  const executeSingleMutation = useCallback(
    async (mutation: OfflineMutation): Promise<MutationExecutionResult> => {
      try {
        const p = mutation.payload;
        switch (mutation.type) {
          case 'CREATE_PLATFORM':
            await api.createPlatform(p as Parameters<typeof api.createPlatform>[0]);
            break;
          case 'UPDATE_PLATFORM':
            await api.updatePlatform(
              mutation.entityId!,
              p as Parameters<typeof api.updatePlatform>[1]
            );
            break;
          case 'DELETE_PLATFORM':
            await api.deletePlatform(mutation.entityId!);
            break;
          case 'REORDER_PLATFORMS':
            await api.reorderPlatforms((p.orderedIds as string[]) ?? []);
            break;
          case 'ADD_FAVORITE':
            await api.addFavorite(mutation.entityId!);
            break;
          case 'REMOVE_FAVORITE':
            await api.removeFavorite(mutation.entityId!);
            break;
          case 'REORDER_FAVORITES':
            await api.reorderFavorites((p.orderedPlatformIds as string[]) ?? []);
            break;
          case 'CREATE_CATEGORY':
            await api.createCategory(p as Parameters<typeof api.createCategory>[0]);
            break;
          case 'UPDATE_CATEGORY':
            await api.updateCategory(
              mutation.entityId!,
              p as Parameters<typeof api.updateCategory>[1]
            );
            break;
          case 'DELETE_CATEGORY':
            await api.deleteCategory(mutation.entityId!);
            break;
          case 'REORDER_CATEGORIES':
            await api.reorderCategories((p.orderedIds as string[]) ?? []);
            break;
          case 'UPDATE_PREFERENCES':
            await api.updatePreferences(p as Partial<HubPreferences>);
            break;
        }
        return {};
      } catch (err) {
        if (err instanceof HubApiError) {
          if (err.status === 0) {
            return { networkError: true };
          }
          if (err.status === 409 && err.code === 'CONFLICT') {
            return {
              conflict: {
                message: err.message,
                currentServerRecord: err.data?.current as HubPlatform | HubCategory | undefined,
              },
            };
          }
          if (err.status >= 400 && err.status < 500) {
            return { permanentError: err.message };
          }
        }
        return { networkError: true };
      }
    },
    [api]
  );

  const flushOfflineQueue = useCallback(
    async (activeUserId: string): Promise<boolean> => {
      const currentQueue = offlineQueueRef.current;
      if (currentQueue.length === 0) return true;

      const result = await processOfflineQueue(currentQueue, executeSingleMutation);
      offlineQueueRef.current = result.remainingQueue;
      setOfflineQueue(result.remainingQueue);
      await saveOfflineQueue(activeUserId, result.remainingQueue);

      if (result.conflict) {
        setActiveConflict(result.conflict);
        return false;
      }

      if (result.networkFailed) {
        return false;
      }

      return true;
    },
    [executeSingleMutation]
  );

  const syncCatalog = useCallback(
    async (activeUserId: string, forceFull = false) => {
      const currentSnapshot = snapshotRef.current;
      const since = forceFull ? 0 : syncVersionRef.current;

      if (since > 0 && currentSnapshot) {
        const changes = await api.getSyncChanges(since);
        const merged = mergeSyncChanges(currentSnapshot, changes);
        await applySnapshot(activeUserId, merged, true);
      } else {
        const snapshot = await api.getSyncSnapshot(0);
        await applySnapshot(activeUserId, snapshot, true);
      }
    },
    [api, applySnapshot]
  );

  const syncNow = useCallback(async () => {
    const activeUser = userRef.current;
    if (!tokenRef.current || !activeUser || syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    setErrorMessage(null);
    try {
      const me = await api.getMe();
      setUser(me.user);
      userRef.current = me.user;
      await saveCachedUser(me.user);

      const flushedAll = await flushOfflineQueue(me.user.id);
      if (flushedAll) {
        await syncCatalog(me.user.id, false);
      } else {
        await syncCatalog(me.user.id, false).catch(() => undefined);
      }
      setIsOffline(false);
    } catch (err) {
      if (err instanceof HubApiError && err.status === 401) {
        await clearAuthToken();
        await clearCachedUser();
        setToken(null);
        setUser(null);
        setErrorMessage('Sua sessão expirou. Entre novamente para sincronizar.');
      } else {
        setIsOffline(true);
        setErrorMessage(
          err instanceof Error ? err.message : 'Sem conexão com o servidor. Exibindo cache local.'
        );
      }
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [api, flushOfflineQueue, syncCatalog]);

  const queueMutationOffline = useCallback(
    async (mutationInput: Omit<OfflineMutation, 'attempts' | 'createdAt'>) => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      const nextQueue = enqueueOfflineMutation(offlineQueueRef.current, mutationInput);
      offlineQueueRef.current = nextQueue;
      setOfflineQueue(nextQueue);
      await saveOfflineQueue(activeUser.id, nextQueue);
      setIsOffline(true);
    },
    []
  );

  const resolveConflict = useCallback(
    async (decision: 'reload' | 'overwrite') => {
      const activeUser = userRef.current;
      const conflict = activeConflict;
      if (!activeUser || !conflict) return;

      const updatedQueue = resolveHeadConflictInQueue(
        offlineQueueRef.current,
        conflict.mutation.id,
        decision
      );
      offlineQueueRef.current = updatedQueue;
      setOfflineQueue(updatedQueue);
      await saveOfflineQueue(activeUser.id, updatedQueue);
      setActiveConflict(null);

      if (decision === 'reload') {
        await syncCatalog(activeUser.id, true);
        return;
      }

      const outcome = await executeSingleMutation({
        ...conflict.mutation,
        payload: { ...conflict.mutation.payload, forceOverwrite: true },
      });

      if (outcome.networkError) {
        if (!updatedQueue.some((m) => m.id === conflict.mutation.id)) {
          await queueMutationOffline({
            ...conflict.mutation,
            payload: { ...conflict.mutation.payload, forceOverwrite: true },
          });
        }
        setIsOffline(true);
        return;
      }

      const cleanQueue = updatedQueue.filter((m) => m.id !== conflict.mutation.id);
      offlineQueueRef.current = cleanQueue;
      setOfflineQueue(cleanQueue);
      await saveOfflineQueue(activeUser.id, cleanQueue);
      await syncNow();
    },
    [activeConflict, executeSingleMutation, queueMutationOffline, syncCatalog, syncNow]
  );

  useEffect(() => {
    let mounted = true;
    async function bootstrap() {
      try {
        const [savedUrl, savedToken, cachedUser] = await Promise.all([
          loadCustomApiBaseUrl(),
          loadAuthToken(),
          loadCachedUser(),
        ]);

        if (!mounted) return;

        if (savedUrl) {
          setApiBaseUrlState(savedUrl);
          baseUrlRef.current = savedUrl;
        }

        if (savedToken && cachedUser) {
          setToken(savedToken);
          tokenRef.current = savedToken;
          setUser(cachedUser);
          userRef.current = cachedUser;

          const [cached, savedQueue] = await Promise.all([
            loadSnapshotCache(cachedUser.id),
            loadOfflineQueue(cachedUser.id),
          ]);

          if (cached && mounted) {
            snapshotRef.current = cached.snapshot;
            setCategories(cached.snapshot.categories);
            setPlatforms(cached.snapshot.platforms);
            setFavorites(cached.snapshot.favorites);
            setPreferences(cached.snapshot.preferences);
            setSyncVersion(cached.snapshot.syncVersion);
            syncVersionRef.current = cached.snapshot.syncVersion;
            setUnreadNotificationsCount(cached.snapshot.unreadNotificationsCount ?? 0);
            setLastSyncAt(cached.cachedAt);
          }

          if (mounted && savedQueue.length > 0) {
            offlineQueueRef.current = savedQueue;
            setOfflineQueue(savedQueue);
          }

          if (baseUrlRef.current) {
            try {
              const flushed = await flushOfflineQueue(cachedUser.id);
              if (flushed) {
                await syncCatalog(cachedUser.id, !cached);
              }
              if (mounted) setIsOffline(false);
            } catch (err) {
              if (err instanceof HubApiError && err.status === 401) {
                await clearAuthToken();
                await clearCachedUser();
                if (mounted) {
                  setToken(null);
                  setUser(null);
                }
              } else if (mounted) {
                setIsOffline(true);
              }
            }
          }
        }
      } catch {
        // evita unhandled rejection durante o bootstrap em Android Go
      } finally {
        if (mounted) setBooting(false);
      }
    }

    void bootstrap();
    return () => {
      mounted = false;
    };
  }, [flushOfflineQueue, syncCatalog]);

  // Sincroniza ao voltar para o primeiro plano (AppState)
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'active' && tokenRef.current && userRef.current) {
        void syncNow();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [syncNow]);

  // Sincroniza periodicamente conforme preferência do usuário (autoSync / syncIntervalSec)
  useEffect(() => {
    if (!token || !user) return;
    const autoSync = preferences?.autoSync ?? true;
    if (!autoSync) return;
    const intervalSec = Math.max(15, preferences?.syncIntervalSec ?? 60);
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') {
        void syncNow();
      }
    }, intervalSec * 1000);
    return () => clearInterval(timer);
  }, [preferences?.autoSync, preferences?.syncIntervalSec, syncNow, token, user]);

  const setApiBaseUrl = useCallback(async (url: string) => {
    const cleaned = url.trim().replace(/\/+$/, '');
    setApiBaseUrlState(cleaned);
    baseUrlRef.current = cleaned;
    await saveCustomApiBaseUrl(cleaned);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      setErrorMessage(null);
      const res = await api.login(email, password, 'App Mobile');
      tokenRef.current = res.token;
      userRef.current = res.user;
      setToken(res.token);
      setUser(res.user);
      await saveAuthToken(res.token);
      await saveCachedUser(res.user);
      const savedQueue = await loadOfflineQueue(res.user.id);
      offlineQueueRef.current = savedQueue;
      setOfflineQueue(savedQueue);
      const snapshot = await api.getSyncSnapshot(0);
      await applySnapshot(res.user.id, snapshot, true);
      setIsOffline(false);
    },
    [api, applySnapshot]
  );

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      setErrorMessage(null);
      const res = await api.register(name, email, password, 'App Mobile');
      tokenRef.current = res.token;
      userRef.current = res.user;
      setToken(res.token);
      setUser(res.user);
      await saveAuthToken(res.token);
      await saveCachedUser(res.user);
      offlineQueueRef.current = [];
      setOfflineQueue([]);
      const snapshot = await api.getSyncSnapshot(0);
      await applySnapshot(res.user.id, snapshot, true);
      setIsOffline(false);
    },
    [api, applySnapshot]
  );

  const logout = useCallback(async () => {
    try {
      if (tokenRef.current && baseUrlRef.current) {
        await api.logout();
      }
    } catch {
      // ignore network error on logout
    }
    await clearAuthToken();
    await clearCachedUser();
    tokenRef.current = null;
    userRef.current = null;
    snapshotRef.current = null;
    offlineQueueRef.current = [];
    syncVersionRef.current = 0;
    setToken(null);
    setUser(null);
    setCategories([]);
    setPlatforms([]);
    setFavorites([]);
    setPreferences(null);
    setNotifications([]);
    setUnreadNotificationsCount(0);
    setOfflineQueue([]);
    setActiveConflict(null);
    setSyncVersion(0);
    setLastSyncAt(null);
    setIsOffline(false);
  }, [api]);

  const refreshNotifications = useCallback(async () => {
    if (!tokenRef.current || !userRef.current) return;
    setNotificationsLoading(true);
    try {
      const data = await api.getNotifications();
      setNotifications(data.notifications);
      setUnreadNotificationsCount(data.unreadCount);
      setPushConfigured(data.pushConfigured);
    } catch {
      // keep existing notifications when offline
    } finally {
      setNotificationsLoading(false);
    }
  }, [api]);

  const markNotificationRead = useCallback(
    async (notificationId: string) => {
      setNotifications((prev) =>
        prev.map((n) => (n.id === notificationId ? { ...n, isRead: true } : n))
      );
      setUnreadNotificationsCount((prev) => Math.max(0, prev - 1));
      try {
        await api.markNotificationRead(notificationId);
      } catch {
        // ignore network error; next refresh reconciles
      }
    },
    [api]
  );

  const markAllNotificationsRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadNotificationsCount(0);
    try {
      await api.markAllNotificationsRead();
    } catch {
      // ignore network error
    }
  }, [api]);

  const registerDevicePushToken = useCallback(
    async (pushToken: string) => {
      const cleaned = pushToken.trim();
      if (!cleaned) return;
      const platform = RNPlatform.OS === 'ios' ? 'ios' : RNPlatform.OS === 'web' ? 'web' : 'android';
      const res = await api.registerPushToken({
        token: cleaned,
        platform,
        deviceName: `App ${platform}`,
      });
      setPushConfigured(res.pushConfigured);
      await saveStoredPushToken(cleaned);
    },
    [api]
  );

  const updatePreferences = useCallback(
    async (prefs: Partial<HubPreferences>) => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      const mergedPrefs: HubPreferences = {
        theme: preferences?.theme ?? 'dark',
        compactGrid: preferences?.compactGrid ?? false,
        autoSync: preferences?.autoSync ?? true,
        syncIntervalSec: preferences?.syncIntervalSec ?? 60,
        defaultOpenMode: preferences?.defaultOpenMode ?? 'INTERNAL_WEBVIEW',
        notificationsEnabled: preferences?.notificationsEnabled ?? true,
        notifyNewPlatforms: preferences?.notifyNewPlatforms ?? true,
        notifyUpdates: preferences?.notifyUpdates ?? true,
        notifyAdminAlerts: preferences?.notifyAdminAlerts ?? true,
        ...prefs,
      };
      setPreferences(mergedPrefs);
      await persistCurrentStateAsSnapshot(activeUser.id, { preferences: mergedPrefs });

      try {
        const res = await api.updatePreferences(prefs);
        setPreferences(res.preferences);
        await persistCurrentStateAsSnapshot(activeUser.id, { preferences: res.preferences });
      } catch (err) {
        if (err instanceof HubApiError && err.status === 0) {
          await queueMutationOffline({
            id: createLocalId(),
            type: 'UPDATE_PREFERENCES',
            payload: prefs as Record<string, unknown>,
          });
          return;
        }
        throw err;
      }
    },
    [api, persistCurrentStateAsSnapshot, preferences, queueMutationOffline]
  );

  const toggleFavorite = useCallback(
    async (platform: HubPlatform) => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      setErrorMessage(null);
      const nextFavState = !platform.isFavorite;
      const nextPlatforms = platforms.map((p) =>
        p.id === platform.id ? { ...p, isFavorite: nextFavState } : p
      );
      const nextFavorites = nextFavState
        ? [...favorites, { platformId: platform.id, sortOrder: favorites.length + 1 }]
        : favorites.filter((f) => f.platformId !== platform.id);

      setPlatforms(nextPlatforms);
      setFavorites(nextFavorites);
      await persistCurrentStateAsSnapshot(activeUser.id, {
        platforms: nextPlatforms,
        favorites: nextFavorites,
      });

      try {
        if (platform.isFavorite) {
          await api.removeFavorite(platform.id);
        } else {
          await api.addFavorite(platform.id);
        }
        await syncCatalog(activeUser.id, false);
      } catch (err) {
        if (err instanceof HubApiError && err.status === 0) {
          await queueMutationOffline({
            id: createLocalId(),
            type: platform.isFavorite ? 'REMOVE_FAVORITE' : 'ADD_FAVORITE',
            entityId: platform.id,
            payload: {},
          });
          return;
        }
        throw err;
      }
    },
    [api, favorites, persistCurrentStateAsSnapshot, platforms, queueMutationOffline, syncCatalog]
  );

  const reorderFavoritesList = useCallback(
    async (platformId: string, direction: 'up' | 'down') => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      const currentIds = favorites.map((f) => f.platformId);
      const nextIds = moveIdInList(currentIds, platformId, direction);
      if (nextIds === currentIds) return;
      const nextFavs = nextIds.map((id, idx) => ({ platformId: id, sortOrder: idx + 1 }));
      setFavorites(nextFavs);
      await persistCurrentStateAsSnapshot(activeUser.id, { favorites: nextFavs });

      try {
        await api.reorderFavorites(nextIds);
        await syncCatalog(activeUser.id, false);
      } catch (err) {
        if (err instanceof HubApiError && err.status === 0) {
          await queueMutationOffline({
            id: createLocalId(),
            type: 'REORDER_FAVORITES',
            payload: { orderedPlatformIds: nextIds },
          });
          return;
        }
        throw err;
      }
    },
    [api, favorites, persistCurrentStateAsSnapshot, queueMutationOffline, syncCatalog]
  );

  const inspectUrl = useCallback(
    async (url: string) => {
      const res = await api.inspectUrl(url);
      return res.metadata;
    },
    [api]
  );

  const createPlatform = useCallback(
    async (input: {
      name: string;
      url: string;
      icon?: string | null;
      color?: string;
      categoryId?: string | null;
      description?: string;
      openMode?: OpenMode;
      status?: RecordStatus;
    }) => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      try {
        await api.createPlatform(input);
        await syncCatalog(activeUser.id, false);
      } catch (err) {
        if (err instanceof HubApiError && err.status === 0) {
          await queueMutationOffline({
            id: createLocalId(),
            type: 'CREATE_PLATFORM',
            payload: input as Record<string, unknown>,
          });
          return;
        }
        throw err;
      }
    },
    [api, queueMutationOffline, syncCatalog]
  );

  const updatePlatform = useCallback(
    async (
      platformId: string,
      input: Partial<{
        name: string;
        url: string;
        icon: string | null;
        color: string;
        categoryId: string | null;
        description: string;
        openMode: OpenMode;
        status: RecordStatus;
        sortOrder: number;
        expectedVersion: number;
        forceOverwrite: boolean;
      }>
    ) => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      const localExisting = platforms.find((p) => p.id === platformId);
      const payload = {
        ...input,
        expectedVersion: input.expectedVersion ?? localExisting?.version,
      };
      try {
        await api.updatePlatform(platformId, payload);
        await syncCatalog(activeUser.id, false);
      } catch (err) {
        if (err instanceof HubApiError && err.status === 409 && err.code === 'CONFLICT') {
          setActiveConflict({
            mutation: {
              id: createLocalId(),
              type: 'UPDATE_PLATFORM',
              entityId: platformId,
              payload: payload as Record<string, unknown>,
              createdAt: new Date().toISOString(),
              attempts: 1,
            },
            message: err.message,
            currentServerRecord: err.data?.current as HubPlatform | undefined,
          });
          return;
        }
        if (err instanceof HubApiError && err.status === 0) {
          await queueMutationOffline({
            id: createLocalId(),
            type: 'UPDATE_PLATFORM',
            entityId: platformId,
            payload: payload as Record<string, unknown>,
          });
          return;
        }
        throw err;
      }
    },
    [api, platforms, queueMutationOffline, syncCatalog]
  );

  const deletePlatform = useCallback(
    async (platformId: string) => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      try {
        await api.deletePlatform(platformId);
        await syncCatalog(activeUser.id, false);
      } catch (err) {
        if (err instanceof HubApiError && err.status === 0) {
          const nextPlatforms = platforms.filter((p) => p.id !== platformId);
          setPlatforms(nextPlatforms);
          await persistCurrentStateAsSnapshot(activeUser.id, { platforms: nextPlatforms });
          await queueMutationOffline({
            id: createLocalId(),
            type: 'DELETE_PLATFORM',
            entityId: platformId,
            payload: {},
          });
          return;
        }
        throw err;
      }
    },
    [api, persistCurrentStateAsSnapshot, platforms, queueMutationOffline, syncCatalog]
  );

  const reorderPlatformsList = useCallback(
    async (platformId: string, direction: 'up' | 'down') => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      const editableIds = platforms
        .filter((p) => !p.isGlobal || activeUser.role === 'ADMIN')
        .map((p) => p.id);
      const nextIds = moveIdInList(editableIds, platformId, direction);
      if (nextIds === editableIds) return;
      try {
        await api.reorderPlatforms(nextIds);
        await syncCatalog(activeUser.id, false);
      } catch (err) {
        if (err instanceof HubApiError && err.status === 0) {
          await queueMutationOffline({
            id: createLocalId(),
            type: 'REORDER_PLATFORMS',
            payload: { orderedIds: nextIds },
          });
          return;
        }
        throw err;
      }
    },
    [api, platforms, queueMutationOffline, syncCatalog]
  );

  const createCategory = useCallback(
    async (input: { name: string; description?: string; color?: string }) => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      try {
        await api.createCategory({ ...input, isGlobal: false });
        await syncCatalog(activeUser.id, false);
      } catch (err) {
        if (err instanceof HubApiError && err.status === 0) {
          await queueMutationOffline({
            id: createLocalId(),
            type: 'CREATE_CATEGORY',
            payload: { ...input, isGlobal: false },
          });
          return;
        }
        throw err;
      }
    },
    [api, queueMutationOffline, syncCatalog]
  );

  const updateCategory = useCallback(
    async (
      categoryId: string,
      input: Partial<{
        name: string;
        description: string;
        color: string;
        expectedVersion: number;
        forceOverwrite: boolean;
      }>
    ) => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      const localExisting = categories.find((c) => c.id === categoryId);
      const payload = {
        ...input,
        expectedVersion: input.expectedVersion ?? localExisting?.version,
      };
      try {
        await api.updateCategory(categoryId, payload);
        await syncCatalog(activeUser.id, false);
      } catch (err) {
        if (err instanceof HubApiError && err.status === 409 && err.code === 'CONFLICT') {
          setActiveConflict({
            mutation: {
              id: createLocalId(),
              type: 'UPDATE_CATEGORY',
              entityId: categoryId,
              payload: payload as Record<string, unknown>,
              createdAt: new Date().toISOString(),
              attempts: 1,
            },
            message: err.message,
            currentServerRecord: err.data?.current as HubCategory | undefined,
          });
          return;
        }
        if (err instanceof HubApiError && err.status === 0) {
          await queueMutationOffline({
            id: createLocalId(),
            type: 'UPDATE_CATEGORY',
            entityId: categoryId,
            payload: payload as Record<string, unknown>,
          });
          return;
        }
        throw err;
      }
    },
    [api, categories, queueMutationOffline, syncCatalog]
  );

  const deleteCategory = useCallback(
    async (categoryId: string) => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      try {
        await api.deleteCategory(categoryId);
        await syncCatalog(activeUser.id, false);
      } catch (err) {
        if (err instanceof HubApiError && err.status === 0) {
          const nextCategories = categories.filter((c) => c.id !== categoryId);
          setCategories(nextCategories);
          await persistCurrentStateAsSnapshot(activeUser.id, { categories: nextCategories });
          await queueMutationOffline({
            id: createLocalId(),
            type: 'DELETE_CATEGORY',
            entityId: categoryId,
            payload: {},
          });
          return;
        }
        throw err;
      }
    },
    [api, categories, persistCurrentStateAsSnapshot, queueMutationOffline, syncCatalog]
  );

  const reorderCategoriesList = useCallback(
    async (categoryId: string, direction: 'up' | 'down') => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      const editableIds = categories
        .filter((c) => !c.isGlobal || activeUser.role === 'ADMIN')
        .map((c) => c.id);
      const nextIds = moveIdInList(editableIds, categoryId, direction);
      if (nextIds === editableIds) return;
      try {
        await api.reorderCategories(nextIds);
        await syncCatalog(activeUser.id, false);
      } catch (err) {
        if (err instanceof HubApiError && err.status === 0) {
          await queueMutationOffline({
            id: createLocalId(),
            type: 'REORDER_CATEGORIES',
            payload: { orderedIds: nextIds },
          });
          return;
        }
        throw err;
      }
    },
    [api, categories, queueMutationOffline, syncCatalog]
  );

  const clearLocalCache = useCallback(async () => {
    if (!user) return;
    await clearSnapshotCache(user.id);
    await clearOfflineQueue(user.id);
    snapshotRef.current = null;
    offlineQueueRef.current = [];
    syncVersionRef.current = 0;
    setOfflineQueue([]);
    setSyncVersion(0);
    setLastSyncAt(null);
  }, [user]);

  return (
    <HubContext.Provider
      value={{
        booting,
        apiBaseUrl,
        setApiBaseUrl,
        user,
        token,
        categories,
        platforms,
        favorites,
        preferences,
        notifications,
        unreadNotificationsCount,
        pushConfigured,
        notificationsLoading,
        syncVersion,
        lastSyncAt,
        isOffline,
        syncing,
        errorMessage,
        pendingQueueCount: offlineQueue.length,
        offlineQueue,
        activeConflict,
        clearError: () => setErrorMessage(null),
        login,
        register,
        logout,
        syncNow,
        resolveConflict,
        refreshNotifications,
        markNotificationRead,
        markAllNotificationsRead,
        registerDevicePushToken,
        updatePreferences,
        toggleFavorite,
        reorderFavoritesList,
        inspectUrl,
        createPlatform,
        updatePlatform,
        deletePlatform,
        reorderPlatformsList,
        createCategory,
        updateCategory,
        deleteCategory,
        reorderCategoriesList,
        clearLocalCache,
      }}
    >
      {children}
    </HubContext.Provider>
  );
}

export function useHub(): HubContextValue {
  const ctx = useContext(HubContext);
  if (!ctx) {
    throw new Error('useHub deve ser utilizado dentro de HubProvider.');
  }
  return ctx;
}
