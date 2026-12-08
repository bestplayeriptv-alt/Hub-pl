import crypto from 'node:crypto';
import path from 'node:path';

export interface AppConfig {
  port: number;
  host: string;
  nodeEnv: string;
  isProduction: boolean;
  appUrl: string;
  databaseDialect: 'sqlite' | 'postgres';
  sqlitePath: string;
  uploadDir: string;
  databaseUrl: string;
  sessionSecret: string;
  sessionTtlSeconds: number;
  corsOrigins: string[];
  adminBootstrapPasscode: string;
  rateLimitWindowMs: number;
  rateLimitMax: number;
  authRateLimitMax: number;
  authAccountRateLimitMax: number;
  authAccountLockWindowMs: number;
  passwordResetTtlMinutes: number;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPass: string;
  smtpFrom: string;
  expoPushEnabled: boolean;
  expoPushAccessToken: string;
}

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');
let warnedMissingProdSecret = false;

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const nodeEnv = overrides.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const isProduction = nodeEnv === 'production';
  const rawCors = process.env.CORS_ORIGINS ?? '';
  const corsOrigins = (
    overrides.corsOrigins ??
    rawCors
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
  ).filter((origin) => origin !== '*');

  const sqliteRaw = overrides.sqlitePath ?? process.env.SQLITE_PATH ?? './data/hub.sqlite';
  const sqlitePath = sqliteRaw === ':memory:' ? ':memory:' : path.resolve(process.cwd(), sqliteRaw);
  const uploadRaw = overrides.uploadDir ?? process.env.UPLOAD_DIR ?? './data/uploads';
  const uploadDir = path.resolve(process.cwd(), uploadRaw);

  const envSecret = process.env.SESSION_SECRET?.trim();
  const hasValidEnvSecret = Boolean(envSecret && envSecret.length >= 16);
  if (isProduction && !overrides.sessionSecret && !hasValidEnvSecret && !warnedMissingProdSecret) {
    warnedMissingProdSecret = true;
    console.warn(
      '[HUB DE PLATAFORMAS] Aviso: SESSION_SECRET não configurado (mín. 16 caracteres). Usando segredo temporário em memória.'
    );
  }

  const parsedPort = Number(process.env.PORT || 3000);
  const parsedSmtpPort = Number(process.env.SMTP_PORT || 587);
  const rawResetTtl = Number(process.env.PASSWORD_RESET_TTL_MINUTES || 30);
  const passwordResetTtlMinutes =
    overrides.passwordResetTtlMinutes ??
    (Number.isFinite(rawResetTtl) ? Math.min(1440, Math.max(5, Math.floor(rawResetTtl))) : 30);

  return {
    port: overrides.port ?? (Number.isFinite(parsedPort) ? parsedPort : 3000),
    host: overrides.host ?? process.env.HOST ?? '0.0.0.0',
    nodeEnv,
    isProduction,
    appUrl: (overrides.appUrl ?? process.env.APP_URL ?? '').trim().replace(/\/+$/, ''),
    databaseDialect:
      overrides.databaseDialect ??
      (process.env.DATABASE_DIALECT === 'postgres' ? 'postgres' : 'sqlite'),
    sqlitePath,
    uploadDir,
    databaseUrl: overrides.databaseUrl ?? process.env.DATABASE_URL ?? '',
    sessionSecret:
      overrides.sessionSecret ?? (hasValidEnvSecret ? envSecret! : EPHEMERAL_SECRET),
    sessionTtlSeconds: overrides.sessionTtlSeconds ?? 60 * 60 * 24 * 7, // 7 days
    corsOrigins,
    adminBootstrapPasscode:
      overrides.adminBootstrapPasscode ?? process.env.ADMIN_BOOTSTRAP_PASSCODE?.trim() ?? '',
    rateLimitWindowMs:
      overrides.rateLimitWindowMs ?? Number(process.env.RATE_LIMIT_WINDOW_MS || 60_000),
    rateLimitMax: overrides.rateLimitMax ?? Number(process.env.RATE_LIMIT_MAX || 120),
    authRateLimitMax: overrides.authRateLimitMax ?? Number(process.env.AUTH_RATE_LIMIT_MAX || 20),
    authAccountRateLimitMax:
      overrides.authAccountRateLimitMax ?? Number(process.env.AUTH_ACCOUNT_RATE_LIMIT_MAX || 10),
    authAccountLockWindowMs:
      overrides.authAccountLockWindowMs ??
      Number(process.env.AUTH_ACCOUNT_LOCK_WINDOW_MS || 15 * 60_000),
    passwordResetTtlMinutes,
    smtpHost: overrides.smtpHost ?? process.env.SMTP_HOST?.trim() ?? '',
    smtpPort:
      overrides.smtpPort ?? (Number.isFinite(parsedSmtpPort) && parsedSmtpPort > 0 ? parsedSmtpPort : 587),
    smtpSecure:
      overrides.smtpSecure ?? process.env.SMTP_SECURE?.trim().toLowerCase() === 'true',
    smtpUser: overrides.smtpUser ?? process.env.SMTP_USER?.trim() ?? '',
    smtpPass: overrides.smtpPass ?? process.env.SMTP_PASS ?? '',
    smtpFrom: overrides.smtpFrom ?? process.env.SMTP_FROM?.trim() ?? '',
    expoPushEnabled:
      overrides.expoPushEnabled ?? process.env.EXPO_PUSH_ENABLED?.trim().toLowerCase() === 'true',
    expoPushAccessToken:
      overrides.expoPushAccessToken ?? process.env.EXPO_PUSH_ACCESS_TOKEN?.trim() ?? '',
  };
}
