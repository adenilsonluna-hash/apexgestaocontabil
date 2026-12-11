import { brl, formatDate, todayIso } from './format.js';

export interface StandardizedContractClause {
  numero: string;
  titulo: string;
  conteudo: string;
}

export interface StandardizedContractSignature {
  nome: string;
  sub: string;
}

export interface StandardizedContractDocument {
  numeroContrato: string;
  legalTitle: string;
  subtitle: string;
  preamble: string;
  clauses: StandardizedContractClause[];
  closing: string;
  cityAndDate: string;
  signatures: StandardizedContractSignature[];
  fullText: string;
}

const CLAUSE_ORDINALS = [
  'PRIMEIRA',
  'SEGUNDA',
  'TERCEIRA',
  'QUARTA',
  'QUINTA',
  'SEXTA',
  'SÉTIMA',
  'OITAVA',
  'NONA',
  'DÉCIMA',
  'DÉCIMA PRIMEIRA',
  'DÉCIMA SEGUNDA',
  'DÉCIMA TERCEIRA',
  'DÉCIMA QUARTA',
  'DÉCIMA QUINTA',
];

export const STANDARD_ACCOUNTING_LEGAL_TITLE =
  'CONTRATO DE PRESTAÇÃO DE SERVIÇOS CONTÁBEIS E ASSESSORIA EMPRESARIAL';

export function formatLegalClauseNumber(indexZeroBased: number): string {
  const ord = CLAUSE_ORDINALS[indexZeroBased];
  if (ord) return `CLÁUSULA ${ord}`;
  return `CLÁUSULA ${indexZeroBased + 1}ª`;
}

export function formatIsoDateExtendedPtBr(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) {
    return formatDate(todayIso());
  }
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const months = [
    'janeiro',
    'fevereiro',
    'março',
    'abril',
    'maio',
    'junho',
    'julho',
    'agosto',
    'setembro',
    'outubro',
    'novembro',
    'dezembro',
  ];
  const monthName = months[(m || 1) - 1] || 'janeiro';
  return `${String(d || 1).padStart(2, '0')} de ${monthName} de ${y}`;
}

export function extractOfficeCityForForo(cidadeRaw?: string, enderecoRaw?: string): string {
  const cleanCidade = (cidadeRaw || '').trim();
  // Some office configs store CRC in `provider.cidade`; avoid using a CRC number as city/foro
  if (cleanCidade && !/^CRC\b/i.test(cleanCidade)) {
    return cleanCidade;
  }
  const cleanEnd = (enderecoRaw || '').trim();
  if (cleanEnd) {
    const cityUfMatch = cleanEnd.match(/([A-Za-zÀ-ÿ\s.-]{2,40}\/[A-Z]{2})\b/);
    if (cityUfMatch) return cityUfMatch[1].trim();
    const dashParts = cleanEnd.split(/\s+-\s+/);
    const lastPart = dashParts[dashParts.length - 1]?.trim();
    if (lastPart && lastPart.length >= 3 && lastPart.length <= 45) return lastPart;
  }
  return 'sede da CONTRATADA';
}

export interface AccountingLegalClausesInput {
  planoNome?: string;
  planoDesc?: string;
  faixaLabel?: string;
  beneficios?: string[];
  escopoResumo?: string;
  valorMensal: number;
  periodicidadeLabel?: string;
  diaVencimento: number;
  formaPagamento?: string;
  indiceReajusteLabel: string;
  dataContratacaoIso: string;
  inicioVigenciaIso?: string;
  vigenciaDescricao: string;
  cidadeForo: string;
  observacoes?: string;
  incluirForoComoClausulaFinal?: boolean;
  /** Term used for client party in clauses (e.g. 'CONTRATANTE' or 'TOMADORA DOS SERVIÇOS') */
  clientPartyLabel?: string;
}

const cleanMoney = (v: number) => brl(Number(v) || 0).replace(/\u00a0/g, ' ');

