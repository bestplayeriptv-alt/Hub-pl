import 'dotenv/config';
import readline from 'node:readline';
import { loadConfig } from '../config/env.ts';
import { createDatabaseAdapter } from '../db/adapter.ts';
import { runMigrations } from '../db/migrations.ts';
import { createAdminAccount } from '../services/adminCliService.ts';

function promptText(rl: readline.Interface, question: string): Promise<string> {
  return new Promise((resolve) => {
    rl.question(question, (answer) => resolve(answer.trim()));
  });
}

function promptHiddenTty(question: string): Promise<string> {
  return new Promise((resolve, reject) => {
    process.stdout.write(question);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();

    let value = '';
    const onData = (chunk: Buffer) => {
      const str = chunk.toString('utf8');
      for (const ch of str) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(Boolean(wasRaw));
          stdin.pause();
          stdin.removeListener('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          stdin.setRawMode(Boolean(wasRaw));
          stdin.pause();
          stdin.removeListener('data', onData);
          process.stdout.write('\n');
          reject(new Error('Operação cancelada pelo usuário.'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
          }
          continue;
        }
        value += ch;
      }
    };

    stdin.on('data', onData);
  });
}

async function readCredentials(): Promise<{
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
}> {
  console.log('=== HUB DE PLATAFORMAS — Criar Administrador ===');

  if (!process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    const lines: string[] = [];
    for await (const line of rl) {
      lines.push(line);
      if (lines.length >= 4) break;
    }
    rl.close();
    return {
      name: (lines[0] ?? '').trim() || 'Administrador',
      email: (lines[1] ?? '').trim(),
      password: lines[2] ?? '',
      confirmPassword: lines[3] ?? '',
    };
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  });

  let name = '';
  let email = '';
  try {
    name = (await promptText(rl, 'Nome do administrador (padrão: Administrador): ')) || 'Administrador';
    email = await promptText(rl, 'E-mail do administrador: ');
  } finally {
    rl.close();
  }

  const password = await promptHiddenTty('Senha (mín. 8 caracteres, entrada oculta): ');
  const confirmPassword = await promptHiddenTty('Confirme a senha: ');

  return { name, email, password, confirmPassword };
}

async function main() {
  const { name, email, password, confirmPassword } = await readCredentials();

  if (password !== confirmPassword) {
    console.error('[create-admin] Erro: as senhas digitadas não conferem.');
    process.exit(1);
  }

  const config = loadConfig();
  const db = createDatabaseAdapter(config.databaseDialect, config.sqlitePath);
  try {
    runMigrations(db);
    const created = await createAdminAccount(db, { name, email, password });
    console.log(`[create-admin] Administrador criado com sucesso: ${created.name} <${created.email}>`);
  } catch (error) {
    console.error(
      `[create-admin] Falha: ${error instanceof Error ? error.message : 'erro inesperado.'}`
    );
    process.exit(1);
  } finally {
    db.close();
  }
}

main().catch((error) => {
  console.error('[create-admin] Erro:', error instanceof Error ? error.message : error);
  process.exit(1);
});
