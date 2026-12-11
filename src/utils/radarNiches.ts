import {
  Client,
  RadarConsumptionEvent,
  RadarNicheDefinition,
} from '../types/apex.js';

export const RADAR_NICHE_PALETTE: string[] = [
  '#0F766E', // Teal executivo
  '#1D4ED8', // Azul cobalto
  '#B45309', // Âmbar institucional
  '#4F46E5', // Índigo
  '#0369A1', // Azul petróleo
  '#B91C1C', // Carmesim contido
  '#047857', // Esmeralda
  '#7C3AED', // Violeta escuro
  '#4D7C0F', // Oliva
  '#475569', // Ardósia
];

export const DEFAULT_RADAR_NICHES: RadarNicheDefinition[] = [
  {
    id: 'contabilidade',
    label: 'Contabilidade',
    color: RADAR_NICHE_PALETTE[0],
    keywords: ['contab', 'contabil', 'auditoria', 'fiscal', 'tributar', 'simples nacional', 'pgdas', 'esocial', '6920'],
  },
  {
    id: 'comercio',
    label: 'Comércio & Varejo',
    color: RADAR_NICHE_PALETTE[1],
    keywords: ['comercio', 'varej', 'atacad', 'loja', 'supermercado', 'mercado', 'distribuidora', 'nf-e', 'nfc-e', 'estoque'],
  },
  {
    id: 'saude',
    label: 'Saúde & Clínicas',
    color: RADAR_NICHE_PALETTE[2],
    keywords: ['clinica', 'medic', 'odonto', 'dent', 'saude', 'hospital', 'laboratorio', 'fisioterap', 'farmacia', 'consultorio'],
  },
  {
    id: 'tecnologia',
    label: 'Tecnologia & TI',
    color: RADAR_NICHE_PALETTE[3],
    keywords: ['software', 'tecnolog', 'sistema', 'informatica', 'desenvolvimento', 'saas', 'startup', 'digital', 'nuvem', 'dados'],
  },
  {
    id: 'construcao',
    label: 'Construção Civil',
    color: RADAR_NICHE_PALETTE[4],
    keywords: ['engenh', 'construc', 'obra', 'arquitet', 'reforma', 'imobili', 'incorporad', 'empreiteira'],
  },
  {
    id: 'alimentacao',
    label: 'Alimentação',
    color: RADAR_NICHE_PALETTE[5],
    keywords: ['restaurante', 'padaria', 'lanchonete', 'aliment', 'buffet', 'gastron', 'bar', 'cafe', 'confeitaria'],
  },
  {
    id: 'transporte',
    label: 'Transporte & Logística',
    color: RADAR_NICHE_PALETTE[6],
    keywords: ['transport', 'frete', 'logist', 'entrega', 'caminh', 'frota', 'ct-e', 'mdf-e', 'carga'],
  },
  {
    id: 'educacao',
    label: 'Educação',
    color: RADAR_NICHE_PALETTE[7],
    keywords: ['escol', 'curso', 'ensino', 'educac', 'treinament', 'faculdad', 'mentoria', 'pedagog'],
  },
  {
    id: 'agronegocio',
    label: 'Agronegócio',
    color: RADAR_NICHE_PALETTE[8],
    keywords: ['agro', 'fazenda', 'rural', 'pecuaria', 'agricul', 'safra', 'lavoura', 'sementes'],
  },
  {
    id: 'servicos_gerais',
    label: 'Serviços Gerais',
    color: RADAR_NICHE_PALETTE[9],
    keywords: ['servicos', 'consultoria', 'manutencao', 'gestao', 'empresa', 'negocios'],
  },
];

const normalizeKey = (value?: string): string =>
  String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

