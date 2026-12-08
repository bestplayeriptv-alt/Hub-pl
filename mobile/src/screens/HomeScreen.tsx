import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Bell, Edit3, Plus, RefreshCw, Search, Star } from 'lucide-react-native';
import { PlatformIcon } from '../components/PlatformIcon';
import { useHub } from '../context/HubContext';
import { COLORS } from '../theme/colors';
import type { HubPlatform } from '../types/hub';
import {
  extractFavoritePlatforms,
  filterPlatforms,
  groupPlatformsByCategory,
} from '../utils/catalogFilters';

interface HomeScreenProps {
  onOpenPlatform: (platform: HubPlatform) => void;
  onAddPlatform: () => void;
  onEditPlatform: (platform: HubPlatform) => void;
  onOpenNotifications: () => void;
}

export function HomeScreen({
  onOpenPlatform,
  onAddPlatform,
  onEditPlatform,
  onOpenNotifications,
}: HomeScreenProps) {
  const {
    user,
    categories,
    platforms,
    favorites,
    syncVersion,
    lastSyncAt,
    isOffline,
    syncing,
    pendingQueueCount,
    unreadNotificationsCount,
    errorMessage,
    syncNow,
    toggleFavorite,
  } = useHub();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | 'all'>('all');
  const [showInactive, setShowInactive] = useState(false);

  const favoritePlatforms = useMemo(
    () => extractFavoritePlatforms(platforms, favorites),
    [platforms, favorites]
  );

  const filtered = useMemo(
    () =>
      filterPlatforms(platforms, {
        searchQuery,
        categoryId: selectedCategoryId,
        includeInactive: showInactive,
      }),
    [platforms, searchQuery, selectedCategoryId, showInactive]
  );

  const grouped = useMemo(
    () => groupPlatformsByCategory(filtered, categories),
    [filtered, categories]
  );

  const formattedSyncTime = useMemo(() => {
    if (!lastSyncAt) return 'Aguardando sincronização';
    try {
      return new Date(lastSyncAt).toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return 'Sincronizado';
    }
  }, [lastSyncAt]);

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.brand}>HUB DE PLATAFORMAS</Text>
          <Text style={styles.syncText}>
            {isOffline ? 'Modo offline · ' : ''}
            Última sincronização: {formattedSyncTime} · v{syncVersion}
          </Text>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity
            onPress={onOpenNotifications}
            style={styles.iconBtn}
            accessibilityLabel="Notificações"
          >
            <Bell color={COLORS.text} size={18} />
            {unreadNotificationsCount > 0 && (
              <View style={styles.bellBadge}>
                <Text style={styles.bellBadgeText}>
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => void syncNow()}
            style={styles.iconBtn}
            accessibilityLabel="Atualizar agora"
          >
            {syncing ? (
              <ActivityIndicator color={COLORS.text} size="small" />
            ) : (
              <RefreshCw color={COLORS.text} size={18} />
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={onAddPlatform}
            style={styles.addBtn}
            accessibilityLabel="Adicionar plataforma"
          >
            <Plus color={COLORS.black} size={18} />
            <Text style={styles.addBtnText}>Adicionar</Text>
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={
          <RefreshControl
            refreshing={syncing}
            onRefresh={() => void syncNow()}
            tintColor={COLORS.white}
          />
        }
      >
        {pendingQueueCount > 0 && (
          <View style={styles.queueBanner}>
            <Text style={styles.queueBannerText}>
              {pendingQueueCount} alteração(ões) pendente(s) para envio quando conectar.
            </Text>
            <TouchableOpacity onPress={() => void syncNow()} style={styles.queueRetryBtn}>
              <Text style={styles.queueRetryText}>Reenviar agora</Text>
            </TouchableOpacity>
          </View>
        )}

        {errorMessage && (
          <View style={styles.bannerError}>
            <Text style={styles.bannerErrorText}>{errorMessage}</Text>
          </View>
        )}

        <View style={styles.searchRow}>
          <Search color={COLORS.textSubtle} size={17} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Pesquisar plataforma ou domínio..."
            placeholderTextColor={COLORS.textSubtle}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.searchInput}
          />
        </View>

        {favoritePlatforms.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Favoritas em destaque</Text>
            <FlatList
              horizontal
              showsHorizontalScrollIndicator={false}
              data={favoritePlatforms}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.favList}
              renderItem={({ item }) => (
                <TouchableOpacity
                  onPress={() => onOpenPlatform(item)}
                  activeOpacity={0.85}
                  style={styles.favCard}
                >
                  <View style={styles.favCardTop}>
                    <PlatformIcon
                      name={item.name}
                      iconUrl={item.icon}
                      accentColor={item.color}
                      size={40}
                    />
                    <TouchableOpacity
                      onPress={() => void toggleFavorite(item)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    >
                      <Star color={COLORS.white} fill={COLORS.white} size={16} />
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.favCardName} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text style={styles.favCardDomain} numberOfLines={1}>
                    {item.domain}
                  </Text>
                </TouchableOpacity>
              )}
            />
          </View>
        )}

        <View style={styles.filterHeader}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipScroll}>
            <TouchableOpacity
              onPress={() => setSelectedCategoryId('all')}
              style={[styles.chip, selectedCategoryId === 'all' && styles.chipActive]}
            >
              <Text style={[styles.chipText, selectedCategoryId === 'all' && styles.chipTextActive]}>
                Todas
              </Text>
            </TouchableOpacity>
            {categories.map((cat) => (
              <TouchableOpacity
                key={cat.id}
                onPress={() => setSelectedCategoryId(cat.id)}
                style={[styles.chip, selectedCategoryId === cat.id && styles.chipActive]}
              >
                <Text
                  style={[styles.chipText, selectedCategoryId === cat.id && styles.chipTextActive]}
                >
                  {cat.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          <TouchableOpacity
            onPress={() => setShowInactive((prev) => !prev)}
            style={styles.toggleInactiveBtn}
          >
            <Text style={styles.toggleInactiveText}>
              {showInactive ? 'Ocultar inativas' : 'Ver inativas'}
            </Text>
          </TouchableOpacity>
        </View>

        {grouped.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>Nenhuma plataforma encontrada</Text>
            <Text style={styles.emptySub}>
              Ajuste o filtro ou adicione um novo atalho para começar.
            </Text>
            <TouchableOpacity onPress={onAddPlatform} style={styles.emptyBtn}>
              <Text style={styles.emptyBtnText}>Adicionar plataforma</Text>
            </TouchableOpacity>
          </View>
        ) : (
          grouped.map((group) => (
            <View key={group.category?.id ?? 'uncategorized'} style={styles.section}>
              <View style={styles.categoryHeaderRow}>
                <Text style={styles.sectionTitle}>
                  {group.category ? group.category.name : 'Sem categoria'}
                </Text>
                <Text style={styles.categoryCount}>{group.platforms.length}</Text>
              </View>

              <View style={styles.grid}>
                {group.platforms.map((platform) => {
                  const canEdit =
                    user?.role === 'ADMIN' || (!platform.isGlobal && platform.ownerUserId === user?.id);
                  return (
                    <TouchableOpacity
                      key={platform.id}
                      onPress={() => onOpenPlatform(platform)}
                      activeOpacity={0.85}
                      style={[
                        styles.gridCard,
                        platform.status === 'INACTIVE' && styles.gridCardInactive,
                      ]}
                    >
                      <View style={styles.gridCardTop}>
                        <PlatformIcon
                          name={platform.name}
                          iconUrl={platform.icon}
                          accentColor={platform.color}
                          size={44}
                        />
                        <View style={styles.gridCardActions}>
                          <TouchableOpacity
                            onPress={() => void toggleFavorite(platform)}
                            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                          >
                            <Star
                              color={platform.isFavorite ? COLORS.white : COLORS.textSubtle}
                              fill={platform.isFavorite ? COLORS.white : 'transparent'}
                              size={16}
                            />
                          </TouchableOpacity>
                          {canEdit && (
                            <TouchableOpacity
                              onPress={() => onEditPlatform(platform)}
                              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                            >
                              <Edit3 color={COLORS.textMuted} size={15} />
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>

                      <View style={styles.gridCardFooter}>
                        <Text style={styles.gridCardName} numberOfLines={1}>
                          {platform.name}
                        </Text>
                        <Text style={styles.gridCardMeta} numberOfLines={1}>
                          {platform.domain}
                          {platform.status === 'INACTIVE' ? ' · Inativa' : ''}
                          {platform.isDemo ? ' · Demo' : ''}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerText: { flex: 1, paddingRight: 10 },
  brand: { color: COLORS.white, fontSize: 16, fontWeight: '700', letterSpacing: -0.2 },
  syncText: { color: COLORS.textSubtle, fontSize: 11, marginTop: 2 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  bellBadgeText: { color: COLORS.black, fontSize: 10, fontWeight: '700' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 38,
  },
  addBtnText: { color: COLORS.black, fontSize: 12, fontWeight: '700' },
  scrollContent: { padding: 16, paddingBottom: 32, gap: 18 },
  queueBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 10,
    padding: 12,
  },
  queueBannerText: { flex: 1, color: COLORS.text, fontSize: 12 },
  queueRetryBtn: {
    backgroundColor: COLORS.white,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  queueRetryText: { color: COLORS.black, fontSize: 11, fontWeight: '700' },
  bannerError: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.borderStrong,
    borderRadius: 10,
    padding: 12,
  },
  bannerErrorText: { color: COLORS.textMuted, fontSize: 12 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 44,
  },
  searchInput: { flex: 1, color: COLORS.text, fontSize: 14 },
  section: { gap: 10 },
  sectionTitle: { color: COLORS.text, fontSize: 14, fontWeight: '700' },
  favList: { gap: 10 },
  favCard: {
    width: 146,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  favCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  favCardName: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  favCardDomain: { color: COLORS.textSubtle, fontSize: 11 },
  filterHeader: { gap: 8 },
  chipScroll: { flexDirection: 'row' },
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
  toggleInactiveBtn: { alignSelf: 'flex-end' },
  toggleInactiveText: { color: COLORS.textMuted, fontSize: 12, textDecorationLine: 'underline' },
  categoryHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  categoryCount: { color: COLORS.textSubtle, fontSize: 12, fontWeight: '600' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  gridCard: {
    width: '48.4%',
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 14,
    justifyContent: 'space-between',
    gap: 12,
  },
  gridCardInactive: { opacity: 0.55 },
  gridCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  gridCardActions: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  gridCardFooter: { gap: 2 },
  gridCardName: { color: COLORS.text, fontSize: 14, fontWeight: '700' },
  gridCardMeta: { color: COLORS.textSubtle, fontSize: 11 },
  emptyBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: { color: COLORS.text, fontSize: 15, fontWeight: '700' },
  emptySub: { color: COLORS.textMuted, fontSize: 12, textAlign: 'center' },
  emptyBtn: {
    backgroundColor: COLORS.white,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginTop: 6,
  },
  emptyBtnText: { color: COLORS.black, fontSize: 12, fontWeight: '700' },
});
