import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiFetch } from '../services/adminApi';
import type { AdminUserDto, AuditLogDto, PaginationDto } from '../types/admin';

interface AuditLogsViewProps {
  token: string;
}

export function AuditLogsView({ token }: AuditLogsViewProps) {
  const [logs, setLogs] = useState<AuditLogDto[]>([]);
  const [availableActions, setAvailableActions] = useState<string[]>([]);
  const [usersList, setUsersList] = useState<AdminUserDto[]>([]);
  const [pagination, setPagination] = useState<PaginationDto>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });

  const [actionFilter, setActionFilter] = useState('');
  const [actorFilter, setActorFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
      });
      if (actionFilter) params.set('action', actionFilter);
      if (actorFilter) params.set('actorUserId', actorFilter);
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);

      const [logsRes, usersRes] = await Promise.all([
        apiFetch<{
          logs: AuditLogDto[];
          availableActions: string[];
          pagination: PaginationDto;
        }>(`/api/admin/audit-logs?${params.toString()}`, { token }),
        apiFetch<{ users: AdminUserDto[] }>('/api/admin/users?limit=50', { token }),
      ]);

      setLogs(logsRes.logs);
      setAvailableActions(logsRes.availableActions);
      setPagination(logsRes.pagination);
      setUsersList(usersRes.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar logs de auditoria.');
    } finally {
      setLoading(false);
    }
  }, [token, page, actionFilter, actorFilter, fromDate, toDate]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Logs de Auditoria Administrativa</h2>
          <p className="text-xs text-zinc-400 mt-1">
            Histórico imutável de alterações em plataformas, categorias, usuários e sessões.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadLogs()}
          className="inline-flex items-center gap-2 h-9 px-3.5 rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-200 hover:bg-zinc-900 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Atualizar</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <select
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filtrar por ação"
          className="h-10 px-3 rounded-lg bg-[#111114] border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-zinc-600"
        >
          <option value="">Todas as ações</option>
          {availableActions.map((act) => (
            <option key={act} value={act}>
              {act}
            </option>
          ))}
        </select>

        <select
          value={actorFilter}
          onChange={(e) => {
            setActorFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filtrar por administrador"
          className="h-10 px-3 rounded-lg bg-[#111114] border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-zinc-600"
        >
          <option value="">Todos os usuários</option>
          {usersList.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name} ({u.email})
            </option>
          ))}
        </select>

        <input
          type="date"
          value={fromDate}
          onChange={(e) => {
            setFromDate(e.target.value);
            setPage(1);
          }}
          aria-label="Data inicial"
          className="h-10 px-3 rounded-lg bg-[#111114] border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-zinc-600"
        />

        <input
          type="date"
          value={toDate}
          onChange={(e) => {
            setToDate(e.target.value);
            setPage(1);
          }}
          aria-label="Data final"
          className="h-10 px-3 rounded-lg bg-[#111114] border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-zinc-600"
        />
      </div>

      {error && (
        <div
          role="alert"
          className="border border-red-900/60 bg-red-950/30 text-red-400 text-xs rounded-lg px-4 py-3"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="border border-zinc-800 bg-[#111114] rounded-xl p-6 space-y-3">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="h-10 bg-zinc-900 rounded animate-pulse" />
          ))}
        </div>
      ) : logs.length === 0 ? (
        <div className="border border-zinc-800 bg-[#111114] rounded-xl p-10 text-center">
          <p className="text-sm text-zinc-300">Nenhum registro de auditoria para os filtros selecionados.</p>
        </div>
      ) : (
        <div className="border border-zinc-800 bg-[#111114] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                  <th className="py-3 px-4 font-medium">Data / Hora</th>
                  <th className="py-3 px-4 font-medium">Ação</th>
                  <th className="py-3 px-4 font-medium">Autor</th>
                  <th className="py-3 px-4 font-medium">Entidade / Detalhes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80 text-xs">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-zinc-900/40 transition-colors">
                    <td className="py-3 px-4 font-mono text-zinc-400 tabular-nums whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('pt-BR')}
                    </td>
                    <td className="py-3 px-4 font-mono text-white whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-3 px-4 text-zinc-300">
                      {log.actorName ? `${log.actorName} · ${log.actorEmail}` : log.actorUserId || 'Sistema'}
                    </td>
                    <td className="py-3 px-4 font-mono text-zinc-400 max-w-md truncate">
                      {log.entityType}
                      {log.entityId ? `:${log.entityId}` : ''}
                      {log.details ? ` · ${JSON.stringify(log.details)}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between px-4 py-3 border-t border-zinc-800 text-xs text-zinc-400">
            <span className="font-mono tabular-nums">
              {pagination.total} registro(s) · Página {pagination.page} de {pagination.totalPages}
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
    </section>
  );
}