/**
 * Generates the standardized, legally robust clauses for Brazilian Accounting Services Contracts,
 * grounded in Código Civil (arts. 593–609, 389, 395, 406, 476, 599, 1.177 e 1.178),
 * Resolução CFC nº 1.590/2020, NBC PG 01, ITG 1000 / NBC TA 580,
 * LGPD (Lei nº 13.709/2018), COAF (Lei nº 9.613/1998 e Res. CFC nº 1.721/2024),
 * e Assinatura Eletrônica (MP nº 2.200-2/2001, Lei nº 14.063/2020 e art. 784, § 4º, CPC).
 */
export function buildRobustAccountingLegalClauses(
  input: AccountingLegalClausesInput,
): StandardizedContractClause[] {
  const {
    planoNome,
    planoDesc,
    faixaLabel,
    beneficios = [],
    escopoResumo,
    valorMensal,
    periodicidadeLabel = 'Mensal',
    diaVencimento,
    formaPagamento = 'Boleto bancário / Pix',
    indiceReajusteLabel,
    dataContratacaoIso,
    inicioVigenciaIso,
    vigenciaDescricao,
    cidadeForo,
    observacoes,
    incluirForoComoClausulaFinal = true,
    clientPartyLabel = 'CONTRATANTE',
  } = input;

  const party = clientPartyLabel;
  const diaStr = String(Math.max(1, Math.min(31, Math.round(diaVencimento || 10)))).padStart(
    2,
    '0',
  );
  const valorTxt = cleanMoney(valorMensal);
  const clauses: StandardizedContractClause[] = [];

  const pushClause = (titulo: string, conteudo: string) => {
    clauses.push({
      numero: formatLegalClauseNumber(clauses.length),
      titulo,
      conteudo,
    });
  };

  // CLÁUSULA PRIMEIRA — OBJETO E ESCOPO
  const planHeader = planoNome
    ? ` vinculados ao plano "${planoNome}"${faixaLabel ? ` (${faixaLabel})` : ''}${planoDesc ? ` — ${planoDesc}` : ''}`
    : '';
  const servicesList =
    beneficios.length > 0
      ? beneficios.map((b, i) => `   ${i + 1}. ${b};`).join('\n')
      : `   1. ${
          escopoResumo?.trim() ||
          'Escrituração contábil e fiscal mensal, apuração de tributos, rotinas de departamento pessoal conforme enquadramento, demonstrações contábeis e entrega das obrigações acessórias aplicáveis.'
        }`;

  pushClause(
    'DO OBJETO, EMBASAMENTO LEGAL E ESCOPO DOS SERVIÇOS CONTÁBEIS',
    [
      `1.1. O presente instrumento, celebrado em observância aos arts. 593 a 609 do Código Civil (Lei nº 10.406/2002), ao Decreto-Lei nº 9.295/1946, às Normas Brasileiras de Contabilidade (NBC) e à Resolução CFC nº 1.590/2020, tem por objeto a prestação de serviços técnicos profissionais de contabilidade, assessoria fiscal e rotinas acessórias pela CONTRATADA à ${party}${planHeader}.`,
      '1.2. Integram expressamente o escopo ordinário dos serviços contratados:',
      servicesList,
      '1.3. Os serviços serão executados com integral autonomia técnica e profissional pela CONTRATADA, por meio de profissionais regularmente habilitados no Conselho Regional de Contabilidade (CRC), inexistindo qualquer vínculo empregatício, societário ou de subordinação entre as partes.',
    ].join('\n'),
  );

  // CLÁUSULA SEGUNDA — SERVIÇOS EXTRAORDINÁRIOS E EXCLUSÕES DE ESCOPO
  pushClause(
    'DOS SERVIÇOS EXTRAORDINÁRIOS E EXCLUSÕES DE ESCOPO',
    [
      '2.1. Não estão compreendidos nos honorários ordinários mensais, constituindo serviços extraordinários sujeitos a orçamento prévio e aprovação formal da ' +
        `${party}, dentre outros: constituição, alteração contratual, transformação, cisão, incorporação ou baixa societária; abertura ou encerramento de filiais; elaboração de certidões especiais, alvarás, licenças e cadastros perante órgãos reguladores; pedidos de parcelamento especial ou reparcelamento de débitos; atendimento extraordinário a fiscalizações, intimações, malha fiscal, auditorias e perícias contábeis; elaboração de defesas administrativas ou judiciais; Declaração de Imposto de Renda Pessoa Física (IRPF) dos sócios; reconstrução ou regularização contábil de períodos anteriores à vigência deste contrato; e retificações de declarações, folhas ou guias decorrentes de erro, atraso ou omissão da ${party}.`,
      `2.2. Despesas com taxas governamentais, custas de Juntas Comerciais, cartórios, certidões pagas, aquisição/renovação de certificados digitais, serviços de terceiros e despesas postais correrão integralmente por conta da ${party}.`,
    ].join('\n'),
  );

  // CLÁUSULA TERCEIRA — HONORÁRIOS, 13º HONORÁRIO ANUAL, REAJUSTE E REVISÃO
  pushClause(
    'DOS HONORÁRIOS, 13º HONORÁRIO ANUAL, REAJUSTE E REVISÃO POR PORTE',
    [
      `3.1. Pelos serviços ordinários previstos na Cláusula Primeira, a ${party} pagará à CONTRATADA honorários com periodicidade ${periodicidadeLabel.toLowerCase()} no valor de ${valorTxt}, com vencimento todo dia ${diaStr} de cada mês, mediante ${formaPagamento}.`,
      `3.2. Além dos honorários mensais, a ${party} pagará à CONTRATADA, anualmente, o 13º (décimo terceiro) honorário contábil, equivalente ao valor de 01 (uma) mensalidade vigente (ou proporcional à razão de 1/12 por mês de prestação no ano-calendário em caso de contratação no curso do exercício), destinado à remuneração técnica dos trabalhos de encerramento do exercício social (Balanço Patrimonial, Demonstração do Resultado do Exercício — DRE, ECD, ECF, DEFIS/DASN, DIRF/eSocial 13º salário e demais obrigações anuais), com vencimento até o dia 20 de dezembro de cada ano ou em duas parcelas iguais nos meses de novembro e dezembro.`,
      `3.3. Os honorários serão reajustados automaticamente a cada período de 12 (doze) meses pela variação positiva acumulada do índice ${indiceReajusteLabel}, ou por outro índice oficial que legalmente venha a substituí-lo, vedada a aplicação de variação negativa.`,
      `3.4. Caso ocorra alteração do regime tributário da ${party}, incremento relevante de faturamento, aumento expressivo no volume de documentos fiscais ou lançamentos contábeis, abertura de filiais ou ampliação do quadro de empregados e pró-labores acima da faixa originalmente contratada, fica assegurada à CONTRATADA a revisão proporcional dos honorários, mediante comunicação prévia por escrito com 30 (trinta) dias de antecedência.`,
    ].join('\n'),
  );

  // CLÁUSULA QUARTA — INADIMPLÊNCIA, ENCARGOS E SUSPENSÃO LEGÍTIMA (CONFORMIDADE CFC)
  pushClause(
    'DA INADIMPLÊNCIA, ENCARGOS MORATÓRIOS E SUSPENSÃO LEGÍTIMA DOS SERVIÇOS',
    [
      '4.1. O atraso no pagamento de quaisquer honorários ou reembolsos sujeitará o débito, independentemente de interpelação judicial ou extrajudicial, à multa moratória de 2% (dois por cento), juros de mora de 1% (um por cento) ao mês calculados pro rata die e atualização monetária pelo índice pactuado, nos termos dos arts. 389, 395 e 406 do Código Civil.',
      '4.2. O inadimplemento superior a 30 (trinta) dias autoriza a CONTRATADA a promover cobrança extrajudicial, protesto de títulos, inscrição em cadastros de restrição ao crédito e cobrança judicial, respondendo a parte devedora pelas custas processuais e honorários advocatícios.',
      `4.3. Persistindo a inadimplência por prazo superior a 30 (trinta) dias após notificação formal concedendo prazo de 5 (cinco) dias úteis para purgação da mora, fica facultado à CONTRATADA, com amparo no art. 476 do Código Civil (exceção do contrato não cumprido), suspender a execução dos serviços técnicos e/ou rescindir de pleno direito o presente contrato, eximindo-se de qualquer responsabilidade por tributos, declarações ou obrigações acessórias vencidas durante o período de suspensão.`,
      `4.4. Em estrita observância ao Código de Ética Profissional do Contador (NBC PG 01 do CFC), eventual suspensão ou rescisão por inadimplência não implicará retenção abusiva de livros, documentos fiscais ou arquivos de propriedade da ${party}, os quais permanecerão formalmente disponíveis para retirada mediante recibo, sem prejuízo da cobrança regular dos créditos em aberto.`,
    ].join('\n'),
  );

  // CLÁUSULA QUINTA — OBRIGAÇÕES DA CONTRATANTE, PRAZOS E ISENÇÃO DE MULTAS
  pushClause(
    `DAS OBRIGAÇÕES DA ${party}, PRAZOS DE ENTREGA E ISENÇÃO DE PENALIDADES`,
    [
      `5.1. Compete à ${party} encaminhar à CONTRATADA, até o 5º (quinto) dia útil de cada mês, de forma organizada e preferencialmente digital, toda a documentação fiscal, contábil, financeira, extratos bancários completos e informações trabalhistas referentes ao mês anterior, bem como comunicar admissões com antecedência mínima de 48 (quarenta e oito) horas úteis e eventos de folha, férias ou rescisões dentro dos prazos legais do eSocial.`,
      `5.2. A ${party} assume responsabilidade exclusiva pela veracidade, idoneidade, origem lícita e integralidade dos documentos, notas fiscais, movimentações financeiras e dados repassados à CONTRATADA, bem como pela manutenção de certificado digital válido e pela guarda da documentação original pelo prazo legal mínimo de 5 (cinco) anos ou prazo superior previsto em legislação específica.`,
      `5.3. Fica expressamente pactuado que a CONTRATADA está totalmente isenta de responsabilidade por multas, juros, autuações fiscais, trabalhistas ou previdenciárias, perda de prazos ou desenquadramentos decorrentes de: (a) envio atrasado, incompleto, divergente ou omissão de documentos e informações pela ${party}; (b) ausência de certificado digital válido ou procuração eletrônica ativa; ou (c) atraso ou falta de recolhimento das guias de tributos e encargos disponibilizadas tempestivamente pela CONTRATADA.`,
      `5.4. Nos termos da Resolução CFC nº 1.590/2020 e da ITG 1000 / NBC TA 580, a ${party} obriga-se a fornecer anualmente, antes do encerramento das demonstrações contábeis, a Carta de Responsabilidade da Administração assinada por seu representante legal, atestando a veracidade e completude das informações prestadas no exercício.`,
    ].join('\n'),
  );

  // CLÁUSULA SEXTA — OBRIGAÇÕES DA CONTRATADA E RESPONSABILIDADE CIVIL
  pushClause(
    'DAS OBRIGAÇÕES DA CONTRATADA E LIMITAÇÃO DA RESPONSABILIDADE CIVIL',
    [
      '6.1. A CONTRATADA obriga-se a executar os serviços contratados com zelo técnico, ética profissional, confidencialidade e observância às Normas Brasileiras de Contabilidade, disponibilizando tempestivamente as guias de recolhimento e demonstrativos apurados com base na documentação regularmente recebida.',
      `6.2. Nos termos dos arts. 1.177 e 1.178 do Código Civil, a responsabilidade civil da CONTRATADA é estritamente subjetiva e restrita aos atos técnicos praticados com culpa comprovada ou dolo no exercício de suas atribuições, não respondendo solidariamente por atos ilícitos, omissão de receitas, simulações, sonegação fiscal, passivos trabalhistas ou decisões empresariais da ${party} e de seus administradores.`,
      `6.3. Comprovado erro técnico atribuível exclusivamente à CONTRATADA, esta promoverá prontamente as retificações cabíveis sem custo adicional. Caso do erro exclusivo resulte penalidade fiscal direta devidamente comprovada, eventual ressarcimento limitar-se-á aos acréscimos moratórios gerados pelo equívoco técnico, jamais abrangendo o valor principal de tributos ou encargos legalmente devidos pela ${party}.`,
    ].join('\n'),
  );

  // CLÁUSULA SÉTIMA — SIGILO PROFISSIONAL, LGPD E COAF
  pushClause(
    'DO SIGILO PROFISSIONAL, PROTEÇÃO DE DADOS (LGPD) E COMPLIANCE (COAF)',
    [
      '7.1. A CONTRATADA manterá rigoroso sigilo profissional sobre livros, documentos, dados econômicos, fiscais e estratégicos a que tiver acesso em razão deste contrato, em conformidade com o Código de Ética Profissional do Contador (NBC PG 01).',
      `7.2. Em conformidade com a Lei nº 13.709/2018 (Lei Geral de Proteção de Dados Pessoais — LGPD), a ${party} atua como Controladora dos dados pessoais de seus sócios, colaboradores, clientes e fornecedores, enquanto a CONTRATADA atua como Operadora, tratando tais dados exclusivamente para a execução contratual e o cumprimento de obrigações legais e regulatórias (art. 7º, II e V, da LGPD), mediante medidas técnicas e administrativas adequadas de segurança da informação.`,
      `7.3. A ${party} declara-se ciente de que a CONTRATADA está sujeita ao dever legal previsto na Lei nº 9.613/1998 e na Resolução CFC nº 1.721/2024, que impõem aos profissionais e organizações contábeis a comunicação ao Conselho de Controle de Atividades Financeiras (COAF) de operações ou indícios previstos nas normas de prevenção à lavagem de dinheiro e financiamento ao terrorismo, não configurando tal comunicação legal violação ao sigilo profissional ou responsabilidade civil.`,
    ].join('\n'),
  );

  // CLÁUSULA OITAVA — VIGÊNCIA, ALTERAÇÃO DE PLANO E PRESERVAÇÃO DE CONDIÇÕES
  pushClause(
    'DA VIGÊNCIA, ALTERAÇÃO DE PLANO E PRESERVAÇÃO CONTRATUAL',
    [
      `8.1. O presente contrato produz efeitos a partir de ${formatDate(inicioVigenciaIso || dataContratacaoIso)} (data de contratação: ${formatDate(dataContratacaoIso)}), vigorando pelo prazo de ${vigenciaDescricao}.`,
      '8.2. Eventual migração, ampliação ou alteração do plano contratado será formalizada mediante registro integral do histórico anterior, preservando-se todas as condições vigentes até a data efetiva da mudança.',
      '8.3. Atualizações futuras na tabela geral de planos ou no catálogo comercial da CONTRATADA não alteram retroativamente os termos comerciais já pactuados e assinados no presente instrumento.',
    ].join('\n'),
  );

  // CLÁUSULA NONA — RESCISÃO, AVISO PRÉVIO E TRANSFERÊNCIA DE RESPONSABILIDADE TÉCNICA
  pushClause(
    'DA RESCISÃO, AVISO PRÉVIO E TRANSFERÊNCIA DE RESPONSABILIDADE TÉCNICA',
    [
      '9.1. Qualquer das partes poderá rescindir imotivadamente o presente contrato mediante notificação formal por escrito com aviso prévio mínimo de 30 (trinta) dias, período durante o qual permanecerão exigíveis os serviços e os honorários correspondentes.',
      '9.2. A rescisão unilateral sem observância do aviso prévio previsto no item 9.1 sujeitará a parte denunciante ao pagamento de indenização equivalente a 01 (um) honorário mensal vigente, nos termos do art. 599 do Código Civil, sem prejuízo da quitação integral dos honorários vencidos e proporcionais.',
      `9.3. Constituem justa causa para rescisão imediata, independentemente de aviso prévio: o inadimplemento financeiro superior a 30 (trinta) dias após notificação formal; a recusa injustificada na emissão da Carta de Responsabilidade da Administração; a prática de fraude, sonegação ou solicitação de atos contrários à lei e à ética contábil; ou a decretação de falência/encerramento irregular das atividades.`,
      `9.4. Em caso de encerramento contratual, será formalizado o Distrato e o Termo de Transferência de Responsabilidade Técnica ao novo contabilista indicado pela ${party}, conforme Resolução CFC nº 1.590/2020 e NBC PG 01, disponibilizando-se a documentação física e os arquivos digitais sob guarda da CONTRATADA em até 30 (trinta) dias. A CONTRATADA permanecerá responsável exclusivamente pelas obrigações de competência até a data efetiva do desligamento, condicionada à entrega tempestiva da documentação e regularidade das obrigações contratuais.`,
    ].join('\n'),
  );

  // CLÁUSULA DÉCIMA — ASSINATURA ELETRÔNICA E COMUNICAÇÕES FORMAIS
  pushClause(
    'DA ASSINATURA ELETRÔNICA, COMUNICAÇÕES E EFICÁCIA EXECUTIVA',
    [
      '10.1. As partes reconhecem expressamente a plena validade jurídica, integridade e força executiva deste contrato firmado de forma física ou por assinatura eletrônica/digital (incluindo certificado ICP-Brasil ou plataforma eletrônica com registro de protocolo, data/hora UTC, endereço IP e hash criptográfico SHA-256), nos termos da Medida Provisória nº 2.200-2/2001, da Lei nº 14.063/2020 e do art. 784, § 4º, do Código de Processo Civil.',
      '10.2. Todas as solicitações, envios de guias, comunicados técnicos, avisos de reajuste e notificações contratuais encaminhados por meio do Portal do Cliente ou aos endereços eletrônicos cadastrados das partes terão plena validade e eficácia jurídica.',
    ].join('\n'),
  );

  // CLÁUSULA DÉCIMA PRIMEIRA — DISPOSIÇÕES GERAIS (E CONDIÇÕES ESPECIAIS)
  const generalItems = [
    '11.1. A eventual tolerância de qualquer das partes quanto ao descumprimento de cláusula ou prazo não implicará renúncia de direitos, perdão ou novação contratual.',
    '11.2. Caso qualquer disposição deste instrumento venha a ser considerada nula ou inexequível, as demais cláusulas permanecerão plenamente válidas e eficazes.',
    '11.3. Este contrato substitui eventuais tratativas verbais anteriores relativas ao mesmo objeto, somente podendo ser alterado mediante termo aditivo ou registro formal aprovado por ambas as partes.',
  ];
  if (observacoes?.trim()) {
    generalItems.push(`11.4. Condições Especiais e Observações Pactuadas: ${observacoes.trim()}`);
  }
  pushClause('DAS DISPOSIÇÕES GERAIS E CONDIÇÕES ESPECIAIS', generalItems.join('\n'));

  if (incluirForoComoClausulaFinal) {
    clauses.push({
      numero: 'FORO E DISPOSIÇÕES FINAIS',
      titulo: 'ELEIÇÃO DE FORO',
      conteudo: `Fica eleito o foro da Comarca de ${cidadeForo} para dirimir quaisquer dúvidas ou controvérsias oriundas deste instrumento particular, com renúncia expressa a qualquer outro, por mais privilegiado que seja.`,
    });
  }

  return clauses;
}

