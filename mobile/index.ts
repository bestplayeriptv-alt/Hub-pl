import { registerRootComponent } from 'expo';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

interface BootErrorState {
  message: string;
  stack?: string;
}

let earlyBootError: BootErrorState | null = null;
let onLateBootError: ((err: BootErrorState) => void) | null = null;

try {
  const globalErrorUtils = (globalThis as {
    ErrorUtils?: {
      getGlobalHandler?: () => ((err: Error, isFatal?: boolean) => void) | undefined;
      setGlobalHandler?: (fn: (err: Error, isFatal?: boolean) => void) => void;
    };
  }).ErrorUtils;

  const originalHandler = globalErrorUtils?.getGlobalHandler?.();
  globalErrorUtils?.setGlobalHandler?.((err: Error, isFatal?: boolean) => {
    const captured: BootErrorState = {
      message: `${isFatal ? '[Fatal JS] ' : '[JS] '}${err?.message || 'Falha inesperada'}`,
      stack: err?.stack,
    };
    earlyBootError = captured;
    onLateBootError?.(captured);
    if (!isFatal && originalHandler) {
      originalHandler(err, isFatal);
    }
  });
} catch {
  // ignora caso ErrorUtils não esteja disponível no ambiente
}

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: BootErrorState | null }
> {
  state: { error: BootErrorState | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return {
      error: {
        message: error?.message || 'Erro desconhecido ao renderizar o aplicativo.',
        stack: error?.stack,
      },
    };
  }

  render() {
    if (this.state.error) {
      return React.createElement(FatalScreen, {
        title: 'Erro ao renderizar interface',
        error: this.state.error,
        onRetry: () => this.setState({ error: null }),
      });
    }
    return this.props.children;
  }
}

function FatalScreen({
  title,
  error,
  onRetry,
}: {
  title: string;
  error: BootErrorState;
  onRetry?: () => void;
}) {
  return React.createElement(
    View,
    { style: styles.container },
    React.createElement(Text, { style: styles.title }, title),
    React.createElement(Text, { style: styles.message }, error.message),
    error.stack
      ? React.createElement(
          ScrollView,
          { style: styles.stackBox },
          React.createElement(Text, { style: styles.stackText }, error.stack)
        )
      : null,
    onRetry
      ? React.createElement(
          TouchableOpacity,
          { onPress: onRetry, style: styles.btn },
          React.createElement(Text, { style: styles.btnText }, 'Tentar novamente')
        )
      : null
  );
}

function SafeBootstrap() {
  const [LoadedApp, setLoadedApp] = useState<React.ComponentType | null>(null);
  const [bootError, setBootError] = useState<BootErrorState | null>(earlyBootError);

  useEffect(() => {
    onLateBootError = (captured) => setBootError(captured);

    try {
      // Import tardio garante que o componente raiz registre antes de avaliar módulos pesados
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('./App') as { default?: React.ComponentType };
      if (!mod?.default) {
        throw new Error('App.tsx não exportou um componente default válido.');
      }
      setLoadedApp(() => mod.default!);
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      setBootError({
        message: e.message || 'Falha ao carregar App.tsx',
        stack: e.stack,
      });
    }

    return () => {
      onLateBootError = null;
    };
  }, []);

  if (bootError) {
    return React.createElement(FatalScreen, {
      title: 'Falha na inicialização JS',
      error: bootError,
      onRetry: () => {
        setBootError(null);
        try {
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          const mod = require('./App') as { default?: React.ComponentType };
          if (mod?.default) setLoadedApp(() => mod.default!);
        } catch (err) {
          const e = err instanceof Error ? err : new Error(String(err));
          setBootError({ message: e.message, stack: e.stack });
        }
      },
    });
  }

  if (!LoadedApp) {
    return React.createElement(
      View,
      { style: styles.loading },
      React.createElement(ActivityIndicator, { color: '#FFFFFF', size: 'large' }),
      React.createElement(Text, { style: styles.loadingText }, 'Iniciando Hub de Plataformas...')
    );
  }

  return React.createElement(RootErrorBoundary, null, React.createElement(LoadedApp, null));
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    backgroundColor: '#09090B',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: { color: '#A1A1AA', fontSize: 13 },
  container: {
    flex: 1,
    backgroundColor: '#09090B',
    padding: 20,
    justifyContent: 'center',
    gap: 12,
  },
  title: { color: '#EF4444', fontSize: 17, fontWeight: '700' },
  message: { color: '#FAFAFA', fontSize: 13, lineHeight: 19 },
  stackBox: {
    maxHeight: 260,
    backgroundColor: '#121215',
    borderWidth: 1,
    borderColor: '#27272A',
    borderRadius: 10,
    padding: 12,
  },
  stackText: { color: '#A1A1AA', fontSize: 11 },
  btn: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  btnText: { color: '#09090B', fontSize: 13, fontWeight: '700' },
});

registerRootComponent(SafeBootstrap);
