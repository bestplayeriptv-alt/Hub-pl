import type {
  HubCategory,
  HubNotification,
  HubPlatform,
  HubPreferences,
  HubUser,
  InspectedUrlMetadata,
  OpenMode,
  RecordStatus,
  SyncChangesResponse,
  SyncSnapshot,
} from '../types/hub';

export class HubApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly data?: Record<string, unknown>;

  constructor(message: string, status: number, code?: string, data?: Record<string, unknown>) {
    super(message);
    this.name = 'HubApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export interface HubApiClientDeps {
  getBaseUrl: () => string;
  getToken: () => string | null;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export function normalizeApiBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, '');
}

export function createHubApiClient(deps: HubApiClientDeps) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const timeoutMs = deps.timeoutMs ?? 12_000;

  async function request<T>(path: string, init: RequestInit = {}, authenticated = true): Promise<T> {
    const baseUrl = normalizeApiBaseUrl(deps.getBaseUrl());
    if (!baseUrl) {
      throw new HubApiError(
        'Configure a URL do servidor backend antes de conectar.',
        0,
        'MISSING_BASE_URL'
      );
    }

    const headers = new Headers(init.headers);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    if (authenticated) {
      const token = deps.getToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        code?: string;
        [key: string]: unknown;
      };

      if (!response.ok) {
        throw new HubApiError(
          payload.error || `Falha na requisição (HTTP ${response.status}).`,
          response.status,
          payload.code,
          payload
        );
      }

      return payload as T;
    } catch (error) {
      if (error instanceof HubApiError) {
        throw error;
      }
      throw new HubApiError(
        'Não foi possível conectar ao servidor. Verifique sua rede ou a URL configurada.',
        0,
        'NETWORK_ERROR'
      );
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    health: () =>
      request<{ status: string; app: string; syncVersion: number }>('/api/health', {}, false),

    login: (email: string, password: string, deviceName = 'Mobile App') =>
      request<{ user: HubUser; token: string; expiresAt: string }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email, password, deviceName }),
        },
        false
      ),

    register: (name: string, email: string, password: string, deviceName = 'Mobile App') =>
      request<{ user: HubUser; token: string; expiresAt: string }>(
        '/api/auth/register',
        {
          method: 'POST',
          body: JSON.stringify({ name, email, password, deviceName }),
        },
        false
      ),

    logout: () => request<{ success: boolean }>('/api/auth/logout', { method: 'POST' }),

    getMe: () => request<{ user: HubUser }>('/api/auth/me'),

    getSyncSnapshot: (sinceVersion = 0) =>
      request<SyncSnapshot>(`/api/sync/snapshot?sinceVersion=${sinceVersion}`),

    getSyncChanges: (sinceVersion: number) =>
      request<SyncChangesResponse>(`/api/sync/changes?since=${sinceVersion}`),

    inspectUrl: (url: string) =>
      request<{ metadata: InspectedUrlMetadata }>('/api/platforms/inspect-url', {
        method: 'POST',
        body: JSON.stringify({ url }),
      }),

    createPlatform: (input: {
      name: string;
      url: string;
      icon?: string | null;
      color?: string;
      categoryId?: string | null;
      description?: string;
      openMode?: OpenMode;
      status?: RecordStatus;
    }) =>
      request<{ platform: HubPlatform }>('/api/platforms', {
        method: 'POST',
        body: JSON.stringify(input),
      }),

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
    ) =>
      request<{ platform: HubPlatform }>(`/api/platforms/${platformId}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),

    deletePlatform: (platformId: string) =>
      request<{ success: boolean }>(`/api/platforms/${platformId}`, {
        method: 'DELETE',
      }),

    reorderPlatforms: (orderedIds: string[]) =>
      request<{ success: boolean }>('/api/platforms/reorder', {
        method: 'POST',
        body: JSON.stringify({ orderedIds }),
      }),

    addFavorite: (platformId: string) =>
      request<{ success: boolean }>(`/api/favorites/${platformId}`, {
        method: 'POST',
      }),

    removeFavorite: (platformId: string) =>
      request<{ success: boolean }>(`/api/favorites/${platformId}`, {
        method: 'DELETE',
      }),

    reorderFavorites: (orderedPlatformIds: string[]) =>
      request<{ success: boolean }>('/api/favorites/reorder', {
        method: 'POST',
        body: JSON.stringify({ orderedPlatformIds }),
      }),

    createCategory: (input: {
      name: string;
      description?: string;
      color?: string;
      icon?: string;
      isGlobal?: boolean;
    }) =>
      request<{ category: HubCategory }>('/api/categories', {
        method: 'POST',
        body: JSON.stringify({ ...input, isGlobal: input.isGlobal ?? false }),
      }),

    updateCategory: (
      categoryId: string,
      input: Partial<{
        name: string;
        description: string;
        color: string;
        icon: string;
        sortOrder: number;
        expectedVersion: number;
        forceOverwrite: boolean;
      }>
    ) =>
      request<{ category: HubCategory }>(`/api/categories/${categoryId}`, {
        method: 'PATCH',
        body: JSON.stringify(input),
      }),

    deleteCategory: (categoryId: string) =>
      request<{ success: boolean }>(`/api/categories/${categoryId}`, {
        method: 'DELETE',
      }),

    reorderCategories: (orderedIds: string[]) =>
      request<{ categories: HubCategory[] }>('/api/categories/reorder', {
        method: 'POST',
        body: JSON.stringify({ orderedIds }),
      }),

    updatePreferences: (prefs: Partial<HubPreferences>) =>
      request<{ preferences: HubPreferences }>('/api/preferences', {
        method: 'PATCH',
        body: JSON.stringify(prefs),
      }),

    getNotifications: () =>
      request<{ notifications: HubNotification[]; unreadCount: number; pushConfigured: boolean }>(
        '/api/notifications'
      ),

    markNotificationRead: (notificationId: string) =>
      request<{ success: boolean }>(`/api/notifications/${notificationId}/read`, {
        method: 'PATCH',
      }),

    markAllNotificationsRead: () =>
      request<{ success: boolean }>('/api/notifications/read-all', {
        method: 'POST',
      }),

    registerPushToken: (input: { token: string; platform: 'android' | 'ios' | 'web'; deviceName?: string }) =>
      request<{ registered: boolean; pushConfigured: boolean }>('/api/notifications/push-token', {
        method: 'POST',
        body: JSON.stringify(input),
      }),

    unregisterPushToken: (token?: string) =>
      request<{ success: boolean }>('/api/notifications/push-token', {
        method: 'DELETE',
        body: JSON.stringify({ token }),
      }),
  };
}
