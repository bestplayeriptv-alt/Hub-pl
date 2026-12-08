export type UserRole = 'ADMIN' | 'USER';
export type RecordStatus = 'ACTIVE' | 'INACTIVE';
export type OpenMode = 'INTERNAL_WEBVIEW' | 'EXTERNAL_BROWSER';
export type NotificationType = 'ADMIN_NOTICE' | 'NEW_PLATFORM' | 'UPDATE' | 'SYSTEM';

export interface HubUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface HubCategory {
  id: string;
  name: string;
  slug: string;
  icon: string;
  color: string;
  description: string;
  sortOrder: number;
  version?: number;
  ownerUserId?: string | null;
  isGlobal: boolean;
  isDemo: boolean;
  updatedAt?: string;
}

export interface HubPlatform {
  id: string;
  name: string;
  url: string;
  domain: string;
  icon: string | null;
  color: string;
  categoryId: string | null;
  description: string;
  openMode: OpenMode;
  sortOrder: number;
  version?: number;
  status: RecordStatus;
  ownerUserId: string | null;
  isGlobal: boolean;
  isDemo: boolean;
  isFavorite: boolean;
  updatedAt?: string;
}

export interface HubFavoriteItem {
  platformId: string;
  sortOrder: number;
}

export interface HubPreferences {
  theme: 'dark' | 'light' | 'system';
  compactGrid: boolean;
  autoSync: boolean;
  syncIntervalSec: number;
  defaultOpenMode: OpenMode;
  notificationsEnabled: boolean;
  notifyNewPlatforms: boolean;
  notifyUpdates: boolean;
  notifyAdminAlerts: boolean;
}

export interface HubNotification {
  id: string;
  userId: string | null;
  title: string;
  message: string;
  type: NotificationType;
  isRead: boolean;
  targetPlatformId: string | null;
  createdAt: string;
}

export interface SyncSnapshot {
  syncVersion: number;
  upToDate: boolean;
  conflictPolicy: string;
  serverTimestamp: string;
  lastCatalogChangeAt: string;
  categories: HubCategory[];
  platforms: HubPlatform[];
  favorites: HubFavoriteItem[];
  preferences: HubPreferences | null;
  unreadNotificationsCount: number;
}

export interface SyncChangesResponse {
  syncVersion: number;
  sinceVersion: number;
  hasChanges: boolean;
  conflictPolicy: string;
  serverTimestamp: string;
  lastCatalogChangeAt: string;
  categories: {
    upserted: HubCategory[];
    deletedIds: string[];
  };
  platforms: {
    upserted: HubPlatform[];
    deletedIds: string[];
  };
  favorites: {
    items: HubFavoriteItem[];
  };
  preferences: HubPreferences | null;
  unreadNotificationsCount: number;
}

export interface InspectedUrlMetadata {
  url: string;
  domain: string;
  name: string;
  title: string;
  description: string;
  icon: string | null;
  reachable: boolean;
  warning: string | null;
}
