import { registerRootComponent } from 'expo';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

interface BootErrorState {
  message: string;
  stack?: string;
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
      return (
        <FatalScreen
          title="Erro ao renderizar interface"
          error={this.state.error}
          onRetry={() => this.setState({ error: null })}
        />
      );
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
  return (
    <View style={styles.container}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.message}>{error.message}</Text>
      {error.stack ? (
        <ScrollView style={styles.stackBox}>
          <Text style={styles.stackText}>{error.stack}</Text>
        </ScrollView>
      ) : null}
      {onRetry ? (
        <TouchableOpacity onPress={onRetry} style={styles.btn}>
          <Text style={styles.btnText}>Tentar novamente</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

function SafeBootstrap() {
  const [LoadedApp, setLoadedApp] = useState<React.ComponentType | null>(null);
  const [bootError, setBootError] = useState<BootErrorState | null>(null);

  useEffect(() => {
    const errorUtils = (globalThis as {
      ErrorUtils?: {
        getGlobalHandler?: () => ((err: Error, isFatal?: boolean) => void) | undefined;
        setGlobalHandler?: (fn: (err: Error, isFatal?: boolean) => void) => void;
      };
    }).ErrorUtils;

    const prevHandler = errorUtils?.getGlobalHandler?.();
    errorUtils?.setGlobalHandler?.((err: Error, isFatal?: boolean) => {
      setBootError({
        message: `${isFatal ? '[Fatal JS] ' : '[JS] '}${err?.message || 'Falha inesperada'}`,
        stack: err?.stack,
      });
      if (!isFatal && prevHandler) {
        prevHandler(err, isFatal);
      }
    });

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
  }, []);

  if (bootError) {
    return (
      <FatalScreen
        title="Falha na inicialização JS"
        error={bootError}
        onRetry={() => {
          setBootError(null);
          try {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const mod = require('./App') as { default?: React.ComponentType };
            if (mod?.default) setLoadedApp(() => mod.default!);
          } catch (err) {
            const e = err instanceof Error ? err : new Error(String(err));
            setBootError({ message: e.message, stack: e.stack });
          }
        }}
      />
    );
  }

  if (!LoadedApp) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color="#FFFFFF" size="large" />
        <Text style={styles.loadingText}>Iniciando Hub de Plataformas...</Text>
      </View>
    );
  }

  return (
    <RootErrorBoundary>
      <LoadedApp />
    </RootErrorBoundary>
  );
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