/**
 * Serializes a StandardizedContractDocument to plain text using the exact same layout
 * as Central de Soluções (`buildContractDocument.fullText`).
 */
export function serializeStandardizedContractText(
  doc: Omit<StandardizedContractDocument, 'fullText'>,
): string {
  return [
    `CONTRATO Nº ${doc.numeroContrato} — ${doc.legalTitle}`,
    `Partes / Empresa: ${doc.subtitle}`,
    '',
    doc.preamble,
    '',
    ...doc.clauses.map((c) => `${c.numero} — ${c.titulo}\n${c.conteudo}`),
    '',
    doc.closing,
    '',
    doc.cityAndDate,
    '',
    ...doc.signatures.map((s) => `________________________________________\n${s.nome}\n${s.sub}`),
  ].join('\n');
}

/**
 * Detects whether a persisted `textoContrato` belongs to an older auto-generated
 * template (either the legacy brief 5-clause template or the previous auto-generated
 * version that included witness signatures) so unsigned, unedited contracts can be
 * cleanly upgraded without touching signed or manually edited documents.
 */
export function isLegacyShortAutoGeneratedContractText(texto?: string): boolean {
  if (!texto || !texto.trim()) return false;
  const hasOldClause1 = texto.includes('CLÁUSULA 1ª — DO OBJETO E ESCOPO DO PLANO');
  const hasOldClause5 = texto.includes('CLÁUSULA 5ª — DO FORO');
  const alreadyUpgraded =
    texto.includes('Resolução CFC nº 1.590/2020') || texto.includes('CLÁUSULA PRIMEIRA');
  if (hasOldClause1 && hasOldClause5 && !alreadyUpgraded) return true;

  const hasAutoGeneratedWitnessBlock =
    texto.includes('Resolução CFC nº 1.590/2020') &&
    (texto.includes('TESTEMUNHA 1') || texto.includes('na presença das testemunhas abaixo identificadas'));
  return hasAutoGeneratedWitnessBlock;
}

