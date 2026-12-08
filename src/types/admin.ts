export type UserRole = 'ADMIN' | 'USER';
export type RecordStatus = 'ACTIVE' | 'INACTIVE';
export type OpenMode = 'INTERNAL_WEBVIEW' | 'EXTERNAL_BROWSER';
export type NotificationType = 'ADMIN_NOTICE' | 'NEW_PLATFORM' | 'UPDATE' | 'SYSTEM';

export interface UserDto {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface AdminUserDto extends UserDto {
  activeSessionsCount: number;
}

export interface SessionDto {
  id: string;
  deviceName: string;
  userAgent: string | null;
  ipAddress: string | null;
  expiresAt: string;
  createdAt: string;
  isCurrent: boolean;
}

export interface CategoryDto {
  id: string;
  name: string;
  slug: string;
  icon: string;
  color: string;
  description: string;
  sortOrder: number;
  version?: number;
  isGlobal: boolean;
  isDemo: boolean;
  platformCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlatformDto {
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
  createdAt: string;
  updatedAt: string;
}

export interface InspectedMetadataDto {
  url: string;
  domain: string;
  name: string;
  title: string;
  description: string;
  icon: string | null;
  reachable: boolean;
  warning: string | null;
}

export interface DashboardMetricsDto {
  totalPlatforms: number;
  activePlatforms: number;
  inactivePlatforms: number;
  totalUsers: number;
  activeUsers: number;
  inactiveUsers: number;
  totalCategories: number;
  syncVersion: number;
  lastSyncUpdateAt: string;
}

export interface AuditLogDto {
  id: string;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown> | null;
  ipAddress: string | null;
  createdAt: string;
}

export interface PaginationDto {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface UserPreferencesDto {
  theme: 'dark' | 'light' | 'system';
  compactGrid: boolean;
  autoSync: boolean;
  syncIntervalSec: number;
  defaultOpenMode: OpenMode;
  notificationsEnabled: boolean;
  notifyNewPlatforms: boolean;
  notifyUpdates: boolean;
  notifyAdminAlerts: boolean;
  updatedAt?: string;
}

export interface NotificationDto {
  id: string;
  userId: string | null;
  title: string;
  message: string;
  type: NotificationType;
  isRead: boolean;
  targetPlatformId: string | null;
  createdAt: string;
}

export interface SyncChangesDto {
  syncVersion: number;
  sinceVersion: number;
  hasChanges: boolean;
  conflictPolicy: string;
  serverTimestamp: string;
  lastCatalogChangeAt: string;
  categories: {
    upserted: CategoryDto[];
    deletedIds: string[];
  };
  platforms: {
    upserted: PlatformDto[];
    deletedIds: string[];
  };
  preferences: UserPreferencesDto | null;
  unreadNotificationsCount: number;
}
