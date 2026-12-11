import { and, asc, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { db } from './index.js';
import {
  accountsPayable,
  accountsReceivable,
  chartAccounts,
  clients,
  companies,
  companyUsers,
  contracts,
  journalEntries,
  journalEntryLines,
  plans,
  users,
} from './schema.js';

async function assertUserHasEmpresaAccess(uid: string, empresaId: number): Promise<void> {
  const cleanUid = String(uid || '').trim();
  if (!cleanUid) {
    throw new Error('Unauthorized: missing authenticated user identifier.');
  }
  if (!Number.isInteger(empresaId) || empresaId <= 0) {
    throw new Error('Forbidden: valid positive empresaId is required for all tenant operations.');
  }

  const owned = await db
    .select({ id: companies.id })
    .from(companies)
    .innerJoin(users, eq(companies.userId, users.id))
    .where(and(eq(companies.id, empresaId), eq(users.uid, cleanUid)))
    .limit(1);

  if (owned.length > 0) return;

  const member = await db
    .select({ id: companyUsers.id })
    .from(companyUsers)
    .innerJoin(users, eq(companyUsers.usuarioId, users.id))
    .where(
      and(
        eq(companyUsers.empresaId, empresaId),
        eq(users.uid, uid),
        eq(companyUsers.ativo, true),
      ),
    )
    .limit(1);

  if (member.length === 0) {
    throw new Error('Forbidden: user does not belong to this tenant company.');
  }
}

export async function listClientesByEmpresa(uid: string, empresaId: number) {
  try {
    await assertUserHasEmpresaAccess(uid, empresaId);
    return await db
      .select()
      .from(clients)
      .where(eq(clients.empresaId, empresaId))
      .orderBy(asc(clients.nome));
  } catch (error) {
    console.error('Database query failed in listClientesByEmpresa:', error);
    throw new Error('Failed to load tenant clients.', { cause: error });
  }
}

export async function listPlanosByEmpresa(uid: string, empresaId: number) {
  try {
    await assertUserHasEmpresaAccess(uid, empresaId);
    return await db
      .select()
      .from(plans)
      .where(eq(plans.empresaId, empresaId))
      .orderBy(asc(plans.nome));
  } catch (error) {
    console.error('Database query failed in listPlanosByEmpresa:', error);
    throw new Error('Failed to load tenant plans.', { cause: error });
  }
}

export async function listContratosByEmpresa(uid: string, empresaId: number) {
  try {
    await assertUserHasEmpresaAccess(uid, empresaId);
    return await db
      .select()
      .from(contracts)
      .where(eq(contracts.empresaId, empresaId))
      .orderBy(desc(contracts.createdAt));
  } catch (error) {
    console.error('Database query failed in listContratosByEmpresa:', error);
    throw new Error('Failed to load tenant contracts.', { cause: error });
  }
}

export async function listContasReceberByEmpresa(uid: string, empresaId: number) {
  try {
    await assertUserHasEmpresaAccess(uid, empresaId);
    return await db
      .select()
      .from(accountsReceivable)
      .where(eq(accountsReceivable.empresaId, empresaId))
      .orderBy(asc(accountsReceivable.venc));
  } catch (error) {
    console.error('Database query failed in listContasReceberByEmpresa:', error);
    throw new Error('Failed to load tenant receivables.', { cause: error });
  }
}

export async function listContasPagarByEmpresa(uid: string, empresaId: number) {
  try {
    await assertUserHasEmpresaAccess(uid, empresaId);
    return await db
      .select()
      .from(accountsPayable)
      .where(eq(accountsPayable.empresaId, empresaId))
      .orderBy(asc(accountsPayable.venc));
  } catch (error) {
    console.error('Database query failed in listContasPagarByEmpresa:', error);
    throw new Error('Failed to load tenant payables.', { cause: error });
  }
}

export interface BalancedJournalLineInput {
  accountId: number;
  tipo: 'D' | 'C';
  valorCents: number;
}

export async function createBalancedJournalEntryTransactional(
  uid: string,
  empresaId: number,
  input: {
    data: string;
    numero?: string;
    historico: string;
    documentoRef?: string;
    origem?: string;
    lines: BalancedJournalLineInput[];
  },
) {
  await assertUserHasEmpresaAccess(uid, empresaId);

  if (!Array.isArray(input.lines) || input.lines.length < 2) {
    throw new Error('Um lançamento contábil exige ao menos duas linhas (débito e crédito).');
  }

  let totalDebit = 0;
  let totalCredit = 0;
  for (const line of input.lines) {
    const cents = Math.round(Number(line.valorCents || 0));
    if (!Number.isInteger(cents) || cents <= 0) {
      throw new Error('Todas as linhas do lançamento devem possuir valor positivo em centavos.');
    }
    if (line.tipo === 'D') totalDebit += cents;
    else if (line.tipo === 'C') totalCredit += cents;
    else throw new Error('Tipo de partida inválido; informe D (débito) ou C (crédito).');
  }

  if (totalDebit <= 0 || totalDebit !== totalCredit) {
    throw new Error('Lançamento desbalanceado: total de débitos deve igualar total de créditos.');
  }

  return await db.transaction(async (tx) => {
    const userRows = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.uid, uid))
      .limit(1);
    if (userRows.length === 0) {
      throw new Error('Usuário autenticado não localizado para gravação contábil.');
    }

    const uniqueAccountIds = [...new Set(input.lines.map((line) => Number(line.accountId)))];
    if (uniqueAccountIds.some((id) => !Number.isInteger(id) || id <= 0)) {
      throw new Error('Conta contábil inválida informada nas linhas do lançamento.');
    }
    const allowedAccounts = await tx
      .select({ id: chartAccounts.id })
      .from(chartAccounts)
      .where(
        and(
          inArray(chartAccounts.id, uniqueAccountIds),
          or(eq(chartAccounts.companyId, empresaId), isNull(chartAccounts.companyId)),
        ),
      );
    if (allowedAccounts.length !== uniqueAccountIds.length) {
      throw new Error(
        'Forbidden: uma ou mais contas contábeis não pertencem à empresa selecionada.',
      );
    }

    const [entry] = await tx
      .insert(journalEntries)
      .values({
        companyId: empresaId,
        userId: userRows[0].id,
        data: input.data,
        numero: input.numero || null,
        historico: input.historico.trim(),
        documentoRef: input.documentoRef || null,
        origem: input.origem || 'manual',
      })
      .returning();

    await tx.insert(journalEntryLines).values(
      input.lines.map((line) => ({
        entryId: entry.id,
        accountId: line.accountId,
        tipo: line.tipo,
        valorCents: Math.round(line.valorCents),
      })),
    );

    return entry;
  });
}
