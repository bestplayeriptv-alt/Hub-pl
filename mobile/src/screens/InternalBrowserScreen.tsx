import React, { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Home,
  Lock,
  RotateCw,
} from 'lucide-react-native';
import { WebView, type WebViewNavigation } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';
import { COLORS } from '../theme/colors';
import type { HubPlatform } from '../types/hub';
import {
  extractDomain,
  isLikelyWebViewBlocked,
  validateWebViewNavigation,
} from '../utils/urlSecurity';

interface InternalBrowserScreenProps {
  platform: HubPlatform;
  onExit: () => void;
}

export function InternalBrowserScreen({ platform, onExit }: InternalBrowserScreenProps) {
  const webViewRef = useRef<WebView>(null);

  const [currentUrl, setCurrentUrl] = useState(platform.url);
  const [canGoBack, setCanGoBack] = useState(false);
  const [canGoForward, setCanGoForward] = useState(false);
  const [progress, setProgress] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{
    message: string;
    blockedBySite: boolean;
  } | null>(null);

  const initialDecision = useMemo(() => validateWebViewNavigation(platform.url), [platform.url]);
  const currentDomain = useMemo(() => extractDomain(currentUrl) || platform.domain, [
    currentUrl,
    platform.domain,
  ]);

  function openExternally(targetUrl: string) {
    Linking.openURL(targetUrl).catch(() => {
      Alert.alert(
        'Erro ao abrir',
        'Não foi possível abrir o endereço no navegador externo deste aparelho.'
      );
    });
  }

  function handleShouldStartLoad(request: ShouldStartLoadRequest): boolean {
    const decision = validateWebViewNavigation(request.url);

    if (decision.action === 'ALLOW') {
      return true;
    }

    if (decision.action === 'BLOCK') {
      Alert.alert('Navegação bloqueada', decision.reason);
      return false;
    }

    if (decision.action === 'CONFIRM_EXTERNAL') {
      Alert.alert(
        'Abrir aplicativo externo',
        `Esta página solicitou abrir um link externo (${decision.scheme}:). Deseja continuar?`,
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Abrir', onPress: () => openExternally(decision.url) },
        ]
      );
      return false;
    }

    if (decision.action === 'DOWNLOAD_EXTERNAL') {
      Alert.alert(
        'Download de arquivo',
        `Deseja baixar "${decision.filename}" utilizando o navegador do aparelho?`,
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Baixar', onPress: () => openExternally(decision.url) },
        ]
      );
      return false;
    }

    return false;
  }

  function handleNavigationStateChange(navState: WebViewNavigation) {
    setCanGoBack(navState.canGoBack);
    setCanGoForward(navState.canGoForward);
    if (navState.url) {
      setCurrentUrl(navState.url);
    }
  }

  if (initialDecision.action !== 'ALLOW') {
    return (
      <SafeAreaView style={styles.root}>
        <View style={styles.toolbar}>
          <TouchableOpacity onPress={onExit} style={styles.hubBtn}>
            <Home color={COLORS.text} size={18} />
            <Text style={styles.hubBtnText}>Hub</Text>
          </TouchableOpacity>
          <Text style={styles.domainText} numberOfLines={1}>
            {platform.domain}
          </Text>
        </View>
        <View style={styles.errorContainer}>
          <Text style={styles.errorTitle}>Endereço bloqueado por segurança</Text>
          <Text style={styles.errorMessage}>
            {initialDecision.action === 'BLOCK'
              ? initialDecision.reason
              : 'Este endereço não pode ser carregado diretamente no navegador interno.'}
          </Text>
          <TouchableOpacity onPress={onExit} style={styles.primaryBtn}>
            <Text style={styles.primaryBtnText}>Voltar para o Hub</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.toolbar}>
        <TouchableOpacity onPress={onExit} style={styles.hubBtn} accessibilityLabel="Voltar ao Hub">
          <Home color={COLORS.text} size={17} />
          <Text style={styles.hubBtnText}>Hub</Text>
        </TouchableOpacity>

        <View style={styles.domainPill}>
          <Lock color={COLORS.textMuted} size={12} />
          <Text style={styles.domainText} numberOfLines={1}>
            {currentDomain}
          </Text>
        </View>

        <View style={styles.navGroup}>
          <TouchableOpacity
            onPress={() => webViewRef.current?.goBack()}
            disabled={!canGoBack}
            style={[styles.navBtn, !canGoBack && styles.navBtnDisabled]}
            accessibilityLabel="Voltar página"
          >
            <ArrowLeft color={COLORS.text} size={17} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => webViewRef.current?.goForward()}
            disabled={!canGoForward}
            style={[styles.navBtn, !canGoForward && styles.navBtnDisabled]}
            accessibilityLabel="Avançar página"
          >
            <ArrowRight color={COLORS.text} size={17} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              setLoadError(null);
              webViewRef.current?.reload();
            }}
            style={styles.navBtn}
            accessibilityLabel="Atualizar página"
          >
            <RotateCw color={COLORS.text} size={16} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => openExternally(currentUrl)}
            style={styles.navBtn}
            accessibilityLabel="Abrir no navegador externo"
          >
            <ExternalLink color={COLORS.text} size={16} />
          </TouchableOpacity>
        </View>
      </View>

      {loading && (
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      )}

      {loadError ? (
        <View style={styles.errorContainer}>
          <Text style={styles.errorTitle}>
            {loadError.blockedBySite
              ? 'Este site bloqueou o navegador incorporado'
              : 'Não foi possível carregar a plataforma'}
          </Text>
          <Text style={styles.errorMessage}>{loadError.message}</Text>
          <View style={styles.errorActions}>
            <TouchableOpacity
              onPress={() => {
                setLoadError(null);
                webViewRef.current?.reload();
              }}
              style={styles.secondaryBtn}
            >
              <Text style={styles.secondaryBtnText}>Tentar novamente</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => openExternally(currentUrl)}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Abrir no navegador</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <WebView
          ref={webViewRef}
          source={{ uri: platform.url }}
          style={styles.webview}
          javaScriptEnabled={true}
          domStorageEnabled={true}
          sharedCookiesEnabled={true}
          thirdPartyCookiesEnabled={true}
          allowsBackForwardNavigationGestures={true}
          setSupportMultipleWindows={false}
          allowFileAccess={false}
          allowUniversalAccessFromFileURLs={false}
          allowingReadAccessToURL={undefined}
          onShouldStartLoadWithRequest={handleShouldStartLoad}
          onOpenWindow={(syntheticEvent) => {
            const targetUrl = syntheticEvent.nativeEvent?.targetUrl;
            if (!targetUrl) return;
            const decision = validateWebViewNavigation(targetUrl);
            if (decision.action === 'ALLOW') {
              setCurrentUrl(decision.url);
            } else if (decision.action === 'CONFIRM_EXTERNAL' || decision.action === 'DOWNLOAD_EXTERNAL') {
              openExternally(decision.url);
            }
          }}
          onFileDownload={({ nativeEvent }) => {
            if (nativeEvent.downloadUrl) {
              openExternally(nativeEvent.downloadUrl);
            }
          }}
          onLoadStart={() => {
            setLoading(true);
            setLoadError(null);
          }}
          onLoadProgress={({ nativeEvent }) => {
            setProgress(nativeEvent.progress);
          }}
          onLoadEnd={() => {
            setLoading(false);
          }}
          onNavigationStateChange={handleNavigationStateChange}
          onError={({ nativeEvent }) => {
            setLoading(false);
            const blocked = isLikelyWebViewBlocked({ description: nativeEvent.description });
            setLoadError({
              blockedBySite: blocked,
              message: blocked
                ? 'O site possui políticas de segurança que impedem abertura dentro de aplicativos. Você pode abri-lo diretamente no navegador do aparelho.'
                : nativeEvent.description || 'Falha de conexão ao tentar carregar o endereço.',
            });
          }}
          onHttpError={({ nativeEvent }) => {
            if (nativeEvent.statusCode >= 400) {
              const blocked = isLikelyWebViewBlocked({ statusCode: nativeEvent.statusCode });
              if (blocked) {
                setLoadError({
                  blockedBySite: true,
                  message: `O servidor respondeu HTTP ${nativeEvent.statusCode} para o navegador incorporado. Tente abrir no navegador externo.`,
                });
              }
            }
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    gap: 8,
  },
  hubBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  hubBtnText: { color: COLORS.text, fontSize: 12, fontWeight: '700' },
  domainPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  domainText: { color: COLORS.textMuted, fontSize: 12, flex: 1 },
  navGroup: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  navBtn: { padding: 7, borderRadius: 8 },
  navBtnDisabled: { opacity: 0.3 },
  progressTrack: { height: 2, backgroundColor: COLORS.surface, width: '100%' },
  progressFill: { height: 2, backgroundColor: COLORS.white },
  webview: { flex: 1, backgroundColor: '#FFFFFF' },
  errorContainer: {
    flex: 1,
    padding: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  errorTitle: { color: COLORS.white, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  errorMessage: { color: COLORS.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 20 },
  errorActions: { flexDirection: 'row', gap: 10, marginTop: 8 },
  primaryBtn: {
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  primaryBtnText: { color: COLORS.black, fontSize: 13, fontWeight: '700' },
  secondaryBtn: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  secondaryBtnText: { color: COLORS.text, fontSize: 13, fontWeight: '600' },
});
