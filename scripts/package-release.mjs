import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const RELEASE_EXCLUDES = [
  'node_modules',
  '.git',
  '.env',
  '.env.local',
  '.env.production',
  '.env.development',
  '*.sqlite',
  '*.sqlite-wal',
  '*.sqlite-shm',
  '*.db',
  'data',
  'uploads',
  'backups',
  'releases',
  '.aistudio',
  'mobile/node_modules',
  'mobile/.expo',
  'mobile/.env',
  'mobile/dist',
];

function main() {
  const rootDir = process.cwd();
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));

  const skipBuild = process.argv.includes('--skip-build');
  if (!skipBuild) {
    console.log('[package] Compilando painel web (npm run build)...');
    execFileSync('npm', ['run', 'build'], { cwd: rootDir, stdio: 'inherit' });
  }

  const releasesDir = path.join(rootDir, 'releases');
  fs.mkdirSync(releasesDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const archiveName = `hub-de-plataformas-v${pkg.version}-${stamp}.tar.gz`;
  const archivePath = path.join(releasesDir, archiveName);

  const tarArgs = [
    '-czf',
    archivePath,
    ...RELEASE_EXCLUDES.flatMap((pattern) => ['--exclude', pattern]),
    '.',
  ];

  execFileSync('tar', tarArgs, { cwd: rootDir, stdio: 'inherit' });

  const digest = crypto.createHash('sha256').update(fs.readFileSync(archivePath)).digest('hex');
  const sizeBytes = fs.statSync(archivePath).size;

  console.log(`[package] Pacote gerado: releases/${archiveName}`);
  console.log(`[package] Tamanho: ${(sizeBytes / 1024).toFixed(1)} KB`);
  console.log(`[package] SHA-256: ${digest}`);
}

main();
