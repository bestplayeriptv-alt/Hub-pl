import type {
  CategoryDto,
  NotificationDto,
  OpenMode,
  PlatformDto,
  RecordStatus,
  UserDto,
  UserPreferencesDto,
} from '../../types/admin';

export interface MobilePlatform extends PlatformDto {
  isFavorite: boolean;
}

export interface MobileCategory extends CategoryDto {
  ownerUserId?: string | null;
}

export interface MobileFavoriteItem {
  platformId: string;
  sortOrder: number;
}

export interface MobileSnapshotResponse {
  syncVersion: number;
  upToDate: boolean;
  conflictPolicy: string;
  serverTimestamp: string;
  lastCatalogChangeAt: string;
  categories: MobileCategory[];
  platforms: MobilePlatform[];
  favorites: MobileFavoriteItem[];
  preferences: UserPreferencesDto | null;
  unreadNotificationsCount: number;
}

export interface MobileSyncChangesResponse {
  syncVersion: number;
  sinceVersion: number;
  hasChanges: boolean;
  conflictPolicy: string;
  serverTimestamp: string;
  lastCatalogChangeAt: string;
  categories: {
    upserted: MobileCategory[];
    deletedIds: string[];
  };
  platforms: {
    upserted: MobilePlatform[];
    deletedIds: string[];
  };
  favorites: {
    items: MobileFavoriteItem[];
  };
  preferences: UserPreferencesDto | null;
  unreadNotificationsCount: number;
}

export interface PreviewConflictState {
  entityType: 'platform' | 'category';
  entityId: string;
  message: string;
  payload: Record<string, unknown>;
  currentServerRecord?: MobilePlatform | MobileCategory;
}

export type PreviewTab = 'home' | 'favorites' | 'categories' | 'profile';

export const PLATFORM_COLOR_SWATCHES = [
  '#18181B',
  '#27272A',
  '#3F3F46',
  '#52525B',
  '#71717A',
  '#D4D4D8',
] as const;

export const SWATCH_BG_CLASSES: Record<string, string> = {
  '#18181B': 'bg-[#18181B] text-zinc-50',
  '#27272A': 'bg-[#27272A] text-zinc-50',
  '#3F3F46': 'bg-[#3F3F46] text-zinc-50',
  '#52525B': 'bg-[#52525B] text-zinc-50',
  '#71717A': 'bg-[#71717A] text-zinc-50',
  '#D4D4D8': 'bg-[#D4D4D8] text-zinc-950',
};

export interface PreviewThemeClasses {
  isDark: boolean;
  rootBg: string;
  surfaceBg: string;
  surfaceAltBg: string;
  border: string;
  text: string;
  textMuted: string;
  textSubtle: string;
  inputBg: string;
  primaryBtn: string;
  secondaryBtn: string;
  dangerBox: string;
  tabBarBg: string;
}

export function getPreviewThemeClasses(
  themePref: 'dark' | 'light' | 'system' | undefined
): PreviewThemeClasses {
  const prefersLight =
    themePref === 'light' ||
    (themePref === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-color-scheme: light)').matches);

  if (prefersLight) {
    return {
      isDark: false,
      rootBg: 'bg-zinc-100 text-zinc-950',
      surfaceBg: 'bg-white',
      surfaceAltBg: 'bg-zinc-200/80',
      border: 'border-zinc-300',
      text: 'text-zinc-950',
      textMuted: 'text-zinc-600',
      textSubtle: 'text-zinc-500',
      inputBg: 'bg-zinc-50 text-zinc-950 placeholder:text-zinc-400',
      primaryBtn: 'bg-zinc-950 text-white hover:bg-zinc-800',
      secondaryBtn: 'bg-white border-zinc-300 text-zinc-800 hover:bg-zinc-100',
      dangerBox: 'border-red-300 bg-red-50 text-red-700',
      tabBarBg: 'bg-white/95 border-zinc-300',
    };
  }

  return {
    isDark: true,
    rootBg: 'bg-[#09090B] text-zinc-50',
    surfaceBg: 'bg-[#121215]',
    surfaceAltBg: 'bg-[#18181B]',
    border: 'border-zinc-800',
    text: 'text-zinc-50',
    textMuted: 'text-zinc-400',
    textSubtle: 'text-zinc-500',
    inputBg: 'bg-[#09090B] text-zinc-50 placeholder:text-zinc-600',
    primaryBtn: 'bg-white text-zinc-950 hover:bg-zinc-200',
    secondaryBtn: 'bg-[#121215] border-zinc-800 text-zinc-200 hover:bg-zinc-900',
    dangerBox: 'border-red-900/70 bg-[#2A1215] text-red-400',
    tabBarBg: 'bg-[#121215]/95 border-zinc-800',
  };
}

export type { NotificationDto, OpenMode, RecordStatus, UserDto, UserPreferencesDto };
