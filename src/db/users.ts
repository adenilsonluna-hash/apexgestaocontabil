import { eq } from 'drizzle-orm';
import { db } from './index.js';
import { companies, users } from './schema.js';

export async function getOrCreateUser(uid: string, email: string, nome?: string) {
  try {
    const result = await db
      .insert(users)
      .values({
        uid,
        email,
        nome: nome || null,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          ...(nome ? { nome } : {}),
        },
      })
      .returning();

    return result[0];
  } catch (error) {
    console.error('Database query failed in getOrCreateUser:', error);
    throw new Error('Failed to resolve authenticated user record.', { cause: error });
  }
}

export async function listCompaniesByUserUid(uid: string) {
  try {
    return await db
      .select({
        id: companies.id,
        externalId: companies.externalId,
        razaoSocial: companies.razaoSocial,
        cnpj: companies.cnpj,
        regimeTributario: companies.regimeTributario,
        cnae: companies.cnae,
        ativo: companies.ativo,
        createdAt: companies.createdAt,
      })
      .from(companies)
      .innerJoin(users, eq(companies.userId, users.id))
      .where(eq(users.uid, uid));
  } catch (error) {
    console.error('Database query failed in listCompaniesByUserUid:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export class TenantOwnershipError extends Error {
  readonly statusCode = 403;
  constructor(message = 'Forbidden: company belongs to another tenant.') {
    super(message);
    this.name = 'TenantOwnershipError';
  }
}

export async function upsertCompanyForUserUid(
  uid: string,
  email: string,
  input: {
    externalId?: string;
    razaoSocial: string;
    cnpj?: string;
    regimeTributario?: string;
    cnae?: string;
    ativo?: boolean;
  },
) {
  try {
    const userRecord = await getOrCreateUser(uid, email);

    if (input.externalId) {
      return await db.transaction(async (tx) => {
        const existingRows = await tx
          .select({ id: companies.id, userId: companies.userId })
          .from(companies)
          .where(eq(companies.externalId, input.externalId!))
          .limit(1);

        if (existingRows.length > 0) {
          if (existingRows[0].userId !== userRecord.id) {
            throw new TenantOwnershipError();
          }
          const updated = await tx
            .update(companies)
            .set({
              razaoSocial: input.razaoSocial,
              cnpj: input.cnpj || null,
              regimeTributario: input.regimeTributario || 'simples_nacional',
              cnae: input.cnae || null,
              ativo: input.ativo ?? true,
              updatedAt: new Date(),
            })
            .where(eq(companies.id, existingRows[0].id))
            .returning();

          return updated[0];
        }

        const inserted = await tx
          .insert(companies)
          .values({
            userId: userRecord.id,
            externalId: input.externalId,
            razaoSocial: input.razaoSocial,
            cnpj: input.cnpj || null,
            regimeTributario: input.regimeTributario || 'simples_nacional',
            cnae: input.cnae || null,
            ativo: input.ativo ?? true,
          })
          .returning();

        return inserted[0];
      });
    }

    const inserted = await db
      .insert(companies)
      .values({
        userId: userRecord.id,
        razaoSocial: input.razaoSocial,
        cnpj: input.cnpj || null,
        regimeTributario: input.regimeTributario || 'simples_nacional',
        cnae: input.cnae || null,
        ativo: input.ativo ?? true,
      })
      .returning();

    return inserted[0];
  } catch (error) {
    if (error instanceof TenantOwnershipError) {
      throw error;
    }
    console.error('Database query failed in upsertCompanyForUserUid:', error);
    throw new Error('Failed to save company record.', { cause: error });
  }
}
