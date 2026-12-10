import { Client, Contract } from '../types/apex';
import { onlyDigits } from './brDocuments';
import { compareEntityCodes, matchesEntityCodeFilter } from './entityCodes';
import { ClientComputedInfo } from './finance';
import { TAX_REGIME_LABELS } from './regimeObligations';

export type ClientQuickPreset =
  | 'todos'
  | 'ativos'
  | 'atraso'
  | 'implantacao'
  | 'portal'
  | 'inativos';

export type ClientSortKey = 'codigo' | 'nome' | 'aberto' | 'atraso' | 'venc';

export interface ClientWithComputedMeta {
  client: Client;
  info: ClientComputedInfo;
  kind: 'cnpj' | 'cpf';
}

export interface ClientFilterCriteria {
  codeFilter: string;
  searchQ: string;
  personTypeFilter: '' | 'cnpj' | 'cpf';
  sitFilter: string;
  statusFilter: '' | 'ativo' | 'em_implantacao' | 'inativo';
  regimeFilter: string;
  planFilter: string;
  portalFilter: '' | '1' | '0';
  responsibleFilter: string;
  driveFilter: '' | '1' | '0';
  openMin: string;
  openMax: string;
  nextFrom: string;
  nextTo: string;
  sortBy: ClientSortKey;
}

export const DEFAULT_CLIENT_FILTERS: ClientFilterCriteria = {
  codeFilter: '',
  searchQ: '',
  personTypeFilter: '',
  sitFilter: '',
  statusFilter: '',
  regimeFilter: '',
  planFilter: '',
  portalFilter: '',
  responsibleFilter: '',
  driveFilter: '',
  openMin: '',
  openMax: '',
  nextFrom: '',
  nextTo: '',
  sortBy: 'codigo',
};

export const countAdvancedClientFilters = (criteria: ClientFilterCriteria): number => {
  let count = 0;
  if (criteria.statusFilter) count += 1;
  if (criteria.planFilter) count += 1;
  if (criteria.portalFilter) count += 1;
  if (criteria.responsibleFilter) count += 1;
  if (criteria.driveFilter) count += 1;
  if (criteria.openMin.trim()) count += 1;
  if (criteria.openMax.trim()) count += 1;
  if (criteria.nextFrom) count += 1;
  if (criteria.nextTo) count += 1;
  return count;
};

export const countActiveClientFilters = (criteria: ClientFilterCriteria): number => {
  let count = countAdvancedClientFilters(criteria);
  if (criteria.codeFilter.trim()) count += 1;
  if (criteria.searchQ.trim()) count += 1;
  if (criteria.personTypeFilter) count += 1;
  if (criteria.sitFilter) count += 1;
  if (criteria.regimeFilter) count += 1;
  return count;
};

export const detectActiveQuickPreset = (
  criteria: ClientFilterCriteria,
): ClientQuickPreset | null => {
  const hasOther =
    Boolean(criteria.codeFilter.trim()) ||
    Boolean(criteria.searchQ.trim()) ||
    Boolean(criteria.personTypeFilter) ||
    Boolean(criteria.regimeFilter) ||
    Boolean(criteria.planFilter) ||
    Boolean(criteria.responsibleFilter) ||
    Boolean(criteria.driveFilter) ||
    Boolean(criteria.openMin.trim()) ||
    Boolean(criteria.openMax.trim()) ||
    Boolean(criteria.nextFrom) ||
    Boolean(criteria.nextTo);

  if (hasOther) return null;

  if (!criteria.sitFilter && !criteria.statusFilter && !criteria.portalFilter) {
    return 'todos';
  }
  if (criteria.statusFilter === 'ativo' && !criteria.sitFilter && !criteria.portalFilter) {
    return 'ativos';
  }
  if (criteria.sitFilter === 'atraso' && !criteria.statusFilter && !criteria.portalFilter) {
    return 'atraso';
  }
  if (criteria.statusFilter === 'em_implantacao' && !criteria.sitFilter && !criteria.portalFilter) {
    return 'implantacao';
  }
  if (criteria.portalFilter === '1' && !criteria.sitFilter && !criteria.statusFilter) {
    return 'portal';
  }
  if (criteria.statusFilter === 'inativo' && !criteria.sitFilter && !criteria.portalFilter) {
    return 'inativos';
  }
  return null;
};

