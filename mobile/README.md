# HUB DE PLATAFORMAS — Aplicativo Mobile (React Native + Expo)

Aplicativo mobile para Android (e compatível com iOS) construído com **Expo SDK 53**, **React Native**, **TypeScript** e **`react-native-webview`**.

## Funcionalidades implementadas (Etapas 2 e 4)
- Autenticação contra o backend (`/api/auth/login`, `/api/auth/register`, `/api/auth/logout`) com token armazenado de forma segura via `expo-secure-store`.
- URL da API configurável via `EXPO_PUBLIC_API_URL` (`app.config.ts`) ou diretamente nas telas de **Login** e **Perfil**.
- Tela inicial estilo launcher: cabeçalho `HUB DE PLATAFORMAS`, pesquisa por nome ou domínio, cartões de favoritos em destaque, grade organizada por categorias, alternância para plataformas inativas e menu inferior (`Início`, `Favoritos`, `Categorias`, `Perfil`).
- Cadastro automático de plataformas (`URL -> /api/platforms/inspect-url -> tela de confirmação`), cadastro manual completo, edição e exclusão de atalhos pessoais.
- Gerenciamento de favoritos (adicionar/remover/reordenar) e categorias pessoais (criar/editar/excluir/reordenar/mover plataformas).
- Navegador interno real com `react-native-webview`: barra de progresso, voltar, avançar, atualizar, retorno ao Hub, domínio atual, cookies/sessão persistentes, bloqueio de esquemas perigosos (`javascript:`, `file:`, `data:`, `vbscript:`, `intent:`), confirmação antes de abrir links externos (`tel:`, `mailto:`, `sms:`, `market:`), tratamento de `target="_blank"` na mesma WebView, downloads via `Linking` e aviso com botão **"Abrir no navegador"** quando o site bloqueia incorporação.
- **Sincronização incremental & cache offline**:
  - Snapshot inicial em `/api/sync/snapshot` e atualizações incrementais via `/api/sync/changes?since=<versão>` (incluindo exclusões via tombstones).
  - Gatilhos automáticos ao abrir o app, ao voltar para o primeiro plano (`AppState`), por intervalo configurável (`syncIntervalSec`) e botão manual **"Atualizar agora"** com indicador **"Última sincronização: …"**.
  - **Fila offline local (`AsyncStorage`)**: alterações feitas sem conexão são armazenadas na fila e reenviadas sequencialmente ao reconectar.
  - **Política de conflito (`409 Conflict`)**: edição com bloqueio otimista por versão (`expectedVersion`). Em conflito, o usuário escolhe entre **Recarregar versão do servidor** ou **Sobrescrever com meus dados** (no catálogo global o administrador sempre prevalece).
- **Preferências e Central de Notificações**:
  - Tela de Perfil com tema, modo de abertura padrão (`Navegador interno` ou `Navegador externo`), intervalo de sincronização e preferências individuais por tipo de notificação.
  - Central de notificações dentro do app com contagem de não lidas, marcação individual/em lote e atalho para a plataforma relacionada.

---

## Como instalar e rodar no Expo Go (Android / iOS)

1. Entre na pasta `/mobile` e instale as dependências:
   ```bash
   cd mobile
   npm install
   ```
2. Crie um arquivo `.env` a partir de `.env.example` e informe a URL do seu backend (acessível pelo celular, por exemplo `https://seu-servidor.com.br` ou o IP da sua rede local `http://192.168.1.10:3000`):
   ```bash
   cp .env.example .env
   ```
3. Inicie o Metro Bundler do Expo:
   ```bash
   npx expo start
   ```
4. Instale o aplicativo **Expo Go** no seu Android (Google Play) ou iPhone (App Store), leia o QR Code exibido no terminal (ou informe manualmente a URL do backend na tela inicial do app).

---

## Como gerar e baixar o APK direto pelo GitHub (sem PC)

O repositório já inclui o workflow `.github/workflows/android-apk.yml`, que compila o APK Android completo (`app-release.apk` com Hermes embutido) nos servidores gratuitos do GitHub Actions:

1. No repositório do GitHub (Settings -> Secrets and variables -> Actions -> **Variables**), crie opcionalmente a variável `EXPO_PUBLIC_API_URL` com a URL do seu servidor (ex.: `https://seu-servidor.sslip.io`).
2. Também é possível informar a URL na hora de rodar: abra a aba **Actions** -> **Gerar APK Android (HUB DE PLATAFORMAS)** -> **Run workflow**, preencha `api_url` se quiser e clique em **Run workflow**.
3. Ao finalizar (cerca de 5 a 10 minutos), você pode baixar o arquivo **`hub-de-plataformas.apk`** diretamente em **Releases** (sem precisar extrair ZIP no celular) ou nos **Artifacts** da execução em **Actions**.

---

