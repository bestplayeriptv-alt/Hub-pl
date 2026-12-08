# DEPLOY.md — Implantação Completa em Servidor Ubuntu (VM 1 a 2 GB de RAM)

Este guia descreve passo a passo como colocar o **HUB DE PLATAFORMAS** em produção em um servidor Ubuntu limpo (22.04 LTS ou 24.04 LTS) usando **um único processo Node.js**, **SQLite em modo WAL**, **systemd**, **Caddy (HTTPS automático)** e **ufw**.

---

## 1. Requisitos e versão mínima do Node.js

- **Sistema operacional**: Ubuntu 22.04 LTS ou Ubuntu 24.04 LTS (1–2 GB de RAM, 1–2 vCPU).
- **Node.js mínimo exigido**: **`>= 22.18.0`** (conforme `engines.node` no `package.json`).
  - Motivo técnico: o módulo nativo `node:sqlite` tornou-se disponível sem flags a partir do Node `22.13.0` e a execução direta de TypeScript (`node server.ts`) sem flags a partir do Node `22.18.0`.
- **Domínio próprio**: um registro DNS tipo `A` (e opcionalmente `AAAA`) apontando para o IP público da VM (ex.: `hub.seudominio.com.br`).
- **Portas públicas abertas**: `80/tcp`, `443/tcp` e a porta do seu SSH.

### Instalar Node.js 22 LTS, SQLite CLI e Caddy no Ubuntu

```bash
sudo apt update && sudo apt install -y curl git sqlite3 tar gzip ufw debian-keyring debian-archive-keyring apt-transport-https

# Node.js 22.x LTS via NodeSource (instala >= 22.18.0)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v
```

Instale o Caddy oficial (se ainda não estiver disponível no repositório):

```bash
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.tar.gz' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update && sudo apt install -y caddy
```

> **Dica para VM com apenas 1 GB de RAM**: antes de rodar `npm install` ou `npm run build` na VM (caso não envie o pacote já compilado com `npm run package`), garanta ao menos 1 GB de swap:
> ```bash
> sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
> echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
> ```

---

## 2. Criar usuário de sistema sem login e estrutura de pastas

Crie um usuário de sistema isolado (`hubapp`) sem shell de login e crie as pastas persistentes fora do código da release (para facilitar atualizações e rollbacks):

```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin hubapp
sudo mkdir -p /opt/hub-de-plataformas/{current,releases,data/uploads,backups}
sudo chown -R hubapp:hubapp /opt/hub-de-plataformas
sudo chmod 750 /opt/hub-de-plataformas /opt/hub-de-plataformas/data /opt/hub-de-plataformas/backups
```

Estrutura no servidor:
- `/opt/hub-de-plataformas/current` -> código da versão ativa (`dist/`, `server.ts`, `src/`, `package.json`)
- `/opt/hub-de-plataformas/releases` -> versões anteriores para rollback rápido
- `/opt/hub-de-plataformas/.env` -> configuração de produção (permissão `600`, dono `hubapp:hubapp`)
- `/opt/hub-de-plataformas/data/hub.sqlite` -> banco SQLite (e arquivos `-wal`/`-shm`)
- `/opt/hub-de-plataformas/data/uploads` -> ícones enviados pelo painel administrativo
- `/opt/hub-de-plataformas/backups` -> backups diários compactados

---

## 3. Enviar o código para o servidor

**Opção A (recomendada — pacote de release gerado localmente com `npm run package`)**:

Na sua máquina local:
```bash
npm run package
# Gera releases/hub-de-plataformas-v0.0.0-<timestamp>.tar.gz (sem node_modules, .env ou SQLite)
scp releases/hub-de-plataformas-*.tar.gz seu-usuario@IP_DA_VM:/tmp/release.tar.gz
```

