import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { X } from 'lucide-react-native';
import { useHub } from '../context/HubContext';
import { COLORS } from '../theme/colors';
import type { HubCategory } from '../types/hub';

interface CategoryManagerModalProps {
  visible: boolean;
  editingCategory: HubCategory | null;
  onClose: () => void;
}

export function CategoryManagerModal({
  visible,
  editingCategory,
  onClose,
}: CategoryManagerModalProps) {
  const { createCategory, updateCategory } = useHub();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setError(null);
    if (editingCategory) {
      setName(editingCategory.name);
      setDescription(editingCategory.description);
    } else {
      setName('');
      setDescription('');
    }
  }, [visible, editingCategory]);

  async function handleSubmit() {
    setError(null);
    if (name.trim().length < 2) {
      setError('Informe um nome com pelo menos 2 caracteres.');
      return;
    }
    setSaving(true);
    try {
      if (editingCategory) {
        await updateCategory(editingCategory.id, {
          name: name.trim(),
          description: description.trim(),
          expectedVersion: editingCategory.version,
        });
      } else {
        await createCategory({
          name: name.trim(),
          description: description.trim(),
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar a categoria.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <Text style={styles.title}>
              {editingCategory ? 'Editar categoria' : 'Nova categoria pessoal'}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <X color={COLORS.textMuted} size={20} />
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>Nome</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Ex.: Finanças pessoais"
            placeholderTextColor={COLORS.textSubtle}
            style={styles.input}
          />

          <Text style={styles.label}>Descrição (opcional)</Text>
          <TextInput
            value={description}
            onChangeText={setDescription}
            placeholder="Organização das minhas ferramentas"
            placeholderTextColor={COLORS.textSubtle}
            style={styles.input}
          />

          {error && <Text style={styles.error}>{error}</Text>}

          <TouchableOpacity onPress={handleSubmit} disabled={saving} style={styles.btn}>
            {saving ? (
              <ActivityIndicator color={COLORS.black} />
            ) : (
              <Text style={styles.btnText}>
                {editingCategory ? 'Salvar' : 'Criar categoria'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.75)',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 20,
    gap: 10,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  title: { color: COLORS.text, fontSize: 16, fontWeight: '700' },
  label: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600' },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.text,
    fontSize: 14,
  },
  error: { color: COLORS.danger, fontSize: 12 },
  btn: {
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 6,
  },
  btnText: { color: COLORS.black, fontSize: 14, fontWeight: '700' },
});
