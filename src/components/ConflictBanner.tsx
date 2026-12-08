import React from 'react';
import { AlertTriangle } from 'lucide-react';

interface ConflictBannerProps {
  message: string;
  serverName?: string;
  serverVersion?: number;
  serverUpdatedAt?: string;
  busy?: boolean;
  onReload: () => void;
  onForceOverwrite: () => void;
}

export function ConflictBanner({
  message,
  serverName,
  serverVersion,
  serverUpdatedAt,
  busy = false,
  onReload,
  onForceOverwrite,
}: ConflictBannerProps) {
  return (
    <div
      role="alert"
      className="border border-zinc-600 bg-zinc-900 rounded-lg p-4 space-y-3"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle className="w-4 h-4 text-white shrink-0 mt-0.5" />
        <div className="space-y-1 min-w-0">
          <p className="text-xs font-semibold text-white">Conflito de edição detectado (HTTP 409)</p>
          <p className="text-xs text-zinc-300 leading-relaxed">{message}</p>
          {serverName && (
            <p className="text-xs text-zinc-400 font-mono tabular-nums">
              Versão atual no servidor: {serverName}
              {serverVersion ? ` · v${serverVersion}` : ''}
              {serverUpdatedAt
                ? ` · ${new Date(serverUpdatedAt).toLocaleString('pt-BR')}`
                : ''}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onReload}
          className="px-3 py-1.5 rounded-lg border border-zinc-700 bg-zinc-950 text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-60"
        >
          Recarregar versão do servidor
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onForceOverwrite}
          className="px-3 py-1.5 rounded-lg bg-white text-zinc-950 text-xs font-semibold hover:bg-zinc-200 disabled:opacity-60"
        >
          Sobrescrever com meus dados
        </button>
      </div>
    </div>
  );
}
