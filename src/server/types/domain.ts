export type UserRole = 'ADMIN' | 'USER';
export type RecordStatus = 'ACTIVE' | 'INACTIVE';
export type OpenMode = 'INTERNAL_WEBVIEW' | 'EXTERNAL_BROWSER';
export type NotificationType = 'ADMIN_NOTICE' | 'NEW_PLATFORM' | 'UPDATE' | 'SYSTEM';

export interface UserEntity {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  status: RecordStatus;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: RecordStatus;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export interface SessionEntity {
  id: string;
  user_id: string;
  token_hash: string;
  device_name: string;
  user_agent: string | null;
  ip_address: string | null;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
}

export interface CategoryEntity {
  id: string;
  name: string;
  slug: string;
  icon: string;
  color: string;
  description: string;
  sort_order: number;
  version: number;
  sync_rev: number;
  owner_user_id: string | null;
  is_global: number;
  is_demo: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PlatformEntity {
  id: string;
  name: string;
  url: string;
  domain: string;
  icon: string | null;
  color: string;
  category_id: string | null;
  description: string;
  open_mode: OpenMode;
  sort_order: number;
  version: number;
  sync_rev: number;
  status: RecordStatus;
  owner_user_id: string | null;
  is_global: number;
  is_demo: number;
  created_at: string;
  updated_at: string;
}

export interface FavoriteEntity {
  id: string;
  user_id: string;
  platform_id: string;
  sort_order: number;
  sync_rev: number;
  created_at: string;
}

export interface UserPreferencesEntity {
  user_id: string;
  theme: 'dark' | 'light' | 'system';
  compact_grid: number;
  auto_sync: number;
  sync_interval_sec: number;
  default_open_mode: OpenMode;
  notifications_enabled: number;
  notify_new_platforms: number;
  notify_updates: number;
  notify_admin_alerts: number;
  updated_at: string;
}

export interface NotificationEntity {
  id: string;
  user_id: string | null;
  title: string;
  message: string;
  type: NotificationType;
  is_read: number;
  target_platform_id: string | null;
  created_by: string | null;
  created_at: string;
}

export interface PushTokenEntity {
  id: string;
  user_id: string;
  token: string;
  platform: 'android' | 'ios' | 'web';
  device_name: string;
  created_at: string;
  updated_at: string;
}

export interface AdminAuditLogEntity {
  id: string;
  actor_user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details_json: string | null;
  ip_address: string | null;
  created_at: string;
}

export interface PasswordResetTokenEntity {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: string;
  used_at: string | null;
  created_by: string | null;
  created_at: string;
}
