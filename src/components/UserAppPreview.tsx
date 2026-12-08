import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Bell,
  ChevronRight,
  ExternalLink,
  FolderKanban,
  Home,
  Maximize2,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  Smartphone,
  Star,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { ApiClientError, apiFetch } from '../services/adminApi';
import type { InspectedMetadataDto } from '../types/admin';
import { MobilePlatformIcon } from './user-preview/MobilePlatformIcon';
import {
  MobileBrowserView,
  MobileCategoryModal,
  MobileNotificationsSheet,
  MobilePlatformModal,
} from './user-preview/MobileModals';
import {
  getPreviewThemeClasses,
  type MobileCategory,
  type MobileFavoriteItem,
  type MobilePlatform,
  type MobileSnapshotResponse,
  type MobileSyncChangesResponse,
  type NotificationDto,
  type OpenMode,
  type PreviewConflictState,
  type PreviewTab,
  type RecordStatus,
  type UserDto,
  type UserPreferencesDto,
} from './user-preview/types';

interface UserAppPreviewProps {
  sharedSession?: { token: string; user: UserDto } | null;
  onBackToAdmin: () => void;
}

function moveIdInArray(list: string[], id: string, direction: 'up' | 'down'): string[] {
  const index = list.indexOf(id);
  if (index === -1) return list;
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

function mergeSortedByOrder<T extends { id: string; sortOrder: number; name: string }>(
  existing: T[],
  upserted: T[],
  deletedIds: string[]
): T[] {
  const deleted = new Set(deletedIds);
  const map = new Map<string, T>();
  for (const item of existing) {
    if (!deleted.has(item.id)) map.set(item.id, item);
  }
  for (const item of upserted) {
    map.set(item.id, item);
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

export function UserAppPreview({ sharedSession, onBackToAdmin }: UserAppPreviewProps) {
  const autoAttachedUser =
    sharedSession && sharedSession.user.role === 'USER' ? sharedSession : null;

  const [previewToken, setPreviewToken] = useState<string | null>(
    () => autoAttachedUser?.token ?? null
  );
  const [previewUser, setPreviewUser] = useState<UserDto | null>(
    () => autoAttachedUser?.user ?? null
  );
  const [usesOwnSession, setUsesOwnSession] = useState(false);
  const [viewportMode, setViewportMode] = useState<'phone' | 'expanded'>('phone');

  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<PreviewTab>('home');
  const [categories, setCategories] = useState<MobileCategory[]>([]);
  const [platforms, setPlatforms] = useState<MobilePlatform[]>([]);
  const [favorites, setFavorites] = useState<MobileFavoriteItem[]>([]);
  const [preferences, setPreferences] = useState<UserPreferencesDto | null>(null);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationsLoading, setNotificationsLoading] = useState(false);

  const [syncVersion, setSyncVersion] = useState(0);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [activeConflict, setActiveConflict] = useState<PreviewConflictState | null>(null);

  const [search, setSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const [showInactive, setShowInactive] = useState(false);
  const [confirmDeleteCatId, setConfirmDeleteCatId] = useState<string | null>(null);

  const [platformModalOpen, setPlatformModalOpen] = useState(false);
  const [editingPlatform, setEditingPlatform] = useState<MobilePlatform | null>(null);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<MobileCategory | null>(null);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [browserPlatform, setBrowserPlatform] = useState<MobilePlatform | null>(null);
  const [externalPromptPlatform, setExternalPromptPlatform] = useState<MobilePlatform | null>(null);

  const syncVersionRef = useRef(0);
  syncVersionRef.current = syncVersion;

  const theme = useMemo(
    () => getPreviewThemeClasses(preferences?.theme),
    [preferences?.theme]
  );

  const applySnapshot = useCallback((snapshot: MobileSnapshotResponse) => {
    setCategories(snapshot.categories);
    setPlatforms(snapshot.platforms);
    setFavorites(snapshot.favorites);
    setPreferences(snapshot.preferences);
    setSyncVersion(snapshot.syncVersion);
    syncVersionRef.current = snapshot.syncVersion;
    setUnreadCount(snapshot.unreadNotificationsCount ?? 0);
    setLastSyncAt(new Date().toISOString());
  }, []);

  const loadSnapshot = useCallback(
    async (activeToken: string) => {
      setSyncing(true);
      setErrorMessage(null);
      try {
        const snapshot = await apiFetch<MobileSnapshotResponse>('/api/sync/snapshot?sinceVersion=0', {
          token: activeToken,
        });
        applySnapshot(snapshot);
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          setPreviewToken(null);
          setPreviewUser(null);
          setUsesOwnSession(false);
          setErrorMessage('Sessão expirada. Entre novamente.');
        } else {
          setErrorMessage(err instanceof Error ? err.message : 'Falha ao sincronizar catálogo.');
        }
      } finally {
        setSyncing(false);
      }
    },
    [applySnapshot]
  );

  const syncIncremental = useCallback(async () => {
    if (!previewToken) return;
    setSyncing(true);
    try {
      const since = syncVersionRef.current;
      if (since <= 0) {
        await loadSnapshot(previewToken);
        return;
      }
      const changes = await apiFetch<MobileSyncChangesResponse>(
        `/api/sync/changes?since=${since}`,
        { token: previewToken }
      );
      setUnreadCount(changes.unreadNotificationsCount);
      if (changes.preferences) {
        setPreferences(changes.preferences);
      }
      if (changes.hasChanges) {
        setCategories((prev) =>
          mergeSortedByOrder(prev, changes.categories.upserted, changes.categories.deletedIds)
        );
        setPlatforms((prev) =>
          mergeSortedByOrder(prev, changes.platforms.upserted, changes.platforms.deletedIds)
        );
        setFavorites(changes.favorites.items);
        setSyncVersion(changes.syncVersion);
        syncVersionRef.current = changes.syncVersion;
      }
      setLastSyncAt(new Date().toISOString());
      setErrorMessage(null);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        setPreviewToken(null);
        setPreviewUser(null);
        setUsesOwnSession(false);
      } else {
        setErrorMessage(err instanceof Error ? err.message : 'Erro ao atualizar catálogo.');
      }
    } finally {
      setSyncing(false);
    }
  }, [loadSnapshot, previewToken]);

  useEffect(() => {
    if (previewToken) {
      void loadSnapshot(previewToken);
    }
  }, [loadSnapshot, previewToken]);

  // Sincronização periódica conforme preferência do usuário
  useEffect(() => {
    if (!previewToken || !previewUser) return;
    if (preferences && !preferences.autoSync) return;
    const intervalMs = Math.max(15, preferences?.syncIntervalSec ?? 60) * 1000;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncIncremental();
      }
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [preferences, previewToken, previewUser, syncIncremental]);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    if (authMode === 'register' && authName.trim().length < 2) {
      setAuthError('Informe seu nome com pelo menos 2 caracteres.');
      return;
    }
    if (!authEmail.trim() || authPassword.length < 8) {
      setAuthError('Informe um e-mail válido e senha com pelo menos 8 caracteres.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        authMode === 'login'
          ? { email: authEmail.trim(), password: authPassword, deviceName: 'Prévia App Usuário' }
          : {
              name: authName.trim(),
              email: authEmail.trim(),
              password: authPassword,
              deviceName: 'Prévia App Usuário',
            };

      const res = await apiFetch<{ user: UserDto; token: string }>(endpoint, {
        method: 'POST',
        body,
      });
      setPreviewToken(res.token);
      setPreviewUser(res.user);
      setUsesOwnSession(true);
      setAuthPassword('');
      setActiveTab('home');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Falha ao autenticar.');
    } finally {
      setAuthSubmitting(false);
    }
  }

  function handleAttachSharedSession() {
    if (!sharedSession) return;
    setPreviewToken(sharedSession.token);
    setPreviewUser(sharedSession.user);
    setUsesOwnSession(false);
    setAuthError(null);
    setActiveTab('home');
  }

  async function handleLogoutPreview() {
    if (previewToken && usesOwnSession) {
      await apiFetch('/api/auth/logout', { method: 'POST', token: previewToken }).catch(
        () => undefined
      );
    }
    setPreviewToken(null);
    setPreviewUser(null);
    setUsesOwnSession(false);
    setCategories([]);
    setPlatforms([]);
    setFavorites([]);
    setPreferences(null);
    setNotifications([]);
    setUnreadCount(0);
    setSyncVersion(0);
    setLastSyncAt(null);
    setBrowserPlatform(null);
    setExternalPromptPlatform(null);
    setActiveConflict(null);
  }

  const refreshNotifications = useCallback(async () => {
    if (!previewToken) return;
    setNotificationsLoading(true);
    try {
      const res = await apiFetch<{
        notifications: NotificationDto[];
        unreadCount: number;
      }>('/api/notifications', { token: previewToken });
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      // mantém estado atual
    } finally {
      setNotificationsLoading(false);
    }
  }, [previewToken]);

  async function handleOpenNotifications() {
    setNotificationsOpen(true);
    await refreshNotifications();
  }

  async function handleMarkNotificationRead(id: string) {
    if (!previewToken) return;
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    setUnreadCount((prev) => Math.max(0, prev - 1));
    await apiFetch(`/api/notifications/${id}/read`, {
      method: 'PATCH',
      token: previewToken,
    }).catch(() => undefined);
  }

  async function handleMarkAllNotificationsRead() {
    if (!previewToken) return;
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    setUnreadCount(0);
    await apiFetch('/api/notifications/read-all', {
      method: 'POST',
      token: previewToken,
    }).catch(() => undefined);
  }

  async function handleToggleFavorite(platform: MobilePlatform) {
    if (!previewToken) return;
    try {
      if (platform.isFavorite) {
        await apiFetch(`/api/favorites/${platform.id}`, {
          method: 'DELETE',
          token: previewToken,
        });
      } else {
        await apiFetch(`/api/favorites/${platform.id}`, {
          method: 'POST',
          token: previewToken,
        });
      }
      await syncIncremental();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Erro ao atualizar favorito.');
    }
  }

  async function handleReorderFavorites(platformId: string, direction: 'up' | 'down') {
    if (!previewToken) return;
    const currentIds = favorites.map((f) => f.platformId);
    const nextIds = moveIdInArray(currentIds, platformId, direction);
    if (nextIds === currentIds) return;
    setFavorites(nextIds.map((id, idx) => ({ platformId: id, sortOrder: idx + 1 })));
    try {
      await apiFetch('/api/favorites/reorder', {
        method: 'POST',
        token: previewToken,
        body: { orderedPlatformIds: nextIds },
      });
      await syncIncremental();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Erro ao reordenar favoritos.');
    }
  }

  async function handleSavePlatform(input: {
    id?: string;
    name: string;
    url: string;
    icon: string | null;
    color: string;
    categoryId: string | null;
    description: string;
    openMode: OpenMode;
    status: RecordStatus;
    expectedVersion?: number;
  }) {
    if (!previewToken) return;
    if (input.id) {
      const payload = {
        name: input.name,
        url: input.url,
        icon: input.icon,
        color: input.color,
        categoryId: input.categoryId,
        description: input.description,
        openMode: input.openMode,
        status: input.status,
        expectedVersion: input.expectedVersion,
      };
      try {
        await apiFetch(`/api/platforms/${input.id}`, {
          method: 'PATCH',
          token: previewToken,
          body: payload,
        });
        await syncIncremental();
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 409 && err.code === 'CONFLICT') {
          setActiveConflict({
            entityType: 'platform',
            entityId: input.id,
            message: err.message,
            payload,
            currentServerRecord: err.data?.current as MobilePlatform | undefined,
          });
          return;
        }
        throw err;
      }
    } else {
      await apiFetch('/api/platforms', {
        method: 'POST',
        token: previewToken,
        body: {
          name: input.name,
          url: input.url,
          icon: input.icon,
          color: input.color,
          categoryId: input.categoryId,
          description: input.description,
          openMode: input.openMode,
          status: input.status,
        },
      });
      await syncIncremental();
    }
  }

  async function handleDeletePlatform(platformId: string) {
    if (!previewToken) return;
    await apiFetch(`/api/platforms/${platformId}`, {
      method: 'DELETE',
      token: previewToken,
    });
    await syncIncremental();
  }

  async function handleTogglePlatformStatus(platform: MobilePlatform) {
    if (!previewToken) return;
    const nextStatus: RecordStatus = platform.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const payload = { status: nextStatus, expectedVersion: platform.version };
    try {
      await apiFetch(`/api/platforms/${platform.id}`, {
        method: 'PATCH',
        token: previewToken,
        body: payload,
      });
      await syncIncremental();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409 && err.code === 'CONFLICT') {
        setActiveConflict({
          entityType: 'platform',
          entityId: platform.id,
          message: err.message,
          payload,
          currentServerRecord: err.data?.current as MobilePlatform | undefined,
        });
        return;
      }
      setErrorMessage(err instanceof Error ? err.message : 'Erro ao alterar status.');
    }
  }

  async function handleReorderPlatform(platformId: string, direction: 'up' | 'down') {
    if (!previewToken || !previewUser) return;
    const editableIds = platforms
      .filter((p) => !p.isGlobal || previewUser.role === 'ADMIN')
      .map((p) => p.id);
    const nextIds = moveIdInArray(editableIds, platformId, direction);
    if (nextIds === editableIds) return;
    try {
      await apiFetch('/api/platforms/reorder', {
        method: 'POST',
        token: previewToken,
        body: { orderedIds: nextIds },
      });
      await syncIncremental();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Erro ao reordenar plataformas.');
    }
  }

  async function handleSaveCategory(input: {
    id?: string;
    name: string;
    description: string;
    expectedVersion?: number;
  }) {
    if (!previewToken) return;
    if (input.id) {
      const payload = {
        name: input.name,
        description: input.description,
        expectedVersion: input.expectedVersion,
      };
      try {
        await apiFetch(`/api/categories/${input.id}`, {
          method: 'PATCH',
          token: previewToken,
          body: payload,
        });
        await syncIncremental();
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 409 && err.code === 'CONFLICT') {
          setActiveConflict({
            entityType: 'category',
            entityId: input.id,
            message: err.message,
            payload,
            currentServerRecord: err.data?.current as MobileCategory | undefined,
          });
          return;
        }
        throw err;
      }
    } else {
      await apiFetch('/api/categories', {
        method: 'POST',
        token: previewToken,
        body: {
          name: input.name,
          description: input.description,
          isGlobal: false,
        },
      });
      await syncIncremental();
    }
  }

  async function handleDeleteCategory(categoryId: string) {
    if (!previewToken) return;
    try {
      await apiFetch(`/api/categories/${categoryId}`, {
        method: 'DELETE',
        token: previewToken,
      });
      setConfirmDeleteCatId(null);
      await syncIncremental();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Erro ao excluir categoria.');
    }
  }

  async function handleReorderCategory(categoryId: string, direction: 'up' | 'down') {
    if (!previewToken || !previewUser) return;
    const editableIds = categories
      .filter((c) => !c.isGlobal || previewUser.role === 'ADMIN')
      .map((c) => c.id);
    const nextIds = moveIdInArray(editableIds, categoryId, direction);
    if (nextIds === editableIds) return;
    try {
      await apiFetch('/api/categories/reorder', {
        method: 'POST',
        token: previewToken,
        body: { orderedIds: nextIds },
      });
      await syncIncremental();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Erro ao reordenar categorias.');
    }
  }

  async function handleUpdatePreferences(patch: Partial<UserPreferencesDto>) {
    if (!previewToken) return;
    const previous = preferences;
    setPreferences((prev) => (prev ? { ...prev, ...patch } : prev));
    try {
      const res = await apiFetch<{ preferences: UserPreferencesDto }>('/api/preferences', {
        method: 'PATCH',
        token: previewToken,
        body: patch,
      });
      setPreferences(res.preferences);
    } catch (err) {
      setPreferences(previous);
      setErrorMessage(err instanceof Error ? err.message : 'Erro ao salvar preferências.');
    }
  }

  async function handleResolveConflict(decision: 'reload' | 'overwrite') {
    if (!previewToken || !activeConflict) return;
    const conflict = activeConflict;
    setActiveConflict(null);
    if (decision === 'reload') {
      await loadSnapshot(previewToken);
      return;
    }
    const endpoint =
      conflict.entityType === 'platform'
        ? `/api/platforms/${conflict.entityId}`
        : `/api/categories/${conflict.entityId}`;
    try {
      await apiFetch(endpoint, {
        method: 'PATCH',
        token: previewToken,
        body: { ...conflict.payload, forceOverwrite: true },
      });
      await syncIncremental();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Erro ao sobrescrever registro.');
    }
  }

  function handleOpenPlatform(platform: MobilePlatform) {
    const preferExternal =
      platform.openMode === 'EXTERNAL_BROWSER' ||
      preferences?.defaultOpenMode === 'EXTERNAL_BROWSER';
    if (preferExternal) {
      setExternalPromptPlatform(platform);
      return;
    }
    setBrowserPlatform(platform);
  }

  // Filtragem e agrupamento para Home
  const favoritePlatforms = useMemo(() => {
    const map = new Map(platforms.map((p) => [p.id, p]));
    const ordered = favorites
      .map((f) => map.get(f.platformId))
      .filter((p): p is MobilePlatform => Boolean(p && (showInactive || p.status === 'ACTIVE')));
    if (ordered.length > 0) return ordered;
    return platforms.filter((p) => p.isFavorite && (showInactive || p.status === 'ACTIVE'));
  }, [favorites, platforms, showInactive]);

  const filteredPlatforms = useMemo(() => {
    const term = search.trim().toLowerCase();
    return platforms.filter((p) => {
      if (!showInactive && p.status !== 'ACTIVE') return false;
      if (selectedCategoryId !== 'ALL') {
        if (selectedCategoryId === 'UNCATEGORIZED') {
          if (p.categoryId !== null) return false;
        } else if (p.categoryId !== selectedCategoryId) {
          return false;
        }
      }
      if (!term) return true;
      return (
        p.name.toLowerCase().includes(term) ||
        p.domain.toLowerCase().includes(term) ||
        p.description.toLowerCase().includes(term)
      );
    });
  }, [platforms, search, selectedCategoryId, showInactive]);

  const groupedSections = useMemo(() => {
    const categoryOrder = new Map(categories.map((c, idx) => [c.id, { cat: c, idx }]));
    const sections = new Map<
      string,
      { id: string; title: string; order: number; items: MobilePlatform[] }
    >();

    for (const p of filteredPlatforms) {
      const key = p.categoryId ?? 'UNCATEGORIZED';
      const entry = p.categoryId ? categoryOrder.get(p.categoryId) : undefined;
      const existing = sections.get(key);
      if (existing) {
        existing.items.push(p);
      } else {
        sections.set(key, {
          id: key,
          title: entry ? entry.cat.name : 'Sem categoria',
          order: entry ? entry.idx : 9999,
          items: [p],
        });
      }
    }

    return Array.from(sections.values()).sort((a, b) => a.order - b.order);
  }, [categories, filteredPlatforms]);

  const formattedSyncTime = lastSyncAt
    ? new Date(lastSyncAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
    : '—';

  const canEditPlatform = (platform: MobilePlatform) =>
    Boolean(previewUser && (!platform.isGlobal || previewUser.role === 'ADMIN'));

  const canEditCategory = (cat: MobileCategory) =>
    Boolean(previewUser && (!cat.isGlobal || previewUser.role === 'ADMIN'));

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex flex-col">
      {/* Barra superior da prévia */}
      <header className="border-b border-zinc-800/80 px-4 sm:px-6 py-3.5">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={onBackToAdmin}
              className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-medium text-zinc-200 hover:bg-zinc-900 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Painel Admin</span>
            </button>
            <span className="text-sm font-semibold tracking-tight text-white truncate">
              Prévia do App do Usuário
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden md:flex items-center p-1 rounded-lg border border-zinc-800 bg-zinc-950">
              <button
                type="button"
                onClick={() => setViewportMode('phone')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                  viewportMode === 'phone'
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Celular</span>
              </button>
              <button
                type="button"
                onClick={() => setViewportMode('expanded')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap ${
                  viewportMode === 'expanded'
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Expandido</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 flex flex-col lg:flex-row items-start justify-center gap-8">
        {/* Simulador / Container do App */}
        <section
          className={`w-full relative overflow-hidden flex flex-col border ${theme.border} ${theme.rootBg} ${
            viewportMode === 'phone'
              ? 'max-w-[400px] mx-auto lg:mx-0 h-[760px] rounded-[28px] shadow-2xl'
              : 'max-w-5xl mx-auto min-h-[720px] rounded-2xl'
          }`}
        >
          {!previewToken || !previewUser ? (
            /* Tela de Login / Cadastro do App */
            <div className="flex-1 overflow-y-auto p-5 flex flex-col justify-center gap-6">
              <div className="space-y-2">
                <h1 className="text-xl font-bold tracking-tight">HUB DE PLATAFORMAS</h1>
                <p className={`text-xs leading-relaxed ${theme.textMuted}`}>
                  Centralize atalhos, categorias e navegação integrada no mesmo ambiente.
                </p>
              </div>

              {sharedSession && (
                <div className={`rounded-2xl border p-4 space-y-2.5 ${theme.surfaceBg} ${theme.border}`}>
                  <p className="text-xs font-semibold">Sessão ativa detectada</p>
                  <p className={`text-xs ${theme.textMuted}`}>
                    Entrar diretamente como{' '}
                    <span className="font-mono">{sharedSession.user.email}</span> (
                    {sharedSession.user.role}).
                  </p>
                  <button
                    type="button"
                    onClick={handleAttachSharedSession}
                    className={`w-full h-10 rounded-xl text-xs font-semibold transition-colors ${theme.primaryBtn}`}
                  >
                    Entrar com sessão atual
                  </button>
                </div>
              )}

              <div className={`rounded-2xl border p-5 space-y-3 ${theme.surfaceBg} ${theme.border}`}>
                <div className={`grid grid-cols-2 p-1 rounded-xl border ${theme.rootBg} ${theme.border}`}>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setAuthError(null);
                    }}
                    className={`py-2 text-xs font-semibold rounded-lg whitespace-nowrap ${
                      authMode === 'login' ? theme.primaryBtn : theme.textMuted
                    }`}
                  >
                    Entrar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('register');
                      setAuthError(null);
                    }}
                    className={`py-2 text-xs font-semibold rounded-lg whitespace-nowrap ${
                      authMode === 'register' ? theme.primaryBtn : theme.textMuted
                    }`}
                  >
                    Criar conta
                  </button>
                </div>

                <form onSubmit={handleAuthSubmit} className="space-y-3">
                  {authMode === 'register' && (
                    <div className="space-y-1">
                      <label className={`block text-xs font-medium ${theme.textMuted}`}>Nome</label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={authName}
                        onChange={(e) => setAuthName(e.target.value)}
                        placeholder="Seu nome"
                        className={`w-full h-10 px-3 rounded-xl border text-xs focus:outline-none ${theme.border} ${theme.inputBg}`}
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className={`block text-xs font-medium ${theme.textMuted}`}>E-mail</label>
                    <input
                      type="email"
                      required
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      placeholder="usuario@empresa.com.br"
                      className={`w-full h-10 px-3 rounded-xl border text-xs focus:outline-none ${theme.border} ${theme.inputBg}`}
                    />
                  </div>

                  <div className="space-y-1">
                    <label className={`block text-xs font-medium ${theme.textMuted}`}>Senha</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                      placeholder="Mínimo 8 caracteres"
                      className={`w-full h-10 px-3 rounded-xl border text-xs focus:outline-none ${theme.border} ${theme.inputBg}`}
                    />
                  </div>

                  {authError && (
                    <div role="alert" className={`rounded-xl border p-3 text-xs ${theme.dangerBox}`}>
                      {authError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={authSubmitting}
                    className={`w-full h-10 rounded-xl text-xs font-semibold disabled:opacity-60 ${theme.primaryBtn}`}
                  >
                    {authSubmitting
                      ? 'Conectando...'
                      : authMode === 'login'
                        ? 'Entrar no Hub'
                        : 'Criar conta de usuário'}
                  </button>
                </form>
              </div>
            </div>
          ) : (
            /* App Autenticado com Abas */
            <>
              <div className="flex-1 overflow-y-auto p-4 pb-6 space-y-5">
                {errorMessage && (
                  <div className={`rounded-xl border p-3 flex items-center justify-between gap-2 text-xs ${theme.dangerBox}`}>
                    <span>{errorMessage}</span>
                    <button
                      type="button"
                      onClick={() => setErrorMessage(null)}
                      aria-label="Dispensar erro"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {activeConflict && (
                  <div className={`rounded-xl border p-3.5 space-y-2.5 ${theme.surfaceBg} ${theme.border}`}>
                    <p className="text-xs font-semibold">Conflito de versão detectado (HTTP 409)</p>
                    <p className={`text-xs leading-relaxed ${theme.textMuted}`}>
                      {activeConflict.message}
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleResolveConflict('reload')}
                        className={`flex-1 h-8 rounded-lg border text-xs font-medium ${theme.secondaryBtn}`}
                      >
                        Recarregar do servidor
                      </button>
                      <button
                        type="button"
                        onClick={() => handleResolveConflict('overwrite')}
                        className={`flex-1 h-8 rounded-lg text-xs font-semibold ${theme.primaryBtn}`}
                      >
                        Sobrescrever
                      </button>
                    </div>
                  </div>
                )}

                {externalPromptPlatform && (
                  <div className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${theme.surfaceBg} ${theme.border}`}>
                    <div className="min-w-0">
                      <p className="text-xs font-semibold truncate">
                        {externalPromptPlatform.name}
                      </p>
                      <p className={`text-[11px] truncate ${theme.textMuted}`}>
                        Configurada para abrir no navegador externo
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={externalPromptPlatform.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setExternalPromptPlatform(null)}
                        className={`h-8 px-3 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap ${theme.primaryBtn}`}
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Abrir</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => setExternalPromptPlatform(null)}
                        aria-label="Fechar aviso"
                        className={`w-8 h-8 rounded-lg flex items-center justify-center ${theme.textMuted}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {activeTab === 'home' && (
                  <div className="space-y-5">
                    {/* Cabeçalho Launcher */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="text-base font-bold tracking-tight truncate">
                          HUB DE PLATAFORMAS
                        </h2>
                        <p className={`text-[11px] font-mono tabular-nums truncate ${theme.textMuted}`}>
                          Última sincronização: {formattedSyncTime} · v{syncVersion}
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={handleOpenNotifications}
                          aria-label="Notificações"
                          className={`relative w-9 h-9 rounded-xl border flex items-center justify-center ${theme.secondaryBtn}`}
                        >
                          <Bell className="w-4 h-4" />
                          {unreadCount > 0 && (
                            <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                              {unreadCount > 9 ? '9+' : unreadCount}
                            </span>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => syncIncremental()}
                          aria-label="Atualizar agora"
                          className={`w-9 h-9 rounded-xl border flex items-center justify-center ${theme.secondaryBtn}`}
                        >
                          <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPlatform(null);
                            setPlatformModalOpen(true);
                          }}
                          className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap ${theme.primaryBtn}`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Adicionar</span>
                        </button>
                      </div>
                    </div>

                    {/* Pesquisa */}
                    <div className={`flex items-center gap-2 h-10 px-3 rounded-xl border ${theme.surfaceBg} ${theme.border}`}>
                      <Search className={`w-4 h-4 shrink-0 ${theme.textSubtle}`} />
                      <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Pesquisar plataforma ou domínio..."
                        className="flex-1 bg-transparent text-xs focus:outline-none"
                      />
                    </div>

                    {/* Favoritas em destaque */}
                    {favoritePlatforms.length > 0 && !search.trim() && (
                      <div className="space-y-2.5">
                        <h3 className={`text-xs font-semibold ${theme.textMuted}`}>
                          Favoritas em destaque
                        </h3>
                        <div className="flex gap-2.5 overflow-x-auto pb-1">
                          {favoritePlatforms.map((item) => (
                            <div
                              key={item.id}
                              onClick={() => handleOpenPlatform(item)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') handleOpenPlatform(item);
                              }}
                              className={`w-32 shrink-0 rounded-2xl border p-3 space-y-2.5 cursor-pointer transition-opacity hover:opacity-90 ${theme.surfaceBg} ${theme.border}`}
                            >
                              <div className="flex items-start justify-between">
                                <MobilePlatformIcon
                                  name={item.name}
                                  iconUrl={item.icon}
                                  accentColor={item.color}
                                  size="sm"
                                  borderClass={theme.border}
                                />
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleToggleFavorite(item);
                                  }}
                                  aria-label={`Remover ${item.name} dos favoritos`}
                                  className="p-1"
                                >
                                  <Star className="w-3.5 h-3.5 fill-current" />
                                </button>
                              </div>
                              <div>
                                <p className="text-xs font-semibold truncate">{item.name}</p>
                                <p className={`text-[11px] truncate ${theme.textSubtle}`}>
                                  {item.domain}
                                </p>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Filtro por categoria */}
                    <div className="space-y-2">
                      <div className="flex gap-1.5 overflow-x-auto pb-1">
                        <button
                          type="button"
                          onClick={() => setSelectedCategoryId('ALL')}
                          className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                            selectedCategoryId === 'ALL'
                              ? theme.primaryBtn
                              : `${theme.surfaceBg} ${theme.border} ${theme.textMuted}`
                          }`}
                        >
                          Todas
                        </button>
                        {categories.map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => setSelectedCategoryId(cat.id)}
                            className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                              selectedCategoryId === cat.id
                                ? theme.primaryBtn
                                : `${theme.surfaceBg} ${theme.border} ${theme.textMuted}`
                            }`}
                          >
                            {cat.name}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center justify-between text-[11px]">
                        <span className={`font-mono tabular-nums ${theme.textSubtle}`}>
                          {filteredPlatforms.length} plataforma(s)
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowInactive((v) => !v)}
                          className={`underline ${theme.textMuted}`}
                        >
                          {showInactive ? 'Ocultar inativas' : 'Ver inativas'}
                        </button>
                      </div>
                    </div>

                    {/* Grade agrupada por categoria */}
                    {groupedSections.length === 0 ? (
                      <div className={`rounded-2xl border p-8 text-center space-y-2 ${theme.surfaceBg} ${theme.border}`}>
                        <p className="text-sm font-semibold">Nenhuma plataforma encontrada</p>
                        <p className={`text-xs ${theme.textMuted}`}>
                          Ajuste a pesquisa ou adicione um novo atalho no botão acima.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-5">
                        {groupedSections.map((group) => (
                          <div key={group.id} className="space-y-2.5">
                            <div className="flex items-center justify-between">
                              <h3 className={`text-xs font-semibold ${theme.textMuted}`}>
                                {group.title}
                              </h3>
                              <span className={`text-[11px] font-mono tabular-nums ${theme.textSubtle}`}>
                                {group.items.length}
                              </span>
                            </div>

                            <div
                              className={`grid gap-2.5 ${
                                viewportMode === 'expanded'
                                  ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4'
                                  : 'grid-cols-2'
                              }`}
                            >
                              {group.items.map((item) => (
                                <div
                                  key={item.id}
                                  onClick={() => handleOpenPlatform(item)}
                                  role="button"
                                  tabIndex={0}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ')
                                      handleOpenPlatform(item);
                                  }}
                                  className={`rounded-2xl border p-3 flex flex-col justify-between gap-3 min-h-[118px] cursor-pointer transition-opacity hover:opacity-90 ${theme.surfaceBg} ${theme.border} ${
                                    item.status === 'INACTIVE' ? 'opacity-60' : ''
                                  }`}
                                >
                                  <div className="flex items-start justify-between gap-1">
                                    <MobilePlatformIcon
                                      name={item.name}
                                      iconUrl={item.icon}
                                      accentColor={item.color}
                                      size="md"
                                      borderClass={theme.border}
                                    />
                                    <div className="flex items-center">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void handleToggleFavorite(item);
                                        }}
                                        aria-label="Alternar favorito"
                                        className={`p-1.5 ${theme.textMuted}`}
                                      >
                                        <Star
                                          className={`w-3.5 h-3.5 ${
                                            item.isFavorite ? 'fill-current text-white' : ''
                                          }`}
                                        />
                                      </button>
                                      {canEditPlatform(item) && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setEditingPlatform(item);
                                            setPlatformModalOpen(true);
                                          }}
                                          aria-label={`Editar ${item.name}`}
                                          className={`p-1.5 ${theme.textMuted}`}
                                        >
                                          <Pencil className="w-3.5 h-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold truncate">{item.name}</p>
                                    <p className={`text-[11px] truncate ${theme.textSubtle}`}>
                                      {item.domain}
                                      {item.status === 'INACTIVE' ? ' · Inativa' : ''}
                                      {item.isDemo ? ' · Demo' : ''}
                                    </p>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'favorites' && (
                  <div className="space-y-4">
                    <div>
                      <h2 className="text-base font-bold">Favoritos</h2>
                      <p className={`text-xs ${theme.textMuted}`}>
                        Reordene seus atalhos fixados para aparecerem primeiro no Hub.
                      </p>
                    </div>

                    {favorites.length === 0 ? (
                      <div className={`rounded-2xl border p-8 text-center space-y-2 ${theme.surfaceBg} ${theme.border}`}>
                        <Star className={`w-6 h-6 mx-auto ${theme.textSubtle}`} />
                        <p className="text-sm font-semibold">Nenhum favorito ainda</p>
                        <p className={`text-xs ${theme.textMuted}`}>
                          Toque na estrela de qualquer plataforma na aba Início para fixá-la aqui.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {favorites.map((fav, idx) => {
                          const item = platforms.find((p) => p.id === fav.platformId);
                          if (!item) return null;
                          return (
                            <div
                              key={item.id}
                              className={`rounded-2xl border p-3 flex items-center gap-3 ${theme.surfaceBg} ${theme.border}`}
                            >
                              <button
                                type="button"
                                onClick={() => handleOpenPlatform(item)}
                                className="flex-1 min-w-0 flex items-center gap-3 text-left"
                              >
                                <MobilePlatformIcon
                                  name={item.name}
                                  iconUrl={item.icon}
                                  accentColor={item.color}
                                  size="md"
                                  borderClass={theme.border}
                                />
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold truncate">{item.name}</p>
                                  <p className={`text-[11px] truncate ${theme.textSubtle}`}>
                                    {item.domain}
                                  </p>
                                </div>
                              </button>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => handleReorderFavorites(item.id, 'up')}
                                  aria-label="Subir favorito"
                                  className={`w-8 h-8 rounded-lg border flex items-center justify-center disabled:opacity-40 ${theme.secondaryBtn}`}
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === favorites.length - 1}
                                  onClick={() => handleReorderFavorites(item.id, 'down')}
                                  aria-label="Descer favorito"
                                  className={`w-8 h-8 rounded-lg border flex items-center justify-center disabled:opacity-40 ${theme.secondaryBtn}`}
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleFavorite(item)}
                                  aria-label="Remover favorito"
                                  className={`w-8 h-8 rounded-lg border flex items-center justify-center ${theme.secondaryBtn}`}
                                >
                                  <Star className="w-3.5 h-3.5 fill-current" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}

                {activeTab === 'categories' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <h2 className="text-base font-bold">Categorias</h2>
                        <p className={`text-xs ${theme.textMuted}`}>
                          Organize categorias pessoais e atalhos.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCategory(null);
                          setCategoryModalOpen(true);
                        }}
                        className={`h-9 px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap ${theme.primaryBtn}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Nova</span>
                      </button>
                    </div>

                    <div className="space-y-3">
                      {categories.map((cat) => {
                        const catPlatforms = platforms.filter((p) => p.categoryId === cat.id);
                        const editable = canEditCategory(cat);
                        return (
                          <div
                            key={cat.id}
                            className={`rounded-2xl border p-3.5 space-y-3 ${theme.surfaceBg} ${theme.border}`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-semibold truncate">{cat.name}</p>
                                <p className={`text-[11px] ${theme.textSubtle}`}>
                                  {cat.isGlobal ? 'Catálogo global' : 'Categoria pessoal'} ·{' '}
                                  {catPlatforms.length} plataforma(s)
                                </p>
                              </div>

                              {editable && (
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleReorderCategory(cat.id, 'up')}
                                    aria-label="Subir categoria"
                                    className={`w-7 h-7 rounded-lg border flex items-center justify-center ${theme.secondaryBtn}`}
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleReorderCategory(cat.id, 'down')}
                                    aria-label="Descer categoria"
                                    className={`w-7 h-7 rounded-lg border flex items-center justify-center ${theme.secondaryBtn}`}
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingCategory(cat);
                                      setCategoryModalOpen(true);
                                    }}
                                    aria-label={`Editar ${cat.name}`}
                                    className={`w-7 h-7 rounded-lg border flex items-center justify-center ${theme.secondaryBtn}`}
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setConfirmDeleteCatId(
                                        confirmDeleteCatId === cat.id ? null : cat.id
                                      )
                                    }
                                    aria-label={`Excluir ${cat.name}`}
                                    className={`w-7 h-7 rounded-lg border flex items-center justify-center ${theme.dangerBox}`}
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              )}
                            </div>

                            {confirmDeleteCatId === cat.id && (
                              <div className={`rounded-xl border p-2.5 space-y-2 ${theme.dangerBox}`}>
                                <p className="text-[11px] font-medium">
                                  Excluir "{cat.name}"? As plataformas ficarão sem categoria.
                                </p>
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteCategory(cat.id)}
                                    className="flex-1 h-7 rounded-lg bg-red-600 text-white text-[11px] font-semibold"
                                  >
                                    Excluir
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteCatId(null)}
                                    className={`flex-1 h-7 rounded-lg border text-[11px] font-medium ${theme.secondaryBtn}`}
                                  >
                                    Cancelar
                                  </button>
                                </div>
                              </div>
                            )}

                            {catPlatforms.length > 0 && (
                              <div className={`border-t pt-2.5 space-y-2 ${theme.border}`}>
                                {catPlatforms.map((plat) => (
                                  <div
                                    key={plat.id}
                                    className="flex items-center justify-between gap-2"
                                  >
                                    <button
                                      type="button"
                                      onClick={() => handleOpenPlatform(plat)}
                                      className="flex-1 min-w-0 text-left"
                                    >
                                      <p className="text-xs font-medium truncate">{plat.name}</p>
                                      <p className={`text-[11px] truncate ${theme.textSubtle}`}>
                                        {plat.domain}
                                        {plat.status === 'INACTIVE' ? ' · Inativa' : ''}
                                      </p>
                                    </button>

                                    {canEditPlatform(plat) && (
                                      <div className="flex items-center gap-1 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => handleReorderPlatform(plat.id, 'up')}
                                          aria-label="Subir plataforma"
                                          className={`w-7 h-7 rounded-lg border flex items-center justify-center ${theme.secondaryBtn}`}
                                        >
                                          <ArrowUp className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => handleTogglePlatformStatus(plat)}
                                          aria-label="Ativar ou desativar plataforma"
                                          className={`w-7 h-7 rounded-lg border flex items-center justify-center ${theme.secondaryBtn}`}
                                        >
                                          <Power className="w-3 h-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingPlatform(plat);
                                            setPlatformModalOpen(true);
                                          }}
                                          aria-label="Editar plataforma"
                                          className={`w-7 h-7 rounded-lg border flex items-center justify-center ${theme.secondaryBtn}`}
                                        >
                                          <Pencil className="w-3 h-3" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeTab === 'profile' && (
                  <div className="space-y-4">
                    <h2 className="text-base font-bold">Perfil e Preferências</h2>

                    {/* Cartão da conta */}
                    <div className={`rounded-2xl border p-4 space-y-1 ${theme.surfaceBg} ${theme.border}`}>
                      <p className="text-sm font-semibold">{previewUser.name}</p>
                      <p className={`text-xs font-mono ${theme.textMuted}`}>{previewUser.email}</p>
                      <p className={`text-[11px] ${theme.textSubtle}`}>
                        Perfil: {previewUser.role === 'ADMIN' ? 'Administrador' : 'Usuário padrão'}
                      </p>
                    </div>

                    {/* Central de notificações */}
                    <button
                      type="button"
                      onClick={handleOpenNotifications}
                      className={`w-full rounded-2xl border p-4 flex items-center justify-between ${theme.surfaceBg} ${theme.border}`}
                    >
                      <div className="flex items-center gap-3">
                        <Bell className="w-4 h-4" />
                        <div className="text-left">
                          <p className="text-xs font-semibold">Central de notificações</p>
                          <p className={`text-[11px] ${theme.textMuted}`}>
                            {unreadCount > 0 ? `${unreadCount} não lida(s)` : 'Nenhuma pendência'}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className={`w-4 h-4 ${theme.textSubtle}`} />
                    </button>

                    {/* Sincronização */}
                    <div className={`rounded-2xl border p-4 space-y-3 ${theme.surfaceBg} ${theme.border}`}>
                      <div className="flex items-center justify-between text-xs">
                        <span className={theme.textMuted}>Versão do catálogo</span>
                        <span className="font-mono tabular-nums font-semibold">v{syncVersion}</span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className={theme.textMuted}>Última sincronização</span>
                        <span className="font-mono tabular-nums">{formattedSyncTime}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => syncIncremental()}
                        disabled={syncing}
                        className={`w-full h-9 rounded-xl border text-xs font-semibold ${theme.secondaryBtn}`}
                      >
                        {syncing ? 'Sincronizando...' : 'Atualizar agora'}
                      </button>
                    </div>

                    {/* Preferências */}
                    {preferences && (
                      <div className={`rounded-2xl border p-4 space-y-4 ${theme.surfaceBg} ${theme.border}`}>
                        <div className="space-y-1.5">
                          <p className="text-xs font-semibold">Tema do aplicativo</p>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                { id: 'dark', label: 'Escuro' },
                                { id: 'light', label: 'Claro' },
                                { id: 'system', label: 'Sistema' },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => handleUpdatePreferences({ theme: opt.id })}
                                className={`h-8 rounded-lg border text-[11px] font-semibold ${
                                  preferences.theme === opt.id
                                    ? theme.primaryBtn
                                    : `${theme.rootBg} ${theme.border} ${theme.textMuted}`
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <p className="text-xs font-semibold">Abertura padrão de links</p>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdatePreferences({ defaultOpenMode: 'INTERNAL_WEBVIEW' })
                              }
                              className={`h-8 rounded-lg border text-[11px] font-semibold ${
                                preferences.defaultOpenMode === 'INTERNAL_WEBVIEW'
                                  ? theme.primaryBtn
                                  : `${theme.rootBg} ${theme.border} ${theme.textMuted}`
                              }`}
                            >
                              No aplicativo
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdatePreferences({ defaultOpenMode: 'EXTERNAL_BROWSER' })
                              }
                              className={`h-8 rounded-lg border text-[11px] font-semibold ${
                                preferences.defaultOpenMode === 'EXTERNAL_BROWSER'
                                  ? theme.primaryBtn
                                  : `${theme.rootBg} ${theme.border} ${theme.textMuted}`
                              }`}
                            >
                              Navegador externo
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-3">
                          <div>
                            <p className="text-xs font-semibold">Sincronização automática</p>
                            <p className={`text-[11px] ${theme.textSubtle}`}>
                              Buscar alterações a cada {preferences.syncIntervalSec}s
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdatePreferences({ autoSync: !preferences.autoSync })
                            }
                            className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold ${
                              preferences.autoSync
                                ? theme.primaryBtn
                                : `${theme.rootBg} ${theme.border} ${theme.textMuted}`
                            }`}
                          >
                            {preferences.autoSync ? 'Ligada' : 'Desligada'}
                          </button>
                        </div>

                        <div className="space-y-1.5">
                          <p className="text-xs font-semibold">Notificações recebidas</p>
                          <div className="space-y-2">
                            {(
                              [
                                {
                                  key: 'notificationsEnabled',
                                  label: 'Ativar notificações no Hub',
                                },
                                {
                                  key: 'notifyNewPlatforms',
                                  label: 'Novas plataformas globais',
                                },
                                {
                                  key: 'notifyUpdates',
                                  label: 'Atualizações de plataformas',
                                },
                                {
                                  key: 'notifyAdminAlerts',
                                  label: 'Avisos administrativos',
                                },
                              ] as const
                            ).map((toggle) => (
                              <div
                                key={toggle.key}
                                className="flex items-center justify-between gap-2 text-xs"
                              >
                                <span className={theme.textMuted}>{toggle.label}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleUpdatePreferences({
                                      [toggle.key]: !preferences[toggle.key],
                                    })
                                  }
                                  className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold ${
                                    preferences[toggle.key]
                                      ? theme.primaryBtn
                                      : `${theme.rootBg} ${theme.border} ${theme.textMuted}`
                                  }`}
                                >
                                  {preferences[toggle.key] ? 'Sim' : 'Não'}
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleLogoutPreview}
                      className={`w-full h-10 rounded-xl border text-xs font-semibold ${theme.dangerBox}`}
                    >
                      Sair da conta
                    </button>
                  </div>
                )}
              </div>

              {/* Barra de abas inferior */}
              <nav className={`grid grid-cols-4 border-t shrink-0 backdrop-blur-md ${theme.tabBarBg}`}>
                {(
                  [
                    { key: 'home', label: 'Início', icon: Home },
                    { key: 'favorites', label: 'Favoritos', icon: Star },
                    { key: 'categories', label: 'Categorias', icon: FolderKanban },
                    { key: 'profile', label: 'Perfil', icon: UserIcon },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setActiveTab(tab.key)}
                      className={`min-h-[54px] flex flex-col items-center justify-center gap-1 transition-colors ${
                        active ? theme.text : theme.textSubtle
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span className="text-[11px] font-medium whitespace-nowrap">
                        {tab.label}
                      </span>
                    </button>
                  );
                })}
              </nav>
            </>
          )}

          {/* Modais e Browser interno dentro do aparelho */}
          <MobilePlatformModal
            open={platformModalOpen}
            theme={theme}
            categories={categories}
            editingPlatform={editingPlatform}
            defaultOpenMode={preferences?.defaultOpenMode ?? 'INTERNAL_WEBVIEW'}
            canDelete={Boolean(
              editingPlatform &&
                previewUser &&
                (!editingPlatform.isGlobal || previewUser.role === 'ADMIN')
            )}
            onInspectUrl={async (url) => {
              const res = await apiFetch<{ metadata: InspectedMetadataDto }>(
                '/api/platforms/inspect-url',
                { method: 'POST', token: previewToken, body: { url } }
              );
              return res.metadata;
            }}
            onSave={handleSavePlatform}
            onDelete={handleDeletePlatform}
            onClose={() => setPlatformModalOpen(false)}
          />

          <MobileCategoryModal
            open={categoryModalOpen}
            theme={theme}
            editingCategory={editingCategory}
            onSave={handleSaveCategory}
            onClose={() => setCategoryModalOpen(false)}
          />

          <MobileNotificationsSheet
            open={notificationsOpen}
            theme={theme}
            notifications={notifications}
            unreadCount={unreadCount}
            loading={notificationsLoading}
            onRefresh={refreshNotifications}
            onMarkRead={handleMarkNotificationRead}
            onMarkAllRead={handleMarkAllNotificationsRead}
            onOpenPlatformId={(platformId) => {
              const found = platforms.find((p) => p.id === platformId);
              if (found) handleOpenPlatform(found);
            }}
            onClose={() => setNotificationsOpen(false)}
          />

          {browserPlatform && (
            <MobileBrowserView
              platform={browserPlatform}
              theme={theme}
              onClose={() => setBrowserPlatform(null)}
            />
          )}
        </section>

        {/* Painel lateral contextual no modo Celular (desktop) */}
        {viewportMode === 'phone' && (
          <aside className="w-full lg:w-80 shrink-0 border border-zinc-800 bg-[#111114] rounded-2xl p-6 space-y-5">
            <div className="space-y-1.5">
              <h2 className="text-sm font-semibold text-white">Sobre esta prévia</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Esta tela reproduz o aplicativo do usuário conectado ao backend SQLite real desta
                instância. Todas as ações (favoritos, categorias pessoais, preferências e
                notificações) são persistidas no banco.
              </p>
            </div>

            <div className="border-t border-zinc-800 pt-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Conta na prévia</span>
                <span className="font-mono text-zinc-200 truncate">
                  {previewUser ? previewUser.email : 'Desconectado'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Versão sincronizada</span>
                <span className="font-mono tabular-nums text-zinc-200">v{syncVersion}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Plataformas visíveis</span>
                <span className="font-mono tabular-nums text-zinc-200">{platforms.length}</span>
              </div>
            </div>

            <div className="border-t border-zinc-800 pt-4 space-y-2 text-xs text-zinc-400 leading-relaxed">
              <p className="font-medium text-zinc-200">Diferença web vs aplicativo nativo</p>
              <p>
                No navegador web, sites que bloqueiam incorporação (X-Frame-Options ou CSP) não
                carregam dentro de iframes — use o botão Abrir fora. No app React Native (/mobile),
                eles abrem com react-native-webview e cookies persistentes.
              </p>
            </div>
          </aside>
        )}
      </main>
    </div>
  );
}
