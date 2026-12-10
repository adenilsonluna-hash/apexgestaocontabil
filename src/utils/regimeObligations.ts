import {
  Client,
  RecurringTask,
  RecurringTaskCategory,
  RecurringTaskFrequency,
  TaxObligationReminder,
  TaxRegime,
} from '../types/apex';
import { todayIso, uid } from './format';

export const TAX_REGIME_LABELS: Record<TaxRegime, string> = {
  simples_nacional: 'Simples Nacional',
  lucro_presumido: 'Lucro Presumido',
  lucro_real: 'Lucro Real',
  mei: 'MEI (Microempreendedor Individual)',
};

export const TAX_REGIME_SHORT_LABELS: Record<TaxRegime, string> = {
  simples_nacional: 'Simples Nacional',
  lucro_presumido: 'Lucro Presumido',
  lucro_real: 'Lucro Real',
  mei: 'MEI',
};

export interface RegimeObligationTemplate {
  key: string;
  titulo: string;
  categoria: RecurringTaskCategory;
  frequencia: RecurringTaskFrequency;
  diaVencimento: number;
  mesAnual?: number;
  antecedenciaDias: number;
  descricao: string;
}

export const REGIME_OBLIGATIONS_MAP: Record<TaxRegime, RegimeObligationTemplate[]> = {
  simples_nacional: [
    {
      key: 'sn-pgdas',
      titulo: 'Apuração PGDAS-D e envio da guia DAS',
      categoria: 'fiscal',
      frequencia: 'mensal',
      diaVencimento: 20,
      antecedenciaDias: 5,
      descricao: 'Importação de XMLs, apuração do faturamento no PGDAS-D e envio da guia DAS ao portal.',
    },
    {
      key: 'sn-folha',
      titulo: 'Fechamento de Folha, DCTFWeb e FGTS Digital',
      categoria: 'folha',
      frequencia: 'mensal',
      diaVencimento: 20,
      antecedenciaDias: 5,
      descricao: 'Envio dos eventos do eSocial, transmissão DCTFWeb e emissão das guias INSS/FGTS.',
    },
    {
      key: 'sn-conciliacao',
      titulo: 'Conciliação bancária (.OFX) e fechamento contábil',
      categoria: 'contabil',
      frequencia: 'mensal',
      diaVencimento: 10,
      antecedenciaDias: 3,
      descricao: 'Importação do extrato OFX e conferência de partidas dobradas e balancete mensal.',
    },
    {
      key: 'sn-defis',
      titulo: 'Transmissão anual DEFIS e ECD/Balanço',
      categoria: 'fiscal',
      frequencia: 'anual',
      diaVencimento: 31,
      mesAnual: 3,
      antecedenciaDias: 15,
      descricao: 'Declaração de Informações Socioeconômicas e Fiscais (DEFIS) do Simples Nacional.',
    },
  ],
  lucro_presumido: [
    {
      key: 'lp-pis-cofins',
      titulo: 'Apuração PIS/COFINS (Cumulativo) e EFD-Contribuições',
      categoria: 'fiscal',
      frequencia: 'mensal',
      diaVencimento: 25,
      antecedenciaDias: 5,
      descricao: 'Apuração mensal de PIS (0,65%) e COFINS (3,00%) e entrega da EFD-Contribuições.',
    },
    {
      key: 'lp-iss-icms',
      titulo: 'Apuração de ISS / ICMS mensal',
      categoria: 'fiscal',
      frequencia: 'mensal',
      diaVencimento: 15,
      antecedenciaDias: 5,
      descricao: 'Conferência das notas fiscais NF-e/NFS-e emitidas e recebidas no mês.',
    },
    {
      key: 'lp-irpj-csll',
      titulo: 'Apuração Trimestral IRPJ e CSLL (Lucro Presumido)',
      categoria: 'fiscal',
      frequencia: 'trimestral',
      diaVencimento: 30,
      antecedenciaDias: 7,
      descricao: 'Fechamento trimestral das bases presumidas e emissão dos DARFs de IRPJ/CSLL.',
    },
    {
      key: 'lp-folha',
      titulo: 'Fechamento de Folha, eSocial, DCTFWeb e FGTS Digital',
      categoria: 'folha',
      frequencia: 'mensal',
      diaVencimento: 20,
      antecedenciaDias: 5,
      descricao: 'Apuração de encargos trabalhistas e disponibilização dos holerites.',
    },
    {
      key: 'lp-conciliacao',
      titulo: 'Conciliação bancária (.OFX) e Balancete mensal',
      categoria: 'contabil',
      frequencia: 'mensal',
      diaVencimento: 10,
      antecedenciaDias: 3,
      descricao: 'Importação de extrato bancário e revisão de contas patrimoniais e de resultado.',
    },
  ],
  lucro_real: [
    {
      key: 'lr-pis-cofins',
      titulo: 'Apuração PIS/COFINS (Não Cumulativo) + Créditos',
      categoria: 'fiscal',
      frequencia: 'mensal',
      diaVencimento: 25,
      antecedenciaDias: 7,
      descricao: 'Levantamento de débitos e créditos pelas NF-es de entrada/saída (1,65% / 7,60%).',
    },
    {
      key: 'lr-lalur',
      titulo: 'Apuração IRPJ / CSLL (LALUR) e Balancete de Suspensão',
      categoria: 'contabil',
      frequencia: 'mensal',
      diaVencimento: 28,
      antecedenciaDias: 7,
      descricao: 'Fechamento contábil rigoroso com DRE mensal, adições/exclusões e LALUR.',
    },
    {
      key: 'lr-sped',
      titulo: 'Entrega SPED Fiscal (EFD ICMS/IPI) e EFD-Reinf',
      categoria: 'fiscal',
      frequencia: 'mensal',
      diaVencimento: 15,
      antecedenciaDias: 5,
      descricao: 'Validação e transmissão das escriturações digitais obrigatórias.',
    },
    {
      key: 'lr-folha',
      titulo: 'Fechamento de Folha, Provisão Férias/13º e DCTFWeb',
      categoria: 'folha',
      frequencia: 'mensal',
      diaVencimento: 20,
      antecedenciaDias: 5,
      descricao: 'Folha analítica, provisões contábeis e envio das guias mensais.',
    },
  ],
  mei: [
    {
      key: 'mei-das',
      titulo: 'Envio da guia DAS-MEI mensal',
      categoria: 'fiscal',
      frequencia: 'mensal',
      diaVencimento: 20,
      antecedenciaDias: 5,
      descricao: 'Emissão e envio da guia fixa mensal DAS-MEI pelo Portal do Empreendedor.',
    },
    {
      key: 'mei-faturamento',
      titulo: 'Controle mensal de faturamento (teto anual R$ 81 mil)',
      categoria: 'financeiro',
      frequencia: 'mensal',
      diaVencimento: 5,
      antecedenciaDias: 3,
      descricao: 'Relatório mensal de receitas brutas com e sem emissão de nota fiscal.',
    },
    {
      key: 'mei-dasn',
      titulo: 'Declaração Anual DASN-SIMEI',
      categoria: 'fiscal',
      frequencia: 'anual',
      diaVencimento: 31,
      mesAnual: 5,
      antecedenciaDias: 15,
      descricao: 'Entrega da Declaração Anual do Simples Nacional para o Microempreendedor.',
    },
  ],
};

