import { Accountant, AppState, ProviderConfig } from '../types/apex.js';
import { todayIso, uid } from './format.js';

export interface ResolvedDocumentAccountant {
  id: string;
  nome: string;
  crc: string;
  cpf: string;
  cargo: string;
  email: string;
  telefone: string;
}

export const createDefaultAccountantSeed = (provider: ProviderConfig): Accountant => ({
  id: 'contador-padrao-1',
  nome: provider.contador || 'Adenilson de Lima Luna',
  crc: 'CRC/AC 001245/O-9',
  cpf: provider.cpf || '',
  cargo: 'Contador Responsável Técnico',
  email: provider.email || '',
  telefone: provider.contato || '',
  padrao: true,
  ativo: true,
  criadoEm: todayIso(),
});

export const resolveDocumentAccountant = (
  state: Pick<AppState, 'accountants' | 'config'>,
  preferredAccountantId?: string,
): ResolvedDocumentAccountant => {
  const list = Array.isArray(state.accountants) ? state.accountants : [];
  const active = list.filter((a) => a.ativo);

  const match =
    (preferredAccountantId ? active.find((a) => a.id === preferredAccountantId) : undefined) ||
    active.find((a) => a.padrao) ||
    active[0] ||
    (preferredAccountantId ? list.find((a) => a.id === preferredAccountantId) : undefined) ||
    list.find((a) => a.padrao) ||
    list[0];

  if (match) {
    return {
      id: match.id,
      nome: match.nome,
      crc: match.crc || 'CRC em registro',
      cpf: match.cpf || state.config.prest.cpf || '',
      cargo: match.cargo || 'Contador Responsável',
      email: match.email || state.config.prest.email || '',
      telefone: match.telefone || state.config.prest.contato || '',
    };
  }

  return {
    id: 'provider-fallback',
    nome: state.config.prest.contador || 'Contador Responsável',
    crc: 'CRC não informado',
    cpf: state.config.prest.cpf || '',
    cargo: 'Contador Responsável',
    email: state.config.prest.email || '',
    telefone: state.config.prest.contato || '',
  };
};

export const formatAccountantCredential = (acc: {
  nome: string;
  crc?: string;
  cpf?: string;
}): string => {
  const parts = [acc.nome];
  if (acc.crc?.trim()) parts.push(acc.crc.trim());
  if (acc.cpf?.trim()) parts.push(`CPF ${acc.cpf.trim()}`);
  return parts.join(' · ');
};

export const buildAccountantRecord = (input: {
  nome: string;
  crc: string;
  cpf: string;
  cargo?: string;
  email?: string;
  telefone?: string;
  padrao?: boolean;
  ativo?: boolean;
}): Accountant => ({
  id: uid(),
  nome: input.nome.trim(),
  crc: input.crc.trim(),
  cpf: input.cpf.trim(),
  cargo: (input.cargo || '').trim() || 'Contador Responsável',
  email: (input.email || '').trim(),
  telefone: (input.telefone || '').trim(),
  padrao: Boolean(input.padrao),
  ativo: input.ativo !== false,
  criadoEm: todayIso(),
});

export const upsertAccountantList = (
  list: Accountant[],
  record: Accountant,
): Accountant[] => {
  const exists = list.some((a) => a.id === record.id);
  const base = exists ? list.map((a) => (a.id === record.id ? record : a)) : [...list, record];

  if (record.padrao) {
    return base.map((a) => ({
      ...a,
      padrao: a.id === record.id,
      ativo: a.id === record.id ? true : a.ativo,
    }));
  }

  // Ensure at least one active accountant remains marked as default if none are marked
  if (!base.some((a) => a.padrao && a.ativo)) {
    const firstActive = base.find((a) => a.ativo);
    if (firstActive) {
      return base.map((a) => (a.id === firstActive.id ? { ...a, padrao: true } : a));
    }
  }

  return base;
};

export const setDefaultAccountantInList = (
  list: Accountant[],
  accountantId: string,
): Accountant[] =>
  list.map((a) => ({
    ...a,
    padrao: a.id === accountantId,
    ativo: a.id === accountantId ? true : a.ativo,
  }));
