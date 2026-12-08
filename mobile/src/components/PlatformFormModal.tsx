import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { X } from 'lucide-react-native';
import { useHub } from '../context/HubContext';
import { COLORS, PLATFORM_COLOR_SWATCHES } from '../theme/colors';
import type { HubPlatform, OpenMode, RecordStatus } from '../types/hub';
import { isValidPlatformUrl } from '../utils/urlSecurity';
import { PlatformIcon } from './PlatformIcon';

interface PlatformFormModalProps {
  visible: boolean;
  editingPlatform: HubPlatform | null;
  onClose: () => void;
}

type RegistrationTab = 'auto' | 'manual';

export function PlatformFormModal({
  visible,
  editingPlatform,
  onClose,
}: PlatformFormModalProps) {
  const { categories, preferences, inspectUrl, createPlatform, updatePlatform, deletePlatform } = useHub();

  const [tab, setTab] = useState<RegistrationTab>('auto');
  const [autoUrl, setAutoUrl] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [awaitingConfirmation, setAwaitingConfirmation] = useState(false);
  const [detectedWarning, setDetectedWarning] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [icon, setIcon] = useState('');
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [color, setColor] = useState(PLATFORM_COLOR_SWATCHES[0]);
  const [description, setDescription] = useState('');
  const [openMode, setOpenMode] = useState<OpenMode>('INTERNAL_WEBVIEW');
  const [status, setStatus] = useState<RecordStatus>('ACTIVE');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    setDetectedWarning(null);

    if (editingPlatform) {
      setTab('manual');
      setAwaitingConfirmation(true);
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
      setAwaitingConfirmation(false);
      setName('');
      setUrl('');
      setIcon('');
      setCategoryId(categories[0]?.id ?? null);
      setColor(PLATFORM_COLOR_SWATCHES[0]);
      setDescription('');
      setOpenMode(preferences?.defaultOpenMode ?? 'INTERNAL_WEBVIEW');
      setStatus('ACTIVE');
    }
  }, [visible, editingPlatform, categories, preferences?.defaultOpenMode]);

  async function handleInspect() {
    setError(null);
    setDetectedWarning(null);
    const trimmed = autoUrl.trim();
    if (!isValidPlatformUrl(trimmed)) {
      setError('Informe uma URL válida iniciando com http:// ou https://.');
      return;
    }

    setInspecting(true);
    try {
      const meta = await inspectUrl(trimmed);
      setName(meta.name);
      setUrl(meta.url);
      setIcon(meta.icon ?? '');
      setDescription(meta.description);
      setDetectedWarning(meta.warning);
      setAwaitingConfirmation(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível inspecionar esta URL.');
    } finally {
      setInspecting(false);
    }
  }

  async function handleSave() {
    setError(null);
    if (name.trim().length < 2) {
      setError('Informe um nome com pelo menos 2 caracteres.');
      return;
    }
    if (!isValidPlatformUrl(url)) {
      setError('Informe uma URL válida (http:// ou https://).');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name: name.trim(),
        url: url.trim(),
        icon: icon.trim() ? icon.trim() : null,
        color,
        categoryId,
        description: description.trim(),
        openMode,
        status,
      };

      if (editingPlatform) {
        await updatePlatform(editingPlatform.id, {
          ...payload,
          expectedVersion: editingPlatform.version,
        });
      } else {
        await createPlatform(payload);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar plataforma.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleConfirmDelete() {
    if (!editingPlatform) return;
    Alert.alert(
      'Excluir plataforma',
      `Deseja remover "${editingPlatform.name}" do seu Hub?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: async () => {
            setSubmitting(true);
            try {
              await deletePlatform(editingPlatform.id);
              onClose();
            } catch (err) {
              setError(err instanceof Error ? err.message : 'Erro ao excluir.');
            } finally {
              setSubmitting(false);
            }
          },
        },
      ]
    );
  }

  const showFullForm = Boolean(editingPlatform) || tab === 'manual' || awaitingConfirmation;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.root}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>
            {editingPlatform ? 'Editar plataforma' : 'Nova plataforma'}
          </Text>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityLabel="Fechar">
            <X color={COLORS.text} size={20} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {!editingPlatform && (
            <View style={styles.segmented}>
              <TouchableOpacity
                onPress={() => {
                  setTab('auto');
                  setError(null);
                }}
                style={[styles.segmentBtn, tab === 'auto' && styles.segmentBtnActive]}
              >
                <Text style={[styles.segmentText, tab === 'auto' && styles.segmentTextActive]}>
                  Automático por URL
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setTab('manual');
                  setAwaitingConfirmation(true);
                  setError(null);
                }}
                style={[styles.segmentBtn, tab === 'manual' && styles.segmentBtnActive]}
              >
                <Text style={[styles.segmentText, tab === 'manual' && styles.segmentTextActive]}>
                  Cadastro manual
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {!editingPlatform && tab === 'auto' && (
            <View style={styles.sectionBox}>
              <Text style={styles.label}>Endereço do site (URL)</Text>
              <TextInput
                value={autoUrl}
                onChangeText={setAutoUrl}
                placeholder="https://app.exemplo.com"
                placeholderTextColor={COLORS.textSubtle}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={styles.input}
              />
              <TouchableOpacity
                onPress={handleInspect}
                disabled={inspecting}
                style={styles.primaryBtn}
              >
                {inspecting ? (
                  <ActivityIndicator color={COLORS.black} />
                ) : (
                  <Text style={styles.primaryBtnText}>Detectar dados automaticamente</Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {detectedWarning && (
            <View style={styles.noticeBox}>
              <Text style={styles.noticeText}>{detectedWarning}</Text>
            </View>
          )}

          {error && (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          )}

          {showFullForm && (
            <View style={styles.form}>
              {awaitingConfirmation && tab === 'auto' && !editingPlatform && (
                <View style={styles.confirmBanner}>
                  <PlatformIcon name={name || 'P'} iconUrl={icon || null} accentColor={color} size={42} />
                  <View style={styles.confirmMeta}>
                    <Text style={styles.confirmTitle}>Confirme os dados detectados</Text>
                    <Text style={styles.confirmSub} numberOfLines={1}>
                      {url}
                    </Text>
                  </View>
                </View>
              )}

              <Text style={styles.label}>Nome da plataforma</Text>
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="Ex.: Painel Financeiro"
                placeholderTextColor={COLORS.textSubtle}
                style={styles.input}
              />

              <Text style={styles.label}>URL</Text>
              <TextInput
                value={url}
                onChangeText={setUrl}
                placeholder="https://..."
                placeholderTextColor={COLORS.textSubtle}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={styles.input}
              />

              <Text style={styles.label}>URL do ícone (opcional)</Text>
              <TextInput
                value={icon}
                onChangeText={setIcon}
                placeholder="https://.../favicon.ico"
                placeholderTextColor={COLORS.textSubtle}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={styles.input}
              />

              <Text style={styles.label}>Categoria</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipRow}>
                <TouchableOpacity
                  onPress={() => setCategoryId(null)}
                  style={[styles.chip, categoryId === null && styles.chipActive]}
                >
                  <Text style={[styles.chipText, categoryId === null && styles.chipTextActive]}>
                    Sem categoria
                  </Text>
                </TouchableOpacity>
                {categories.map((cat) => (
                  <TouchableOpacity
                    key={cat.id}
                    onPress={() => setCategoryId(cat.id)}
                    style={[styles.chip, categoryId === cat.id && styles.chipActive]}
                  >
                    <Text style={[styles.chipText, categoryId === cat.id && styles.chipTextActive]}>
                      {cat.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>

              <Text style={styles.label}>Cor de identificação</Text>
              <View style={styles.swatchRow}>
                {PLATFORM_COLOR_SWATCHES.map((swatch) => (
                  <TouchableOpacity
                    key={swatch}
                    onPress={() => setColor(swatch)}
                    style={[
                      styles.swatch,
                      { backgroundColor: swatch },
                      color === swatch && styles.swatchSelected,
                    ]}
                  />
                ))}
              </View>

              <Text style={styles.label}>Descrição</Text>
              <TextInput
                value={description}
                onChangeText={setDescription}
                placeholder="Breve descrição da plataforma"
                placeholderTextColor={COLORS.textSubtle}
                multiline
                numberOfLines={3}
                style={[styles.input, styles.textArea]}
              />

              <Text style={styles.label}>Comportamento de abertura</Text>
              <View style={styles.segmented}>
                <TouchableOpacity
                  onPress={() => setOpenMode('INTERNAL_WEBVIEW')}
                  style={[styles.segmentBtn, openMode === 'INTERNAL_WEBVIEW' && styles.segmentBtnActive]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      openMode === 'INTERNAL_WEBVIEW' && styles.segmentTextActive,
                    ]}
                  >
                    Navegador interno
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setOpenMode('EXTERNAL_BROWSER')}
                  style={[styles.segmentBtn, openMode === 'EXTERNAL_BROWSER' && styles.segmentBtnActive]}
                >
                  <Text
                    style={[
                      styles.segmentText,
                      openMode === 'EXTERNAL_BROWSER' && styles.segmentTextActive,
                    ]}
                  >
                    Navegador externo
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.switchRow}>
                <View>
                  <Text style={styles.switchTitle}>Plataforma ativa</Text>
                  <Text style={styles.switchSub}>Exibir atalho na grade principal</Text>
                </View>
                <Switch
                  value={status === 'ACTIVE'}
                  onValueChange={(val) => setStatus(val ? 'ACTIVE' : 'INACTIVE')}
                  trackColor={{ false: COLORS.border, true: COLORS.white }}
                  thumbColor={status === 'ACTIVE' ? COLORS.black : COLORS.textMuted}
                />
              </View>

              <TouchableOpacity
                onPress={handleSave}
                disabled={submitting}
                style={styles.primaryBtn}
              >
                {submitting ? (
                  <ActivityIndicator color={COLORS.black} />
                ) : (
                  <Text style={styles.primaryBtnText}>
                    {editingPlatform ? 'Salvar alterações' : 'Confirmar e salvar'}
                  </Text>
                )}
              </TouchableOpacity>

              {editingPlatform && !editingPlatform.isGlobal && (
                <TouchableOpacity
                  onPress={handleConfirmDelete}
                  disabled={submitting}
                  style={styles.dangerBtn}
                >
                  <Text style={styles.dangerBtnText}>Excluir plataforma</Text>
                </TouchableOpacity>
              )}
            </View>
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
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerTitle: { color: COLORS.text, fontSize: 17, fontWeight: '700' },
  closeBtn: { padding: 6 },
  content: { padding: 20, paddingBottom: 48, gap: 16 },
  segmented: {
    flexDirection: 'row',
    backgroundColor: COLORS.surface,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 4,
    gap: 4,
  },
  segmentBtn: { flex: 1, paddingVertical: 9, borderRadius: 7, alignItems: 'center' },
  segmentBtnActive: { backgroundColor: COLORS.white },
  segmentText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600' },
  segmentTextActive: { color: COLORS.black },
  sectionBox: { gap: 10 },
  form: { gap: 12 },
  label: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600', marginTop: 4 },
  input: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: COLORS.text,
    fontSize: 14,
  },
  textArea: { minHeight: 76, textAlignVertical: 'top' },
  chipRow: { flexDirection: 'row' },
  chip: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginRight: 8,
  },
  chipActive: { backgroundColor: COLORS.white, borderColor: COLORS.white },
  chipText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600' },
  chipTextActive: { color: COLORS.black },
  swatchRow: { flexDirection: 'row', gap: 10, paddingVertical: 4 },
  swatch: { width: 32, height: 32, borderRadius: 8, borderWidth: 1, borderColor: COLORS.border },
  swatchSelected: { borderColor: COLORS.white, borderWidth: 2 },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 14,
    marginTop: 4,
  },
  switchTitle: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  switchSub: { color: COLORS.textSubtle, fontSize: 12, marginTop: 2 },
  confirmBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    padding: 12,
  },
  confirmMeta: { flex: 1 },
  confirmTitle: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  confirmSub: { color: COLORS.textMuted, fontSize: 12, marginTop: 2 },
  primaryBtn: {
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  primaryBtnText: { color: COLORS.black, fontSize: 14, fontWeight: '700' },
  dangerBtn: {
    borderWidth: 1,
    borderColor: COLORS.danger,
    backgroundColor: COLORS.dangerBg,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  dangerBtnText: { color: COLORS.danger, fontSize: 13, fontWeight: '600' },
  noticeBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 10,
    padding: 12,
  },
  noticeText: { color: COLORS.textMuted, fontSize: 12, lineHeight: 18 },
  errorBox: {
    backgroundColor: COLORS.dangerBg,
    borderWidth: 1,
    borderColor: COLORS.danger,
    borderRadius: 10,
    padding: 12,
  },
  errorText: { color: COLORS.danger, fontSize: 12, lineHeight: 18 },
});