export const computeClientQuickCounts = (
  items: ClientWithComputedMeta[],
): Record<ClientQuickPreset, number> => ({
  todos: items.length,
  ativos: items.filter(({ client }) => (client.st || 'ativo') === 'ativo').length,
  atraso: items.filter(({ info }) => info.sit === 'atraso').length,
  implantacao: items.filter(({ client }) => client.st === 'em_implantacao').length,
  portal: items.filter(({ info }) => info.acesso).length,
  inativos: items.filter(({ client }) => client.st === 'inativo').length,
});

export const extractUniqueResponsibles = (clients: Client[]): string[] => {
  const set = new Set<string>();
  for (const client of clients) {
    const resp = (client.responsavelContabil || '').trim();
    if (resp) set.add(resp);
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
};

export const filterAndSortClients = (
  items: ClientWithComputedMeta[],
  contracts: Contract[],
  criteria: ClientFilterCriteria,
): ClientWithComputedMeta[] => {
  const qLower = criteria.searchQ.trim().toLowerCase();
  const qDigits = onlyDigits(criteria.searchQ);

  return items
    .filter(({ client, info, kind }) => {
      const clientRegime = client.regime || 'simples_nacional';
      const clientStatus = client.st || 'ativo';

      if (criteria.codeFilter.trim() && !matchesEntityCodeFilter(client.codigo, criteria.codeFilter)) {
        return false;
      }
      if (criteria.personTypeFilter && kind !== criteria.personTypeFilter) {
        return false;
      }
      if (criteria.statusFilter && clientStatus !== criteria.statusFilter) {
        return false;
      }
      if (qLower) {
        const matchesCode = matchesEntityCodeFilter(client.codigo, criteria.searchQ);
        const hay = [
          client.codigo || '',
          client.nome,
          client.doc || '',
          onlyDigits(client.doc),
          client.cnae || '',
          TAX_REGIME_LABELS[clientRegime],
          client.email || '',
          client.tel || '',
          onlyDigits(client.tel),
          client.responsavelContabil || '',
          client.enderecoDetalhado?.cidade || '',
          client.enderecoDetalhado?.uf || '',
          client.end || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!matchesCode && !hay.includes(qLower) && (!qDigits || !hay.includes(qDigits))) {
          return false;
        }
      }
      if (criteria.sitFilter && info.sit !== criteria.sitFilter) {
        return false;
      }
      if (criteria.regimeFilter && clientRegime !== criteria.regimeFilter) {
        return false;
      }
      if (criteria.planFilter) {
        if (criteria.planFilter === '__none__') {
          const hasAnyPlan = contracts.some((m) => m.cli === client.id);
          if (hasAnyPlan) return false;
        } else {
          const hasPlan = contracts.some((m) => m.cli === client.id && m.pl === criteria.planFilter);
          if (!hasPlan) return false;
        }
      }
      if (criteria.portalFilter === '1' && !info.acesso) return false;
      if (criteria.portalFilter === '0' && info.acesso) return false;

      if (criteria.responsibleFilter) {
        const resp = (client.responsavelContabil || '').trim();
        if (criteria.responsibleFilter === '__none__') {
          if (resp) return false;
        } else if (resp !== criteria.responsibleFilter) {
          return false;
        }
      }

      if (criteria.driveFilter === '1' && !client.driveFolder) return false;
      if (criteria.driveFilter === '0' && client.driveFolder) return false;

      if (criteria.openMin.trim() && info.aberto < Number(criteria.openMin)) return false;
      if (criteria.openMax.trim() && info.aberto > Number(criteria.openMax)) return false;
      if (criteria.nextFrom && (!info.nextDueDate || info.nextDueDate < criteria.nextFrom)) {
        return false;
      }
      if (criteria.nextTo && (!info.nextDueDate || info.nextDueDate > criteria.nextTo)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (criteria.sortBy === 'codigo') {
        const cmp = compareEntityCodes(a.client.codigo, b.client.codigo);
        if (cmp !== 0) return cmp;
        return a.client.nome.localeCompare(b.client.nome, 'pt-BR');
      }
      if (criteria.sortBy === 'aberto') return b.info.aberto - a.info.aberto;
      if (criteria.sortBy === 'atraso') return b.info.atraso - a.info.atraso;
      if (criteria.sortBy === 'venc') {
        return (a.info.nextDueDate || '9999').localeCompare(b.info.nextDueDate || '9999');
      }
      return a.client.nome.localeCompare(b.client.nome, 'pt-BR');
    });
};
