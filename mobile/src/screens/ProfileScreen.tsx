import React, { useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Bell, LogOut, RefreshCw, Trash2 } from 'lucide-react-native';
import { useHub } from '../context/HubContext';
import { COLORS } from '../theme/colors';
import type { OpenMode } from '../types/hub';

interface ProfileScreenProps {
  onOpenNotifications: () => void;
}

const INTERVAL_OPTIONS = [
  { label: '1 min', seconds: 60 },
  { label: '2 min', seconds: 120 },
  { label: '5 min', seconds: 300 },
  { label: '15 min', seconds: 900 },
];

export function ProfileScreen({ onOpenNotifications }: ProfileScreenProps) {
  const {
    user,
    apiBaseUrl,
    setApiBaseUrl,
    preferences,
    updatePreferences,
    syncVersion,
    lastSyncAt,
    isOffline,
    syncing,
    pendingQueueCount,
    unreadNotificationsCount,
    pushConfigured,
    syncNow,
    clearLocalCache,
    logout,
  } = useHub();

  const [serverInput, setServerInput] = useState(apiBaseUrl);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const currentTheme = preferences?.theme ?? 'dark';
  const autoSync = preferences?.autoSync ?? true;
  const syncIntervalSec = preferences?.syncIntervalSec ?? 60;
  const defaultOpenMode: OpenMode = preferences?.defaultOpenMode ?? 'INTERNAL_WEBVIEW';
  const notificationsEnabled = preferences?.notificationsEnabled ?? true;
  const notifyNewPlatforms = preferences?.notifyNewPlatforms ?? true;
  const notifyUpdates = preferences?.notifyUpdates ?? true;
  const notifyAdminAlerts = preferences?.notifyAdminAlerts ?? true;

  async function handleSaveServer() {
    const cleaned = serverInput.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(cleaned)) {
      Alert.alert('URL inválida', 'Informe um endereço iniciando com https:// ou http://.');
      return;
    }
    await setApiBaseUrl(cleaned);
    setSavedNotice('URL do servidor atualizada.');
    await syncNow();
  }

  function handleLogout() {
    Alert.alert('Sair da conta', 'Deseja encerrar a sessão neste aparelho?', [
      { text: 'Cancelar', style: 'cancel' },
      { text: 'Sair', style: 'destructive', onPress: () => void logout() },
    ]);
  }

  async function handleUpdatePref(patch: Parameters<typeof updatePreferences>[0]) {
    try {
      await updatePreferences(patch);
    } catch (err) {
      Alert.alert('Erro', err instanceof Error ? err.message : 'Não foi possível salvar preferência.');
    }
  }

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title}>Perfil & Preferências</Text>
        <TouchableOpacity onPress={onOpenNotifications} style={styles.notifBtn}>
          <Bell color={COLORS.text} size={16} />
          <Text style={styles.notifBtnText}>Notificações ({unreadNotificationsCount})</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Usuário autenticado</Text>
          <Text style={styles.userName}>{user?.name}</Text>
          <Text style={styles.userEmail}>
            {user?.email} · {user?.role === 'ADMIN' ? 'Administrador' : 'Usuário'}
          </Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardLabel}>Estado da sincronização</Text>
          <Text style={styles.metaRow}>
            Versão do catálogo: v{syncVersion} · {isOffline ? 'Offline (cache)' : 'Conectado'}
          </Text>
          <Text style={styles.metaRow}>
            Última sincronização:{' '}
            {lastSyncAt ? new Date(lastSyncAt).toLocaleString('pt-BR') : 'Nenhuma'}
          </Text>
          <Text style={styles.metaRow}>
            Fila pendente offline: {pendingQueueCount} alteração(ões)
          </Text>

          <View style={styles.btnRow}>
            <TouchableOpacity
              onPress={() => void syncNow()}
              disabled={syncing}
              style={styles.secondaryBtn}
            >
              <RefreshCw color={COLORS.text} size={15} />
              <Text style={styles.secondaryBtnText}>
                {syncing ? 'Sincronizando...' : 'Atualizar agora'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void clearLocalCache()}
              style={styles.secondaryBtn}
            >
              <Trash2 color={COLORS.textMuted} size={15} />
              <Text style={styles.secondaryBtnText}>Limpar cache</Text>
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardLabel}>Preferências do aplicativo</Text>

          <Text style={styles.subLabel}>Tema de exibição</Text>
          <View style={styles.segmentedRow}>
            {(['dark', 'light', 'system'] as const).map((themeVal) => (
              <TouchableOpacity
                key={themeVal}
                onPress={() => void handleUpdatePref({ theme: themeVal })}
                style={[styles.segBtn, currentTheme === themeVal && styles.segBtnActive]}
              >
                <Text style={[styles.segText, currentTheme === themeVal && styles.segTextActive]}>
                  {themeVal === 'dark' ? 'Escuro' : themeVal === 'light' ? 'Claro' : 'Sistema'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.subLabel}>Abertura padrão das plataformas</Text>
          <View style={styles.segmentedRow}>
            <TouchableOpacity
              onPress={() => void handleUpdatePref({ defaultOpenMode: 'INTERNAL_WEBVIEW' })}
              style={[
                styles.segBtn,
                defaultOpenMode === 'INTERNAL_WEBVIEW' && styles.segBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.segText,
                  defaultOpenMode === 'INTERNAL_WEBVIEW' && styles.segTextActive,
                ]}
              >
                No app (WebView)
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => void handleUpdatePref({ defaultOpenMode: 'EXTERNAL_BROWSER' })}
              style={[
                styles.segBtn,
                defaultOpenMode === 'EXTERNAL_BROWSER' && styles.segBtnActive,
              ]}
            >
              <Text
                style={[
                  styles.segText,
                  defaultOpenMode === 'EXTERNAL_BROWSER' && styles.segTextActive,
                ]}
              >
                Navegador externo
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.switchRow}>
            <View style={styles.switchMeta}>
              <Text style={styles.switchTitle}>Sincronização automática</Text>
              <Text style={styles.switchSub}>Ao abrir, voltar ao app e em intervalos</Text>
            </View>
            <Switch
              value={autoSync}
              onValueChange={(val) => void handleUpdatePref({ autoSync: val })}
              trackColor={{ false: COLORS.border, true: COLORS.white }}
              thumbColor={autoSync ? COLORS.black : COLORS.textMuted}
            />
          </View>

          {autoSync && (
            <>
              <Text style={styles.subLabel}>Intervalo de sincronização</Text>
              <View style={styles.segmentedRow}>
                {INTERVAL_OPTIONS.map((opt) => (
                  <TouchableOpacity
                    key={opt.seconds}
                    onPress={() => void handleUpdatePref({ syncIntervalSec: opt.seconds })}
                    style={[styles.segBtn, syncIntervalSec === opt.seconds && styles.segBtnActive]}
                  >
                    <Text
                      style={[
                        styles.segText,
                        syncIntervalSec === opt.seconds && styles.segTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </>
          )}
        </View>

        <View style={styles.card}>
          <Text style={styles.cardLabel}>Preferências de notificações</Text>
          <Text style={styles.metaRow}>
            Canal remoto Expo Push:{' '}
            {pushConfigured ? 'Habilitado no servidor' : 'Somente notificações dentro do app'}
          </Text>

          <View style={styles.switchRow}>
            <View style={styles.switchMeta}>
              <Text style={styles.switchTitle}>Receber notificações</Text>
              <Text style={styles.switchSub}>Habilita ou silencia todas as notificações</Text>
            </View>
            <Switch
              value={notificationsEnabled}
              onValueChange={(val) => void handleUpdatePref({ notificationsEnabled: val })}
              trackColor={{ false: COLORS.border, true: COLORS.white }}
              thumbColor={notificationsEnabled ? COLORS.black : COLORS.textMuted}
            />
          </View>

          <View style={styles.switchRow}>
            <View style={styles.switchMeta}>
              <Text style={styles.switchTitle}>Novas plataformas globais</Text>
            </View>
            <Switch
              value={notifyNewPlatforms}
              disabled={!notificationsEnabled}
              onValueChange={(val) => void handleUpdatePref({ notifyNewPlatforms: val })}
              trackColor={{ false: COLORS.border, true: COLORS.white }}
              thumbColor={notifyNewPlatforms ? COLORS.black : COLORS.textMuted}
            />
          </View>

          <View style={styles.switchRow}>
            <View style={styles.switchMeta}>
              <Text style={styles.switchTitle}>Atualizações do catálogo</Text>
            </View>
            <Switch
              value={notifyUpdates}
              disabled={!notificationsEnabled}
              onValueChange={(val) => void handleUpdatePref({ notifyUpdates: val })}
              trackColor={{ false: COLORS.border, true: COLORS.white }}
              thumbColor={notifyUpdates ? COLORS.black : COLORS.textMuted}
            />
          </View>

          <View style={styles.switchRow}>
            <View style={styles.switchMeta}>
              <Text style={styles.switchTitle}>Avisos da administração</Text>
            </View>
            <Switch
              value={notifyAdminAlerts}
              disabled={!notificationsEnabled}
              onValueChange={(val) => void handleUpdatePref({ notifyAdminAlerts: val })}
              trackColor={{ false: COLORS.border, true: COLORS.white }}
              thumbColor={notifyAdminAlerts ? COLORS.black : COLORS.textMuted}
            />
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.cardLabel}>Servidor do Hub (API URL)</Text>
          <TextInput
            value={serverInput}
            onChangeText={setServerInput}
            placeholder="https://..."
            placeholderTextColor={COLORS.textSubtle}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            style={styles.input}
          />
          {savedNotice && <Text style={styles.notice}>{savedNotice}</Text>}
          <TouchableOpacity onPress={() => void handleSaveServer()} style={styles.primaryBtn}>
            <Text style={styles.primaryBtnText}>Salvar e reconectar</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity onPress={handleLogout} style={styles.logoutBtn}>
          <LogOut color={COLORS.danger} size={16} />
          <Text style={styles.logoutText}>Sair da conta</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  title: { color: COLORS.white, fontSize: 18, fontWeight: '700' },
  notifBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  notifBtnText: { color: COLORS.text, fontSize: 12, fontWeight: '600' },
  content: { padding: 16, gap: 14, paddingBottom: 32 },
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 16,
    gap: 10,
  },
  cardLabel: { color: COLORS.textSubtle, fontSize: 11, fontWeight: '700' },
  subLabel: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600', marginTop: 2 },
  userName: { color: COLORS.white, fontSize: 17, fontWeight: '700' },
  userEmail: { color: COLORS.textMuted, fontSize: 13 },
  metaRow: { color: COLORS.textMuted, fontSize: 12 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingVertical: 10,
  },
  secondaryBtnText: { color: COLORS.text, fontSize: 12, fontWeight: '600' },
  segmentedRow: { flexDirection: 'row', gap: 6 },
  segBtn: {
    flex: 1,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  segBtnActive: { backgroundColor: COLORS.white, borderColor: COLORS.white },
  segText: { color: COLORS.textMuted, fontSize: 11, fontWeight: '600' },
  segTextActive: { color: COLORS.black },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
    gap: 12,
  },
  switchMeta: { flex: 1 },
  switchTitle: { color: COLORS.text, fontSize: 13, fontWeight: '600' },
  switchSub: { color: COLORS.textSubtle, fontSize: 11, marginTop: 2 },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.text,
    fontSize: 13,
  },
  notice: { color: COLORS.textMuted, fontSize: 12 },
  primaryBtn: {
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 2,
  },
  primaryBtnText: { color: COLORS.black, fontSize: 13, fontWeight: '700' },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.danger,
    borderRadius: 12,
    paddingVertical: 13,
  },
  logoutText: { color: COLORS.danger, fontSize: 13, fontWeight: '700' },
});
