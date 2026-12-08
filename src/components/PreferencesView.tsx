import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { apiFetch } from '../services/adminApi';
import type { OpenMode, UserPreferencesDto } from '../types/admin';

interface PreferencesViewProps {
  token: string;
  preferences: UserPreferencesDto | null;
  onUpdated: (prefs: UserPreferencesDto) => void;
}

export function PreferencesView({ token, preferences, onUpdated }: PreferencesViewProps) {
  const [theme, setTheme] = useState<'dark' | 'light' | 'system'>('dark');
  const [autoSync, setAutoSync] = useState(true);
  const [syncIntervalSec, setSyncIntervalSec] = useState(60);
  const [defaultOpenMode, setDefaultOpenMode] = useState<OpenMode>('INTERNAL_WEBVIEW');
  const [notificationsEnabled, setNotificationsEnabled] = useState(true);
  const [notifyNewPlatforms, setNotifyNewPlatforms] = useState(true);
  const [notifyUpdates, setNotifyUpdates] = useState(true);
  const [notifyAdminAlerts, setNotifyAdminAlerts] = useState(true);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  useEffect(() => {
    if (!preferences) return;
    setTheme(preferences.theme);
    setAutoSync(preferences.autoSync);
    setSyncIntervalSec(preferences.syncIntervalSec);
    setDefaultOpenMode(preferences.defaultOpenMode);
    setNotificationsEnabled(preferences.notificationsEnabled);
    setNotifyNewPlatforms(preferences.notifyNewPlatforms);
    setNotifyUpdates(preferences.notifyUpdates);
    setNotifyAdminAlerts(preferences.notifyAdminAlerts);
  }, [preferences]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ preferences: UserPreferencesDto }>('/api/preferences', {
        method: 'PATCH',
        token,
        body: {
          theme,
          autoSync,
          syncIntervalSec,
          defaultOpenMode,
          notificationsEnabled,
          notifyNewPlatforms,
          notifyUpdates,
          notifyAdminAlerts,
        },
      });
      onUpdated(res.preferences);
      setFeedback({ type: 'success', text: 'Preferências salvas e sincronizadas.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível salvar suas preferências.',
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="space-y-6 max-w-3xl">
      <div>
        <h2 className="text-xl font-semibold text-white">Minhas Preferências</h2>
        <p className="text-xs text-zinc-400 mt-1">
          Configurações pessoais do administrador para sincronização automática, abertura de links e
          alertas.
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

      <form
        onSubmit={handleSave}
        className="border border-zinc-800 bg-[#111114] rounded-xl p-6 space-y-6"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">Tema preferido</label>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value as 'dark' | 'light' | 'system')}
              className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
            >
              <option value="dark">Escuro</option>
              <option value="light">Claro</option>
              <option value="system">Seguir sistema</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-zinc-300">
              Modo padrão de abertura
            </label>
            <select
              value={defaultOpenMode}
              onChange={(e) => setDefaultOpenMode(e.target.value as OpenMode)}
              className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
            >
              <option value="INTERNAL_WEBVIEW">Dentro do app (WebView)</option>
              <option value="EXTERNAL_BROWSER">Navegador externo</option>
            </select>
          </div>
        </div>

        <div className="border-t border-zinc-800 pt-5 space-y-4">
          <h3 className="text-sm font-semibold text-white">Sincronização</h3>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <div>
              <p className="text-sm text-zinc-200">Atualização automática leve</p>
              <p className="text-xs text-zinc-500">
                Consulta alterações incrementais em segundo plano com backoff automático.
              </p>
            </div>
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => setAutoSync(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-950"
            />
          </label>

          {autoSync && (
            <div className="space-y-1.5 max-w-xs">
              <label className="block text-xs font-medium text-zinc-300">
                Intervalo base de sincronização
              </label>
              <select
                value={syncIntervalSec}
                onChange={(e) => setSyncIntervalSec(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-white focus:outline-none focus:border-zinc-500"
              >
                <option value={15}>15 segundos</option>
                <option value={30}>30 segundos</option>
                <option value={60}>1 minuto</option>
                <option value={120}>2 minutos</option>
                <option value={300}>5 minutos</option>
              </select>
            </div>
          )}
        </div>

        <div className="border-t border-zinc-800 pt-5 space-y-3">
          <h3 className="text-sm font-semibold text-white">Recebimento de notificações</h3>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <span className="text-sm text-zinc-200">Ativar notificações para minha conta</span>
            <input
              type="checkbox"
              checked={notificationsEnabled}
              onChange={(e) => setNotificationsEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-950"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <span className="text-xs text-zinc-300">Novas plataformas adicionadas</span>
            <input
              type="checkbox"
              disabled={!notificationsEnabled}
              checked={notifyNewPlatforms}
              onChange={(e) => setNotifyNewPlatforms(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-950"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <span className="text-xs text-zinc-300">Atualizações de plataformas</span>
            <input
              type="checkbox"
              disabled={!notificationsEnabled}
              checked={notifyUpdates}
              onChange={(e) => setNotifyUpdates(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-950"
            />
          </label>

          <label className="flex items-center justify-between gap-4 cursor-pointer">
            <span className="text-xs text-zinc-300">Avisos administrativos</span>
            <input
              type="checkbox"
              disabled={!notificationsEnabled}
              checked={notifyAdminAlerts}
              onChange={(e) => setNotifyAdminAlerts(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-950"
            />
          </label>
        </div>

        <div className="pt-2 border-t border-zinc-800 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 transition-colors disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Salvando...' : 'Salvar preferências'}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
