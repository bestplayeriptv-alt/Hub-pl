import React, { useEffect } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Bell, CheckCheck, X } from 'lucide-react-native';
import { useHub } from '../context/HubContext';
import { COLORS } from '../theme/colors';
import type { HubNotification, HubPlatform } from '../types/hub';

interface NotificationsScreenProps {
  visible: boolean;
  onClose: () => void;
  onOpenPlatform: (platform: HubPlatform) => void;
}

const TYPE_LABEL: Record<HubNotification['type'], string> = {
  ADMIN_NOTICE: 'Aviso',
  NEW_PLATFORM: 'Nova plataforma',
  UPDATE: 'Atualização',
  SYSTEM: 'Sistema',
};

export function NotificationsScreen({
  visible,
  onClose,
  onOpenPlatform,
}: NotificationsScreenProps) {
  const {
    notifications,
    unreadNotificationsCount,
    notificationsLoading,
    platforms,
    pushConfigured,
    refreshNotifications,
    markNotificationRead,
    markAllNotificationsRead,
  } = useHub();

  useEffect(() => {
    if (visible) {
      void refreshNotifications();
    }
  }, [visible, refreshNotifications]);

  function handlePressNotification(item: HubNotification) {
    if (!item.isRead) {
      void markNotificationRead(item.id);
    }
    if (item.targetPlatformId) {
      const target = platforms.find((p) => p.id === item.targetPlatformId);
      if (target) {
        onClose();
        onOpenPlatform(target);
      }
    }
  }

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <Bell color={COLORS.white} size={18} />
            <View>
              <Text style={styles.title}>Central de Notificações</Text>
              <Text style={styles.subtitle}>
                {unreadNotificationsCount} não lida(s) ·{' '}
                {pushConfigured ? 'Push remoto ativo' : 'Notificações no app'}
              </Text>
            </View>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <X color={COLORS.text} size={20} />
          </TouchableOpacity>
        </View>

        {unreadNotificationsCount > 0 && (
          <View style={styles.toolbar}>
            <TouchableOpacity
              onPress={() => void markAllNotificationsRead()}
              style={styles.markAllBtn}
            >
              <CheckCheck color={COLORS.text} size={15} />
              <Text style={styles.markAllText}>Marcar todas como lidas</Text>
            </TouchableOpacity>
          </View>
        )}

        <ScrollView contentContainerStyle={styles.content}>
          {notificationsLoading && notifications.length === 0 ? (
            <View style={styles.centerBox}>
              <ActivityIndicator color={COLORS.white} />
              <Text style={styles.emptySub}>Carregando notificações...</Text>
            </View>
          ) : notifications.length === 0 ? (
            <View style={styles.centerBox}>
              <Text style={styles.emptyTitle}>Nenhuma notificação por aqui</Text>
              <Text style={styles.emptySub}>
                Avisos administrativos e novidades de plataformas aparecerão nesta central.
              </Text>
            </View>
          ) : (
            notifications.map((item) => (
              <TouchableOpacity
                key={item.id}
                onPress={() => handlePressNotification(item)}
                activeOpacity={0.85}
                style={[styles.card, !item.isRead && styles.cardUnread]}
              >
                <View style={styles.cardTop}>
                  <Text style={styles.typeLabel}>{TYPE_LABEL[item.type]}</Text>
                  <Text style={styles.dateText}>
                    {new Date(item.createdAt).toLocaleString('pt-BR', {
                      day: '2-digit',
                      month: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </Text>
                </View>
                <Text style={styles.cardTitle}>{item.title}</Text>
                <Text style={styles.cardMsg}>{item.message}</Text>
                <Text style={styles.readState}>
                  {item.isRead ? 'Lida' : 'Não lida · Toque para marcar como lida'}
                </Text>
              </TouchableOpacity>
            ))
          )}
        </ScrollView>
      </View>
    </Modal>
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
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { color: COLORS.white, fontSize: 16, fontWeight: '700' },
  subtitle: { color: COLORS.textSubtle, fontSize: 11, marginTop: 2 },
  closeBtn: { padding: 6 },
  toolbar: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    alignItems: 'flex-end',
  },
  markAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  markAllText: { color: COLORS.text, fontSize: 12, fontWeight: '600' },
  content: { padding: 16, gap: 10, paddingBottom: 36 },
  centerBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: { color: COLORS.text, fontSize: 15, fontWeight: '700' },
  emptySub: { color: COLORS.textMuted, fontSize: 12, textAlign: 'center', lineHeight: 18 },
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 14,
    gap: 6,
  },
  cardUnread: {
    borderColor: COLORS.white,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  typeLabel: { color: COLORS.textSubtle, fontSize: 11, fontWeight: '700' },
  dateText: { color: COLORS.textSubtle, fontSize: 11 },
  cardTitle: { color: COLORS.white, fontSize: 14, fontWeight: '700' },
  cardMsg: { color: COLORS.textMuted, fontSize: 13, lineHeight: 18 },
  readState: { color: COLORS.textSubtle, fontSize: 11, marginTop: 2 },
});
