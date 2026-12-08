import React from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';
import { COLORS } from '../theme/colors';
import type { OfflineConflictState } from '../utils/offlineQueue';

interface ConflictResolutionModalProps {
  conflict: OfflineConflictState | null;
  onResolve: (decision: 'reload' | 'overwrite') => void;
}

export function ConflictResolutionModal({ conflict, onResolve }: ConflictResolutionModalProps) {
  if (!conflict) return null;

  const serverName =
    conflict.currentServerRecord && 'name' in conflict.currentServerRecord
      ? conflict.currentServerRecord.name
      : null;
  const serverVersion = conflict.currentServerRecord?.version;

  return (
    <Modal visible={Boolean(conflict)} transparent animationType="fade">
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.titleRow}>
            <AlertTriangle color={COLORS.white} size={20} />
            <Text style={styles.title}>Conflito de sincronização (409)</Text>
          </View>

          <Text style={styles.desc}>{conflict.message}</Text>

          {serverName && (
            <View style={styles.serverBox}>
              <Text style={styles.serverLabel}>Versão atual no servidor</Text>
              <Text style={styles.serverValue}>
                {serverName}
                {serverVersion ? ` · versão ${serverVersion}` : ''}
              </Text>
            </View>
          )}

          <Text style={styles.hint}>
            Política de conflito: em catálogo global o administrador prevalece; em registros próprios você pode recarregar do servidor ou sobrescrever.
          </Text>

          <View style={styles.actions}>
            <TouchableOpacity
              onPress={() => onResolve('reload')}
              style={styles.secondaryBtn}
            >
              <Text style={styles.secondaryBtnText}>Recarregar versão do servidor</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => onResolve('overwrite')}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Sobrescrever com meus dados</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.78)',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 14,
    padding: 20,
    gap: 12,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { color: COLORS.white, fontSize: 16, fontWeight: '700' },
  desc: { color: COLORS.textMuted, fontSize: 13, lineHeight: 19 },
  serverBox: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 12,
    gap: 4,
  },
  serverLabel: { color: COLORS.textSubtle, fontSize: 11, fontWeight: '600' },
  serverValue: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  hint: { color: COLORS.textSubtle, fontSize: 11, lineHeight: 16 },
  actions: { gap: 8, marginTop: 4 },
  primaryBtn: {
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryBtnText: { color: COLORS.black, fontSize: 13, fontWeight: '700' },
  secondaryBtn: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryBtnText: { color: COLORS.text, fontSize: 13, fontWeight: '600' },
});
