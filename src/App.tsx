import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  FileText,
  FolderKanban,
  LayoutDashboard,
  Layers,
  Lock,
  LogOut,
  Menu,
  RefreshCw,
  SlidersHorizontal,
  Smartphone,
  Users,
  X,
} from 'lucide-react';
import { AuditLogsView } from './components/AuditLogsView';
import { CategoriesManager } from './components/CategoriesManager';
import { NotificationsManager } from './components/NotificationsManager';
import { PlatformsManager } from './components/PlatformsManager';
import { PreferencesView } from './components/PreferencesView';
import { UserAppPreview } from './components/UserAppPreview';
import { UsersManager } from './components/UsersManager';
import { apiFetch } from './services/adminApi';
import type {
  AuditLogDto,
  CategoryDto,
  DashboardMetricsDto,
  NotificationDto,
  PlatformDto,
  SyncChangesDto,
  UserDto,
  UserPreferencesDto,
} from './types/admin';

type AuthMode = 'setup-admin' | 'login' | 'register' | 'forgot-password' | 'reset-password';
type AdminSection =
  | 'dashboard'
  | 'platforms'
  | 'categories'
  | 'users'
  | 'notifications'
  | 'preferences'
  | 'audit';

const SECTION_LABELS: Record<AdminSection, string> = {
  dashboard: 'Dashboard',
  platforms: 'Plataformas',
  categories: 'Categorias',
  users: 'Usuários',
  notifications: 'Notificações',
  preferences: 'Preferências',
  audit: 'Auditoria',
};

interface AdminSessionCache {
  userId: string;
  syncVersion: number;
  lastSyncAt: string;
  metrics: DashboardMetricsDto | null;
  platforms: PlatformDto[];
  categories: CategoryDto[];
  recentLogs: AuditLogDto[];
  notifications: NotificationDto[];
  unreadCount: number;
  pushConfigured: boolean;
  preferences: UserPreferencesDto | null;
}

