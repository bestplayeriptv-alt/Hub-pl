import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Bell, CheckCheck, Send } from 'lucide-react';
import { apiFetch } from '../services/adminApi';
import type {
  AdminUserDto,
  NotificationDto,
  NotificationType,
  PlatformDto,
  UserRole,
} from '../types/admin';

interface NotificationsManagerProps {
  token: string;
  platforms: PlatformDto[];
  notifications: NotificationDto[];
  unreadCount: number;
  pushConfigured: boolean;
  loading: boolean;
  onRefreshNotifications: () => Promise<void>;
  onDispatched: () => Promise<void>;
}

const TYPE_LABELS: Record<NotificationType, string> = {
  ADMIN_NOTICE: 'Aviso administrativo',
  NEW_PLATFORM: 'Nova plataforma',
  UPDATE: 'Atualização',
  SYSTEM: 'Sistema',
};

export function NotificationsManager({
  token,
  platforms,
  notifications,
  unreadCount,
  pushConfigured,
  loading,
  onRefreshNotifications,
  onDispatched,
}: NotificationsManagerProps) {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [type, setType] = useState<NotificationType>('ADMIN_NOTICE');
  const [audience, setAudience] = useState<'ALL' | 'ROLE' | 'USERS'>('ALL');
  const [targetRole, setTargetRole] = useState<UserRole>('USER');
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [targetPlatformId, setTargetPlatformId] = useState('');

  const [usersList, setUsersList] = useState<AdminUserDto[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const loadRecipients = useCallback(async () => {
    try {
      const res = await apiFetch<{ users: AdminUserDto[] }>(
        '/api/admin/users?status=ACTIVE&limit=50',
        { token }
      );
      setUsersList(res.users);
    } catch {
      // ignore recipient prefetch failures
    }
  }, [token]);

  useEffect(() => {
    void loadRecipients();
  }, [loadRecipients]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return usersList;
    return usersList.filter(
      (u) => u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
    );
  }, [usersList, userSearch]);

  function toggleUserSelection(userId: string) {
    setSelectedUserIds((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId]
    );
  }

  async function handleDispatch(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (audience === 'USERS' && selectedUserIds.length === 0) {
      setFeedback({ type: 'error', text: 'Selecione ao menos um usuário destinatário.' });
      return;
    }

    setSending(true);
    try {
      const res = await apiFetch<{
        inAppSentCount: number;
        pushAttemptedCount: number;
        pushConfigured: boolean;
      }>('/api/admin/notifications', {
        method: 'POST',
        token,
        body: {
          title,
          message,
          type,
          audience,
          targetRole: audience === 'ROLE' ? targetRole : undefined,
          targetUserIds: audience === 'USERS' ? selectedUserIds : undefined,
          targetPlatformId: targetPlatformId || null,
        },
      });
      setTitle('');
      setMessage('');
      setSelectedUserIds([]);
      setTargetPlatformId('');
      setFeedback({
        type: 'success',
        text: `Aviso enviado para ${res.inAppSentCount} usuário(s) no app${
          res.pushConfigured ? ` e ${res.pushAttemptedCount} token(s) Push` : ''
        }.`,
      });
      await Promise.all([onRefreshNotifications(), onDispatched()]);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao enviar aviso.',
      });
    } finally {
      setSending(false);
    }
  }

  async function handleMarkRead(notificationId: string) {
    setBusyId(notificationId);
    try {
      await apiFetch(`/api/notifications/${notificationId}/read`, {
        method: 'PATCH',
        token,
      });
      await onRefreshNotifications();
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    setBusyId('all');
    try {
      await apiFetch('/api/notifications/read-all', {
        method: 'POST',
        token,
      });
      await onRefreshNotifications();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-white">Notificações & Avisos</h2>
        <p className="text-xs text-zinc-400 mt-1">
          Envie comunicados segmentados por público e acompanhe sua central de notificações.
        </p>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`text-xs rounded-lg px-4 py-3 border ${
            feedback.type === 'error'
              ? 'border-red-900/60 bg-red-950/30 text-red-400'
              : 'border-zinc-700 bg-zinc-900 text-zinc-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Formulário de envio */}
        <form
          onSubmit={handleDispatch}
          className="border border-zinc-800 bg-[#111114] rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
            <h3 className="text-sm font-semibold text-white">Novo aviso para usuários</h3>
            <span className="text-xs text-zinc-500 font-mono">
              {pushConfigured ? 'Expo Push ativo' : 'Canal interno (in-app)'}
            </span>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Título</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={100}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex.: Nova ferramenta de relatórios disponível"
              className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Mensagem</label>
            <textarea
              required
              minLength={2}
              maxLength={400}
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Descreva a novidade ou orientação..."
              className="w-full p-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-300">Tipo</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as NotificationType)}
                className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
              >
                <option value="ADMIN_NOTICE">Aviso administrativo</option>
                <option value="NEW_PLATFORM">Nova plataforma</option>
                <option value="UPDATE">Atualização</option>
                <option value="SYSTEM">Sistema</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-300">
                Plataforma vinculada (opcional)
              </label>
              <select
                value={targetPlatformId}
                onChange={(e) => setTargetPlatformId(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
              >
                <option value="">Nenhuma</option>
                {platforms.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-zinc-300">Público destinatário</label>
            <div className="flex items-center gap-1 p-1 bg-zinc-900 rounded-lg border border-zinc-800">
              {(
                [
                  { id: 'ALL', label: 'Geral' },
                  { id: 'ROLE', label: 'Por perfil' },
                  { id: 'USERS', label: 'Usuários escolhidos' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setAudience(opt.id)}
                  className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    audience === opt.id
                      ? 'bg-zinc-100 text-zinc-950'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {audience === 'ROLE' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-300">Perfil alvo</label>
              <select
                value={targetRole}
                onChange={(e) => setTargetRole(e.target.value as UserRole)}
                className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
              >
                <option value="USER">Somente usuários comuns (USER)</option>
                <option value="ADMIN">Somente administradores (ADMIN)</option>
              </select>
            </div>
          )}

          {audience === 'USERS' && (
            <div className="space-y-2 border border-zinc-800 bg-zinc-950 rounded-lg p-3">
              <div className="flex items-center justify-between gap-2">
                <input
                  type="text"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Filtrar usuários ativos..."
                  className="flex-1 h-8 px-2.5 rounded bg-zinc-900 border border-zinc-800 text-xs text-white placeholder:text-zinc-500 focus:outline-none"
                />
                <span className="text-xs text-zinc-400 font-mono tabular-nums">
                  {selectedUserIds.length} selecionado(s)
                </span>
              </div>
              <div className="max-h-40 overflow-y-auto divide-y divide-zinc-800/60">
                {filteredUsers.map((u) => {
                  const checked = selectedUserIds.includes(u.id);
                  return (
                    <label
                      key={u.id}
                      className="flex items-center gap-2.5 py-2 cursor-pointer text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleUserSelection(u.id)}
                        className="rounded border-zinc-700 bg-zinc-900"
                      />
                      <span className="text-zinc-200 truncate">{u.name}</span>
                      <span className="text-zinc-500 font-mono truncate ml-auto">{u.email}</span>
                    </label>
                  );
                })}
                {filteredUsers.length === 0 && (
                  <p className="text-xs text-zinc-500 py-2">Nenhum usuário encontrado.</p>
                )}
              </div>
            </div>
          )}

          {!pushConfigured && (
            <p className="text-xs text-zinc-500 leading-relaxed">
              Expo Push remoto desabilitado neste servidor (`EXPO_PUSH_ENABLED=false`). Os avisos
              respeitam as preferências de cada conta e ficam disponíveis dentro do app e do painel.
            </p>
          )}

          <button
            type="submit"
            disabled={sending}
            className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors disabled:opacity-60"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sending ? 'Enviando aviso...' : 'Enviar notificação'}</span>
          </button>
        </form>

        {/* Central de notificações recebidas */}
        <div className="border border-zinc-800 bg-[#111114] rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-zinc-300" />
              <h3 className="text-sm font-semibold text-white">
                Minha Central ({unreadCount} não lida{unreadCount === 1 ? '' : 's'})
              </h3>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={busyId === 'all'}
                onClick={handleMarkAllRead}
                className="inline-flex items-center gap-1.5 text-xs text-zinc-300 hover:text-white underline disabled:opacity-50"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Marcar todas como lidas</span>
              </button>
            )}
          </div>

          {loading && notifications.length === 0 ? (
            <div className="space-y-3">
              {[1, 2, 3].map((row) => (
                <div key={row} className="h-16 bg-zinc-900 rounded animate-pulse" />
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <p className="text-xs text-zinc-500 py-6 text-center">
              Nenhuma notificação registrada para sua conta.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1">
              {notifications.map((item) => (
                <div
                  key={item.id}
                  className={`border rounded-lg p-3.5 space-y-1.5 ${
                    item.isRead
                      ? 'border-zinc-800 bg-zinc-950/60'
                      : 'border-zinc-500 bg-zinc-900/70'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                    <span className="font-mono">{TYPE_LABELS[item.type]}</span>
                    <span className="font-mono tabular-nums">
                      {new Date(item.createdAt).toLocaleString('pt-BR')}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-white">{item.title}</p>
                  <p className="text-xs text-zinc-300 leading-relaxed">{item.message}</p>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-zinc-500">
                      {item.isRead ? 'Lida' : 'Não lida'}
                    </span>
                    {!item.isRead && (
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => handleMarkRead(item.id)}
                        className="text-xs text-zinc-200 hover:text-white underline"
                      >
                        Marcar como lida
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