export interface RegimeTaxDefault {
  codigo: string;
  nome: string;
  diaVencimento: number;
  antecedenciaDias: number;
  observacao: string;
}

export const REGIME_TAX_REMINDERS_MAP: Record<TaxRegime, RegimeTaxDefault[]> = {
  simples_nacional: [
    {
      codigo: 'DAS',
      nome: 'DAS — Simples Nacional',
      diaVencimento: 20,
      antecedenciaDias: 5,
      observacao: 'Guia única mensal do Simples Nacional (PGDAS-D)',
    },
    {
      codigo: 'FGTS',
      nome: 'FGTS Digital',
      diaVencimento: 20,
      antecedenciaDias: 5,
      observacao: 'Recolhimento mensal sobre folha de pagamento',
    },
    {
      codigo: 'INSS',
      nome: 'INSS / DCTFWeb (DARF Previdenciário)',
      diaVencimento: 20,
      antecedenciaDias: 5,
      observacao: 'Contribuição previdenciária sobre folha e pró-labore',
    },
  ],
  lucro_presumido: [
    {
      codigo: 'PIS/COFINS',
      nome: 'PIS / COFINS Cumulativo (DARF)',
      diaVencimento: 25,
      antecedenciaDias: 5,
      observacao: 'Alíquotas cumulativas de 0,65% (PIS) e 3,00% (COFINS)',
    },
    {
      codigo: 'ISS',
      nome: 'ISS Municipal',
      diaVencimento: 15,
      antecedenciaDias: 5,
      observacao: 'Imposto sobre serviços prestados no município',
    },
    {
      codigo: 'DARF',
      nome: 'IRPJ / CSLL (Lucro Presumido)',
      diaVencimento: 30,
      antecedenciaDias: 7,
      observacao: 'Apuração trimestral sobre base presumida',
    },
    {
      codigo: 'FGTS',
      nome: 'FGTS Digital',
      diaVencimento: 20,
      antecedenciaDias: 5,
      observacao: 'Recolhimento mensal sobre folha',
    },
  ],
  lucro_real: [
    {
      codigo: 'PIS/COFINS',
      nome: 'PIS / COFINS Não Cumulativo (DARF)',
      diaVencimento: 25,
      antecedenciaDias: 7,
      observacao: 'Débitos e créditos fiscais (1,65% PIS / 7,60% COFINS)',
    },
    {
      codigo: 'DARF',
      nome: 'IRPJ / CSLL (Estimativa Mensal / LALUR)',
      diaVencimento: 30,
      antecedenciaDias: 7,
      observacao: 'Apuração pelo Lucro Real com compensação de prejuízos',
    },
    {
      codigo: 'FGTS',
      nome: 'FGTS Digital',
      diaVencimento: 20,
      antecedenciaDias: 5,
      observacao: 'Recolhimento mensal sobre folha',
    },
  ],
  mei: [
    {
      codigo: 'DAS',
      nome: 'DAS-MEI Mensal',
      diaVencimento: 20,
      antecedenciaDias: 5,
      observacao: 'Guia fixa mensal do Microempreendedor Individual',
    },
  ],
};

