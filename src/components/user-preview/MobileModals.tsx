import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bell,
  CheckCheck,
  ExternalLink,
  Lock,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { InspectedMetadataDto } from '../../types/admin';
import { MobilePlatformIcon } from './MobilePlatformIcon';
import {
  PLATFORM_COLOR_SWATCHES,
  SWATCH_BG_CLASSES,
  type MobileCategory,
  type MobilePlatform,
  type NotificationDto,
  type OpenMode,
  type PreviewThemeClasses,
  type RecordStatus,
} from './types';

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

interface MobilePlatformModalProps {
  open: boolean;
  theme: PreviewThemeClasses;
  categories: MobileCategory[];
  editingPlatform: MobilePlatform | null;
  defaultOpenMode: OpenMode;
  canDelete: boolean;
  onInspectUrl: (url: string) => Promise<InspectedMetadataDto>;
  onSave: (input: {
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
  }) => Promise<void>;
  onDelete: (platformId: string) => Promise<void>;
  onClose: () => void;
}

export function MobilePlatformModal({
  open,
  theme,
  categories,
  editingPlatform,
  defaultOpenMode,
  canDelete,
  onInspectUrl,
  onSave,
  onDelete,
  onClose,
}: MobilePlatformModalProps) {
  const [tab, setTab] = useState<'auto' | 'manual'>('auto');
  const [autoUrl, setAutoUrl] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [awaitingConfirm, setAwaitingConfirm] = useState(false);
  const [detectedWarning, setDetectedWarning] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [icon, setIcon] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [color, setColor] = useState<string>(PLATFORM_COLOR_SWATCHES[0]);
  const [description, setDescription] = useState('');
  const [openMode, setOpenMode] = useState<OpenMode>('INTERNAL_WEBVIEW');
  const [status, setStatus] = useState<RecordStatus>('ACTIVE');

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setDetectedWarning(null);
    setConfirmingDelete(false);

    if (editingPlatform) {
      setTab('manual');
      setAwaitingConfirm(true);
      setName(editingPlatform.name);
      setUrl(editingPlatform.url);
      setIcon(editingPlatform.icon ?? '');
      setCategoryId(editingPlatform.categoryId);
      setColor(editingPlatform.color || PLATFORM_COLOR_SWATCHES[0]);
      setDescription(editingPlatform.description);
      setOpenMode(editingPlatform.openMode);
      setStatus(editingPlatform.status);
    } else {
      setTab('auto');
      setAutoUrl('');
      setAwaitingConfirm(false);
      setName('');
      setUrl('');
      setIcon('');
      setCategoryId(categories[0]?.id ?? null);
      setColor(PLATFORM_COLOR_SWATCHES[0]);
      setDescription('');
      setOpenMode(defaultOpenMode);
      setStatus('ACTIVE');
    }
  }, [open, editingPlatform, categories, defaultOpenMode]);

  if (!open) return null;

  async function handleInspect() {
    setError(null);
    setDetectedWarning(null);
    const trimmed = autoUrl.trim();
    if (!isValidHttpUrl(trimmed)) {
      setError('Informe uma URL válida iniciando com http:// ou https://.');
      return;
    }

    setInspecting(true);
    try {
      const meta = await onInspectUrl(trimmed);
      setName(meta.name);
      setUrl(meta.url);
      setIcon(meta.icon ?? '');
      setDescription(meta.description);
      setDetectedWarning(meta.warning);
      setAwaitingConfirm(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível inspecionar esta URL.');
    } finally {
      setInspecting(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Informe um nome com pelo menos 2 caracteres.');
      return;
    }
    if (!isValidHttpUrl(url)) {
      setError('Informe uma URL válida (http:// ou https://).');
      return;
    }

    setSubmitting(true);
    try {
      await onSave({
        id: editingPlatform?.id,
        name: name.trim(),
        url: url.trim(),
        icon: icon.trim() ? icon.trim() : null,
        color,
        categoryId,
        description: description.trim(),
        openMode,
        status,
        expectedVersion: editingPlatform?.version,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar plataforma.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!editingPlatform) return;
    setSubmitting(true);
    setError(null);
    try {
      await onDelete(editingPlatform.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao excluir plataforma.');
    } finally {
      setSubmitting(false);
    }
  }

  const showFullForm = Boolean(editingPlatform) || tab === 'manual' || awaitingConfirm;

  return (
    <div className={`absolute inset-0 z-30 flex flex-col ${theme.rootBg}`}>
      <div className={`flex items-center justify-between px-4 py-3 border-b ${theme.border}`}>
        <h3 className="text-sm font-semibold">
          {editingPlatform ? 'Editar plataforma' : 'Nova plataforma'}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className={`w-9 h-9 rounded-lg flex items-center justify-center ${theme.textMuted}`}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {!editingPlatform && (
          <div className={`grid grid-cols-2 p-1 rounded-xl border ${theme.surfaceBg} ${theme.border}`}>
            <button
              type="button"
              onClick={() => {
                setTab('auto');
                setError(null);
              }}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                tab === 'auto' ? theme.primaryBtn : theme.textMuted
              }`}
            >
              Automático por URL
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('manual');
                setAwaitingConfirm(true);
                setError(null);
              }}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                tab === 'manual' ? theme.primaryBtn : theme.textMuted
              }`}
            >
              Cadastro manual
            </button>
          </div>
        )}

        {!editingPlatform && tab === 'auto' && (
          <div className="space-y-2.5">
            <label className={`block text-xs font-medium ${theme.textMuted}`}>
              Endereço do site (URL)
            </label>
            <input
              type="url"
              value={autoUrl}
              onChange={(e) => setAutoUrl(e.target.value)}
              placeholder="https://app.exemplo.com"
              className={`w-full h-10 px-3 rounded-xl border text-xs focus:outline-none ${theme.border} ${theme.inputBg}`}
            />
            <button
              type="button"
              onClick={handleInspect}
              disabled={inspecting}
              className={`w-full h-10 rounded-xl text-xs font-semibold transition-colors disabled:opacity-60 ${theme.primaryBtn}`}
            >
              {inspecting ? 'Detectando metadados...' : 'Detectar dados automaticamente'}
            </button>
          </div>
        )}

        {detectedWarning && (
          <div className={`rounded-xl border p-3 text-xs leading-relaxed ${theme.surfaceBg} ${theme.border} ${theme.textMuted}`}>
            {detectedWarning}
          </div>
        )}

        {error && (
          <div role="alert" className={`rounded-xl border p-3 text-xs leading-relaxed ${theme.dangerBox}`}>
            {error}
          </div>
        )}

        {showFullForm && (
          <form onSubmit={handleSave} className="space-y-3 pb-4">
            {awaitingConfirm && tab === 'auto' && !editingPlatform && (
              <div className={`flex items-center gap-3 p-3 rounded-xl border ${theme.surfaceBg} ${theme.border}`}>
                <MobilePlatformIcon
                  name={name || 'P'}
                  iconUrl={icon || null}
                  accentColor={color}
                  size="md"
                  borderClass={theme.border}
                />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold">Confirme os dados detectados</p>
                  <p className={`text-[11px] truncate ${theme.textMuted}`}>{url}</p>
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className={`block text-xs font-medium ${theme.textMuted}`}>
                Nome da plataforma
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Painel Financeiro"
                className={`w-full h-10 px-3 rounded-xl border text-xs focus:outline-none ${theme.border} ${theme.inputBg}`}
              />
            </div>

            <div className="space-y-1">
              <label className={`block text-xs font-medium ${theme.textMuted}`}>URL</label>
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://..."
                className={`w-full h-10 px-3 rounded-xl border text-xs focus:outline-none ${theme.border} ${theme.inputBg}`}
              />
            </div>

            <div className="space-y-1">
              <label className={`block text-xs font-medium ${theme.textMuted}`}>
                URL do ícone (opcional)
              </label>
              <input
                type="url"
                value={icon}
                onChange={(e) => setIcon(e.target.value)}
                placeholder="https://.../favicon.ico"
                className={`w-full h-10 px-3 rounded-xl border text-xs focus:outline-none ${theme.border} ${theme.inputBg}`}
              />
            </div>

            <div className="space-y-1.5">
              <label className={`block text-xs font-medium ${theme.textMuted}`}>Categoria</label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setCategoryId(null)}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap ${
                    categoryId === null
                      ? theme.primaryBtn
                      : `${theme.surfaceBg} ${theme.border} ${theme.textMuted}`
                  }`}
                >
                  Sem categoria
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategoryId(cat.id)}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap ${
                      categoryId === cat.id
                        ? theme.primaryBtn
                        : `${theme.surfaceBg} ${theme.border} ${theme.textMuted}`
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className={`block text-xs font-medium ${theme.textMuted}`}>
                Cor de identificação
              </label>
              <div className="flex items-center gap-2">
                {PLATFORM_COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setColor(swatch)}
                    aria-label={`Cor ${swatch}`}
                    className={`w-7 h-7 rounded-lg border transition-transform ${
                      SWATCH_BG_CLASSES[swatch] ?? 'bg-zinc-800'
                    } ${
                      color === swatch
                        ? 'ring-2 ring-offset-1 ring-zinc-400 scale-105'
                        : theme.border
                    }`}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <label className={`block text-xs font-medium ${theme.textMuted}`}>Descrição</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Breve descrição da plataforma"
                className={`w-full p-3 rounded-xl border text-xs focus:outline-none ${theme.border} ${theme.inputBg}`}
              />
            </div>

            <div className="space-y-1.5">
              <label className={`block text-xs font-medium ${theme.textMuted}`}>
                Comportamento de abertura
              </label>
              <div className={`grid grid-cols-2 p-1 rounded-xl border ${theme.surfaceBg} ${theme.border}`}>
                <button
                  type="button"
                  onClick={() => setOpenMode('INTERNAL_WEBVIEW')}
                  className={`py-2 text-[11px] font-semibold rounded-lg whitespace-nowrap ${
                    openMode === 'INTERNAL_WEBVIEW' ? theme.primaryBtn : theme.textMuted
                  }`}
                >
                  Navegador interno
                </button>
                <button
                  type="button"
                  onClick={() => setOpenMode('EXTERNAL_BROWSER')}
                  className={`py-2 text-[11px] font-semibold rounded-lg whitespace-nowrap ${
                    openMode === 'EXTERNAL_BROWSER' ? theme.primaryBtn : theme.textMuted
                  }`}
                >
                  Navegador externo
                </button>
              </div>
            </div>

            <div className={`flex items-center justify-between p-3 rounded-xl border ${theme.surfaceBg} ${theme.border}`}>
              <div>
                <p className="text-xs font-semibold">Plataforma ativa</p>
                <p className={`text-[11px] ${theme.textSubtle}`}>Exibir atalho na grade principal</p>
              </div>
              <button
                type="button"
                onClick={() => setStatus(status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap ${
                  status === 'ACTIVE'
                    ? theme.primaryBtn
                    : `border ${theme.border} ${theme.textMuted}`
                }`}
              >
                {status === 'ACTIVE' ? 'Ativa' : 'Inativa'}
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className={`w-full h-10 rounded-xl text-xs font-semibold transition-colors disabled:opacity-60 ${theme.primaryBtn}`}
            >
              {submitting
                ? 'Salvando...'
                : editingPlatform
                  ? 'Salvar alterações'
                  : 'Confirmar e salvar'}
            </button>

            {editingPlatform && canDelete && (
              <div className="pt-1">
                {!confirmingDelete ? (
                  <button
                    type="button"
                    onClick={() => setConfirmingDelete(true)}
                    className={`w-full h-9 rounded-xl border text-xs font-medium flex items-center justify-center gap-1.5 ${theme.dangerBox}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Excluir plataforma</span>
                  </button>
                ) : (
                  <div className={`rounded-xl border p-3 space-y-2 ${theme.dangerBox}`}>
                    <p className="text-xs font-medium">
                      Confirmar exclusão de "{editingPlatform.name}"?
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={handleDelete}
                        disabled={submitting}
                        className="flex-1 h-8 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700"
                      >
                        Excluir
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingDelete(false)}
                        className={`flex-1 h-8 rounded-lg border text-xs font-medium ${theme.secondaryBtn}`}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

interface MobileCategoryModalProps {
  open: boolean;
  theme: PreviewThemeClasses;
  editingCategory: MobileCategory | null;
  onSave: (input: {
    id?: string;
    name: string;
    description: string;
    expectedVersion?: number;
  }) => Promise<void>;
  onClose: () => void;
}

export function MobileCategoryModal({
  open,
  theme,
  editingCategory,
  onSave,
  onClose,
}: MobileCategoryModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editingCategory) {
      setName(editingCategory.name);
      setDescription(editingCategory.description);
    } else {
      setName('');
      setDescription('');
    }
  }, [open, editingCategory]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Informe um nome com pelo menos 2 caracteres.');
      return;
    }
    setSaving(true);
    try {
      await onSave({
        id: editingCategory?.id,
        name: name.trim(),
        description: description.trim(),
        expectedVersion: editingCategory?.version,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar a categoria.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="absolute inset-0 z-30 bg-black/70 flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className={`w-full rounded-2xl border p-5 space-y-3 ${theme.surfaceBg} ${theme.border} ${theme.text}`}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold">
            {editingCategory ? 'Editar categoria' : 'Nova categoria pessoal'}
          </h3>
          <button type="button" onClick={onClose} aria-label="Fechar" className={theme.textMuted}>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-1">
          <label className={`block text-xs font-medium ${theme.textMuted}`}>Nome</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex.: Finanças pessoais"
            className={`w-full h-10 px-3 rounded-xl border text-xs focus:outline-none ${theme.border} ${theme.inputBg}`}
          />
        </div>

        <div className="space-y-1">
          <label className={`block text-xs font-medium ${theme.textMuted}`}>
            Descrição (opcional)
          </label>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Organização das minhas ferramentas"
            className={`w-full h-10 px-3 rounded-xl border text-xs focus:outline-none ${theme.border} ${theme.inputBg}`}
          />
        </div>

        {error && <p className="text-xs text-red-400">{error}</p>}

        <button
          type="submit"
          disabled={saving}
          className={`w-full h-10 rounded-xl text-xs font-semibold disabled:opacity-60 ${theme.primaryBtn}`}
        >
          {saving ? 'Salvando...' : editingCategory ? 'Salvar' : 'Criar categoria'}
        </button>
      </form>
    </div>
  );
}

interface MobileNotificationsSheetProps {
  open: boolean;
  theme: PreviewThemeClasses;
  notifications: NotificationDto[];
  unreadCount: number;
  loading: boolean;
  onRefresh: () => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onOpenPlatformId: (platformId: string) => void;
  onClose: () => void;
}

export function MobileNotificationsSheet({
  open,
  theme,
  notifications,
  unreadCount,
  loading,
  onRefresh,
  onMarkRead,
  onMarkAllRead,
  onOpenPlatformId,
  onClose,
}: MobileNotificationsSheetProps) {
  if (!open) return null;

  return (
    <div className={`absolute inset-0 z-30 flex flex-col ${theme.rootBg}`}>
      <div className={`flex items-center justify-between px-4 py-3 border-b ${theme.border}`}>
        <div>
          <h3 className="text-sm font-semibold">Notificações</h3>
          <p className={`text-[11px] ${theme.textMuted}`}>
            {unreadCount > 0 ? `${unreadCount} não lida(s)` : 'Tudo lido'}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={onMarkAllRead}
              className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap ${theme.secondaryBtn}`}
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Marcar lidas</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRefresh}
            aria-label="Atualizar notificações"
            className={`w-8 h-8 rounded-lg border flex items-center justify-center ${theme.secondaryBtn}`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar notificações"
            className={`w-8 h-8 rounded-lg flex items-center justify-center ${theme.textMuted}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
        {notifications.length === 0 ? (
          <div className="py-16 text-center space-y-2">
            <Bell className={`w-7 h-7 mx-auto ${theme.textSubtle}`} />
            <p className="text-sm font-semibold">Nenhuma notificação</p>
            <p className={`text-xs ${theme.textMuted}`}>
              Avisos administrativos e novidades do catálogo aparecerão aqui.
            </p>
          </div>
        ) : (
          notifications.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (!item.isRead) onMarkRead(item.id);
                if (item.targetPlatformId) {
                  onOpenPlatformId(item.targetPlatformId);
                  onClose();
                }
              }}
              className={`w-full text-left rounded-xl border p-3.5 space-y-1.5 transition-colors ${theme.surfaceBg} ${
                item.isRead ? theme.border : 'border-zinc-500'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[10px]">
                <span className={`font-semibold uppercase ${theme.textMuted}`}>
                  {item.type === 'NEW_PLATFORM'
                    ? 'Nova plataforma'
                    : item.type === 'UPDATE'
                      ? 'Atualização'
                      : 'Aviso'}
                </span>
                <span className={`font-mono tabular-nums ${theme.textSubtle}`}>
                  {new Date(item.createdAt).toLocaleString('pt-BR', {
                    day: '2-digit',
                    month: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {!item.isRead ? ' · Não lida' : ''}
                </span>
              </div>
              <p className="text-xs font-semibold">{item.title}</p>
              <p className={`text-xs leading-relaxed ${theme.textMuted}`}>{item.message}</p>
            </button>
          ))
        )}
      </div>
    </div>
  );
}

interface MobileBrowserViewProps {
  platform: MobilePlatform;
  theme: PreviewThemeClasses;
  onClose: () => void;
}

export function MobileBrowserView({ platform, theme, onClose }: MobileBrowserViewProps) {
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    const timer = window.setTimeout(() => setLoading(false), 1800);
    return () => window.clearTimeout(timer);
  }, [platform.url, reloadKey]);

  return (
    <div className={`absolute inset-0 z-40 flex flex-col ${theme.rootBg}`}>
      <div className={`flex items-center justify-between gap-2 px-3 py-2.5 border-b ${theme.surfaceBg} ${theme.border}`}>
        <button
          type="button"
          onClick={onClose}
          className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${theme.secondaryBtn}`}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Hub</span>
        </button>

        <div className="min-w-0 flex-1 flex items-center justify-center gap-1.5">
          <Lock className={`w-3 h-3 shrink-0 ${theme.textMuted}`} />
          <span className="text-xs font-medium truncate">{platform.domain}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            aria-label="Recarregar página"
            className={`w-8 h-8 rounded-lg border flex items-center justify-center ${theme.secondaryBtn}`}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <a
            href={platform.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Abrir em nova aba"
            className={`w-8 h-8 rounded-lg border flex items-center justify-center ${theme.secondaryBtn}`}
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>

      {loading && <div className="h-0.5 w-full bg-zinc-400 animate-pulse" />}

      <div className="flex-1 relative bg-white overflow-hidden">
        <iframe
          key={`${platform.id}-${reloadKey}`}
          title={platform.name}
          src={platform.url}
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          onLoad={() => setLoading(false)}
          className="w-full h-full border-0 bg-white"
        />
      </div>

      <div className={`px-3 py-2.5 border-t flex items-center justify-between gap-2 ${theme.surfaceBg} ${theme.border}`}>
        <p className={`text-[11px] leading-snug ${theme.textMuted}`}>
          Na prévia web alguns sites bloqueiam iframe; no app nativo abre via WebView.
        </p>
        <a
          href={platform.url}
          target="_blank"
          rel="noopener noreferrer"
          className={`h-8 px-3 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${theme.primaryBtn}`}
        >
          <ExternalLink className="w-3 h-3" />
          <span>Abrir fora</span>
        </a>
      </div>
    </div>
  );
}