export function parseRadarKeywordsInput(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of String(raw || '').split(/[,;\n]+/)) {
    const clean = part.trim();
    if (clean.length < 2) continue;
    const key = normalizeKey(clean);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function resolveRadarNiches(
  configured?: RadarNicheDefinition[] | null,
): RadarNicheDefinition[] {
  if (!Array.isArray(configured) || configured.length === 0) {
    return DEFAULT_RADAR_NICHES.map((n) => ({
      ...n,
      keywords: [...(n.keywords || [])],
    }));
  }

  const seenIds = new Set<string>();
  const normalized: RadarNicheDefinition[] = [];
  configured.forEach((entry, idx) => {
    const id = String(entry?.id || '').trim();
    const label = String(entry?.label || '').trim();
    if (!id || !label || seenIds.has(id)) return;
    seenIds.add(id);
    const fallbackDefault = DEFAULT_RADAR_NICHES.find((d) => d.id === id);
    normalized.push({
      id,
      label,
      color: entry.color || fallbackDefault?.color || RADAR_NICHE_PALETTE[idx % RADAR_NICHE_PALETTE.length],
      keywords: Array.isArray(entry.keywords)
        ? entry.keywords.map((k) => String(k || '').trim()).filter(Boolean)
        : [...(fallbackDefault?.keywords || [])],
    });
  });

  return normalized.length > 0
    ? normalized
    : DEFAULT_RADAR_NICHES.map((n) => ({ ...n, keywords: [...(n.keywords || [])] }));
}

export function slugifyRadarNicheId(label: string, existingIds: string[]): string {
  const base =
    normalizeKey(label)
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'nicho';
  const existing = new Set(existingIds.map((id) => id.toLowerCase()));
  if (!existing.has(base)) return base;
  let seq = 2;
  while (existing.has(`${base}_${seq}`)) {
    seq += 1;
  }
  return `${base}_${seq}`;
}

export function addRadarNiche(
  current: RadarNicheDefinition[],
  input: { label: string; keywords?: string[]; color?: string },
):
  | { ok: true; nextNiches: RadarNicheDefinition[]; created: RadarNicheDefinition }
  | { ok: false; error: string } {
  const cleanLabel = String(input.label || '').trim();
  if (cleanLabel.length < 2) {
    return { ok: false, error: 'Informe um nome com pelo menos 2 caracteres para a categoria.' };
  }
  const normalizedLabel = normalizeKey(cleanLabel);
  if (current.some((n) => normalizeKey(n.label) === normalizedLabel)) {
    return { ok: false, error: `Já existe uma categoria com o nome "${cleanLabel}".` };
  }

  const id = slugifyRadarNicheId(
    cleanLabel,
    current.map((n) => n.id),
  );
  const keywords = (input.keywords || []).map((k) => k.trim()).filter((k) => k.length >= 2);
  const defaultKeyword = cleanLabel.toLowerCase();
  const finalKeywords = keywords.length > 0 ? keywords : [defaultKeyword];
  const created: RadarNicheDefinition = {
    id,
    label: cleanLabel,
    keywords: finalKeywords,
    color: input.color || RADAR_NICHE_PALETTE[current.length % RADAR_NICHE_PALETTE.length],
  };

  return {
    ok: true,
    nextNiches: [...current, created],
    created,
  };
}

export function renameRadarNiche(
  current: RadarNicheDefinition[],
  id: string,
  nextLabel: string,
  nextKeywords?: string[],
  nextColor?: string,
):
  | { ok: true; nextNiches: RadarNicheDefinition[]; updated: RadarNicheDefinition }
  | { ok: false; error: string } {
  const cleanLabel = String(nextLabel || '').trim();
  if (cleanLabel.length < 2) {
    return { ok: false, error: 'O nome da categoria deve ter pelo menos 2 caracteres.' };
  }
  const target = current.find((n) => n.id === id);
  if (!target) {
    return { ok: false, error: 'Categoria não encontrada.' };
  }
  const normalizedLabel = normalizeKey(cleanLabel);
  if (current.some((n) => n.id !== id && normalizeKey(n.label) === normalizedLabel)) {
    return { ok: false, error: `Já existe outra categoria chamada "${cleanLabel}".` };
  }

  const updated: RadarNicheDefinition = {
    ...target,
    label: cleanLabel,
    ...(nextKeywords !== undefined
      ? { keywords: nextKeywords.map((k) => k.trim()).filter((k) => k.length >= 2) }
      : {}),
    ...(nextColor ? { color: nextColor } : {}),
  };

  return {
    ok: true,
    nextNiches: current.map((n) => (n.id === id ? updated : n)),
    updated,
  };
}

export function removeRadarNiche(
  current: RadarNicheDefinition[],
  id: string,
):
  | { ok: true; nextNiches: RadarNicheDefinition[]; removed: RadarNicheDefinition }
  | { ok: false; error: string } {
  const target = current.find((n) => n.id === id);
  if (!target) {
    return { ok: false, error: 'Categoria não encontrada.' };
  }
  if (current.length <= 1) {
    return {
      ok: false,
      error: 'Mantenha pelo menos uma categoria ativa para classificação no RADAR.',
    };
  }
  return {
    ok: true,
    nextNiches: current.filter((n) => n.id !== id),
    removed: target,
  };
}

export function pruneRemovedRadarNicheFromTags(
  tagsByUrl: Record<string, string[]> | undefined,
  removedId: string,
): Record<string, string[]> {
  if (!tagsByUrl) return {};
  const next: Record<string, string[]> = {};
  for (const [url, list] of Object.entries(tagsByUrl)) {
    next[url] = (list || []).filter((id) => id !== removedId);
  }
  return next;
}

export function pruneRemovedRadarNicheFromClients(
  clients: Client[],
  removedId: string,
  fallbackNicheId?: string,
): Client[] {
  return clients.map((client) => {
    const preferred = client.radarConfig?.preferredNiches;
    if (!preferred || !preferred.includes(removedId)) return client;
    const filtered = preferred.filter((id) => id !== removedId);
    return {
      ...client,
      radarConfig: {
        ...client.radarConfig!,
        preferredNiches:
          filtered.length > 0
            ? filtered
            : fallbackNicheId
              ? [fallbackNicheId]
              : [],
      },
    };
  });
}

export function recordRadarConsumptionEvent(
  existingLogs: RadarConsumptionEvent[] | undefined,
  input: Omit<RadarConsumptionEvent, 'id' | 'consumedAtIso'> & { consumedAtIso?: string },
  maxLogs = 500,
): RadarConsumptionEvent[] {
  const niches = Array.from(
    new Set((input.niches || []).map((n) => String(n || '').trim()).filter(Boolean)),
  );
  const event: RadarConsumptionEvent = {
    id: `rad-read-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    clientId: input.clientId,
    clientName: input.clientName,
    url: input.url,
    title: input.title,
    niches: niches.length > 0 ? niches : ['servicos_gerais'],
    mediaType: input.mediaType === 'video' ? 'video' : 'artigo',
    consumedAtIso: input.consumedAtIso || new Date().toISOString(),
    ...(input.modelo ? { modelo: true } : {}),
  };

  return [event, ...(existingLogs || [])].slice(0, maxLogs);
}

export function createSeededRadarConsumptionLogs(
  clients: Client[],
  todayIsoStr: string,
): RadarConsumptionEvent[] {
  const anchor = new Date(`${todayIsoStr}T14:00:00.000Z`);
  const anchorMs = Number.isNaN(anchor.getTime()) ? Date.now() : anchor.getTime();
  const isoDaysAgo = (daysAgo: number, hourOffset = 0) =>
    new Date(anchorMs - daysAgo * 86_400_000 - hourOffset * 3_600_000).toISOString();

  const primaryClient = clients.find((c) => !c.isSelfOffice) || clients[0];
  const secondaryClient = clients.find((c) => c.id !== primaryClient?.id) || primaryClient;
  const c1Id = primaryClient?.id || 'modelo-c1';
  const c1Name = primaryClient?.nome || 'Empresa Modelo Ltda';
  const c2Id = secondaryClient?.id || 'apex-self-office';
  const c2Name = secondaryClient?.nome || 'APEX Inteligência Empresarial';

  const seeds: Array<{
    clientId: string;
    clientName: string;
    url: string;
    title: string;
    niches: string[];
    mediaType: 'artigo' | 'video';
    daysAgo: number;
  }> = [
    {
      clientId: c1Id,
      clientName: c1Name,
      url: 'https://www.gov.br/receitafederal/pt-br/assuntos/orientacao-tributaria/simples-nacional',
      title: 'Simples Nacional: prazos de apuração, PGDAS-D e cuidados para evitar exclusão',
      niches: ['contabilidade', 'comercio'],
      mediaType: 'artigo',
      daysAgo: 1,
    },
    {
      clientId: c1Id,
      clientName: c1Name,
      url: 'https://www.gov.br/fazenda/pt-br/acesso-a-informacao/acoes-e-programas/reforma-tributaria',
      title: 'Reforma Tributária (IBS e CBS): cronograma de transição para varejo e serviços',
      niches: ['contabilidade', 'comercio'],
      mediaType: 'artigo',
      daysAgo: 2,
    },
    {
      clientId: c2Id,
      clientName: c2Name,
      url: 'https://www.gov.br/esocial/pt-br/noticias',
      title: 'eSocial e FGTS Digital: calendário de envio de eventos trabalhistas e folha',
      niches: ['contabilidade', 'servicos_gerais'],
      mediaType: 'artigo',
      daysAgo: 3,
    },
    {
      clientId: c1Id,
      clientName: c1Name,
      url: 'https://www.tst.jus.br/noticias',
      title: 'Empresas de Tecnologia e TI: exportação de software, isenções e contratos PJ',
      niches: ['tecnologia', 'servicos_gerais'],
      mediaType: 'artigo',
      daysAgo: 4,
    },
    {
      clientId: c1Id,
      clientName: c1Name,
      url: 'https://www.tst.jus.br/noticias',
      title: 'Empresas de Tecnologia e TI: exportação de software, isenções e contratos PJ',
      niches: ['tecnologia'],
      mediaType: 'artigo',
      daysAgo: 5,
    },
    {
      clientId: c2Id,
      clientName: c2Name,
      url: 'https://sebrae.com.br/sites/PortalSebrae/artigos',
      title: 'Clínicas e consultórios: Fator R, carnê-leão e redução legal de carga tributária',
      niches: ['saude', 'contabilidade'],
      mediaType: 'artigo',
      daysAgo: 6,
    },
    {
      clientId: c1Id,
      clientName: c1Name,
      url: 'https://www.bcb.gov.br/controleinflacao/taxaselic',
      title: 'Taxa Selic, inflação e crédito empresarial: como proteger o capital de giro',
      niches: ['comercio', 'construcao'],
      mediaType: 'artigo',
      daysAgo: 8,
    },
    {
      clientId: c2Id,
      clientName: c2Name,
      url: 'https://sebrae.com.br/sites/PortalSebrae/artigos',
      title: 'Clínicas e consultórios: Fator R, carnê-leão e redução legal de carga tributária',
      niches: ['saude'],
      mediaType: 'artigo',
      daysAgo: 10,
    },
    {
      clientId: c1Id,
      clientName: c1Name,
      url: 'https://www.gov.br/receitafederal/pt-br/assuntos/orientacao-tributaria/simples-nacional',
      title: 'Simples Nacional: prazos de apuração, PGDAS-D e cuidados para evitar exclusão',
      niches: ['contabilidade', 'tecnologia'],
      mediaType: 'artigo',
      daysAgo: 12,
    },
    {
      clientId: c2Id,
      clientName: c2Name,
      url: 'https://www.gov.br/transportes/pt-br/assuntos/noticias',
      title: 'CT-e, MDF-e e custos de frete: atualização de compliance para transportadoras',
      niches: ['transporte'],
      mediaType: 'artigo',
      daysAgo: 16,
    },
    {
      clientId: c1Id,
      clientName: c1Name,
      url: 'https://www.gov.br/fazenda/pt-br/acesso-a-informacao/acoes-e-programas/reforma-tributaria',
      title: 'Reforma Tributária (IBS e CBS): cronograma de transição para varejo e serviços',
      niches: ['comercio', 'alimentacao'],
      mediaType: 'artigo',
      daysAgo: 21,
    },
  ];

  return seeds.map((s, idx) => ({
    id: `rad-seed-${idx + 1}`,
    clientId: s.clientId,
    clientName: s.clientName,
    url: s.url,
    title: s.title,
    niches: s.niches,
    mediaType: s.mediaType,
    consumedAtIso: isoDaysAgo(s.daysAgo, idx),
    modelo: true,
  }));
}

export interface RadarNicheConsumptionDatum {
  id: string;
  label: string;
  color: string;
  reads: number;
  uniqueClients: number;
  sharePct: number;
  subscribedClients: number;
  taggedArticles: number;
  lastConsumedAtIso: string | null;
}

export interface RadarConsumptionReport {
  totalReads: number;
  totalNicheHits: number;
  uniqueReadersCount: number;
  enabledClientsCount: number;
  activeNichesCount: number;
  topNiche: RadarNicheConsumptionDatum | null;
  itemsByReads: RadarNicheConsumptionDatum[];
  itemsByPortfolio: RadarNicheConsumptionDatum[];
  recentEvents: RadarConsumptionEvent[];
}

export function buildRadarConsumptionReport(input: {
  logs?: RadarConsumptionEvent[] | null;
  clients: Client[];
  niches?: RadarNicheDefinition[] | null;
  nicheTagsByUrl?: Record<string, string[]> | null;
  periodDays?: 30 | 90 | 'all';
  todayIsoStr?: string;
}): RadarConsumptionReport {
  const activeNiches = resolveRadarNiches(input.niches);
  const nicheById = new Map<string, RadarNicheDefinition>(activeNiches.map((n) => [n.id, n]));
  const periodDays = input.periodDays ?? 30;
  const nowMs = input.todayIsoStr
    ? new Date(`${input.todayIsoStr}T23:59:59.999Z`).getTime()
    : Date.now();
  const cutoffMs =
    periodDays === 'all' ? 0 : nowMs - periodDays * 86_400_000;

  const filteredLogs = (input.logs || []).filter((log) => {
    if (!log?.consumedAtIso) return periodDays === 'all';
    const ts = new Date(log.consumedAtIso).getTime();
    if (Number.isNaN(ts)) return periodDays === 'all';
    return ts >= cutoffMs;
  });

  // Count how many clients subscribe to each niche
  const subscribedCountByNiche = new Map<string, number>();
  let enabledClientsCount = 0;
  for (const client of input.clients || []) {
    if (client.st === 'inativo') continue;
    const isEnabled =
      typeof client.radarConfig?.enabled === 'boolean'
        ? client.radarConfig.enabled
        : Boolean(client.pt?.p?.radar);
    if (isEnabled) enabledClientsCount += 1;

    const preferred = (client.radarConfig?.preferredNiches || []).filter((id) =>
      nicheById.has(id),
    );
    let assigned: string[] = [];
    if (preferred.length > 0) {
      assigned = Array.from(new Set(preferred));
    } else if (client.isSelfOffice && nicheById.has('contabilidade')) {
      assigned = ['contabilidade'];
    } else {
      const hay = normalizeKey(`${client.nome || ''} ${client.cnae || ''} ${client.obs || ''}`);
      const matched = activeNiches.find(
        (n) => n.id !== 'servicos_gerais' && (n.keywords || []).some((kw) => kw && hay.includes(normalizeKey(kw))),
      );
      if (matched) {
        assigned = [matched.id];
      } else if (nicheById.has('servicos_gerais')) {
        assigned = ['servicos_gerais'];
      } else if (activeNiches[0]) {
        assigned = [activeNiches[0].id];
      }
    }
    for (const nicheId of assigned) {
      subscribedCountByNiche.set(nicheId, (subscribedCountByNiche.get(nicheId) || 0) + 1);
    }
  }

  // Count explicitly tagged articles per niche
  const taggedArticlesByNiche = new Map<string, number>();
  for (const tagList of Object.values(input.nicheTagsByUrl || {})) {
    for (const nicheId of Array.from(new Set(tagList || []))) {
      if (!nicheById.has(nicheId)) continue;
      taggedArticlesByNiche.set(nicheId, (taggedArticlesByNiche.get(nicheId) || 0) + 1);
    }
  }

  // Aggregate reads per active niche
  const readsByNiche = new Map<string, number>();
  const clientsByNiche = new Map<string, Set<string>>();
  const lastConsumedByNiche = new Map<string, string>();
  const uniqueReaders = new Set<string>();
  let totalNicheHits = 0;

  for (const log of filteredLogs) {
    const validNiches = Array.from(new Set(log.niches || [])).filter((id) =>
      nicheById.has(id),
    );
    if (validNiches.length === 0) continue;
    if (log.clientId) uniqueReaders.add(log.clientId);

    for (const nicheId of validNiches) {
      readsByNiche.set(nicheId, (readsByNiche.get(nicheId) || 0) + 1);
      totalNicheHits += 1;
      if (log.clientId) {
        if (!clientsByNiche.has(nicheId)) clientsByNiche.set(nicheId, new Set());
        clientsByNiche.get(nicheId)!.add(log.clientId);
      }
      const prevIso = lastConsumedByNiche.get(nicheId);
      if (!prevIso || log.consumedAtIso > prevIso) {
        lastConsumedByNiche.set(nicheId, log.consumedAtIso);
      }
    }
  }

  const allItems: RadarNicheConsumptionDatum[] = activeNiches.map((niche, idx) => {
    const reads = readsByNiche.get(niche.id) || 0;
    const sharePct =
      totalNicheHits > 0 ? Math.round((reads / totalNicheHits) * 100) : 0;
    return {
      id: niche.id,
      label: niche.label,
      color: niche.color || RADAR_NICHE_PALETTE[idx % RADAR_NICHE_PALETTE.length],
      reads,
      uniqueClients: clientsByNiche.get(niche.id)?.size || 0,
      sharePct,
      subscribedClients: subscribedCountByNiche.get(niche.id) || 0,
      taggedArticles: taggedArticlesByNiche.get(niche.id) || 0,
      lastConsumedAtIso: lastConsumedByNiche.get(niche.id) || null,
    };
  });

  const itemsByReads = [...allItems]
    .filter((item) => item.reads > 0)
    .sort((a, b) => b.reads - a.reads || b.uniqueClients - a.uniqueClients || a.label.localeCompare(b.label, 'pt-BR'));

  const itemsByPortfolio = [...allItems].sort(
    (a, b) =>
      b.subscribedClients - a.subscribedClients ||
      b.reads - a.reads ||
      b.taggedArticles - a.taggedArticles ||
      a.label.localeCompare(b.label, 'pt-BR'),
  );

  const recentEvents = [...filteredLogs]
    .sort((a, b) => (b.consumedAtIso || '').localeCompare(a.consumedAtIso || ''))
    .slice(0, 8);

  return {
    totalReads: filteredLogs.length,
    totalNicheHits,
    uniqueReadersCount: uniqueReaders.size,
    enabledClientsCount,
    activeNichesCount: activeNiches.length,
    topNiche: itemsByReads[0] || null,
    itemsByReads,
    itemsByPortfolio,
    recentEvents,
  };
}
