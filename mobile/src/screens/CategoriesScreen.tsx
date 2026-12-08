import React, { useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ArrowDown, ArrowUp, Edit3, Plus, Power, Trash2 } from 'lucide-react-native';
import { CategoryManagerModal } from '../components/CategoryManagerModal';
import { useHub } from '../context/HubContext';
import { COLORS } from '../theme/colors';
import type { HubCategory, HubPlatform } from '../types/hub';

interface CategoriesScreenProps {
  onEditPlatform: (platform: HubPlatform) => void;
}

export function CategoriesScreen({ onEditPlatform }: CategoriesScreenProps) {
  const {
    user,
    categories,
    platforms,
    deleteCategory,
    reorderCategoriesList,
    updatePlatform,
    reorderPlatformsList,
  } = useHub();

  const [modalVisible, setModalVisible] = useState(false);
  const [editingCategory, setEditingCategory] = useState<HubCategory | null>(null);

  function handleDeleteCategory(category: HubCategory) {
    Alert.alert(
      'Excluir categoria',
      `Deseja excluir "${category.name}"? As plataformas vinculadas ficarão sem categoria.`,
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Excluir',
          style: 'destructive',
          onPress: () => void deleteCategory(category.id),
        },
      ]
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Categorias & Organização</Text>
          <Text style={styles.subtitle}>
            Crie suas categorias, mova plataformas ou alterne status
          </Text>
        </View>
        <TouchableOpacity
          onPress={() => {
            setEditingCategory(null);
            setModalVisible(true);
          }}
          style={styles.addBtn}
        >
          <Plus color={COLORS.black} size={16} />
          <Text style={styles.addBtnText}>Nova</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {categories.map((cat, idx) => {
          const canManage = user?.role === 'ADMIN' || !cat.isGlobal;
          const catPlatforms = platforms.filter((p) => p.categoryId === cat.id);

          return (
            <View key={cat.id} style={styles.catCard}>
              <View style={styles.catHeader}>
                <View style={styles.catInfo}>
                  <Text style={styles.catName}>{cat.name}</Text>
                  <Text style={styles.catMeta}>
                    {cat.isGlobal ? 'Catálogo global' : 'Categoria pessoal'} · {catPlatforms.length}{' '}
                    plataformas{cat.isDemo ? ' · Demonstrativo' : ''}
                  </Text>
                </View>

                {canManage && (
                  <View style={styles.catActions}>
                    <TouchableOpacity
                      onPress={() => void reorderCategoriesList(cat.id, 'up')}
                      disabled={idx === 0}
                      style={styles.iconBtn}
                    >
                      <ArrowUp color={COLORS.textMuted} size={15} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => void reorderCategoriesList(cat.id, 'down')}
                      disabled={idx === categories.length - 1}
                      style={styles.iconBtn}
                    >
                      <ArrowDown color={COLORS.textMuted} size={15} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => {
                        setEditingCategory(cat);
                        setModalVisible(true);
                      }}
                      style={styles.iconBtn}
                    >
                      <Edit3 color={COLORS.textMuted} size={15} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleDeleteCategory(cat)}
                      style={styles.iconBtn}
                    >
                      <Trash2 color={COLORS.danger} size={15} />
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              {catPlatforms.length > 0 && (
                <View style={styles.platList}>
                  {catPlatforms.map((plat) => {
                    const canEditPlat =
                      user?.role === 'ADMIN' || (!plat.isGlobal && plat.ownerUserId === user?.id);
                    return (
                      <View key={plat.id} style={styles.platRow}>
                        <View style={styles.platText}>
                          <Text style={styles.platName} numberOfLines={1}>
                            {plat.name}
                          </Text>
                          <Text style={styles.platDomain} numberOfLines={1}>
                            {plat.domain} · {plat.status === 'ACTIVE' ? 'Ativa' : 'Inativa'}
                          </Text>
                        </View>

                        {canEditPlat && (
                          <View style={styles.platActions}>
                            <TouchableOpacity
                              onPress={() => void reorderPlatformsList(plat.id, 'up')}
                              style={styles.iconBtn}
                            >
                              <ArrowUp color={COLORS.textSubtle} size={14} />
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() =>
                                void updatePlatform(plat.id, {
                                  status: plat.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                                })
                              }
                              style={styles.iconBtn}
                              accessibilityLabel="Ativar ou desativar"
                            >
                              <Power
                                color={
                                  plat.status === 'ACTIVE' ? COLORS.white : COLORS.textSubtle
                                }
                                size={14}
                              />
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => onEditPlatform(plat)}
                              style={styles.iconBtn}
                              accessibilityLabel="Mover ou editar plataforma"
                            >
                              <Edit3 color={COLORS.textMuted} size={14} />
                            </TouchableOpacity>
                          </View>
                        )}
                      </View>
                    );
                  })}
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>

      <CategoryManagerModal
        visible={modalVisible}
        editingCategory={editingCategory}
        onClose={() => setModalVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  title: { color: COLORS.white, fontSize: 18, fontWeight: '700' },
  subtitle: { color: COLORS.textSubtle, fontSize: 11, marginTop: 2 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 36,
  },
  addBtnText: { color: COLORS.black, fontSize: 12, fontWeight: '700' },
  content: { padding: 16, gap: 12, paddingBottom: 32 },
  catCard: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  catHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  catInfo: { flex: 1 },
  catName: { color: COLORS.text, fontSize: 15, fontWeight: '700' },
  catMeta: { color: COLORS.textSubtle, fontSize: 11, marginTop: 2 },
  catActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  iconBtn: { padding: 6, borderRadius: 6 },
  platList: { borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 8, gap: 6 },
  platRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  platText: { flex: 1 },
  platName: { color: COLORS.text, fontSize: 13, fontWeight: '600' },
  platDomain: { color: COLORS.textSubtle, fontSize: 11 },
  platActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
});