function mergeByIdSorted<T extends { id: string; sortOrder: number; name: string }>(
  existing: T[],
  upserted: T[],
  deletedIds: string[]
): T[] {
  const deletedSet = new Set(deletedIds);
  const map = new Map<string, T>();
  for (const item of existing) {
    if (!deletedSet.has(item.id)) map.set(item.id, item);
  }
  for (const item of upserted) {
    map.set(item.id, item);
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

export default function App() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserDto | null>(null);
  const [appView, setAppView] = useState<'admin' | 'user-preview'>(() => {
    if (typeof window !== 'undefined') {
      const view = new URLSearchParams(window.location.search).get('view');
      if (view === 'app') return 'user-preview';
    }
    return 'admin';
  });
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [requiresPasscode, setRequiresPasscode] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [healthStatus, setHealthStatus] = useState<'loading' | 'healthy' | 'error'>('loading');
  const [bootLoading, setBootLoading] = useState(true);

  const [nameInput, setNameInput] = useState('');
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [resetTokenInput, setResetTokenInput] = useState('');
  const [passcodeInput, setPasscodeInput] = useState('');
  const [emailResetEnabled, setEmailResetEnabled] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);

  const [section, setSection] = useState<AdminSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [metrics, setMetrics] = useState<DashboardMetricsDto | null>(null);
  const [platforms, setPlatforms] = useState<PlatformDto[]>([]);
  const [categories, setCategories] = useState<CategoryDto[]>([]);
  const [recentLogs, setRecentLogs] = useState<AuditLogDto[]>([]);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [pushConfigured, setPushConfigured] = useState(false);
  const [preferences, setPreferences] = useState<UserPreferencesDto | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  // Cache em memória da sessão atual
  const sessionCacheRef = useRef<AdminSessionCache | null>(null);
  const syncVersionRef = useRef(0);
  const consecutivePollErrorsRef = useRef(0);

  const syncMetricsVersion = useCallback((nextVersion: number) => {
    syncVersionRef.current = nextVersion;
    if (sessionCacheRef.current) {
      sessionCacheRef.current.syncVersion = nextVersion;
    }
  }, []);

  const checkBootstrapStatus = useCallback(async (preserveAuthMode = false) => {
    setBootLoading(true);
    try {
      const [health, setup, resetStatus] = await Promise.all([
        apiFetch<{ status: string }>('/api/health'),
        apiFetch<{ needsAdminSetup: boolean; requiresPasscode: boolean }>('/api/auth/setup-status'),
        apiFetch<{ emailResetEnabled: boolean }>('/api/auth/password-reset-status').catch(() => ({
          emailResetEnabled: false,
        })),
      ]);
      setHealthStatus(health.status === 'healthy' ? 'healthy' : 'error');
      setNeedsAdminSetup(setup.needsAdminSetup);
      setRequiresPasscode(setup.requiresPasscode);
      setEmailResetEnabled(resetStatus.emailResetEnabled);
      if (!preserveAuthMode) {
        setAuthMode(setup.needsAdminSetup ? 'setup-admin' : 'login');
      }
    } catch {
      setHealthStatus('error');
    } finally {
      setBootLoading(false);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tokenFromUrl = params.get('resetToken')?.trim();
    if (tokenFromUrl) {
      setResetTokenInput(tokenFromUrl);
      setAuthMode('reset-password');
      params.delete('resetToken');
      const nextSearch = params.toString();
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', nextUrl);
      void checkBootstrapStatus(true);
      return;
    }
    void checkBootstrapStatus(false);
  }, [checkBootstrapStatus]);

  const refreshNotifications = useCallback(async (activeToken: string) => {
    try {
      const res = await apiFetch<{
        notifications: NotificationDto[];
        unreadCount: number;
        pushConfigured: boolean;
      }>('/api/notifications', { token: activeToken });
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
      setPushConfigured(res.pushConfigured);
      if (sessionCacheRef.current) {
        sessionCacheRef.current.notifications = res.notifications;
        sessionCacheRef.current.unreadCount = res.unreadCount;
        sessionCacheRef.current.pushConfigured = res.pushConfigured;
      }
    } catch {
      // mantém estado em memória em caso de falha transitória
    }
  }, []);

  const loadAdminData = useCallback(
    async (activeToken: string, activeUser: UserDto) => {
      if (activeUser.role !== 'ADMIN') return;
      setDataLoading(true);
      setDataError(null);
      try {
        const [dashRes, platRes, catRes, auditRes, notifRes, prefRes] = await Promise.all([
          apiFetch<{ metrics: DashboardMetricsDto }>('/api/admin/dashboard', {
            token: activeToken,
          }),
          apiFetch<{ platforms: PlatformDto[] }>('/api/platforms?scope=admin', {
            token: activeToken,
          }),
          apiFetch<{ categories: CategoryDto[] }>('/api/categories?scope=admin', {
            token: activeToken,
          }),
          apiFetch<{ logs: AuditLogDto[] }>('/api/admin/audit-logs?limit=6', {
            token: activeToken,
          }),
          apiFetch<{
            notifications: NotificationDto[];
            unreadCount: number;
            pushConfigured: boolean;
          }>('/api/notifications', {
            token: activeToken,
          }),
          apiFetch<{ preferences: UserPreferencesDto }>('/api/preferences', {
            token: activeToken,
          }),
        ]);

        const nowIso = new Date().toISOString();
        setMetrics(dashRes.metrics);
        setPlatforms(platRes.platforms);
        setCategories(catRes.categories);
        setRecentLogs(auditRes.logs);
        setNotifications(notifRes.notifications);
        setUnreadCount(notifRes.unreadCount);
        setPushConfigured(notifRes.pushConfigured);
        setPreferences(prefRes.preferences);
        setLastSyncAt(nowIso);
        syncMetricsVersion(dashRes.metrics.syncVersion);
        consecutivePollErrorsRef.current = 0;

        sessionCacheRef.current = {
          userId: activeUser.id,
          syncVersion: dashRes.metrics.syncVersion,
          lastSyncAt: nowIso,
          metrics: dashRes.metrics,
          platforms: platRes.platforms,
          categories: catRes.categories,
          recentLogs: auditRes.logs,
          notifications: notifRes.notifications,
          unreadCount: notifRes.unreadCount,
          pushConfigured: notifRes.pushConfigured,
          preferences: prefRes.preferences,
        };
      } catch (err) {
        setDataError(
          err instanceof Error ? err.message : 'Não foi possível carregar os dados administrativos.'
        );
      } finally {
        setDataLoading(false);
      }
    },
    [syncMetricsVersion]
  );

  const pollIncrementalChanges = useCallback(async () => {
    if (!token || !user || user.role !== 'ADMIN') return;
    const since = syncVersionRef.current;
    const changes = await apiFetch<SyncChangesDto>(
      `/api/sync/changes?since=${since}&scope=admin`,
      { token }
    );
    const nowIso = new Date().toISOString();
    setLastSyncAt(nowIso);
    setUnreadCount(changes.unreadNotificationsCount);
    if (changes.preferences) {
      setPreferences(changes.preferences);
    }

    if (changes.hasChanges) {
      setCategories((prev) =>
        mergeByIdSorted(prev, changes.categories.upserted, changes.categories.deletedIds)
      );
      setPlatforms((prev) =>
        mergeByIdSorted(prev, changes.platforms.upserted, changes.platforms.deletedIds)
      );
      syncMetricsVersion(changes.syncVersion);

      const [dashRes, auditRes, notifRes] = await Promise.all([
        apiFetch<{ metrics: DashboardMetricsDto }>('/api/admin/dashboard', { token }),
        apiFetch<{ logs: AuditLogDto[] }>('/api/admin/audit-logs?limit=6', { token }),
        apiFetch<{
          notifications: NotificationDto[];
          unreadCount: number;
          pushConfigured: boolean;
        }>('/api/notifications', { token }),
      ]);
      setMetrics(dashRes.metrics);
      setRecentLogs(auditRes.logs);
      setNotifications(notifRes.notifications);
      setUnreadCount(notifRes.unreadCount);
      setPushConfigured(notifRes.pushConfigured);
    }

    if (sessionCacheRef.current) {
      sessionCacheRef.current.lastSyncAt = nowIso;
      sessionCacheRef.current.unreadCount = changes.unreadNotificationsCount;
    }
  }, [syncMetricsVersion, token, user]);

  // Polling leve com backoff exponencial em caso de erro de rede
  useEffect(() => {
    if (!token || !user || user.role !== 'ADMIN') return;
    if (preferences && !preferences.autoSync) return;

    let cancelled = false;
    let timerId: number | undefined;
    const baseIntervalMs = Math.max(15, preferences?.syncIntervalSec ?? 60) * 1000;

    function scheduleNext() {
      if (cancelled) return;
      const multiplier = Math.pow(2, Math.min(consecutivePollErrorsRef.current, 4));
      const delayMs = Math.min(300_000, baseIntervalMs * multiplier);

      timerId = window.setTimeout(async () => {
        if (cancelled) return;
        if (document.visibilityState === 'visible') {
          try {
            await pollIncrementalChanges();
            consecutivePollErrorsRef.current = 0;
          } catch {
            consecutivePollErrorsRef.current += 1;
          }
        }
        scheduleNext();
      }, delayMs);
    }

    scheduleNext();
    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [pollIncrementalChanges, preferences, token, user]);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);
    setAuthSubmitting(true);
    try {
      if (authMode === 'forgot-password') {
        const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: { email: emailInput },
        });
        setAuthSuccess(res.message);
        return;
      }

      if (authMode === 'reset-password') {
        if (passwordInput !== confirmPasswordInput) {
          setAuthError('A confirmação da nova senha não confere.');
          return;
        }
        let extractedToken = resetTokenInput.trim();
        if (extractedToken.includes('resetToken=')) {
          try {
            const parsedUrl = new URL(extractedToken);
            extractedToken = parsedUrl.searchParams.get('resetToken') || extractedToken;
          } catch {
            const match = extractedToken.match(/resetToken=([^&\s]+)/);
            if (match?.[1]) extractedToken = decodeURIComponent(match[1]);
          }
        }
        const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: { token: extractedToken, newPassword: passwordInput },
        });
        setPasswordInput('');
        setConfirmPasswordInput('');
        setResetTokenInput('');
        setAuthMode('login');
        setAuthSuccess(res.message);
        return;
      }

      const endpoint =
        authMode === 'setup-admin'
          ? '/api/auth/setup-admin'
          : authMode === 'register'
            ? '/api/auth/register'
            : '/api/auth/login';

      const body: Record<string, string> = {
        email: emailInput,
        password: passwordInput,
        deviceName: 'Painel Administrativo Web',
      };

      if (authMode === 'setup-admin' || authMode === 'register') {
        body.name = nameInput;
      }
      if (authMode === 'setup-admin' && requiresPasscode) {
        body.passcode = passcodeInput;
      }

      const result = await apiFetch<{ user: UserDto; token: string }>(endpoint, {
        method: 'POST',
        body,
      });

      setToken(result.token);
      setUser(result.user);
      setNeedsAdminSetup(false);
      setPasswordInput('');
      setPasscodeInput('');
      if (result.user.role === 'ADMIN') {
        if (sessionCacheRef.current?.userId === result.user.id) {
          const cached = sessionCacheRef.current;
          setMetrics(cached.metrics);
          setPlatforms(cached.platforms);
          setCategories(cached.categories);
          setRecentLogs(cached.recentLogs);
          setNotifications(cached.notifications);
          setUnreadCount(cached.unreadCount);
          setPreferences(cached.preferences);
          setLastSyncAt(cached.lastSyncAt);
        }
        await loadAdminData(result.token, result.user);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Erro ao autenticar.');
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleLogout() {
    if (token) {
      await apiFetch('/api/auth/logout', { method: 'POST', token }).catch(() => undefined);
    }
    sessionCacheRef.current = null;
    syncVersionRef.current = 0;
    setToken(null);
    setUser(null);
    setMetrics(null);
    setPlatforms([]);
    setCategories([]);
    setRecentLogs([]);
    setNotifications([]);
    setUnreadCount(0);
    setPreferences(null);
    setLastSyncAt(null);
    await checkBootstrapStatus();
  }

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-[#09090B] text-zinc-100 flex items-center justify-center px-6">
        <div className="w-full max-w-md border border-zinc-800 bg-[#111114] rounded-xl p-8 space-y-4">
          <div className="h-5 w-44 bg-zinc-800 rounded animate-pulse" />
          <div className="h-4 w-72 bg-zinc-900 rounded animate-pulse" />
          <div className="h-10 w-full bg-zinc-900 rounded animate-pulse" />
        </div>
      </div>
    );
  }

  if (appView === 'user-preview') {
    return (
      <UserAppPreview
        sharedSession={token && user ? { token, user } : null}
        onBackToAdmin={() => setAppView('admin')}
      />
    );
  }

  if (!user || !token) {
    return (
      <div className="min-h-screen bg-[#09090B] text-zinc-100 flex flex-col">
        <header className="border-b border-zinc-800/80 px-6 py-4">
          <div className="max-w-6xl mx-auto flex items-center justify-between gap-8">
            <span className="text-base font-semibold tracking-tight text-white whitespace-nowrap shrink-0">
              HUB DE PLATAFORMAS
            </span>
            <div className="flex items-center gap-4 shrink-0">
              <span className="hidden sm:inline text-xs text-zinc-400 font-mono tabular-nums whitespace-nowrap">
                {healthStatus === 'healthy' ? 'API operacional · SQLite' : 'Verificando API'}
              </span>
              <button
                type="button"
                onClick={() => setAppView('user-preview')}
                className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-medium text-zinc-200 hover:bg-zinc-900 whitespace-nowrap shrink-0"
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Prévia do App</span>
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-6 py-12">
          <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-2 gap-10 items-stretch">
            <section className="flex flex-col justify-between border border-zinc-800 bg-[#111114] rounded-xl p-8">
              <div className="space-y-4">
                <h1 className="text-2xl font-semibold tracking-tight text-white text-balance">
                  Painel Administrativo Central do Hub de Plataformas.
                </h1>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Gerencie o catálogo global de plataformas, categorias, notificações segmentadas,
                  preferências e auditoria com sincronização incremental.
                </p>
              </div>

              <div className="pt-8 border-t border-zinc-800/80 space-y-3 text-xs text-zinc-400">
                <div className="flex items-center justify-between">
                  <span>Persistência local</span>
                  <span className="font-mono text-zinc-200">SQLite WAL</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Controle de acesso</span>
                  <span className="font-mono text-zinc-200">Somente Administrador</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Administrador inicial</span>
                  <span className="font-mono text-zinc-200">
                    {needsAdminSetup ? 'Aguardando configuração' : 'Configurado'}
                  </span>
                </div>
              </div>
            </section>

            <section className="border border-zinc-800 bg-[#111114] rounded-xl p-8 flex flex-col justify-between">
              <div className="space-y-6">
                <div className="flex items-center gap-1 p-1 bg-zinc-900 rounded-lg border border-zinc-800">
                  {needsAdminSetup && (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('setup-admin');
                        setAuthError(null);
                        setAuthSuccess(null);
                      }}
                      className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        authMode === 'setup-admin'
                          ? 'bg-zinc-100 text-zinc-950'
                          : 'text-zinc-400 hover:text-zinc-100'
                      }`}
                    >
                      Criar Admin
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('login');
                      setAuthError(null);
                      setAuthSuccess(null);
                    }}
                    className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      authMode === 'login'
                        ? 'bg-zinc-100 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    Entrar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthMode('register');
                      setAuthError(null);
                      setAuthSuccess(null);
                    }}
                    className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      authMode === 'register'
                        ? 'bg-zinc-100 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    Nova Conta
                  </button>
                </div>

                <div>
                  <h2 className="text-lg font-semibold text-white">
                    {authMode === 'setup-admin'
                      ? 'Configuração inicial do Administrador'
                      : authMode === 'register'
                        ? 'Cadastro de usuário padrão'
                        : authMode === 'forgot-password'
                          ? 'Recuperar acesso'
                          : authMode === 'reset-password'
                            ? 'Definir nova senha'
                            : 'Entrar no Painel Administrativo'}
                  </h2>
                  <p className="text-xs text-zinc-400 mt-1">
                    {authMode === 'setup-admin'
                      ? 'Crie a primeira conta administradora deste servidor.'
                      : authMode === 'register'
                        ? 'Contas comuns não têm acesso ao painel administrativo.'
                        : authMode === 'forgot-password'
                          ? 'Solicite um link único de redefinição de senha.'
                          : authMode === 'reset-password'
                            ? 'Informe o token recebido e escolha uma nova senha com pelo menos 8 caracteres.'
                            : 'Informe as credenciais da sua conta administradora.'}
                  </p>
                </div>

                {authMode === 'forgot-password' && !emailResetEnabled ? (
                  <div className="space-y-4">
                    <div className="border border-zinc-800 bg-zinc-950 rounded-lg p-4 space-y-2">
                      <p className="text-xs font-medium text-zinc-200">
                        Envio por e-mail desativado neste servidor
                      </p>
                      <p className="text-xs text-zinc-400 leading-relaxed">
                        As variáveis SMTP ainda não foram configuradas. Solicite ao administrador do
                        sistema que gere um link único de redefinição na aba Usuários.
                      </p>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('reset-password');
                          setAuthError(null);
                          setAuthSuccess(null);
                        }}
                        className="flex-1 h-10 px-4 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200"
                      >
                        Já tenho um link ou token
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthMode('login');
                          setAuthError(null);
                        }}
                        className="h-10 px-4 rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-300 hover:bg-zinc-900"
                      >
                        Voltar ao login
                      </button>
                    </div>
                  </div>
                ) : (
                  <form onSubmit={handleAuthSubmit} className="space-y-4">
                    {(authMode === 'setup-admin' || authMode === 'register') && (
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-zinc-300">
                          Nome completo
                        </label>
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={nameInput}
                          onChange={(e) => setNameInput(e.target.value)}
                          placeholder="Seu nome"
                          className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
                        />
                      </div>
                    )}

                    {authMode !== 'reset-password' && (
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-zinc-300">E-mail</label>
                        <input
                          type="email"
                          required
                          value={emailInput}
                          onChange={(e) => setEmailInput(e.target.value)}
                          placeholder="admin@empresa.com.br"
                          className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
                        />
                      </div>
                    )}

                    {authMode === 'reset-password' && (
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-zinc-300">
                          Token ou link de redefinição
                        </label>
                        <input
                          type="text"
                          required
                          value={resetTokenInput}
                          onChange={(e) => setResetTokenInput(e.target.value)}
                          placeholder="Cole o token ou URL recebida"
                          className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs font-mono text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
                        />
                      </div>
                    )}

                    {authMode !== 'forgot-password' && (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <label className="block text-xs font-medium text-zinc-300">
                            {authMode === 'reset-password'
                              ? 'Nova senha (mínimo 8 caracteres)'
                              : 'Senha (mínimo 8 caracteres)'}
                          </label>
                          {authMode === 'login' && (
                            <button
                              type="button"
                              onClick={() => {
                                setAuthMode('forgot-password');
                                setAuthError(null);
                                setAuthSuccess(null);
                              }}
                              className="text-xs text-zinc-400 hover:text-white underline"
                            >
                              Esqueci minha senha
                            </button>
                          )}
                        </div>
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={passwordInput}
                          onChange={(e) => setPasswordInput(e.target.value)}
                          placeholder="••••••••"
                          className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
                        />
                      </div>
                    )}

                    {authMode === 'reset-password' && (
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-zinc-300">
                          Confirmar nova senha
                        </label>
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={confirmPasswordInput}
                          onChange={(e) => setConfirmPasswordInput(e.target.value)}
                          placeholder="••••••••"
                          className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
                        />
                      </div>
                    )}

                    {authMode === 'setup-admin' && requiresPasscode && (
                      <div className="space-y-1.5">
                        <label className="block text-xs font-medium text-zinc-300">
                          Código de ativação inicial
                        </label>
                        <input
                          type="password"
                          required
                          value={passcodeInput}
                          onChange={(e) => setPasscodeInput(e.target.value)}
                          placeholder="ADMIN_BOOTSTRAP_PASSCODE"
                          className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
                        />
                      </div>
                    )}

                    {authError && (
                      <div
                        role="alert"
                        className="text-xs text-red-400 border border-red-900/60 bg-red-950/30 rounded-lg px-3 py-2.5"
                      >
                        {authError}
                      </div>
                    )}

                    {authSuccess && (
                      <div
                        role="status"
                        className="text-xs text-zinc-200 border border-zinc-700 bg-zinc-900 rounded-lg px-3 py-2.5"
                      >
                        {authSuccess}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={authSubmitting}
                      className="w-full h-10 px-4 rounded-lg bg-white text-zinc-950 text-sm font-medium hover:bg-zinc-200 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
                    >
                      {authSubmitting
                        ? 'Processando...'
                        : authMode === 'setup-admin'
                          ? 'Criar Administrador'
                          : authMode === 'register'
                            ? 'Criar Conta'
                            : authMode === 'forgot-password'
                              ? 'Enviar link de redefinição'
                              : authMode === 'reset-password'
                                ? 'Salvar nova senha'
                                : 'Entrar'}
                    </button>

                    {(authMode === 'forgot-password' || authMode === 'reset-password') && (
                      <div className="flex items-center justify-between pt-1 text-xs text-zinc-400">
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode('login');
                            setAuthError(null);
                            setAuthSuccess(null);
                          }}
                          className="hover:text-white underline"
                        >
                          Voltar para login
                        </button>
                        {authMode === 'forgot-password' && (
                          <button
                            type="button"
                            onClick={() => {
                              setAuthMode('reset-password');
                              setAuthError(null);
                              setAuthSuccess(null);
                            }}
                            className="hover:text-white underline"
                          >
                            Já tenho um token
                          </button>
                        )}
                      </div>
                    )}
                  </form>
                )}
              </div>
            </section>
          </div>
        </main>
      </div>
    );
  }

  if (user.role !== 'ADMIN') {
    return (
      <div className="min-h-screen bg-[#09090B] text-zinc-100 flex flex-col">
        <header className="border-b border-zinc-800 px-6 py-4">
          <div className="max-w-5xl mx-auto flex items-center justify-between">
            <span className="text-base font-semibold tracking-tight text-white">
              HUB DE PLATAFORMAS
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-zinc-800 bg-zinc-900 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair</span>
            </button>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center px-6 py-12">
          <div className="max-w-md w-full border border-zinc-800 bg-[#111114] rounded-xl p-8 text-center space-y-4">
            <div className="w-11 h-11 rounded-lg border border-zinc-800 bg-zinc-950 flex items-center justify-center mx-auto">
              <Lock className="w-5 h-5 text-zinc-300" />
            </div>
            <h1 className="text-lg font-semibold text-white">Sem permissão de acesso</h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              A conta <span className="text-zinc-200 font-mono">{user.email}</span> possui perfil
              de usuário comum. O painel administrativo web é restrito a administradores.
            </p>
            <p className="text-xs text-zinc-500">
              Você pode abrir a prévia interativa do aplicativo do usuário com esta conta ou entrar
              com uma conta administradora.
            </p>
            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => setAppView('user-preview')}
                className="w-full h-10 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors inline-flex items-center justify-center gap-2"
              >
                <Smartphone className="w-4 h-4" />
                <span>Abrir Prévia do App do Usuário</span>
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full h-10 rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-200 text-xs font-medium hover:bg-zinc-900 transition-colors"
              >
                Sair e trocar de conta
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  const navItems: Array<{ key: AdminSection; label: string; icon: React.ReactNode }> = [
    { key: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { key: 'platforms', label: 'Plataformas', icon: <Layers className="w-4 h-4" /> },
    { key: 'categories', label: 'Categorias', icon: <FolderKanban className="w-4 h-4" /> },
    { key: 'users', label: 'Usuários', icon: <Users className="w-4 h-4" /> },
    {
      key: 'notifications',
      label: unreadCount > 0 ? `Notificações (${unreadCount})` : 'Notificações',
      icon: <Bell className="w-4 h-4" />,
    },
    { key: 'preferences', label: 'Preferências', icon: <SlidersHorizontal className="w-4 h-4" /> },
    { key: 'audit', label: 'Auditoria', icon: <FileText className="w-4 h-4" /> },
  ];

  const formattedLastSync = lastSyncAt
    ? new Date(lastSyncAt).toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '—';

  return (
    <div className="min-h-screen bg-[#09090B] text-zinc-100 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col justify-between border-r border-zinc-800 bg-[#0C0C0E] p-5">
        <div className="space-y-8">
          <div className="px-2">
            <span className="text-base font-semibold tracking-tight text-white block">
              HUB DE PLATAFORMAS
            </span>
            <span className="text-xs text-zinc-500 block mt-0.5">Console Administrativo</span>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setSection(item.key)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  section === item.key
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900/70'
                }`}
              >
                {item.icon}
                <span className="truncate tabular-nums">{item.label}</span>
              </button>
            ))}
          </nav>
        </div>

        <div className="border-t border-zinc-800 pt-4 space-y-3">
          <div className="px-2">
            <p className="text-xs font-medium text-white truncate">{user.name}</p>
            <p className="text-xs text-zinc-500 font-mono truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 h-9 rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-medium text-zinc-300 hover:bg-zinc-900 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair</span>
          </button>
        </div>
      </aside>

      {/* Drawer Mobile */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-[#0C0C0E] border-r border-zinc-800 p-5 flex flex-col justify-between">
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white">HUB DE PLATAFORMAS</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Fechar menu"
                  className="p-1 text-zinc-400 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="space-y-1">
                {navItems.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setSection(item.key);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                      section === item.key
                        ? 'bg-zinc-100 text-zinc-950'
                        : 'text-zinc-400 hover:text-zinc-100'
                    }`}
                  >
                    {item.icon}
                    <span className="truncate tabular-nums">{item.label}</span>
                  </button>
                ))}
              </nav>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 h-9 rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-medium text-zinc-300"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sair</span>
            </button>
          </aside>
        </div>
      )}

      {/* Conteúdo Principal */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="border-b border-zinc-800/80 px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu"
              className="lg:hidden p-2 rounded-lg border border-zinc-800 bg-zinc-950 text-zinc-300"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-xs text-zinc-400 truncate">
              <span>Painel Administrativo</span>
              <span aria-hidden="true"> / </span>
              <span className="text-white font-medium">{SECTION_LABELS[section]}</span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden md:inline text-xs text-zinc-400 font-mono tabular-nums whitespace-nowrap">
              Última sincronização: {formattedLastSync} · v{metrics?.syncVersion ?? 1}
            </span>
            <button
              type="button"
              onClick={() => setAppView('user-preview')}
              className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-medium text-zinc-200 hover:bg-zinc-900 whitespace-nowrap shrink-0"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Prévia do App</span>
            </button>
            <button
              type="button"
              onClick={() => loadAdminData(token, user)}
              disabled={dataLoading}
              className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-medium text-zinc-200 hover:bg-zinc-900 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 space-y-6">
          {dataError && (
            <div
              role="alert"
              className="border border-red-900/60 bg-red-950/30 text-red-400 text-xs rounded-lg px-4 py-3"
            >
              {dataError}
            </div>
          )}

          {section === 'dashboard' && (
            <section className="space-y-8">
              <div>
                <h1 className="text-xl font-semibold text-white">Visão Geral do Sistema</h1>
                <p className="text-xs text-zinc-400 mt-1">
                  Números em tempo real do banco de dados e últimas alterações registradas.
                </p>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
                <div className="border border-zinc-800 bg-[#111114] rounded-xl p-5">
                  <p className="text-xs text-zinc-400">Total de plataformas</p>
                  <p className="text-2xl font-semibold text-white font-mono tabular-nums mt-2">
                    {metrics?.totalPlatforms ?? '—'}
                  </p>
                </div>
                <div className="border border-zinc-800 bg-[#111114] rounded-xl p-5">
                  <p className="text-xs text-zinc-400">Plataformas ativas</p>
                  <p className="text-2xl font-semibold text-white font-mono tabular-nums mt-2">
                    {metrics?.activePlatforms ?? '—'}
                  </p>
                </div>
                <div className="border border-zinc-800 bg-[#111114] rounded-xl p-5">
                  <p className="text-xs text-zinc-400">Plataformas inativas</p>
                  <p className="text-2xl font-semibold text-zinc-400 font-mono tabular-nums mt-2">
                    {metrics?.inactivePlatforms ?? '—'}
                  </p>
                </div>
                <div className="border border-zinc-800 bg-[#111114] rounded-xl p-5">
                  <p className="text-xs text-zinc-400">Usuários cadastrados</p>
                  <p className="text-2xl font-semibold text-white font-mono tabular-nums mt-2">
                    {metrics?.totalUsers ?? '—'}
                  </p>
                </div>
                <div className="border border-zinc-800 bg-[#111114] rounded-xl p-5">
                  <p className="text-xs text-zinc-400">Categorias globais</p>
                  <p className="text-2xl font-semibold text-white font-mono tabular-nums mt-2">
                    {metrics?.totalCategories ?? '—'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="border border-zinc-800 bg-[#111114] rounded-xl p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-white">Últimas ações de auditoria</h2>
                    <button
                      type="button"
                      onClick={() => setSection('audit')}
                      className="text-xs text-zinc-400 hover:text-white underline"
                    >
                      Ver tudo
                    </button>
                  </div>

                  {recentLogs.length === 0 ? (
                    <p className="text-xs text-zinc-500">Nenhuma ação registrada ainda.</p>
                  ) : (
                    <div className="divide-y divide-zinc-800/70">
                      {recentLogs.map((log) => (
                        <div key={log.id} className="py-2.5 flex items-center justify-between gap-4">
                          <div className="min-w-0">
                            <p className="text-xs font-mono text-white truncate">{log.action}</p>
                            <p className="text-xs text-zinc-500 truncate">
                              {log.actorEmail || 'Sistema'} · {log.entityType}
                            </p>
                          </div>
                          <span className="text-xs text-zinc-500 font-mono tabular-nums shrink-0">
                            {new Date(log.createdAt).toLocaleTimeString('pt-BR', {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border border-zinc-800 bg-[#111114] rounded-xl p-6 space-y-4">
                  <h2 className="text-sm font-semibold text-white">Sincronização com aplicativos</h2>
                  <div className="space-y-3 text-xs text-zinc-400">
                    <div className="flex justify-between border-b border-zinc-800/60 pb-2">
                      <span>Versão atual do catálogo</span>
                      <span className="text-white font-mono tabular-nums">
                        v{metrics?.syncVersion ?? 1}
                      </span>
                    </div>
                    <div className="flex justify-between border-b border-zinc-800/60 pb-2">
                      <span>Última sincronização do painel</span>
                      <span className="text-zinc-200 font-mono tabular-nums">
                        {formattedLastSync}
                      </span>
                    </div>
                    <div className="flex justify-between border-b border-zinc-800/60 pb-2">
                      <span>Última alteração no catálogo</span>
                      <span className="text-zinc-200 font-mono tabular-nums">
                        {metrics?.lastSyncUpdateAt
                          ? new Date(metrics.lastSyncUpdateAt).toLocaleString('pt-BR')
                          : '—'}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Usuários ativos / inativos</span>
                      <span className="text-zinc-200 font-mono tabular-nums">
                        {metrics?.activeUsers ?? 0} / {metrics?.inactiveUsers ?? 0}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {section === 'platforms' && (
            <PlatformsManager
              token={token}
              platforms={platforms}
              categories={categories}
              loading={dataLoading}
              onRefresh={() => loadAdminData(token, user)}
            />
          )}

          {section === 'categories' && (
            <CategoriesManager
              token={token}
              categories={categories}
              loading={dataLoading}
              onRefresh={() => loadAdminData(token, user)}
            />
          )}

          {section === 'users' && (
            <UsersManager
              token={token}
              currentUser={user}
              onChanged={() => loadAdminData(token, user)}
            />
          )}

          {section === 'notifications' && (
            <NotificationsManager
              token={token}
              platforms={platforms}
              notifications={notifications}
              unreadCount={unreadCount}
              pushConfigured={pushConfigured}
              loading={dataLoading}
              onRefreshNotifications={() => refreshNotifications(token)}
              onDispatched={() => loadAdminData(token, user)}
            />
          )}

          {section === 'preferences' && (
            <PreferencesView
              token={token}
              preferences={preferences}
              onUpdated={(nextPrefs) => {
                setPreferences(nextPrefs);
                if (sessionCacheRef.current) {
                  sessionCacheRef.current.preferences = nextPrefs;
                }
              }}
            />
          )}

          {section === 'audit' && <AuditLogsView token={token} />}
        </main>
      </div>
    </div>
  );
}
