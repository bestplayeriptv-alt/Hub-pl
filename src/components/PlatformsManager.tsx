import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Edit3,
  Globe,
  Plus,
  Power,
  Search,
  Trash2,
} from 'lucide-react';
import { ApiClientError, apiFetch } from '../services/adminApi';
import type { CategoryDto, PlatformDto } from '../types/admin';
import { ConfirmDialog } from './ConfirmDialog';
import { ConflictBanner } from './ConflictBanner';
import { PlatformModal } from './PlatformModal';

interface PlatformsManagerProps {
  token: string;
  platforms: PlatformDto[];
  categories: CategoryDto[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function PlatformsManager({
  token,
  platforms,
  categories,
  loading,
  onRefresh,
}: PlatformsManagerProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ACTIVE' | 'INACTIVE'>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPlatform, setEditingPlatform] = useState<PlatformDto | null>(null);
  const [deletingPlatform, setDeletingPlatform] = useState<PlatformDto | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [inlineConflict, setInlineConflict] = useState<{
    message: string;
    platformId: string;
    patch: Record<string, unknown>;
    current?: PlatformDto;
  } | null>(null);

  const categoryMap = useMemo(() => {
    const map = new Map<string, CategoryDto>();
    for (const c of categories) map.set(c.id, c);
    return map;
  }, [categories]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return platforms.filter((p) => {
      if (categoryFilter !== 'all' && p.categoryId !== categoryFilter) return false;
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.domain.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [platforms, search, categoryFilter, statusFilter]);

  async function applyInlinePatch(
    platformId: string,
    patch: Record<string, unknown>,
    successMsg: string
  ) {
    setFeedback(null);
    setInlineConflict(null);
    setActionBusy(true);
    try {
      await apiFetch(`/api/platforms/${platformId}`, {
        method: 'PATCH',
        token,
        body: patch,
      });
      await onRefresh();
      setFeedback({ type: 'success', text: successMsg });
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409 && err.code === 'CONFLICT') {
        setInlineConflict({
          message: err.message,
          platformId,
          patch,
          current: err.data?.current as PlatformDto | undefined,
        });
      } else {
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Erro ao atualizar plataforma.',
        });
      }
    } finally {
      setActionBusy(false);
    }
  }

  async function handleToggleStatus(platform: PlatformDto) {
    const nextStatus = platform.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    await applyInlinePatch(
      platform.id,
      { status: nextStatus, expectedVersion: platform.version },
      `Plataforma "${platform.name}" marcada como ${nextStatus === 'ACTIVE' ? 'ativa' : 'inativa'}.`
    );
  }

  async function handleChangeCategory(platform: PlatformDto, nextCategoryId: string) {
    await applyInlinePatch(
      platform.id,
      { categoryId: nextCategoryId || null, expectedVersion: platform.version },
      `Categoria de "${platform.name}" atualizada.`
    );
  }

  async function handleReorder(platformId: string, direction: 'up' | 'down') {
    const ids = platforms.map((p) => p.id);
    const idx = ids.indexOf(platformId);
    if (idx === -1) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= ids.length) return;

    const nextIds = ids.slice();
    const temp = nextIds[idx];
    nextIds[idx] = nextIds[swapIdx];
    nextIds[swapIdx] = temp;

    setFeedback(null);
    setActionBusy(true);
    try {
      await apiFetch('/api/platforms/reorder', {
        method: 'POST',
        token,
        body: { orderedIds: nextIds },
      });
      await onRefresh();
      setFeedback({ type: 'success', text: 'Ordem de exibição atualizada.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao reordenar plataformas.',
      });
    } finally {
      setActionBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deletingPlatform) return;
    setActionBusy(true);
    setFeedback(null);
    try {
      await apiFetch(`/api/platforms/${deletingPlatform.id}`, {
        method: 'DELETE',
        token,
      });
      const deletedName = deletingPlatform.name;
      setDeletingPlatform(null);
      await onRefresh();
      setFeedback({ type: 'success', text: `Plataforma "${deletedName}" excluída.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao excluir plataforma.',
      });
    } finally {
      setActionBusy(false);
    }
  }

  const canReorder = search === '' && categoryFilter === 'all' && statusFilter === 'all';

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Gerenciamento de Plataformas</h2>
          <p className="text-xs text-zinc-400 mt-1">
            Cadastre por URL ou manualmente, envie ícones, altere categorias e organize a ordem.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setEditingPlatform(null);
            setModalOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Nova plataforma</span>
        </button>
      </div>

      {inlineConflict && (
        <ConflictBanner
          message={inlineConflict.message}
          serverName={inlineConflict.current?.name}
          serverVersion={inlineConflict.current?.version}
          serverUpdatedAt={inlineConflict.current?.updatedAt}
          busy={actionBusy}
          onReload={() => {
            setInlineConflict(null);
            void onRefresh();
          }}
          onForceOverwrite={() => {
            void applyInlinePatch(
              inlineConflict.platformId,
              { ...inlineConflict.patch, forceOverwrite: true },
              'Alteração sobrescrita no servidor.'
            );
          }}
        />
      )}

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
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, domínio ou descrição..."
            className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#111114] border border-zinc-800 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-zinc-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filtrar por categoria"
            className="h-10 px-3 rounded-lg bg-[#111114] border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-zinc-600"
          >
            <option value="all">Todas as categorias</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-[#111114] border border-zinc-800 rounded-lg">
            {(['all', 'ACTIVE', 'INACTIVE'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === st
                    ? 'bg-zinc-100 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {st === 'all' ? 'Todas' : st === 'ACTIVE' ? 'Ativas' : 'Inativas'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="border border-zinc-800 bg-[#111114] rounded-xl p-6 space-y-3">
          {[1, 2, 3, 4].map((row) => (
            <div key={row} className="h-11 bg-zinc-900 rounded animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="border border-zinc-800 bg-[#111114] rounded-xl p-10 text-center space-y-3">
          <p className="text-sm text-zinc-300">Nenhuma plataforma corresponde aos filtros atuais.</p>
          <button
            type="button"
            onClick={() => {
              setEditingPlatform(null);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Cadastrar plataforma</span>
          </button>
        </div>
      ) : (
        <div className="border border-zinc-800 bg-[#111114] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                  <th className="py-3 px-4 font-medium">Ordem</th>
                  <th className="py-3 px-4 font-medium">Plataforma</th>
                  <th className="py-3 px-4 font-medium">Categoria</th>
                  <th className="py-3 px-4 font-medium">Escopo / Status</th>
                  <th className="py-3 px-4 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80 text-sm">
                {filtered.map((platform, idx) => {
                  const categoryName = platform.categoryId
                    ? categoryMap.get(platform.categoryId)?.name ?? 'Sem categoria'
                    : 'Sem categoria';

                  return (
                    <tr key={platform.id} className="hover:bg-zinc-900/40 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1">
                          <span className="font-mono text-xs text-zinc-500 tabular-nums w-6">
                            {platform.sortOrder}
                          </span>
                          <button
                            type="button"
                            disabled={!canReorder || idx === 0 || actionBusy}
                            onClick={() => handleReorder(platform.id, 'up')}
                            aria-label={`Mover ${platform.name} para cima`}
                            className="p-1 text-zinc-400 hover:text-white disabled:opacity-25"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={!canReorder || idx === filtered.length - 1 || actionBusy}
                            onClick={() => handleReorder(platform.id, 'down')}
                            aria-label={`Mover ${platform.name} para baixo`}
                            className="p-1 text-zinc-400 hover:text-white disabled:opacity-25"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3 min-w-[200px]">
                          <div className="w-9 h-9 rounded-lg border border-zinc-800 bg-zinc-950 flex items-center justify-center shrink-0 overflow-hidden">
                            {platform.icon ? (
                              <img
                                src={platform.icon}
                                alt={platform.name}
                                referrerPolicy="no-referrer"
                                className="w-5 h-5 object-contain"
                                onError={(e) => {
                                  e.currentTarget.style.display = 'none';
                                }}
                              />
                            ) : (
                              <Globe className="w-4 h-4 text-zinc-500" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-white truncate">
                              {platform.name}
                            </p>
                            <p className="text-xs text-zinc-500 font-mono truncate">
                              {platform.domain}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <select
                          aria-label={`Categoria de ${platform.name}`}
                          value={platform.categoryId ?? ''}
                          disabled={actionBusy}
                          onChange={(e) => handleChangeCategory(platform, e.target.value)}
                          className="h-8 px-2.5 rounded-md bg-zinc-950 border border-zinc-800 text-xs text-zinc-200 focus:outline-none focus:border-zinc-600"
                        >
                          <option value="">Sem categoria</option>
                          {categories.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.name}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap text-xs text-zinc-400">
                        <span>{platform.isGlobal ? 'Global' : 'Pessoal'}</span>
                        <span aria-hidden="true"> · </span>
                        <span className={platform.status === 'ACTIVE' ? 'text-zinc-100' : 'text-zinc-500'}>
                          {platform.status === 'ACTIVE' ? 'Ativa' : 'Inativa'}
                        </span>
                        {platform.isDemo && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="text-zinc-500">Demonstrativo</span>
                          </>
                        )}
                        <span className="sr-only">{categoryName}</span>
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={() => handleToggleStatus(platform)}
                            title={platform.status === 'ACTIVE' ? 'Desativar' : 'Ativar'}
                            aria-label={
                              platform.status === 'ACTIVE'
                                ? `Desativar ${platform.name}`
                                : `Ativar ${platform.name}`
                            }
                            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors"
                          >
                            <Power className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPlatform(platform);
                              setModalOpen(true);
                            }}
                            aria-label={`Editar ${platform.name}`}
                            className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingPlatform(platform)}
                            aria-label={`Excluir ${platform.name}`}
                            className="p-2 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-zinc-800/80 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <PlatformModal
        open={modalOpen}
        token={token}
        categories={categories}
        editingPlatform={editingPlatform}
        onClose={() => setModalOpen(false)}
        onReloadFromServer={onRefresh}
        onSaved={async (msg) => {
          await onRefresh();
          setFeedback({ type: 'success', text: msg });
        }}
      />

      <ConfirmDialog
        open={Boolean(deletingPlatform)}
        title="Excluir plataforma"
        description={
          deletingPlatform
            ? `Tem certeza que deseja excluir "${deletingPlatform.name}" (${deletingPlatform.domain})? Esta ação remove o atalho do catálogo e dos favoritos dos usuários.`
            : ''
        }
        confirmLabel="Excluir plataforma"
        destructive
        loading={actionBusy}
        onCancel={() => setDeletingPlatform(null)}
        onConfirm={handleConfirmDelete}
      />
    </section>
  );
}
