import { AppState, FinanceSubView, MainView } from '../types/apex';
import { scopeAppStateToClient } from './companyScope';
import { getClientCode, matchesEntityCodeFilter } from './entityCodes';
import { getClientName, getDocCategory, getEntryRealizedEntries, ROLE_LABELS } from './finance';

export type SearchCategory =
  | 'cliente'
  | 'contrato'
  | 'documento'
  | 'lancamento'
  | 'rh'
  | 'usuario';

export interface GlobalSearchResult {
  id: string;
  category: SearchCategory;
  title: string;
  subtitle: string;
  badge: string;
  targetView: MainView;
  targetFinSub?: FinanceSubView;
  clientId?: string;
  contractId?: string;
  userId?: string;
}

const normalizeText = (value: string): string =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const digitsOnly = (value: string): string => value.replace(/\D/g, '');

const matchesQuery = (
  fields: Array<string | undefined | null>,
  normQ: string,
  digitsQ: string,
  allowDigitsFallback = true,
): boolean => {
  const combined = fields.filter(Boolean).join(' ');
  if (!combined) return false;
  if (normalizeText(combined).includes(normQ)) return true;
  if (allowDigitsFallback && digitsQ.length >= 3 && digitsOnly(combined).includes(digitsQ)) return true;
  return false;
};

export type GlobalSearchFilter = 'todos' | SearchCategory;

