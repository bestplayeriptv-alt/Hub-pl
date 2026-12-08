import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { FolderKanban, Home, Star, User } from 'lucide-react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { ConflictResolutionModal } from './src/components/ConflictResolutionModal';
import { PlatformFormModal } from './src/components/PlatformFormModal';
import { HubProvider, useHub } from './src/context/HubContext';
import { AuthScreen } from './src/screens/AuthScreen';
import { CategoriesScreen } from './src/screens/CategoriesScreen';
import { FavoritesScreen } from './src/screens/FavoritesScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { NotificationsScreen } from './src/screens/NotificationsScreen';
import { ProfileScreen } from './src/screens/ProfileScreen';
import { COLORS } from './src/theme/colors';
import type { HubPlatform } from './src/types/hub';
import { validateWebViewNavigation } from './src/utils/urlSecurity';

type TabKey = 'home' | 'favorites' | 'categories' | 'profile';

function LazyInternalBrowser({
  platform,
  onExit,
}: {
  platform: HubPlatform;
  onExit: () => void;
}) {
  // Carrega react-native-webview apenas quando o usuário realmente abre uma plataforma interna,
  // evitando inicializar o System WebView durante o boot em aparelhos Android Go com pouca RAM.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { InternalBrowserScreen } = require('./src/screens/InternalBrowserScreen') as {
    InternalBrowserScreen: React.ComponentType<{ platform: HubPlatform; onExit: () => void }>;
  };
  return <InternalBrowserScreen platform={platform} onExit={onExit} />;
}

function MainShell() {
  const { booting, user, token, preferences, activeConflict, resolveConflict } = useHub();
  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [browserPlatform, setBrowserPlatform] = useState<HubPlatform | null>(null);
  const [formVisible, setFormVisible] = useState(false);
  const [editingPlatform, setEditingPlatform] = useState<HubPlatform | null>(null);
  const [notificationsVisible, setNotificationsVisible] = useState(false);

  function handleOpenPlatform(platform: HubPlatform) {
    const decision = validateWebViewNavigation(platform.url);
    if (decision.action === 'BLOCK') {
      Alert.alert('URL bloqueada', decision.reason);
      return;
    }

    const effectiveOpenMode =
      platform.openMode === 'EXTERNAL_BROWSER' ||
      preferences?.defaultOpenMode === 'EXTERNAL_BROWSER'
        ? 'EXTERNAL_BROWSER'
        : 'INTERNAL_WEBVIEW';

    if (effectiveOpenMode === 'EXTERNAL_BROWSER') {
      Linking.openURL(platform.url).catch(() => {
        Alert.alert('Erro', 'Não foi possível abrir o navegador externo.');
      });
      return;
    }

    setBrowserPlatform(platform);
  }

  if (booting) {
    return (
      <View style={styles.loadingScreen}>
        <ActivityIndicator color={COLORS.white} size="large" />
        <Text style={styles.loadingText}>Carregando HUB DE PLATAFORMAS...</Text>
      </View>
    );
  }

  if (!user || !token) {
    return <AuthScreen />;
  }

  if (browserPlatform) {
    return (
      <LazyInternalBrowser
        platform={browserPlatform}
        onExit={() => setBrowserPlatform(null)}
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.screenBody}>
        {activeTab === 'home' && (
          <HomeScreen
            onOpenPlatform={handleOpenPlatform}
            onAddPlatform={() => {
              setEditingPlatform(null);
              setFormVisible(true);
            }}
            onEditPlatform={(plat) => {
              setEditingPlatform(plat);
              setFormVisible(true);
            }}
            onOpenNotifications={() => setNotificationsVisible(true)}
          />
        )}
        {activeTab === 'favorites' && <FavoritesScreen onOpenPlatform={handleOpenPlatform} />}
        {activeTab === 'categories' && (
          <CategoriesScreen
            onEditPlatform={(plat) => {
              setEditingPlatform(plat);
              setFormVisible(true);
            }}
          />
        )}
        {activeTab === 'profile' && (
          <ProfileScreen onOpenNotifications={() => setNotificationsVisible(true)} />
        )}
      </View>

      <View style={styles.tabBar}>
        <TouchableOpacity onPress={() => setActiveTab('home')} style={styles.tabBtn}>
          <Home color={activeTab === 'home' ? COLORS.white : COLORS.textSubtle} size={20} />
          <Text style={[styles.tabLabel, activeTab === 'home' && styles.tabLabelActive]}>
            Início
          </Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => setActiveTab('favorites')} style={styles.tabBtn}>
          <Star color={activeTab === 'favorites' ? COLORS.white : COLORS.textSubtle} size={20} />
          <Text style={[styles.tabLabel, activeTab === 'favorites' && styles.tabLabelActive]}>
            Favoritos
          </Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => setActiveTab('categories')} style={styles.tabBtn}>
          <FolderKanban
            color={activeTab === 'categories' ? COLORS.white : COLORS.textSubtle}
            size={20}
          />
          <Text style={[styles.tabLabel, activeTab === 'categories' && styles.tabLabelActive]}>
            Categorias
          </Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => setActiveTab('profile')} style={styles.tabBtn}>
          <User color={activeTab === 'profile' ? COLORS.white : COLORS.textSubtle} size={20} />
          <Text style={[styles.tabLabel, activeTab === 'profile' && styles.tabLabelActive]}>
            Perfil
          </Text>
        </TouchableOpacity>
      </View>

      <PlatformFormModal
        visible={formVisible}
        editingPlatform={editingPlatform}
        onClose={() => setFormVisible(false)}
      />

      <NotificationsScreen
        visible={notificationsVisible}
        onClose={() => setNotificationsVisible(false)}
        onOpenPlatform={handleOpenPlatform}
      />

      <ConflictResolutionModal
        conflict={activeConflict}
        onResolve={(decision) => void resolveConflict(decision)}
      />
    </SafeAreaView>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <HubProvider>
        <StatusBar style="light" />
        <MainShell />
      </HubProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: COLORS.bg },
  screenBody: { flex: 1 },
  loadingScreen: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  loadingText: { color: COLORS.textMuted, fontSize: 13 },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    backgroundColor: COLORS.surface,
    paddingVertical: 8,
  },
  tabBtn: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  tabLabel: { color: COLORS.textSubtle, fontSize: 11, fontWeight: '600' },
  tabLabelActive: { color: COLORS.white },
});