## Como apontar para o domínio de produção e gerar APK / AAB Android (EAS Build)

O arquivo `mobile/eas.json` já inclui perfis configurados para APK interno (`preview`) e App Bundle de loja (`production`).

1. Instale a CLI do EAS e faça login na sua conta Expo:
   ```bash
   npm install -g eas-cli
   eas login
   ```
2. Dentro de `/mobile`, vincule o projeto ao EAS (caso seja a primeira vez):
   ```bash
   cd mobile
   eas build:configure
   ```
3. Configure a URL pública do seu servidor em produção (HTTPS por trás do Caddy) em `EXPO_PUBLIC_API_URL`:
   - Pelo painel/CLI de variáveis do EAS:
     ```bash
     eas env:create --environment preview --name EXPO_PUBLIC_API_URL --value https://hub.seudominio.com.br
     eas env:create --environment production --name EXPO_PUBLIC_API_URL --value https://hub.seudominio.com.br
     ```
   - Ou via arquivo `.env` local (sem subir segredos ao Git) durante testes locais.
4. Gere o **APK instalável** diretamente em aparelhos Android (`preview`):
   ```bash
   eas build -p android --profile preview
   ```
5. Gere o **AAB (Android App Bundle)** assinado para publicar na Google Play Store (`production`):
   ```bash
   eas build -p android --profile production
   ```

---

## O que falta para gerar e publicar no iOS (App Store / TestFlight)

O código em `/mobile` utiliza APIs compatíveis com iOS (`react-native-webview`, `expo-secure-store`, `AsyncStorage`), mas builds reais para iPhone/iPad dependem de credenciais e serviços externos da Apple:

1. **Conta Apple Developer ativa** (assinatura anual paga).
2. **Bundle Identifier exclusivo** configurado em `mobile/app.config.ts` (`ios.bundleIdentifier`, substituindo o identificador de exemplo pelo seu domínio reverso).
3. **Certificados e Provisioning Profiles** (gerenciados pelo EAS em `eas credentials -p ios` ou via Xcode em macOS).
4. **Chave APNs (`.p8`)** vinculada ao projeto Expo/EAS caso ative Push Notifications remotas no iOS.
5. **Testes em aparelho/simulador iOS real**, preenchimento de ficha da App Store Connect (política de privacidade e justificativa de uso das WebViews corporativas) e envio via `eas build -p ios --profile production` + `eas submit -p ios`.

---

## Configuração externa necessária para Push Notifications (FCM / APNs)

O backend já possui tabela `push_tokens`, rotas `POST/DELETE /api/notifications/push-token` e envio via Expo Push API (`https://exp.host/--/api/v2/push/send`) controlado pela variável de ambiente `EXPO_PUSH_ENABLED=true`. Enquanto essa integração externa não for configurada, o sistema funciona normalmente com **notificações dentro do aplicativo**.

Para habilitar notificações Push nativas em aparelhos reais:
1. **Projeto Expo / EAS**: vincule o app mobile a um projeto Expo via `eas init` (gerando `extra.eas.projectId` em `app.config.ts`).
2. **Android (FCM v1)**: crie um projeto no Firebase Console, baixe a chave de conta de serviço do Firebase Cloud Messaging e envie no painel do Expo/EAS (`eas credentials -p android`).
3. **iOS (APNs)**: configure uma Apple Developer Account, gere uma chave APNs (`.p8`) e cadastre no Expo/EAS (`eas credentials -p ios`).
4. **Dependência client-side no app**: instale `expo-notifications` e `expo-device` no diretório `/mobile` para obter o `ExpoPushToken[...]` no dispositivo e enviá-lo para `registerDevicePushToken(token)` no `HubContext`.
5. **Backend na VM**: configure no `.env` do servidor:
   ```env
   EXPO_PUSH_ENABLED="true"
   EXPO_PUSH_ACCESS_TOKEN="seu_token_opcional_do_expo"
   ```

---

## Limitações conhecidas
- **Preview web deste ambiente**: este aplicativo mobile utiliza módulos nativos (`react-native-webview`, `expo-secure-store`) e **não executa no preview web** nem foi executado em emulador/aparelho físico dentro deste sandbox.
- **Sites que bloqueiam WebView**: alguns serviços bancários, provedores SSO ou sites com cabeçalhos restritivos (`X-Frame-Options: DENY`, `CSP frame-ancestors 'none'`) ou proteções anti-bot bloqueiam navegadores incorporados; nesses casos, o aplicativo exibe uma mensagem explicativa e oferece o botão **"Abrir no navegador"** para abrir externamente no Chrome/Safari do aparelho.
- **Downloads complexos**: downloads que exijam sessão autenticada por cabeçalhos customizados ou `blob:` dentro de páginas podem não iniciar via `Linking` externo; quando possível, o link direto é encaminhado ao navegador do sistema operacional.
