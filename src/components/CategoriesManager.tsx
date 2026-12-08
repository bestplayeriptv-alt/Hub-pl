import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Edit3, Plus, Trash2, X } from 'lucide-react';
import { ApiClientError, apiFetch } from '../services/adminApi';
import type { CategoryDto } from '../types/admin';
import { ConfirmDialog } from './ConfirmDialog';
import { ConflictBanner } from './ConflictBanner';

interface CategoriesManagerProps {
  token: string;
  categories: CategoryDto[];
  loading: boolean;
  onRefresh: () => Promise<void>;
}

export function CategoriesManager({
  token,
  categories,
  loading,
  onRefresh,
}: CategoriesManagerProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryDto | null>(null);
  const [deleting, setDeleting] = useState<CategoryDto | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#E4E4E7');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [conflict, setConflict] = useState<{
    message: string;
    current?: CategoryDto;
  } | null>(null);

  function openCreate() {
    setEditing(null);
    setConflict(null);
    setName('');
    setDescription('');
    setColor('#E4E4E7');
    setModalOpen(true);
  }

  function openEdit(cat: CategoryDto) {
    setEditing(cat);
    setConflict(null);
    setName(cat.name);
    setDescription(cat.description);
    setColor(cat.color || '#E4E4E7');
    setModalOpen(true);
  }

  async function submitSave(forceOverwrite = false) {
    setBusy(true);
    setFeedback(null);
    setConflict(null);
    try {
      if (editing) {
        await apiFetch(`/api/categories/${editing.id}`, {
          method: 'PATCH',
          token,
          body: {
            name,
            description,
            color,
            expectedVersion: editing.version,
            forceOverwrite,
          },
        });
        setFeedback({ type: 'success', text: `Categoria "${name}" atualizada.` });
      } else {
        await apiFetch('/api/categories', {
          method: 'POST',
          token,
          body: { name, description, color, isGlobal: true },
        });
        setFeedback({ type: 'success', text: `Categoria global "${name}" criada.` });
      }
      setModalOpen(false);
      await onRefresh();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409 && err.code === 'CONFLICT') {
        setConflict({
          message: err.message,
          current: err.data?.current as CategoryDto | undefined,
        });
      } else {
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Erro ao salvar categoria.',
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    await submitSave(false);
  }

  async function handleReorder(categoryId: string, direction: 'up' | 'down') {
    const ids = categories.map((c) => c.id);
    const idx = ids.indexOf(categoryId);
    if (idx === -1) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (swapIdx < 0 || swapIdx >= ids.length) return;

    const nextIds = ids.slice();
    const tmp = nextIds[idx];
    nextIds[idx] = nextIds[swapIdx];
    nextIds[swapIdx] = tmp;

    setBusy(true);
    setFeedback(null);
    try {
      await apiFetch('/api/categories/reorder', {
        method: 'POST',
        token,
        body: { orderedIds: nextIds },
      });
      await onRefresh();
      setFeedback({ type: 'success', text: 'Ordem das categorias atualizada.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao reordenar categorias.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ affectedPlatformsCount: number }>(
        `/api/categories/${deleting.id}`,
        {
          method: 'DELETE',
          token,
        }
      );
      const deletedName = deleting.name;
      setDeleting(null);
      await onRefresh();
      setFeedback({
        type: 'success',
        text: `Categoria "${deletedName}" excluída. ${res.affectedPlatformsCount} plataforma(s) movida(s) para "Sem categoria".`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao excluir categoria.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-white">Gerenciamento de Categorias Globais</h2>
          <p className="text-xs text-zinc-400 mt-1">
            Crie, edite, reordene ou exclua categorias sincronizadas com todos os aplicativos.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Nova categoria</span>
        </button>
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

      {loading ? (
        <div className="border border-zinc-800 bg-[#111114] rounded-xl p-6 space-y-3">
          {[1, 2, 3].map((row) => (
            <div key={row} className="h-11 bg-zinc-900 rounded animate-pulse" />
          ))}
        </div>
      ) : categories.length === 0 ? (
        <div className="border border-zinc-800 bg-[#111114] rounded-xl p-10 text-center space-y-3">
          <p className="text-sm text-zinc-300">Nenhuma categoria global cadastrada.</p>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Criar primeira categoria</span>
          </button>
        </div>
      ) : (
        <div className="border border-zinc-800 bg-[#111114] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-zinc-800 text-xs text-zinc-400">
                  <th className="py-3 px-4 font-medium">Ordem</th>
                  <th className="py-3 px-4 font-medium">Nome</th>
                  <th className="py-3 px-4 font-medium">Descrição</th>
                  <th className="py-3 px-4 font-medium text-right">Plataformas</th>
                  <th className="py-3 px-4 font-medium text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80 text-sm">
                {categories.map((cat, idx) => (
                  <tr key={cat.id} className="hover:bg-zinc-900/40 transition-colors">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <span className="font-mono text-xs text-zinc-500 tabular-nums w-6">
                          {cat.sortOrder}
                        </span>
                        <button
                          type="button"
                          disabled={idx === 0 || busy}
                          onClick={() => handleReorder(cat.id, 'up')}
                          aria-label={`Mover ${cat.name} para cima`}
                          className="p-1 text-zinc-400 hover:text-white disabled:opacity-25"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === categories.length - 1 || busy}
                          onClick={() => handleReorder(cat.id, 'down')}
                          aria-label={`Mover ${cat.name} para baixo`}
                          className="p-1 text-zinc-400 hover:text-white disabled:opacity-25"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>

                    <td className="py-3 px-4">
                      <p className="font-medium text-white">{cat.name}</p>
                      <p className="text-xs text-zinc-500 font-mono">
                        {cat.slug}
                        {cat.isDemo ? ' · Demonstrativo' : ''}
                      </p>
                    </td>

                    <td className="py-3 px-4 text-xs text-zinc-400 max-w-md">
                      {cat.description || '—'}
                    </td>

                    <td className="py-3 px-4 text-right font-mono text-xs text-zinc-200 tabular-nums">
                      {cat.platformCount}
                    </td>

                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(cat)}
                          aria-label={`Editar ${cat.name}`}
                          className="p-2 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800/80 transition-colors"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleting(cat)}
                          aria-label={`Excluir ${cat.name}`}
                          className="p-2 rounded-lg text-zinc-400 hover:text-red-400 hover:bg-zinc-800/80 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md border border-zinc-800 bg-[#111114] rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h3 className="text-base font-semibold text-white">
                {editing ? `Editar ${editing.name}` : 'Nova categoria global'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fechar"
                className="p-1 text-zinc-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {conflict && (
              <ConflictBanner
                message={conflict.message}
                serverName={conflict.current?.name}
                serverVersion={conflict.current?.version}
                serverUpdatedAt={conflict.current?.updatedAt}
                busy={busy}
                onReload={async () => {
                  if (conflict.current) {
                    openEdit(conflict.current);
                  } else {
                    setModalOpen(false);
                  }
                  setConflict(null);
                  await onRefresh();
                }}
                onForceOverwrite={() => void submitSave(true)}
              />
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-zinc-300">Nome</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-zinc-300">Descrição</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full p-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
                />
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-300"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 disabled:opacity-60"
                >
                  {busy ? 'Salvando...' : editing ? 'Salvar alterações' : 'Criar categoria'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Excluir categoria global"
        description={
          deleting
            ? `Ao excluir a categoria "${deleting.name}", nenhuma plataforma será apagada: ${deleting.platformCount} plataforma(s) atualmente vinculada(s) passarão automaticamente para "Sem categoria". Deseja continuar?`
            : ''
        }
        confirmLabel="Excluir categoria"
        destructive
        loading={busy}
        onCancel={() => setDeleting(null)}
        onConfirm={handleConfirmDelete}
      />
    </section>
  );
}
