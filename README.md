# APEX Gestão Contábil Inteligente

Sistema completo de gestão contábil, financeira, fiscal, departamento pessoal, contratos, certidões, assinatura digital, CRM e Área do Cliente da **APEX Inteligência Empresarial Ltda.**

## Stack Técnica

- **Frontend:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 (code splitting por módulo e chunks de fornecedores otimizados)
- **Backend Local / VPS:** Node.js + Express (`server.ts` → `src/server/createApiApp.ts`)
- **Backend Serverless (Vercel):** Catch-all Express handler em `api/[...route].ts`
- **Banco de Dados Relacional (Opcional/Persistência Externa):** PostgreSQL + Drizzle ORM (`src/db/schema.ts`, compatível com Neon, Supabase, Vercel Postgres ou Cloud SQL via `DATABASE_URL`)
- **PDF & Relatórios:** Motor unificado (`src/utils/unifiedReportEngine.ts`, `jsPDF`, `pdf-lib`, `pdfjs-dist`, exportação `.xlsx` com higienização contra injeção de fórmulas)
- **Testes:** Node Built-in Test Runner (`node:test`) via `tsx`

---

## Instalação e Execução Local

### Pré-requisitos
- Node.js **20+** (recomendado Node.js 22 LTS)
- `npm` ou `bun`

### Passos

```bash
# 1. Instalar dependências
npm install

# 2. Criar arquivo de variáveis de ambiente local (nunca commitar o .env)
cp .env.example .env

# 3. Iniciar servidor de desenvolvimento (Frontend + API na porta 3000)
npm run dev
```

Acesse: `http://localhost:3000` (health check em `http://localhost:3000/api/health`).

### Comandos Disponíveis

| Comando | Descrição |
|---|---|
| `npm run dev` | Inicia Express + Vite dev middleware na porta `3000` |
| `npm run build` | Gera build de produção otimizado em `dist/` |
| `npm run lint` | Verifica tipagem TypeScript (`tsc --noEmit`) |
| `npm run start` | Inicia o servidor em modo produção (`server.ts`) |
| `npx tsx --test src/server/*.test.ts src/utils/*.test.ts` | Executa toda a suíte de testes automatizados |

---

## Configuração do Banco de Dados (PostgreSQL Externo)

Para persistência relacional em produção na Vercel (sem depender do Google Cloud), utilize um PostgreSQL gerenciado compatível (ex.: **Neon** ou **Supabase** em plano gratuito):

1. Configure `DATABASE_URL` no painel da Vercel (ex.: `postgresql://usuario:senha@host/banco?sslmode=require`).
2. Para aplicar o schema Drizzle (`src/db/schema.ts`) no banco configurado:

```bash
npx drizzle-kit push --config=src/db/drizzle.config.ts
```

> **Nota sobre isolamento multitenant:** Todas as tabelas possuem chaves estrangeiras por empresa (`empresa_id`/`company_id`), índices compostos de desempenho e restrições de unicidade por `(empresa_id, external_id)` para evitar duplicidades em retentativas.

---

## Variáveis de Ambiente

Consulte `.env.example` para a lista completa. Principais variáveis para produção na Vercel:

| Variável | Obrigatória? | Finalidade |
|---|---|---|
| `DATABASE_URL` | Recomendada (produção) | Conexão PostgreSQL externa (Neon / Supabase / Vercel Postgres) |
| `GEMINI_API_KEY` | Opcional (recursos IA) | Auditoria trabalhista IA, criação por voz e copiloto CRM |
| `CERT_VAULT_SECRET` | Recomendada se usar A1 | Chave de criptografia AES-256-GCM para certificados A1 no cofre |
| `API_VAULT_SECRET` | Recomendada se usar APIs | Chave de criptografia para credenciais SERPRO/Infosimples |
| `CRON_SECRET` | Opcional (Vercel Cron) | Segredo enviado automaticamente pelo Vercel Cron diário |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Opcional | Verificação server-side de tokens Firebase em `/api/companies` |
| `INFOSIMPLES_API_TOKEN` / `SERPRO_CONSUMER_KEY` | Opcional | Emissão automatizada de certidões oficiais |
| `ESOCIAL_WEBSERVICE_URL` / `ESOCIAL_WEBSERVICE_TOKEN` | Opcional | Integração oficial com gateway eSocial |

> **Segurança:** nunca versione `.env`, chaves privadas, certificados `.pfx`/`.p12` ou backups reais de clientes no GitHub.

---

## Implantação no GitHub + Vercel (Plano Gratuito / Hobby)

1. Envie o repositório para o **GitHub** (verifique com `git status` que `.env`, `.data/`, `dist/` e certificados estão ignorados pelo `.gitignore`).
2. Acesse [vercel.com/new](https://vercel.com/new) e importe o repositório do GitHub.
3. A Vercel detectará automaticamente `vercel.json`:
   - **Framework:** `Vite`
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
   - **API Serverless:** `api/[...route].ts`
   - **Cron Diário (compatível com Hobby Free):** `0 8 * * *` em `/api/intelligence/cron/trigger`
4. Adicione as variáveis de ambiente desejadas em **Settings → Environment Variables** e clique em **Deploy**.

### Limites Reais da Vercel Hobby (Gratuito) e Recursos que Exigem Infraestrutura Externa

- **Armazenamento efêmero (`/tmp`):** Funções serverless da Vercel possuem sistema de arquivos somente leitura na raiz e `/tmp` temporário. Certificados A1, anexos e backups de longo prazo **não** devem depender apenas de `/tmp`; utilize armazenamento externo persistente (Google Drive integrado no sistema, S3/R2 ou PostgreSQL externo via `DATABASE_URL`).
- **Limite de payload (4,5 MB):** A Vercel limita requisições HTTP serverless a **4,5 MB**. O backend já ajusta automaticamente o limite JSON para `4mb` em ambiente serverless; uploads maiores de PDFs/anexos permanecem processados no navegador (IndexedDB + Google Drive).
- **WhatsApp QR (Baileys nativo):** Conexões WebSocket contínuas não permanecem abertas em funções serverless efêmeras. Em produção na Vercel, utilize o modo **Evolution API externa** já integrado no módulo CRM (hospedando a Evolution API em um servidor externo/VPS).
- **Cron diário:** O plano Hobby da Vercel permite execuções de cron **1 vez por dia** (`0 8 * * *`). Para agendamentos em intervalos menores (ex.: a cada 2 horas), utilize um agendador externo (ex.: GitHub Actions / cron-job.org chamando `/api/intelligence/cron/trigger` com `INTELLIGENCE_CRON_SECRET`) ou plano Vercel Pro.
