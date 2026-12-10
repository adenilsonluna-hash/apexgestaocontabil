import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// ============================================================================
// Módulo de Gestão de Empresas & Multitenancy (Empresa, Usuario, EmpresaUsuario)
// ============================================================================

export const companies = pgTable('companies', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull(),
  externalId: text('external_id').unique(),
  razaoSocial: text('razao_social').notNull(),
  nomeFantasia: text('nome_fantasia'),
  cnpj: text('cnpj'),
  inscricaoEstadual: text('inscricao_estadual'),
  inscricaoMunicipal: text('inscricao_municipal'),
  regimeTributario: text('regime_tributario').notNull().default('simples_nacional'),
  cnae: text('cnae'),
  email: text('email'),
  telefone: text('telefone'),
  endereco: text('endereco'),
  cidade: text('cidade'),
  uf: text('uf'),
  planoAssinatura: text('plano_assinatura'),
  ativo: boolean('ativo').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  empresaId: integer('empresa_id').references(() => companies.id, {
    onDelete: 'set null',
  }),
  email: text('email').notNull(),
  nome: text('nome'),
  docTipo: text('doc_tipo'),
  documento: text('documento'),
  cargo: text('cargo'),
  crc: text('crc'),
  papel: text('papel').notNull().default('admin'),
  ativo: boolean('ativo').notNull().default(true),
  permissoesJson: jsonb('permissoes_json'),
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const companyUsers = pgTable(
  'company_users',
  {
    id: serial('id').primaryKey(),
    empresaId: integer('empresa_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    usuarioId: integer('usuario_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    papel: text('papel').notNull().default('contador'),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [
    uniqueIndex('company_users_empresa_usuario_uidx').on(
      table.empresaId,
      table.usuarioId,
    ),
  ],
);

// ============================================================================
// Cadastros & Financeiro Multitenant (Cliente, Plano, Contrato, ContaReceber, ContaPagar)
// ============================================================================

export const clients = pgTable(
  'clients',
  {
    id: serial('id').primaryKey(),
    empresaId: integer('empresa_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    externalId: text('external_id'),
    nome: text('nome').notNull(),
    doc: text('doc'),
    tel: text('tel'),
    email: text('email'),
    end: text('end'),
    obs: text('obs'),
    regime: text('regime').notNull().default('simples_nacional'),
    cnae: text('cnae'),
    status: text('status').notNull().default('ativo'),
    portalAtivo: boolean('portal_ativo').notNull().default(false),
    portalToken: text('portal_token'),
    portalPermissoes: jsonb('portal_permissoes'),
    driveFolderJson: jsonb('drive_folder_json'),
    brandJson: jsonb('brand_json'),
    modelo: boolean('modelo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    index('clients_empresa_idx').on(table.empresaId),
    uniqueIndex('clients_empresa_external_uidx').on(table.empresaId, table.externalId),
  ],
);

export const plans = pgTable(
  'plans',
  {
    id: serial('id').primaryKey(),
    empresaId: integer('empresa_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    externalId: text('external_id'),
    nome: text('nome').notNull(),
    desc: text('desc'),
    precosJson: jsonb('precos_json').notNull(),
    ativo: boolean('ativo').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    index('plans_empresa_idx').on(table.empresaId),
    uniqueIndex('plans_empresa_external_uidx').on(table.empresaId, table.externalId),
  ],
);

export const contracts = pgTable(
  'contracts',
  {
    id: serial('id').primaryKey(),
    empresaId: integer('empresa_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    clienteId: integer('cliente_id')
      .references(() => clients.id, { onDelete: 'cascade' })
      .notNull(),
    planoId: integer('plano_id').references(() => plans.id, {
      onDelete: 'set null',
    }),
    externalId: text('external_id'),
    desc: text('desc').notNull(),
    valorCents: integer('valor_cents').notNull(),
    diaVencimento: integer('dia_vencimento').notNull(),
    dataFim: text('data_fim'),
    ativo: boolean('ativo').notNull().default(true),
    modelo: boolean('modelo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    index('contracts_empresa_idx').on(table.empresaId),
    index('contracts_cliente_idx').on(table.clienteId),
    uniqueIndex('contracts_empresa_external_uidx').on(table.empresaId, table.externalId),
  ],
);

export const accountsReceivable = pgTable(
  'contas_receber',
  {
    id: serial('id').primaryKey(),
    empresaId: integer('empresa_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    clienteId: integer('cliente_id').references(() => clients.id, {
      onDelete: 'set null',
    }),
    contratoId: integer('contrato_id').references(() => contracts.id, {
      onDelete: 'set null',
    }),
    externalId: text('external_id'),
    desc: text('desc').notNull(),
    valorCents: integer('valor_cents').notNull(),
    venc: text('venc').notNull(),
    pagoEm: text('pago_em'),
    forma: text('forma'),
    avulsoPagadorJson: jsonb('avulso_pagador_json'),
    reciboNumero: text('recibo_numero'),
    reciboObs: text('recibo_obs'),
    reciboDoc: text('recibo_doc'),
    baixasJson: jsonb('baixas_json'),
    modelo: boolean('modelo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    index('contas_receber_empresa_idx').on(table.empresaId),
    index('contas_receber_venc_idx').on(table.empresaId, table.venc),
    uniqueIndex('contas_receber_empresa_external_uidx').on(table.empresaId, table.externalId),
  ],
);

export const accountsPayable = pgTable(
  'contas_pagar',
  {
    id: serial('id').primaryKey(),
    empresaId: integer('empresa_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    externalId: text('external_id'),
    desc: text('desc').notNull(),
    fornecedor: text('fornecedor'),
    categoria: text('categoria'),
    valorCents: integer('valor_cents').notNull(),
    venc: text('venc').notNull(),
    pagoEm: text('pago_em'),
    forma: text('forma'),
    reciboNumero: text('recibo_numero'),
    reciboObs: text('recibo_obs'),
    reciboDoc: text('recibo_doc'),
    baixasJson: jsonb('baixas_json'),
    modelo: boolean('modelo').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow(),
    updatedAt: timestamp('updated_at').defaultNow(),
  },
  (table) => [
    index('contas_pagar_empresa_idx').on(table.empresaId),
    index('contas_pagar_venc_idx').on(table.empresaId, table.venc),
    uniqueIndex('contas_pagar_empresa_external_uidx').on(table.empresaId, table.externalId),
  ],
);

// ============================================================================
// Núcleo Contábil & Fiscal (Plano de Contas, Partidas Dobradas, Notas XML)
// ============================================================================

export const chartAccounts = pgTable(
  'chart_accounts',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id').references(() => companies.id, { onDelete: 'cascade' }),
    codigo: text('codigo').notNull(),
    nome: text('nome').notNull(),
    grupo: text('grupo').notNull(),
    natureza: text('natureza').notNull(),
    analitica: boolean('analitica').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [
    index('chart_accounts_company_idx').on(table.companyId),
    uniqueIndex('chart_accounts_company_codigo_uidx').on(table.companyId, table.codigo),
  ],
);

export const journalEntries = pgTable(
  'journal_entries',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'restrict' })
      .notNull(),
    data: text('data').notNull(),
    numero: text('numero'),
    historico: text('historico').notNull(),
    documentoRef: text('documento_ref'),
    origem: text('origem').notNull().default('manual'),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [
    index('journal_entries_company_idx').on(table.companyId),
    index('journal_entries_company_data_idx').on(table.companyId, table.data),
  ],
);

export const journalEntryLines = pgTable(
  'journal_entry_lines',
  {
    id: serial('id').primaryKey(),
    entryId: integer('entry_id')
      .references(() => journalEntries.id, { onDelete: 'cascade' })
      .notNull(),
    accountId: integer('account_id')
      .references(() => chartAccounts.id, { onDelete: 'restrict' })
      .notNull(),
    tipo: text('tipo').notNull(),
    valorCents: integer('valor_cents').notNull(),
  },
  (table) => [
    index('journal_entry_lines_entry_idx').on(table.entryId),
    index('journal_entry_lines_account_idx').on(table.accountId),
  ],
);

export const fiscalInvoices = pgTable(
  'fiscal_invoices',
  {
    id: serial('id').primaryKey(),
    companyId: integer('company_id')
      .references(() => companies.id, { onDelete: 'cascade' })
      .notNull(),
    modeloXml: text('modelo_xml').notNull(),
    direcao: text('direcao').notNull(),
    numero: text('numero').notNull(),
    chaveAcesso: text('chave_acesso'),
    dataEmissao: text('data_emissao').notNull(),
    competencia: text('competencia').notNull(),
    valorTotalCents: integer('valor_total_cents').notNull(),
    totalTributosCents: integer('total_tributos_cents').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (table) => [
    index('fiscal_invoices_company_idx').on(table.companyId),
    index('fiscal_invoices_company_comp_idx').on(table.companyId, table.competencia),
    uniqueIndex('fiscal_invoices_company_chave_uidx').on(table.companyId, table.chaveAcesso),
  ],
);

// ============================================================================
// Relações Drizzle ORM
// ============================================================================

export const usersRelations = relations(users, ({ one, many }) => ({
  primaryCompany: one(companies, {
    fields: [users.empresaId],
    references: [companies.id],
  }),
  companyMemberships: many(companyUsers),
  journalEntries: many(journalEntries),
}));

export const companiesRelations = relations(companies, ({ many }) => ({
  members: many(companyUsers),
  clients: many(clients),
  plans: many(plans),
  contracts: many(contracts),
  accountsReceivable: many(accountsReceivable),
  accountsPayable: many(accountsPayable),
  chartAccounts: many(chartAccounts),
  journalEntries: many(journalEntries),
  fiscalInvoices: many(fiscalInvoices),
}));

export const companyUsersRelations = relations(companyUsers, ({ one }) => ({
  empresa: one(companies, {
    fields: [companyUsers.empresaId],
    references: [companies.id],
  }),
  usuario: one(users, {
    fields: [companyUsers.usuarioId],
    references: [users.id],
  }),
}));

export const clientsRelations = relations(clients, ({ one, many }) => ({
  empresa: one(companies, {
    fields: [clients.empresaId],
    references: [companies.id],
  }),
  contracts: many(contracts),
  accountsReceivable: many(accountsReceivable),
}));

export const plansRelations = relations(plans, ({ one, many }) => ({
  empresa: one(companies, {
    fields: [plans.empresaId],
    references: [companies.id],
  }),
  contracts: many(contracts),
}));

export const contractsRelations = relations(contracts, ({ one, many }) => ({
  empresa: one(companies, {
    fields: [contracts.empresaId],
    references: [companies.id],
  }),
  cliente: one(clients, {
    fields: [contracts.clienteId],
    references: [clients.id],
  }),
  plano: one(plans, {
    fields: [contracts.planoId],
    references: [plans.id],
  }),
  accountsReceivable: many(accountsReceivable),
}));

export const accountsReceivableRelations = relations(accountsReceivable, ({ one }) => ({
  empresa: one(companies, {
    fields: [accountsReceivable.empresaId],
    references: [companies.id],
  }),
  cliente: one(clients, {
    fields: [accountsReceivable.clienteId],
    references: [clients.id],
  }),
  contrato: one(contracts, {
    fields: [accountsReceivable.contratoId],
    references: [contracts.id],
  }),
}));

export const accountsPayableRelations = relations(accountsPayable, ({ one }) => ({
  empresa: one(companies, {
    fields: [accountsPayable.empresaId],
    references: [companies.id],
  }),
}));

export const chartAccountsRelations = relations(chartAccounts, ({ one, many }) => ({
  company: one(companies, {
    fields: [chartAccounts.companyId],
    references: [companies.id],
  }),
  entryLines: many(journalEntryLines),
}));

export const journalEntriesRelations = relations(journalEntries, ({ one, many }) => ({
  company: one(companies, {
    fields: [journalEntries.companyId],
    references: [companies.id],
  }),
  author: one(users, {
    fields: [journalEntries.userId],
    references: [users.id],
  }),
  lines: many(journalEntryLines),
}));

export const journalEntryLinesRelations = relations(journalEntryLines, ({ one }) => ({
  entry: one(journalEntries, {
    fields: [journalEntryLines.entryId],
    references: [journalEntries.id],
  }),
  account: one(chartAccounts, {
    fields: [journalEntryLines.accountId],
    references: [chartAccounts.id],
  }),
}));

export const fiscalInvoicesRelations = relations(fiscalInvoices, ({ one }) => ({
  company: one(companies, {
    fields: [fiscalInvoices.companyId],
    references: [companies.id],
  }),
}));

// ============================================================================
// Central de Atualizações & Inteligência (Artigos RSS e Vídeos YouTube)
// ============================================================================

export const intelligenceItems = pgTable(
  'intelligence_items',
  {
    id: serial('id').primaryKey(),
    mediaType: text('media_type').notNull(), // 'artigo' | 'video'
    title: text('title').notNull(),
    summary: text('summary').notNull().default(''),
    url: text('url').notNull(),
    thumbnailUrl: text('thumbnail_url'),
    sourceName: text('source_name').notNull(),
    sourceFeed: text('source_feed').notNull(),
    primaryCategory: text('primary_category').notNull(),
    tagsJson: jsonb('tags_json').$type<string[]>().notNull().default([]),
    youtubeVideoId: text('youtube_video_id'),
    duration: text('duration'),
    accessCount: integer('access_count').notNull().default(0),
    lastAccessedAt: timestamp('last_accessed_at', { withTimezone: true }),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull(),
    collectedAt: timestamp('collected_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('intelligence_items_url_uidx').on(table.url),
    index('intelligence_items_published_idx').on(table.publishedAt),
    index('intelligence_items_category_media_idx').on(table.primaryCategory, table.mediaType),
    index('intelligence_items_access_idx').on(table.accessCount),
  ],
);

export const intelligenceSyncRuns = pgTable('intelligence_sync_runs', {
  id: serial('id').primaryKey(),
  trigger: text('trigger').notNull().default('cron'),
  status: text('status').notNull().default('sucesso'),
  articlesFetched: integer('articles_fetched').notNull().default(0),
  videosFetched: integer('videos_fetched').notNull().default(0),
  insertedCount: integer('inserted_count').notNull().default(0),
  skippedDuplicates: integer('skipped_duplicates').notNull().default(0),
  youtubeSource: text('youtube_source').notNull().default('youtube_rss'),
  notes: text('notes'),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }).defaultNow().notNull(),
});

// ============================================================================
// Governança, Permissões Granulares por Empresa e Auditoria LGPD
// ============================================================================

export const companyAccessPolicies = pgTable(
  'company_access_policies',
  {
    id: serial('id').primaryKey(),
    clientExternalId: text('client_external_id').notNull(),
    clientName: text('client_name').notNull().default(''),
    portalEnabled: boolean('portal_enabled').notNull().default(true),
    status: text('status').notNull().default('ativo'),
    modulesJson: jsonb('modules_json').$type<Record<string, boolean>>().notNull(),
    actionsJson: jsonb('actions_json').$type<Record<string, boolean>>().notNull(),
    moduleActionsJson: jsonb('module_actions_json')
      .$type<Record<string, Record<string, boolean>>>()
      .notNull()
      .default({}),
    updatedBy: text('updated_by').notNull().default('Administrador'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('company_access_policies_client_uidx').on(table.clientExternalId)],
);

export const governanceAuditLogs = pgTable(
  'governance_audit_logs',
  {
    id: serial('id').primaryKey(),
    clientExternalId: text('client_external_id'),
    actorName: text('actor_name').notNull(),
    actorRole: text('actor_role').notNull().default('admin'),
    action: text('action').notNull(),
    moduleKey: text('module_key'),
    visibility: text('visibility'),
    detailsJson: jsonb('details_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('governance_audit_logs_client_idx').on(table.clientExternalId),
    index('governance_audit_logs_created_idx').on(table.createdAt),
  ],
);

// Tipagens de domínio equivalentes aos modelos solicitados
export type Empresa = typeof companies.$inferSelect;
export type NovaEmpresa = typeof companies.$inferInsert;
export type Usuario = typeof users.$inferSelect;
export type NovoUsuario = typeof users.$inferInsert;
export type EmpresaUsuario = typeof companyUsers.$inferSelect;
export type Cliente = typeof clients.$inferSelect;
export type NovoCliente = typeof clients.$inferInsert;
export type Plano = typeof plans.$inferSelect;
export type NovoPlano = typeof plans.$inferInsert;
export type Contrato = typeof contracts.$inferSelect;
export type NovoContrato = typeof contracts.$inferInsert;
export type ContaReceber = typeof accountsReceivable.$inferSelect;
export type NovaContaReceber = typeof accountsReceivable.$inferInsert;
export type ContaPagar = typeof accountsPayable.$inferSelect;
export type NovaContaPagar = typeof accountsPayable.$inferInsert;
export type IntelligenceItemRow = typeof intelligenceItems.$inferSelect;
export type NewIntelligenceItemRow = typeof intelligenceItems.$inferInsert;
export type IntelligenceSyncRunRow = typeof intelligenceSyncRuns.$inferSelect;
export type CompanyAccessPolicyRow = typeof companyAccessPolicies.$inferSelect;
export type GovernanceAuditLogRow = typeof governanceAuditLogs.$inferSelect;
