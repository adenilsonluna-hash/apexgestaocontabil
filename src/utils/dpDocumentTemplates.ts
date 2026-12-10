export type DpDocumentTemplateId =
  | 'classico_contabil'
  | 'corporativo_moderno'
  | 'bancario_sintetico';

export interface DpDocumentTemplateOption {
  id: DpDocumentTemplateId;
  codigo: string;
  nome: string;
  nomeCurto: string;
  descricao: string;
  usoRecomendado: string;
  baseLegal: string;
  viasHolerite: string;
}

export const DP_DOCUMENT_TEMPLATE_STORAGE_KEY = 'apex_dp_document_template_v1';

export const DP_DOCUMENT_TEMPLATES: DpDocumentTemplateOption[] = [
  {
    id: 'classico_contabil',
    codigo: 'Modelo 1',
    nome: 'Padrão Contábil Clássico (2 Vias · Folha Completa + Resumo)',
    nomeCurto: 'Modelo 1 — Contábil Clássico (2 Vias)',
    descricao:
      'Layout tradicional de escritório contábil: Holerite em 2 vias por página A4 (empregador/empregado) e Folha Completa analítica com página de Resumo (INSS/GPS, IRRF, FGTS, Posição por Eventos e Afastamentos).',
    usoRecomendado: 'Impressão tradicional, assinatura física e arquivo trabalhista padrão.',
    baseLegal: 'CLT Art. 464 · Lei 8.036/90 · Portaria MTE 1.057/2012 · eSocial S-1.3',
    viasHolerite: '2 vias por página A4',
  },
  {
    id: 'corporativo_moderno',
    codigo: 'Modelo 2',
    nome: 'Corporativo Moderno APEX (1 Via Executiva · Digital)',
    nomeCurto: 'Modelo 2 — Corporativo Moderno (1 Via)',
    descricao:
      'Layout institucional limpo em 1 via A4 com identidade visual APEX, discriminação de rubricas eSocial, dados bancários/PIX, quadro executivo de encargos patronais e código de conferência.',
    usoRecomendado: 'Envio digital (e-mail/WhatsApp), assinatura eletrônica e apresentação gerencial.',
    baseLegal: 'CLT Art. 464 · DCTFWeb / FGTS Digital · LGPD Lei 13.709/2018',
    viasHolerite: '1 via executiva A4',
  },
  {
    id: 'bancario_sintetico',
    codigo: 'Modelo 3',
    nome: 'Bancário / Envelopado & Sintético Contábil (Com Canhoto)',
    nomeCurto: 'Modelo 3 — Bancário c/ Canhoto & Sintético',
    descricao:
      'Holerite compacto em 2 vias com canhoto destacável lateral de quitação e Folha Sintética tabular com quadro de contabilização de encargos e provisões (INSS, FGTS, IRRF, 13º e Férias).',
    usoRecomendado: 'Entrega em envelope/folha bancária, protocolo de recebimento e contabilização.',
    baseLegal: 'CLT Art. 464 · Art. 145 · Normas Brasileiras de Contabilidade (NBC TG)',
    viasHolerite: '2 vias + canhoto destacável',
  },
];

export const DEFAULT_DP_DOCUMENT_TEMPLATE: DpDocumentTemplateId = 'classico_contabil';

export function getDpDocumentTemplateMeta(
  id?: DpDocumentTemplateId | null,
): DpDocumentTemplateOption {
  return (
    DP_DOCUMENT_TEMPLATES.find((t) => t.id === id) || DP_DOCUMENT_TEMPLATES[0]
  );
}

export function loadSavedDpDocumentTemplate(): DpDocumentTemplateId {
  try {
    if (typeof window === 'undefined') return DEFAULT_DP_DOCUMENT_TEMPLATE;
    const saved = window.localStorage.getItem(DP_DOCUMENT_TEMPLATE_STORAGE_KEY);
    if (
      saved === 'classico_contabil' ||
      saved === 'corporativo_moderno' ||
      saved === 'bancario_sintetico'
    ) {
      return saved;
    }
  } catch {
    // Ignore storage read failures
  }
  return DEFAULT_DP_DOCUMENT_TEMPLATE;
}

export function saveDpDocumentTemplate(id: DpDocumentTemplateId): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(DP_DOCUMENT_TEMPLATE_STORAGE_KEY, id);
    }
  } catch {
    // Ignore storage write failures
  }
}

export const MOTIVATIONAL_PAYSLIP_QUOTES: string[] = [
  'Trabalho em equipe é o segredo que faz pessoas comuns alcançarem resultados incomuns.',
  'O seu trabalho bem-feito é o motor do nosso sucesso.',
  'Por trás de um grande resultado, existe um trabalho excepcional.',
  'Dedicação, ética e profissionalismo constroem grandes conquistas.',
];

export function pickPayslipQuote(seed: string): string {
  let acc = 0;
  for (let i = 0; i < seed.length; i += 1) {
    acc = (acc * 31 + seed.charCodeAt(i)) % 10000;
  }
  return MOTIVATIONAL_PAYSLIP_QUOTES[acc % MOTIVATIONAL_PAYSLIP_QUOTES.length];
}