export const generateRecurringTasksForClientRegime = (
  client: Pick<Client, 'id' | 'nome' | 'regime'>,
  existingTasks: RecurringTask[],
  responsavel = 'Equipe Fiscal / Contábil',
  today = todayIso(),
): RecurringTask[] => {
  const regime: TaxRegime = client.regime || 'simples_nacional';
  const templates = REGIME_OBLIGATIONS_MAP[regime] || REGIME_OBLIGATIONS_MAP.simples_nacional;
  const existingTitles = new Set(
    existingTasks
      .filter((t) => t.cli === client.id)
      .map((t) => t.titulo.trim().toLowerCase()),
  );

  const created: RecurringTask[] = [];
  for (const tpl of templates) {
    if (existingTitles.has(tpl.titulo.trim().toLowerCase())) continue;
    created.push({
      id: uid(),
      cli: client.id,
      titulo: tpl.titulo,
      categoria: tpl.categoria,
      descricao: `${tpl.descricao} (${TAX_REGIME_SHORT_LABELS[regime]})`,
      frequencia: tpl.frequencia,
      diaVencimento: tpl.diaVencimento,
      mesAnual: tpl.mesAnual,
      antecedenciaDias: tpl.antecedenciaDias,
      responsavel,
      ativo: true,
      concluidos: [],
      criadoEm: today,
    });
  }
  return created;
};

export const generateTaxRemindersForClientRegime = (
  client: Pick<Client, 'id' | 'regime'>,
  existingReminders: TaxObligationReminder[],
): TaxObligationReminder[] => {
  const regime: TaxRegime = client.regime || 'simples_nacional';
  const templates = REGIME_TAX_REMINDERS_MAP[regime] || REGIME_TAX_REMINDERS_MAP.simples_nacional;
  const existingCodes = new Set(
    existingReminders
      .filter((r) => r.cli === client.id)
      .map((r) => r.codigo.trim().toUpperCase()),
  );

  const created: TaxObligationReminder[] = [];
  for (const tpl of templates) {
    if (existingCodes.has(tpl.codigo.trim().toUpperCase())) continue;
    created.push({
      id: uid(),
      cli: client.id,
      codigo: tpl.codigo,
      nome: tpl.nome,
      diaVencimento: tpl.diaVencimento,
      antecedenciaDias: tpl.antecedenciaDias,
      ativo: true,
      competenciasPagas: [],
      observacao: tpl.observacao,
    });
  }
  return created;
};