/**
 * Parses any persisted contract text (standardized, manually edited, or legacy) into a
 * StandardizedContractDocument matching Central de Soluções formatting so that PDF, Print,
 * DOC export, and On-Screen Preview always share the exact same executive visual structure.
 */
export function parseContractTextToStandardizedDocument(params: {
  texto: string;
  titulo?: string;
  numeroContrato: string;
  subtitle: string;
  fallbackCityAndDate: string;
  fallbackSignatures: StandardizedContractSignature[];
}): StandardizedContractDocument {
  const { texto, titulo, numeroContrato, subtitle, fallbackCityAndDate, fallbackSignatures } = params;
  const rawLines = (texto || '').replace(/\r\n/g, '\n').split('\n');

  let legalTitle = STANDARD_ACCOUNTING_LEGAL_TITLE;
  let resolvedSubtitle = subtitle;
  const preambleLines: string[] = [];
  const clauses: StandardizedContractClause[] = [];
  let closingLines: string[] = [];
  let cityAndDate = fallbackCityAndDate;

  let currentClause: StandardizedContractClause | null = null;
  let inClosing = false;
  let inSignatures = false;

  const clauseHeadingRegex =
    /^(CLÁUSULA\s+[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9ªº\s]+|FORO E DISPOSIÇÕES FINAIS|CONDIÇÕES ESPECIAIS E OBSERVAÇÕES)\s*(?:[—–-]\s*(.+))?$/i;

  for (let i = 0; i < rawLines.length; i++) {
    const trimmed = rawLines[i].trim();

    if (inSignatures) continue;

    // Skip top repeated header lines if already extracted
    if (i === 0 && /^CONTRATO\b/i.test(trimmed)) {
      const m = trimmed.match(/^CONTRATO\s+Nº\s+\S+\s+[—–-]\s+(.+)$/i);
      if (m && m[1].trim()) {
        legalTitle = m[1].trim().toUpperCase();
      } else if (titulo?.trim()) {
        legalTitle = titulo.trim().toUpperCase();
      }
      continue;
    }
    if (i <= 2 && /^(Partes \/ Empresa|Plano contratado)\s*:/i.test(trimmed)) {
      const val = trimmed.replace(/^(Partes \/ Empresa|Plano contratado)\s*:\s*/i, '').trim();
      if (val && /^Partes \/ Empresa/i.test(trimmed)) {
        resolvedSubtitle = val;
      }
      continue;
    }

    // Signature block start markers
    if (
      /^_{10,}$/.test(trimmed) ||
      (inClosing && /^(CONTRATADA|CONTRATANTE|TESTEMUNHA)\s*:/i.test(trimmed))
    ) {
      inSignatures = true;
      continue;
    }

    // Closing line detection
    if (
      /^E,\s*por estarem assim justos e contratados/i.test(trimmed) ||
      /^E,\s*por estarem justos e contratados/i.test(trimmed)
    ) {
      if (currentClause) {
        currentClause.conteudo = currentClause.conteudo.trim();
        clauses.push(currentClause);
        currentClause = null;
      }
      inClosing = true;
      closingLines.push(trimmed);
      continue;
    }

    if (inClosing) {
      if (!trimmed) continue;
      if (
        /^Firmado em\s+/i.test(trimmed) ||
        /^[^,]{2,45},\s+\d{1,2}\s+de\s+[a-zç]+\s+de\s+\d{4}\.?$/i.test(trimmed)
      ) {
        cityAndDate = trimmed;
      } else {
        closingLines.push(trimmed);
      }
      continue;
    }

    // Legacy "Firmado em ..." without formal closing
    if (!inClosing && /^Firmado em\s+/i.test(trimmed)) {
      if (currentClause) {
        currentClause.conteudo = currentClause.conteudo.trim();
        clauses.push(currentClause);
        currentClause = null;
      }
      inClosing = true;
      cityAndDate = trimmed;
      continue;
    }

    // Clause heading
    const headingMatch = trimmed.match(clauseHeadingRegex);
    if (headingMatch && (headingMatch[2] || /^CONDIÇÕES ESPECIAIS/i.test(headingMatch[1]))) {
      if (currentClause) {
        currentClause.conteudo = currentClause.conteudo.trim();
        clauses.push(currentClause);
      }
      const num = headingMatch[1].trim().toUpperCase();
      const titlePart = (headingMatch[2] || 'DISPOSIÇÕES ADICIONAIS').trim().toUpperCase();
      currentClause = {
        numero: num,
        titulo: titlePart,
        conteudo: '',
      };
      continue;
    }

    // Skip standalone "IDENTIFICAÇÃO DAS PARTES" label line in legacy text
    if (!currentClause && /^IDENTIFICAÇÃO DAS PARTES$/i.test(trimmed)) {
      continue;
    }

    if (currentClause) {
      if (!trimmed && !currentClause.conteudo) continue;
      currentClause.conteudo = currentClause.conteudo
        ? `${currentClause.conteudo}\n${rawLines[i].trimEnd()}`
        : rawLines[i].trimEnd();
    } else if (trimmed) {
      preambleLines.push(trimmed);
    }
  }

  if (currentClause) {
    currentClause.conteudo = currentClause.conteudo.trim();
    clauses.push(currentClause);
  }

  const closing =
    closingLines.join(' ').trim() ||
    'E, por estarem assim justos e contratados, firmam o presente instrumento em vias de igual teor e forma, ou por meio eletrônico com plena validade jurídica (MP nº 2.200-2/2001, Lei nº 14.063/2020 e art. 784, § 4º, do CPC).';

  const preamble = preambleLines.join('\n').trim();
  const baseDoc = {
    numeroContrato,
    legalTitle,
    subtitle: resolvedSubtitle,
    preamble,
    clauses,
    closing,
    cityAndDate,
    signatures: fallbackSignatures,
  };

  return {
    ...baseDoc,
    fullText: texto,
  };
}
