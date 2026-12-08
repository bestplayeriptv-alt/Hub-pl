import React, { useCallback, useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Link2, Search, Shield, ShieldOff, Trash2, X } from 'lucide-react';
import { apiFetch } from '../services/adminApi';
import type { AdminUserDto, PaginationDto, SessionDto, UserDto } from '../types/admin';

interface UsersManagerProps {
  token: string;
  currentUser: UserDto;
  onChanged: () => Promise<void>;
}

export function UsersManager({ token, currentUser, onChanged }: UsersManagerProps) {
  const [users, setUsers] = useState<AdminUserDto[]>([]);
  const [pagination, setPagination] = useState<PaginationDto>({
    page: 1,
    limit: 10,
    total: 0,
    totalPages: 1,
  });

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'ADMIN' | 'USER'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ACTIVE' | 'INACTIVE'>('all');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const [sessionsModalUser, setSessionsModalUser] = useState<AdminUserDto | null>(null);
  const [sessions, setSessions] = useState<SessionDto[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);

  const [resetLinkModal, setResetLinkModal] = useState<{
    user: AdminUserDto;
    resetUrl: string;
    expiresAt: string;
    expiresInMinutes: number;
  } | null>(null);
  const [copiedResetLink, setCopiedResetLink] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '10',
      });
      if (search.trim()) params.set('search', search.trim());
      if (roleFilter !== 'all') params.set('role', roleFilter);
      if (statusFilter !== 'all') params.set('status', statusFilter);

      const res = await apiFetch<{ users: AdminUserDto[]; pagination: PaginationDto }>(
        `/api/admin/users?${params.toString()}`,
        { token }
      );
      setUsers(res.users);
      setPagination(res.pagination);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao listar usuários.',
      });
    } finally {
      setLoading(false);
    }
  }, [token, page, search, roleFilter, statusFilter]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  async function handleUpdateUser(
    target: AdminUserDto,
    updates: Partial<{ role: 'ADMIN' | 'USER'; status: 'ACTIVE' | 'INACTIVE' }>
  ) {
    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/users/${target.id}`, {
        method: 'PATCH',
        token,
        body: updates,
      });
      await Promise.all([loadUsers(), onChanged()]);
      setFeedback({
        type: 'success',
        text: `Conta de "${target.name}" atualizada.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Operação não permitida.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function openSessionsModal(target: AdminUserDto) {
    setSessionsModalUser(target);
    setSessionsLoading(true);
    try {
      const res = await apiFetch<{ sessions: SessionDto[] }>(
        `/api/admin/users/${target.id}/sessions`,
        { token }
      );
      setSessions(res.sessions);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao carregar sessões.',
      });
      setSessionsModalUser(null);
    } finally {
      setSessionsLoading(false);
    }
  }

  async function handleRevokeSession(userId: string, sessionId: string) {
    setBusy(true);
    try {
      await apiFetch(`/api/admin/users/${userId}/sessions/${sessionId}`, {
        method: 'DELETE',
        token,
      });
      const res = await apiFetch<{ sessions: SessionDto[] }>(
        `/api/admin/users/${userId}/sessions`,
        { token }
      );
      setSessions(res.sessions);
      await Promise.all([loadUsers(), onChanged()]);
      setFeedback({ type: 'success', text: 'Sessão revogada com sucesso.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao revogar sessão.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateResetLink(target: AdminUserDto) {
    setBusy(true);
    setFeedback(null);
    setCopiedResetLink(false);
    try {
      const res = await apiFetch<{
        resetUrl: string;
        expiresAt: string;
        expiresInMinutes: number;
      }>(`/api/admin/users/${target.id}/reset-password-link`, {
        method: 'POST',
        token,
      });
      setResetLinkModal({
        user: target,
        resetUrl: res.resetUrl,
        expiresAt: res.expiresAt,
        expiresInMinutes: res.expiresInMinutes,
      });
      await onChanged();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao gerar link de redefinição.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyResetLink() {
    if (!resetLinkModal) return;
    try {
      await navigator.clipboard.writeText(resetLinkModal.resetUrl);
      setCopiedResetLink(true);
    } catch {
      setFeedback({
        type: 'error',
        text: 'Não foi possível copiar automaticamente. Selecione o link manualmente.',
      });
    }
  }

  return (
    <section className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-white">Gerenciamento de Usuários</h2>
        <p className="text-xs text-zinc-400 mt-1">
          Consulte contas, altere perfis de acesso, ative/desative usuários e gerencie sessões
          ativas.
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

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Buscar por nome ou e-mail..."
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#111114] border border-zinc-800 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={roleFilter}
            onChange={(e) => {
              setRoleFilter(e.target.value as 'all' | 'ADMIN' | 'USER');
              setPage(1);
            }}
            aria-label="Filtrar por perfil"
            className="h-10 px-3 rounded-lg bg-[#111114] border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-zinc-600"
          >
            <option value="all">Todos os perfis</option>
            <option value="ADMIN">Administradores</option>
            <option value="USER">Usuários comuns</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as 'all' | 'ACTIVE' | 'INACTIVE');
              setPage(1);
            }}
            aria-label="Filtrar por status"
            className="h-10 px-3 rounded-lg bg-[#111114] border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-zinc-600"
          >
            <option value="all">Todos os status</option>
            <option value="ACTIVE">Ativos</option>
            <option value="INACTIVE">Inativos</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="border border-zinc-800 bg-[#111114] rounded-xl p-6 space-y-3">
          {[1, 2, 3].map((row) => (
            <div key={row} className="h-11 bg-zinc-900 rounded animate-pulse" />
          ))}
        </div>
      ) : users.length === 0 ? (
        <div className="border border-zinc-800 bg-[#111114] rounded-xl p-10 text-center">
          <p className="text-sm text-zinc-300">Nenhum usuário encontrado para esta busca.</p>
        </div>
      ) : (
        <div className="border border-zinc-800 bg-[#111114] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                  <th className="py-3 px-4 font-medium">Usuário</th>
                  <th className="py-3 px-4 font-medium">Perfil / Status</th>
                  <th className="py-3 px-4 font-medium text-right">Sessões</th>
                  <th className="py-3 px-4 font-medium">Último acesso</th>
                  <th className="py-3 px-4 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80 text-sm">
                {users.map((u) => {
                  const isSelf = u.id === currentUser.id;
                  return (
                    <tr key={u.id} className="hover:bg-zinc-900/40 transition-colors">
                      <td className="py-3 px-4">
                        <p className="font-medium text-white">
                          {u.name}
                          {isSelf ? ' (Você)' : ''}
                        </p>
                        <p className="text-xs text-zinc-500 font-mono">{u.email}</p>
                      </td>

                      <td className="py-3 px-4 text-xs text-zinc-400 whitespace-nowrap">
                        <span className={u.role === 'ADMIN' ? 'text-white font-medium' : ''}>
                          {u.role === 'ADMIN' ? 'Administrador' : 'Usuário'}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span className={u.status === 'ACTIVE' ? 'text-zinc-200' : 'text-red-400'}>
                          {u.status === 'ACTIVE' ? 'Ativo' : 'Desativado'}
                        </span>
                      </td>

                      <td className="py-3 px-4 text-right font-mono text-xs text-zinc-200 tabular-nums">
                        {u.activeSessionsCount}
                      </td>

                      <td className="py-3 px-4 text-xs text-zinc-400 font-mono tabular-nums whitespace-nowrap">
                        {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('pt-BR') : 'Nunca'}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openSessionsModal(u)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-300 hover:bg-zinc-900"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>Sessões</span>
                          </button>

                          <button
                            type="button"
                            disabled={busy || u.status !== 'ACTIVE'}
                            onClick={() => handleGenerateResetLink(u)}
                            title="Gerar link único de redefinição de senha"
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-300 hover:bg-zinc-900 disabled:opacity-40"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>Redefinir senha</span>
                          </button>

                          <button
                            type="button"
                            disabled={busy || isSelf}
                            onClick={() =>
                              handleUpdateUser(u, {
                                role: u.role === 'ADMIN' ? 'USER' : 'ADMIN',
                              })
                            }
                            title={
                              u.role === 'ADMIN'
                                ? 'Rebaixar para Usuário'
                                : 'Promover a Administrador'
                            }
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-300 hover:bg-zinc-900 disabled:opacity-40"
                          >
                            {u.role === 'ADMIN' ? (
                              <ShieldOff className="w-3.5 h-3.5" />
                            ) : (
                              <Shield className="w-3.5 h-3.5" />
                            )}
                            <span>{u.role === 'ADMIN' ? 'Tornar User' : 'Tornar Admin'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={busy || isSelf}
                            onClick={() =>
                              handleUpdateUser(u, {
                                status: u.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                              })
                            }
                            className="px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-300 hover:bg-zinc-900 disabled:opacity-40"
                          >
                            {u.status === 'ACTIVE' ? 'Desativar' : 'Ativar'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between px-4 py-3 border-t border-zinc-800 text-xs text-zinc-400">
            <span className="font-mono tabular-nums">
              Total: {pagination.total} usuário(s) · Página {pagination.page} de{' '}
              {pagination.totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-md border border-zinc-800 bg-zinc-950 text-zinc-200 disabled:opacity-40"
              >
                Anterior
              </button>
              <button
                type="button"
                disabled={page >= pagination.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1.5 rounded-md border border-zinc-800 bg-zinc-950 text-zinc-200 disabled:opacity-40"
              >
                Próxima
              </button>
            </div>
          </div>
        </div>
      )}

      {sessionsModalUser && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl border border-zinc-800 bg-[#111114] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <h3 className="text-base font-semibold text-white">
                  Sessões ativas de {sessionsModalUser.name}
                </h3>
                <p className="text-xs text-zinc-400 font-mono">{sessionsModalUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setSessionsModalUser(null)}
                aria-label="Fechar"
                className="p-1 text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {sessionsLoading ? (
              <div className="h-24 bg-zinc-900 rounded animate-pulse" />
            ) : sessions.length === 0 ? (
              <p className="text-xs text-zinc-400 py-4 text-center">
                Nenhuma sessão ativa no momento para este usuário.
              </p>
            ) : (
              <div className="divide-y divide-zinc-800 max-h-80 overflow-y-auto">
                {sessions.map((s) => (
                  <div key={s.id} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white">
                        {s.deviceName}
                        {s.isCurrent ? ' (Sessão atual)' : ''}
                      </p>
                      <p className="text-xs text-zinc-500 font-mono truncate">
                        IP: {s.ipAddress || '—'} · Criada em{' '}
                        {new Date(s.createdAt).toLocaleString('pt-BR')}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRevokeSession(sessionsModalUser.id, s.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-900/60 bg-red-950/30 text-xs text-red-400 hover:bg-red-950/60 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Revogar</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {resetLinkModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-xl border border-zinc-800 bg-[#111114] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <div>
                <h3 className="text-base font-semibold text-white">
                  Link de redefinição de senha
                </h3>
                <p className="text-xs text-zinc-400 font-mono">
                  {resetLinkModal.user.name} · {resetLinkModal.user.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setResetLinkModal(null)}
                aria-label="Fechar"
                className="p-1 text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              Envie este link diretamente ao usuário por um canal seguro. Ele é de{' '}
              <span className="text-zinc-200 font-medium">uso único</span> e expira em{' '}
              <span className="text-zinc-200 font-mono tabular-nums">
                {resetLinkModal.expiresInMinutes} minutos
              </span>{' '}
              ({new Date(resetLinkModal.expiresAt).toLocaleString('pt-BR')}).
            </p>

            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={resetLinkModal.resetUrl}
                onFocus={(e) => e.target.select()}
                className="flex-1 h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs font-mono text-zinc-200"
              />
              <button
                type="button"
                onClick={handleCopyResetLink}
                className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 shrink-0"
              >
                {copiedResetLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedResetLink ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
