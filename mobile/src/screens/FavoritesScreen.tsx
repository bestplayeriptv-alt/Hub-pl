import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ArrowDown, ArrowUp, Star } from 'lucide-react-native';
import { PlatformIcon } from '../components/PlatformIcon';
import { useHub } from '../context/HubContext';
import { COLORS } from '../theme/colors';
import type { HubPlatform } from '../types/hub';
import { extractFavoritePlatforms } from '../utils/catalogFilters';

interface FavoritesScreenProps {
  onOpenPlatform: (platform: HubPlatform) => void;
}

export function FavoritesScreen({ onOpenPlatform }: FavoritesScreenProps) {
  const { platforms, favorites, toggleFavorite, reorderFavoritesList } = useHub();

  const favoritePlatforms = useMemo(
    () => extractFavoritePlatforms(platforms, favorites),
    [platforms, favorites]
  );

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.title}>Favoritos</Text>
        <Text style={styles.subtitle}>{favoritePlatforms.length} plataformas fixadas</Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {favoritePlatforms.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>Sem plataformas favoritas</Text>
            <Text style={styles.emptySub}>
              Toque na estrela de qualquer plataforma na tela inicial para destacá-la aqui.
            </Text>
          </View>
        ) : (
          favoritePlatforms.map((platform, idx) => (
            <View key={platform.id} style={styles.rowCard}>
              <TouchableOpacity
                onPress={() => onOpenPlatform(platform)}
                style={styles.rowMain}
                activeOpacity={0.85}
              >
                <PlatformIcon
                  name={platform.name}
                  iconUrl={platform.icon}
                  accentColor={platform.color}
                  size={42}
                />
                <View style={styles.rowText}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {platform.name}
                  </Text>
                  <Text style={styles.rowDomain} numberOfLines={1}>
                    {platform.domain}
                  </Text>
                </View>
              </TouchableOpacity>

              <View style={styles.rowActions}>
                <TouchableOpacity
                  onPress={() => void reorderFavoritesList(platform.id, 'up')}
                  disabled={idx === 0}
                  style={[styles.actionBtn, idx === 0 && styles.disabledBtn]}
                >
                  <ArrowUp color={COLORS.textMuted} size={16} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => void reorderFavoritesList(platform.id, 'down')}
                  disabled={idx === favoritePlatforms.length - 1}
                  style={[
                    styles.actionBtn,
                    idx === favoritePlatforms.length - 1 && styles.disabledBtn,
                  ]}
                >
                  <ArrowDown color={COLORS.textMuted} size={16} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => void toggleFavorite(platform)}
                  style={styles.actionBtn}
                  accessibilityLabel="Remover dos favoritos"
                >
                  <Star color={COLORS.white} fill={COLORS.white} size={16} />
                </TouchableOpacity>
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  header: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  title: { color: COLORS.white, fontSize: 18, fontWeight: '700' },
  subtitle: { color: COLORS.textSubtle, fontSize: 12, marginTop: 2 },
  content: { padding: 16, gap: 10, paddingBottom: 32 },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowText: { flex: 1 },
  rowName: { color: COLORS.text, fontSize: 14, fontWeight: '700' },
  rowDomain: { color: COLORS.textSubtle, fontSize: 12, marginTop: 2 },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  actionBtn: { padding: 8, borderRadius: 8 },
  disabledBtn: { opacity: 0.3 },
  emptyBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: { color: COLORS.text, fontSize: 15, fontWeight: '700' },
  emptySub: { color: COLORS.textMuted, fontSize: 12, textAlign: 'center', lineHeight: 18 },
});