Na VM:
```bash
RELEASE_DIR="/opt/hub-de-plataformas/releases/rel-$(date +%Y%m%d-%H%M%S)"
sudo mkdir -p "$RELEASE_DIR"
sudo tar -xzf /tmp/release.tar.gz -C "$RELEASE_DIR"
rm -f /tmp/release.tar.gz
sudo ln -sfn "$RELEASE_DIR" /opt/hub-de-plataformas/current
sudo chown -R hubapp:hubapp "$RELEASE_DIR"
```

**Opção B (via `git clone`)**:
```bash
sudo git clone <URL_DO_SEU_REPOSITORIO> /opt/hub-de-plataformas/releases/rel-inicial
sudo ln -sfn /opt/hub-de-plataformas/releases/rel-inicial /opt/hub-de-plataformas/current
sudo chown -R hubapp:hubapp /opt/hub-de-plataformas
```

---

## 4. Configurar `.env` a partir do `.env.example`

```bash
sudo cp /opt/hub-de-plataformas/current/.env.example /opt/hub-de-plataformas/.env
sudo chown hubapp:hubapp /opt/hub-de-plataformas/.env
sudo chmod 600 /opt/hub-de-plataformas/.env
```

Gere um `SESSION_SECRET` criptográfico forte (64 caracteres hex):

```bash
openssl rand -hex 32
```

Edite `/opt/hub-de-plataformas/.env` (`sudo nano /opt/hub-de-plataformas/.env`) e preencha os valores reais:

| Variável | Exemplo / Padrão | Explicação |
|---|---|---|
| `PORT` | `3000` | Porta interna onde o processo Node escuta (o Caddy faz proxy para ela). |
| `HOST` | `127.0.0.1` | Mantém o Node acessível apenas localmente atrás do Caddy. |
| `NODE_ENV` | `production` | Ativa entrega estática de `dist/`, CSP, HSTS e desativa Vite dev server. |
| `APP_URL` | `https://hub.seudominio.com.br` | URL pública exata usada em CORS e nos links de redefinição de senha. |
| `DATABASE_DIALECT` | `sqlite` | Motor ativo (`sqlite`; preparado para futura migração `postgres`). |
| `SQLITE_PATH` | `/opt/hub-de-plataformas/data/hub.sqlite` | Caminho absoluto do arquivo SQLite dentro da pasta persistente `data/`. |
| `UPLOAD_DIR` | `/opt/hub-de-plataformas/data/uploads` | Diretório persistente para ícones enviados no painel. |
| `DATABASE_URL` | *(vazio)* | Reservado para futura conexão PostgreSQL. |
| `SESSION_SECRET` | *(saída do `openssl rand -hex 32`)* | Chave secreta HMAC das sessões. **Obrigatória** e única por servidor. |
| `CORS_ORIGINS` | `https://hub.seudominio.com.br` | Lista separada por vírgula de origens web autorizadas (nunca use `*`). |
| `ADMIN_BOOTSTRAP_PASSCODE` | *(opcional)* | Código extra para a tela web de primeiro admin; desnecessário usando `create-admin`. |
| `SEED_DEMO_ON_BOOT` | `false` | Em produção mantenha `false`; rode `npm run seed:demo` apenas se quiser dados demonstrativos. |
| `RATE_LIMIT_WINDOW_MS` | `60000` | Janela em ms do limitador geral da API (60 segundos). |
| `RATE_LIMIT_MAX` | `120` | Máximo de requisições por IP na janela geral da API. |
| `AUTH_RATE_LIMIT_MAX` | `20` | Máximo de requisições por IP em endpoints de autenticação por minuto. |
| `AUTH_ACCOUNT_RATE_LIMIT_MAX` | `10` | Máximo de tentativas erradas de login por conta/e-mail antes do bloqueio temporário. |
| `AUTH_ACCOUNT_LOCK_WINDOW_MS` | `900000` | Tempo de bloqueio por conta após exceder tentativas (15 minutos). |
| `PASSWORD_RESET_TTL_MINUTES` | `30` | Validade em minutos do token único de redefinição de senha. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | *(opcionais)* | Credenciais SMTP para envio de e-mail em "Esqueci minha senha". Sem SMTP, o envio por e-mail fica desativado e o admin gera links manuais no painel. |
| `EXPO_PUSH_ENABLED` / `EXPO_PUSH_ACCESS_TOKEN` | `false` / *(vazio)* | Habilita envio de push via Expo Push API quando configurado. |

