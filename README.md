# HUB DE PLATAFORMAS

Plataforma centralizada estilo launcher para organizar, gerenciar e abrir sistemas web corporativos ou pessoais em um só lugar, composta por:

1. **Backend API & Segurança (`src/server/`)**: Node.js + TypeScript + Express + SQLite (modo WAL via `node:sqlite`, com interface `DbAdapter` preparada para futura migração para PostgreSQL).
2. **Painel Administrativo Web (`src/`)**: React + TypeScript + Tailwind CSS (interface monocromática em preto, branco e cinza para administradores gerenciarem catálogo global, categorias, usuários, sessões, notificações, preferências e auditoria).
3. **Aplicativo Mobile (`mobile/`)**: React Native + Expo SDK 53 + TypeScript com `react-native-webview` real, fila offline (`AsyncStorage`), sincronização incremental (`/api/sync/changes`), cache local e token em `expo-secure-store`.

---

## Estrutura de pastas

```text
.
├── server.ts                  # Processo único Node (API + Vite dev ou dist/ em produção)
├── package.json               # Scripts npm e engines (Node >= 22.18.0)
├── .env.example               # Modelo completo de variáveis de ambiente
├── DEPLOY.md                  # Guia passo a passo para VM Ubuntu (1–2 GB RAM + Caddy)
├── deploy/                    # Templates de systemd, Caddyfile, journald e script de backup
├── scripts/
│   └── package-release.mjs    # Empacotamento limpo (.tar.gz) para deploy
├── src/
│   ├── App.tsx                # Painel Administrativo Web
│   ├── components/            # Gerenciadores (Plataformas, Categorias, Usuários, Notificações, Auditoria)
│   └── server/
│       ├── app.ts             # Composição Express, rate limiters, rotas e tratamento de erros
│       ├── cli/               # CLIs: migrate, seed:demo e create-admin
│       ├── config/            # Leitura e validação de variáveis de ambiente
│       ├── db/                # DbAdapter (SQLite WAL), migrações v1..v4 e seed demonstrativo
│       ├── middleware/        # Auth JWT/HMAC + sessão no banco, CORS estrito e cabeçalhos HTTP
│       ├── routes/            # auth, admin, platforms, categories, favorites, preferences, notifications, sync, health
│       ├── security/          # scrypt, HMAC tokens, SSRF com DNS pinning, rate limit por IP e por conta
│       └── services/          # Metadados HTML, upload seguro, auditoria, notificações, SMTP reset
├── tests/                     # Testes automatizados (node:test + tsx)
└── mobile/                    # Código completo do app React Native + Expo
```

---

## Como rodar localmente

### Pré-requisitos
- **Node.js `>= 22.18.0`** (necessário para `node:sqlite` e execução direta de TypeScript em `server.ts` e CLIs).
- `npm` ou `bun`.

### Passos

1. Instale as dependências:
   ```bash
   npm install
   ```
2. Copie o modelo de ambiente para desenvolvimento local (ajuste `NODE_ENV=development` e `APP_URL=http://localhost:3000`):
   ```bash
   cp .env.example .env
   ```
3. Inicie o servidor de desenvolvimento (API + Painel Web na porta `3000`):
   ```bash
   npm run dev
   ```
4. Acesse `http://localhost:3000` e crie o primeiro administrador na tela inicial ou execute no terminal:
   ```bash
   npm run create-admin
   ```

---

## Scripts disponíveis

| Script | Finalidade |
|---|---|
| `npm run dev` | Inicia API + Vite middleware na porta `3000` (desenvolvimento). |
| `npm run build` | Compila o painel administrativo web para `dist/`. |
| `npm start` | Inicia o servidor em processo único (`node server.ts`). Com `NODE_ENV=production`, serve `dist/` + `/api/*`. |
| `npm test` | Executa toda a suíte de testes automatizados (`tests/*.test.ts`). |
| `npm run lint` | Executa checagem estrita de tipos TypeScript (`tsc --noEmit`). |
| `npm run migrate` | Executa migrações pendentes no banco SQLite. |
| `npm run seed:demo` | *(Opcional)* Insere categorias e plataformas marcadas como demonstrativas. |
| `npm run create-admin` | CLI interativo que pede nome, e-mail e senha oculta no terminal para criar um `ADMIN`. |
| `npm run package` | Compila `dist/` e gera `.tar.gz` em `releases/` excluindo `node_modules`, `.env`, SQLite e `uploads/`. |

---

## Testes e verificação

```bash
npm test
npm run lint
npm run build
```

Para detalhes do aplicativo mobile (Expo Go e EAS Build), consulte [`mobile/README.md`](./mobile/README.md).  
Para implantação completa em produção, consulte [`DEPLOY.md`](./DEPLOY.md).

---

## Limitações conhecidas e dependências externas opcionais

- **Sites que bloqueiam WebView**: bancos, provedores SSO corporativos e domínios que enviam `X-Frame-Options: DENY` ou `Content-Security-Policy: frame-ancestors 'none'` impedem carregamento em WebView embutida. O app mobile detecta o bloqueio/erro e exibe a opção **"Abrir no navegador"** para abertura externa segura.
- **Recuperação de senha por e-mail (SMTP)**: exige configuração de um servidor SMTP válido nas variáveis `SMTP_*`. Sem SMTP configurado, a solicitação por e-mail fica desativada com aviso claro e o administrador pode gerar links de uso único diretamente no painel web (`Usuários -> Redefinir senha`).
- **Push Notifications externas**: o backend armazena tokens Expo e envia via Expo Push API quando `EXPO_PUSH_ENABLED=true`. Sem essa configuração (e sem `expo-notifications` + credenciais FCM/APNs no app), as notificações funcionam integralmente dentro da central de notificações do app e do painel.
- **Build iOS**: o código mobile é compatível com React Native/Expo para iOS, porém a geração de `.ipa` / distribuição requer conta paga **Apple Developer**, certificados/perfis de provisionamento e chave APNs externos ao repositório.
- **Ambiente deste preview**: o aplicativo mobile em `/mobile` não é executado em emulador ou aparelho físico dentro deste sandbox.
