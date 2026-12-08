import React, { useEffect, useState } from 'react';
import { Globe, Upload, X } from 'lucide-react';
import { ApiClientError, apiFetch } from '../services/adminApi';
import type {
  CategoryDto,
  InspectedMetadataDto,
  OpenMode,
  PlatformDto,
  RecordStatus,
} from '../types/admin';
import { ConflictBanner } from './ConflictBanner';

interface PlatformModalProps {
  open: boolean;
  token: string;
  categories: CategoryDto[];
  editingPlatform: PlatformDto | null;
  onClose: () => void;
  onSaved: (message: string) => Promise<void> | void;
  onReloadFromServer?: () => Promise<void>;
}

const COLOR_SWATCHES = ['#18181B', '#27272A', '#3F3F46', '#52525B', '#71717A', '#D4D4D8'];

export function PlatformModal({
  open,
  token,
  categories,
  editingPlatform,
  onClose,
  onSaved,
  onReloadFromServer,
}: PlatformModalProps) {
  const [mode, setMode] = useState<'auto' | 'manual'>('auto');
  const [inspectUrl, setInspectUrl] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [icon, setIcon] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [color, setColor] = useState('#18181B');
  const [description, setDescription] = useState('');
  const [openMode, setOpenMode] = useState<OpenMode>('INTERNAL_WEBVIEW');
  const [status, setStatus] = useState<RecordStatus>('ACTIVE');

  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{
    message: string;
    current?: PlatformDto;
  } | null>(null);

  function applyPlatformFields(plat: PlatformDto) {
    setMode('manual');
    setAwaitingConfirm(true);
    setName(plat.name);
    setUrl(plat.url);
    setIcon(plat.icon ?? '');
    setCategoryId(plat.categoryId ?? '');
    setColor(plat.color || '#18181B');
    setDescription(plat.description);
    setOpenMode(plat.openMode);
    setStatus(plat.status);
  }

  useEffect(() => {
    if (!open) return;
    setError(null);
    setWarning(null);
    setConflict(null);
    if (editingPlatform) {
      applyPlatformFields(editingPlatform);
    } else {
      setMode('auto');
      setInspectUrl('');
      setAwaitingConfirm(false);
      setName('');
      setUrl('');
      setIcon('');
      setCategoryId(categories[0]?.id ?? '');
      setColor('#18181B');
      setDescription('');
      setOpenMode('INTERNAL_WEBVIEW');
      setStatus('ACTIVE');
    }
  }, [open, editingPlatform, categories]);

  if (!open) return null;

  async function handleInspect(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setWarning(null);
    setInspecting(true);
    try {
      const res = await apiFetch<{ metadata: InspectedMetadataDto }>('/api/platforms/inspect-url', {
        method: 'POST',
        token,
        body: { url: inspectUrl },
      });
      setName(res.metadata.name);
      setUrl(res.metadata.url);
      setIcon(res.metadata.icon ?? '');
      setDescription(res.metadata.description);
      setWarning(res.metadata.warning);
      setAwaitingConfirm(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível inspecionar a URL.');
    } finally {
      setInspecting(false);
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    if (file.size > 512 * 1024) {
      setError('O arquivo de ícone deve ter no máximo 512 KB.');
      return;
    }

    setUploading(true);
    try {
      const dataBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Falha ao ler arquivo selecionado.'));
        reader.readAsDataURL(file);
      });

      const uploaded = await apiFetch<{ iconUrl: string }>('/api/admin/uploads/icon', {
        method: 'POST',
        token,
        body: {
          fileName: file.name,
          mimeType: file.type,
          dataBase64,
        },
      });
      setIcon(uploaded.iconUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao enviar ícone.');
    } finally {
      setUploading(false);
    }
  }

  async function submitSave(forceOverwrite = false) {
    setError(null);
    setConflict(null);
    setSaving(true);
    try {
      const payload = {
        name,
        url,
        icon: icon.trim() ? icon.trim() : null,
        color,
        categoryId: categoryId || null,
        description,
        openMode,
        status,
        isGlobal: true,
        ...(editingPlatform
          ? {
              expectedVersion: editingPlatform.version,
              forceOverwrite,
            }
          : {}),
      };

      if (editingPlatform) {
        await apiFetch(`/api/platforms/${editingPlatform.id}`, {
          method: 'PATCH',
          token,
          body: payload,
        });
        await onSaved(`Plataforma "${name}" atualizada com sucesso.`);
      } else {
        await apiFetch('/api/platforms', {
          method: 'POST',
          token,
          body: payload,
        });
        await onSaved(`Plataforma "${name}" adicionada ao catálogo global.`);
      }
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409 && err.code === 'CONFLICT') {
        setConflict({
          message: err.message,
          current: err.data?.current as PlatformDto | undefined,
        });
      } else {
        setError(err instanceof Error ? err.message : 'Erro ao salvar plataforma.');
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    await submitSave(false);
  }

  async function handleReloadServerVersion() {
    if (conflict?.current) {
      applyPlatformFields(conflict.current);
      setConflict(null);
    }
    if (onReloadFromServer) {
      await onReloadFromServer();
    }
    if (!conflict?.current) {
      onClose();
    }
  }

  const showFields = Boolean(editingPlatform) || mode === 'manual' || awaitingConfirm;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-2xl border border-zinc-800 bg-[#111114] rounded-xl p-6 space-y-5 my-8">
        <div className="flex items-center justify-between gap-4 border-b border-zinc-800 pb-4">
          <h2 className="text-lg font-semibold text-white">
            {editingPlatform ? `Editar ${editingPlatform.name}` : 'Cadastrar plataforma global'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="p-1.5 text-zinc-400 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!editingPlatform && (
          <div className="flex items-center gap-1 p-1 bg-zinc-900 rounded-lg border border-zinc-800">
            <button
              type="button"
              onClick={() => {
                setMode('auto');
                setError(null);
              }}
              className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'auto' ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Automático por URL
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('manual');
                setAwaitingConfirm(true);
                setError(null);
              }}
              className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                mode === 'manual' ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              Cadastro manual
            </button>
          </div>
        )}

        {!editingPlatform && mode === 'auto' && (
          <form onSubmit={handleInspect} className="flex flex-col sm:flex-row gap-3">
            <input
              type="url"
              required
              value={inspectUrl}
              onChange={(e) => setInspectUrl(e.target.value)}
              placeholder="https://exemplo.com"
              className="flex-1 h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
            />
            <button
              type="submit"
              disabled={inspecting}
              className="h-10 px-4 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {inspecting ? 'Analisando...' : 'Detectar URL'}
            </button>
          </form>
        )}

        {warning && (
          <div className="border border-zinc-700 bg-zinc-900 text-zinc-300 text-xs rounded-lg px-3.5 py-2.5">
            {warning}
          </div>
        )}

        {conflict && (
          <ConflictBanner
            message={conflict.message}
            serverName={conflict.current?.name}
            serverVersion={conflict.current?.version}
            serverUpdatedAt={conflict.current?.updatedAt}
            busy={saving}
            onReload={() => void handleReloadServerVersion()}
            onForceOverwrite={() => void submitSave(true)}
          />
        )}

        {error && (
          <div
            role="alert"
            className="border border-red-900/60 bg-red-950/30 text-red-400 text-xs rounded-lg px-3.5 py-2.5"
          >
            {error}
          </div>
        )}

        {showFields && (
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                <label className="block text-xs font-medium text-zinc-300">URL</label>
                <input
                  type="url"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-zinc-300">
                Ícone (URL externa ou upload de imagem PNG/JPG/WEBP/GIF/ICO até 512 KB)
              </label>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <div className="w-10 h-10 rounded-lg border border-zinc-800 bg-zinc-950 flex items-center justify-center shrink-0 overflow-hidden">
                  {icon ? (
                    <img
                      src={icon}
                      alt={name || 'Prévia'}
                      referrerPolicy="no-referrer"
                      className="w-6 h-6 object-contain"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  ) : (
                    <Globe className="w-4 h-4 text-zinc-500" />
                  )}
                </div>

                <input
                  type="text"
                  value={icon}
                  onChange={(e) => setIcon(e.target.value)}
                  placeholder="https://... ou /api/uploads/..."
                  className="flex-1 h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-zinc-500"
                />

                <label className="inline-flex items-center justify-center gap-2 h-10 px-3.5 rounded-lg border border-zinc-700 bg-zinc-900 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer whitespace-nowrap shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploading ? 'Enviando...' : 'Enviar imagem'}</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/x-icon,.ico"
                    onChange={handleFileUpload}
                    disabled={uploading}
                    className="sr-only"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-zinc-300">Categoria</label>
                <select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
                >
                  <option value="">Sem categoria</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-zinc-300">Abertura</label>
                <select
                  value={openMode}
                  onChange={(e) => setOpenMode(e.target.value as OpenMode)}
                  className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
                >
                  <option value="INTERNAL_WEBVIEW">Navegador interno</option>
                  <option value="EXTERNAL_BROWSER">Navegador externo</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-zinc-300">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as RecordStatus)}
                  className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
                >
                  <option value="ACTIVE">Ativa</option>
                  <option value="INACTIVE">Inativa</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-zinc-300">Cor de identificação</label>
              <div className="flex items-center gap-2">
                {COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setColor(swatch)}
                    aria-label={`Cor ${swatch}`}
                    style={{ backgroundColor: swatch }}
                    className={`w-7 h-7 rounded-md border ${
                      color === swatch ? 'border-white ring-1 ring-white' : 'border-zinc-700'
                    }`}
                  />
                ))}
              </div>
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

            <div className="flex items-center justify-end gap-3 pt-2 border-t border-zinc-800">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-zinc-800 bg-zinc-950 text-xs font-medium text-zinc-300 hover:bg-zinc-900"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving || uploading}
                className="px-5 py-2 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 disabled:opacity-60"
              >
                {saving
                  ? 'Salvando...'
                  : editingPlatform
                    ? 'Salvar alterações'
                    : 'Confirmar e cadastrar'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