---

## 5. Instalar dependências, compilar, migrar e criar o Admin

Crie um link simbólico para que o processo encontre o `.env` na raiz da release ativa, instale apenas dependências de produção (ou execute o build se ainda não veio no pacote):

```bash
sudo ln -sfn /opt/hub-de-plataformas/.env /opt/hub-de-plataformas/current/.env

# Se usou git clone ou quer reconstruir o painel web na VM:
cd /opt/hub-de-plataformas/current
sudo -u hubapp npm ci
sudo -u hubapp npm run build
sudo -u hubapp npm prune --omit=dev
```

*(Caso já tenha gerado `dist/` no pacote via `npm run package`, basta rodar `sudo -u hubapp npm ci --omit=dev`.)*

Execute as migrações do banco e crie o primeiro administrador pelo terminal (o CLI solicita e-mail e senha oculta sem gravar segredos no histórico do shell):

```bash
cd /opt/hub-de-plataformas/current
sudo -u hubapp npm run migrate
sudo -u hubapp npm run create-admin
```

*(Opcional)* Caso queira popular plataformas de exemplo marcadas como demonstrativas e editáveis:

```bash
sudo -u hubapp npm run seed:demo
```

---

## 6. Configurar `systemd` e rotação de logs (`journald`)

1. Copie o serviço e a política de retenção de logs do `journald`:

```bash
sudo cp /opt/hub-de-plataformas/current/deploy/hub-de-plataformas.service /etc/systemd/system/hub-de-plataformas.service
sudo mkdir -p /etc/systemd/journald.conf.d
sudo cp /opt/hub-de-plataformas/current/deploy/journald-hub.conf.example /etc/systemd/journald.conf.d/hub-de-plataformas.conf
```

2. Reinicie o `journald`, recarregue o `systemd` e suba o serviço:

```bash
sudo systemctl restart systemd-journald
sudo systemctl daemon-reload
sudo systemctl enable --now hub-de-plataformas
sudo systemctl status hub-de-plataformas
```

3. Verifique os logs e o healthcheck local:

```bash
sudo journalctl -u hub-de-plataformas -n 50 --no-pager
curl -s http://127.0.0.1:3000/api/health
```

---

## 7. Configurar Caddy (HTTPS automático)

1. Crie a pasta de logs do Caddy e copie o modelo de configuração:

```bash
sudo mkdir -p /var/log/caddy && sudo chown caddy:caddy /var/log/caddy
sudo cp /opt/hub-de-plataformas/current/deploy/Caddyfile.example /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile
```

2. Substitua `hub.seudominio.com.br` pelo seu domínio real, valide a sintaxe e recarregue:

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl enable --now caddy
sudo systemctl reload caddy
```

3. Teste o endpoint HTTPS público:

```bash
curl -s https://hub.seudominio.com.br/api/health
```

---

## 8. Firewall (`ufw`) — somente HTTP, HTTPS e SSH

**Antes de ativar o `ufw`, confirme em qual porta o seu SSH está ouvindo** (padrão `22`, ou outra se customizada):

```bash
sudo ss -tlnp | grep sshd
```

Libere explicitamente a porta SSH atual, HTTP (`80`) e HTTPS (`443`), bloqueando todo o resto (inclusive acesso direto à porta `3000`):

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow OpenSSH
# Se seu SSH usar porta customizada (ex.: 2222), use: sudo ufw allow 2222/tcp
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw enable
sudo ufw status verbose
```

---

## 9. Backup diário (SQLite + `uploads/`) e teste de restauração

