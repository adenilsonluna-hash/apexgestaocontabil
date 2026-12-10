export type ExternalSearchProviderId = 'google' | 'youtube' | 'google_news' | 'gov_br';

export interface ExternalSearchLink {
  id: ExternalSearchProviderId;
  label: string;
  shortLabel: string;
  href: string;
  description: string;
}

export interface ExternalSearchBundle {
  effectiveQuery: string;
  hasCustomQuery: boolean;
  links: ExternalSearchLink[];
}

export const QUICK_RESEARCH_TOPICS: readonly string[] = [
  'Reforma Tributária',
  'Simples Nacional',
  'eSocial',
  'FGTS Digital',
  'IRPJ e CSLL',
  'CLT e Direitos Trabalhistas',
] as const;

const CATEGORY_DEFAULT_QUERIES: Record<string, string> = {
  Todos: 'contabilidade tributário empresarial',
  Contabilidade: 'contabilidade tributário simples nacional receita federal',
  Trabalhista: 'direito trabalhista eSocial FGTS CLT',
  'Economia & Investimentos': 'economia selic investimentos mercado financeiro',
  Negócios: 'gestão empresarial finanças PME',
};

export function normalizeSearchQuery(rawQuery: string): string {
  return rawQuery.replace(/\s+/g, ' ').trim();
}

export function buildExternalSearchLinks(
  rawQuery: string,
  activeCategory = 'Todos',
): ExternalSearchBundle {
  const cleaned = normalizeSearchQuery(rawQuery);
  const hasCustomQuery = cleaned.length > 0;
  const effectiveQuery = hasCustomQuery
    ? cleaned
    : (CATEGORY_DEFAULT_QUERIES[activeCategory] ?? CATEGORY_DEFAULT_QUERIES.Todos);

  const encoded = encodeURIComponent(effectiveQuery);
  const encodedGov = encodeURIComponent(
    `${effectiveQuery} site:gov.br OR site:planalto.gov.br`,
  );

  const links: ExternalSearchLink[] = [
    {
      id: 'google',
      label: 'Buscar no Google',
      shortLabel: 'Google',
      href: `https://www.google.com/search?q=${encoded}`,
      description: 'Pesquisa aberta na internet',
    },
    {
      id: 'youtube',
      label: 'Ver no YouTube',
      shortLabel: 'YouTube',
      href: `https://www.youtube.com/results?search_query=${encoded}`,
      description: 'Vídeos, aulas e análises práticas',
    },
    {
      id: 'google_news',
      label: 'Google Notícias',
      shortLabel: 'Notícias',
      href: `https://news.google.com/search?q=${encoded}&hl=pt-BR&gl=BR&ceid=BR:pt-419`,
      description: 'Reportagens e atualizações recentes',
    },
    {
      id: 'gov_br',
      label: 'Legislação (Gov.br)',
      shortLabel: 'Gov.br',
      href: `https://www.google.com/search?q=${encodedGov}`,
      description: 'Normas oficiais da Receita e Planalto',
    },
  ];

  return {
    effectiveQuery,
    hasCustomQuery,
    links,
  };
}