export const searchAcrossApp = (
  rawState: AppState,
  rawQuery: string,
  limit = 16,
  scopedClientId?: string | null,
  categoryFilter: GlobalSearchFilter = 'todos',
): GlobalSearchResult[] => {
  const normQ = normalizeText(rawQuery);
  if (normQ.length < 2) return [];
  const trimmedQ = rawQuery.trim();
  const isUserCodeQuery = /^usr[-\s]?\d*$/i.test(trimmedQ);
  const isClientCodeQuery = /^(?:cli|emp)[-\s]?\d*$/i.test(trimmedQ);
  const isContractCodeQuery = /^ctr[-\s]?\d*$/i.test(trimmedQ);
  const allowDigitsFallback = !isUserCodeQuery && !isClientCodeQuery && !isContractCodeQuery;
  const digitsQ = allowDigitsFallback ? digitsOnly(rawQuery) : '';

  const state = scopeAppStateToClient(rawState, scopedClientId);
  const results: GlobalSearchResult[] = [];
  const planMap = new Map(state.pl.map((p) => [p.id, p.nome]));
  const docTypeMap = new Map((state.tp || []).map((t) => [t.id, t.nome]));

  // 1. Clientes
  for (const c of state.c) {
    if (
      (!isUserCodeQuery && !isContractCodeQuery && matchesEntityCodeFilter(c.codigo, rawQuery)) ||
      matchesQuery(
        [
          c.codigo,
          c.nome,
          c.doc,
          c.email,
          c.tel,
          c.end,
          c.enderecoDetalhado?.cep,
          c.enderecoDetalhado?.logradouro,
          c.enderecoDetalhado?.bairro,
          c.enderecoDetalhado?.cidade,
          c.obs,
        ],
        normQ,
        digitsQ,
        allowDigitsFallback,
      )
    ) {
      results.push({
        id: `cli-${c.id}`,
        category: 'cliente',
        title: c.codigo ? `${c.codigo} · ${c.nome}` : c.nome,
        subtitle: [c.doc, c.tel || c.email].filter(Boolean).join(' · ') || 'Cliente cadastrado',
        badge: c.codigo || 'Cliente',
        targetView: 'gestao',
        clientId: c.id,
      });
    }
  }

  // 2. Contratos
  for (const m of state.m) {
    const clientName = getClientName(state.c, m.cli);
    const clientCode = getClientCode(state.c, m.cli);
    const planName = planMap.get(m.pl) || 'Plano';
    if (
      (!isUserCodeQuery &&
        (matchesEntityCodeFilter(m.codigo, rawQuery) ||
          (!isContractCodeQuery && matchesEntityCodeFilter(clientCode, rawQuery)))) ||
      matchesQuery([m.codigo, clientCode, m.id, m.desc, planName, clientName, m.fim], normQ, digitsQ, allowDigitsFallback)
    ) {
      results.push({
        id: `ctr-${m.id}`,
        category: 'contrato',
        title: m.codigo
          ? `${m.codigo} · ${clientName} · ${planName}`
          : clientCode
            ? `${clientCode} · ${clientName} · ${planName}`
            : `${clientName} · ${planName}`,
        subtitle: `${clientCode ? `${clientCode} · ` : ''}${m.desc}`,
        badge: m.codigo || 'Contrato',
        targetView: 'fin',
        targetFinSub: 'planos',
        clientId: m.cli,
        contractId: m.id,
      });
    }
  }

  // 3. Documentos e Guias da Área do Cliente
  for (const d of state.d || []) {
    const clientName = getClientName(state.c, d.cli);
    const clientCode = getClientCode(state.c, d.cli);
    const typeName = d.tp ? docTypeMap.get(d.tp) || '' : '';
    const cat = getDocCategory(d);
    if (
      (!isUserCodeQuery && matchesEntityCodeFilter(clientCode, rawQuery)) ||
      matchesQuery([clientCode, d.nome, d.desc, d.ref, typeName, clientName, d.id], normQ, digitsQ, allowDigitsFallback)
    ) {
      results.push({
        id: `doc-${d.id}`,
        category: 'documento',
        title: d.nome,
        subtitle: `${clientCode ? `${clientCode} · ` : ''}${clientName}${typeName ? ` · ${typeName}` : ''}`,
        badge: cat === 'guia' ? 'Guia' : cat === 'recibo' ? 'Recibo' : 'Documento',
        targetView: 'area',
        clientId: d.cli,
      });
    }
  }

  // 4. Envios feitos pelo cliente via portal
  for (const u of state.clientUploads || []) {
    const clientName = getClientName(state.c, u.cli);
    const clientCode = getClientCode(state.c, u.cli);
    const typeName = u.tp ? docTypeMap.get(u.tp) || '' : '';
    if (
      (!isUserCodeQuery && matchesEntityCodeFilter(clientCode, rawQuery)) ||
      matchesQuery([clientCode, u.n, typeName, clientName], normQ, digitsQ, allowDigitsFallback)
    ) {
      results.push({
        id: `up-${u.id}`,
        category: 'documento',
        title: u.n,
        subtitle: `${clientCode ? `${clientCode} · ` : ''}${clientName} · Enviado pelo portal`,
        badge: 'Envio cliente',
        targetView: 'area',
        clientId: u.cli,
      });
    }
  }

  // 5. Lançamentos financeiros / recibos
  for (const l of state.l) {
    const clientName = l.cli ? getClientName(state.c, l.cli) : '';
    const clientCode = l.cli ? getClientCode(state.c, l.cli) : '';
    const realizedNums = getEntryRealizedEntries(l)
      .map((b) => b.rnum || '')
      .filter(Boolean)
      .join(' ');
    if (
      (!isUserCodeQuery && matchesEntityCodeFilter(clientCode, rawQuery)) ||
      matchesQuery([clientCode, l.desc, l.rnum, realizedNums, l.forn, clientName], normQ, digitsQ, allowDigitsFallback)
    ) {
      results.push({
        id: `fin-${l.id}`,
        category: 'lancamento',
        title: l.desc,
        subtitle: [
          l.tipo === 'r'
            ? clientCode
              ? `${clientCode} · ${clientName}`
              : clientName || 'Recebimento'
            : l.forn || 'Pagamento',
          l.rnum ? `Recibo ${l.rnum}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
        badge: l.tipo === 'r' ? 'A receber' : 'A pagar',
        targetView: 'fin',
        targetFinSub: l.tipo === 'r' ? 'receber' : 'pagar',
        clientId: l.cli || undefined,
      });
    }
  }

  // 6. Colaboradores (Departamento Pessoal)
  for (const emp of state.hrEmployees || []) {
    const clientName = getClientName(state.c, emp.cli);
    if (matchesQuery([emp.nome, emp.cpf, emp.cargo, clientName], normQ, digitsQ, allowDigitsFallback)) {
      results.push({
        id: `rh-${emp.id}`,
        category: 'rh',
        title: emp.nome,
        subtitle: `${emp.cargo} · ${clientName}`,
        badge: 'Pessoal',
        targetView: 'rh',
        clientId: emp.cli,
      });
    }
  }

  // 7. Contratos societários / jurídicos gerados (APOIO)
  for (const gc of state.generatedContracts || []) {
    if (
      matchesQuery(
        [gc.numero, gc.titulo, gc.clientName, gc.accountantName, gc.template],
        normQ,
        digitsQ,
        allowDigitsFallback,
      )
    ) {
      results.push({
        id: `genctr-${gc.id}`,
        category: 'contrato',
        title: `${gc.numero} · ${gc.titulo}`,
        subtitle: `${gc.clientName} · Contrato gerado`,
        badge: 'Contrato Soc.',
        targetView: 'apoio',
        clientId: gc.clientId,
      });
    }
  }

  // 8. Orçamentos comerciais
  for (const qt of state.quotes || []) {
    if (
      matchesQuery(
        [qt.numero, qt.destinatarioNome, qt.destinatarioDoc, qt.titulo],
        normQ,
        digitsQ,
        allowDigitsFallback,
      )
    ) {
      results.push({
        id: `orc-${qt.id}`,
        category: 'contrato',
        title: `${qt.numero} · ${qt.destinatarioNome}`,
        subtitle: qt.titulo,
        badge: 'Orçamento',
        targetView: qt.issuerClientId ? 'area' : 'apoio',
        clientId: qt.issuerClientId || qt.cli,
      });
    }
  }

  // 9. Usuários da equipe
  for (const member of rawState.team || []) {
    if (
      (!isClientCodeQuery && matchesEntityCodeFilter(member.codigo, rawQuery)) ||
      matchesQuery(
        [
          member.codigo,
          member.nome,
          member.user,
          member.documento,
          member.email,
          member.crc,
          member.cargo,
          ROLE_LABELS[member.papel],
        ],
        normQ,
        digitsQ,
        allowDigitsFallback,
      )
    ) {
      results.push({
        id: `usr-${member.id}`,
        category: 'usuario',
        title: member.codigo ? `${member.codigo} · ${member.nome}` : member.nome,
        subtitle: [
          `@${member.user}`,
          ROLE_LABELS[member.papel] || member.papel,
          member.documento || null,
        ]
          .filter(Boolean)
          .join(' · '),
        badge: member.codigo || 'Usuário',
        targetView: 'usuarios',
        userId: member.id,
      });
    }
  }

  const filtered =
    categoryFilter === 'todos'
      ? results
      : results.filter((item) => item.category === categoryFilter);

  return filtered.slice(0, limit);
};