O script `deploy/backup-sqlite.sh` faz snapshot consistente do SQLite em modo WAL, compacta a pasta `uploads/`, valida a integridade dos arquivos e remove backups com mais de 14 dias.

1. Dê permissão de execução e faça um primeiro backup manual de teste:

```bash
sudo chmod +x /opt/hub-de-plataformas/current/deploy/backup-sqlite.sh
sudo -u hubapp /opt/hub-de-plataformas/current/deploy/backup-sqlite.sh
ls -lh /opt/hub-de-plataformas/backups
```

2. Agende no cron do usuário `hubapp` (`sudo crontab -u hubapp -e`) para rodar todo dia às **03:00**:

```text
0 3 * * * /opt/hub-de-plataformas/current/deploy/backup-sqlite.sh >> /opt/hub-de-plataformas/backups/backup.log 2>&1
```

### Procedimento de restauração (e teste recomendado)

```bash
# 1. Pare a aplicação para garantir consistência de arquivos
sudo systemctl stop hub-de-plataformas

# 2. Faça uma cópia de segurança dos arquivos atuais antes de sobrescrever
sudo cp /opt/hub-de-plataformas/data/hub.sqlite /tmp/hub.sqlite.pre-restore || true

# 3. Restaure o banco (remova -wal/-shm antigos antes!)
sudo rm -f /opt/hub-de-plataformas/data/hub.sqlite-wal /opt/hub-de-plataformas/data/hub.sqlite-shm
sudo gunzip -c /opt/hub-de-plataformas/backups/hub-YYYYMMDD-HHMMSS.sqlite.gz | sudo tee /opt/hub-de-plataformas/data/hub.sqlite >/dev/null

# 4. Restaure os uploads
sudo tar -xzf /opt/hub-de-plataformas/backups/uploads-YYYYMMDD-HHMMSS.tar.gz -C /opt/hub-de-plataformas/data

# 5. Ajuste permissões e teste integridade do SQLite
sudo chown -R hubapp:hubapp /opt/hub-de-plataformas/data
sudo -u hubapp sqlite3 /opt/hub-de-plataformas/data/hub.sqlite "PRAGMA integrity_check;"

# 6. Suba o serviço novamente e verifique /api/health
sudo systemctl start hub-de-plataformas
curl -s http://127.0.0.1:3000/api/health
```

---

## 10. Atualização de versão e Rollback

### Atualizar para uma nova versão

```bash
# 1. Backup preventivo obrigatório
sudo -u hubapp /opt/hub-de-plataformas/current/deploy/backup-sqlite.sh

# 2. Extrair nova release em /opt/hub-de-plataformas/releases/<nova-versao>
NEW_REL="/opt/hub-de-plataformas/releases/rel-$(date +%Y%m%d-%H%M%S)"
sudo mkdir -p "$NEW_REL"
sudo tar -xzf /tmp/nova-release.tar.gz -C "$NEW_REL"
sudo ln -sfn /opt/hub-de-plataformas/.env "$NEW_REL/.env"
sudo chown -R hubapp:hubapp "$NEW_REL"

# 3. Instalar dependências de produção e rodar migrações
cd "$NEW_REL"
sudo -u hubapp npm ci --omit=dev
sudo -u hubapp npm run migrate

# 4. Apontar symlink current e reiniciar serviço
sudo ln -sfn "$NEW_REL" /opt/hub-de-plataformas/current
sudo systemctl restart hub-de-plataformas
curl -s https://hub.seudominio.com.br/api/health
```

### Rollback imediato em caso de falha

```bash
# Liste as releases disponíveis
ls -1dt /opt/hub-de-plataformas/releases/*

# Volte o symlink para a release anterior e reinicie
sudo ln -sfn /opt/hub-de-plataformas/releases/<release-anterior> /opt/hub-de-plataformas/current
sudo systemctl restart hub-de-plataformas

# Caso a nova versão tenha alterado o schema e seja necessário voltar o banco:
# execute o procedimento de restauração da Seção 9 usando o backup feito antes da atualização.
```
