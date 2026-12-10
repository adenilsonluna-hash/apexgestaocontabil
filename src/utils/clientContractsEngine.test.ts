import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, Contract, LedgerEntry, Plan, ProviderConfig } from '../types/apex';
import {
  associateOrphanContractToClient,
  buildStructuredAccountingServiceContract,
  changeClientContractPlan,
  createAutomaticClientContract,
  findOrphanContracts,
  migrateLegacyContractsForClientIntegration,
  resolveContractEffectiveStatus,
  resolveContractPlanDisplay,
  transitionClientContractStatus,
} from './clientContractsEngine';
import {
  parseContractTextToStandardizedDocument,
  STANDARD_ACCOUNTING_LEGAL_TITLE,
} from './accountingContractLegalModel';
import {
  generateServiceContractDocBlob,
  resolveContractStructuredDocument,
} from './serviceContractPdf';

const provider: ProviderConfig = {
  nome: 'APEX Contabilidade Ltda',
  cpf: '12.345.678/0001-99',
  contador: 'Adenilson Luna',
  cidade: 'São Paulo/SP',
  contato: '(11) 99999-0000',
  email: 'contato@apexcontabil.com.br',
  endereco: 'Av. Paulista, 1000 - São Paulo/SP',
  pixTipo: 'cnpj',
  pixChave: '12.345.678/0001-99',
  pixNome: 'APEX Contabilidade Ltda',
};

const planStart: Plan = {
  id: 'plan-start',
  nome: 'Plano Start',
  desc: 'Essencial para MEI e microempresas',
  publicoAlvo: 'MEI e Microempresas',
  periodicidade: 'mensal',
  reajusteIndice: 'IPCA',
  beneficios: ['Escrituração fiscal mensal', 'Apuração DAS / Simples', 'Atendimento WhatsApp'],
  status: 'ativo',
  precos: [
    { id: 't1', r: 'Até R$ 20 mil/mês', valor: 350 },
    { id: 't2', r: 'Até R$ 50 mil/mês', valor: 550 },
  ],
};

const planPro: Plan = {
  id: 'plan-pro',
  nome: 'Plano Empresarial Pro',
  desc: 'Contabilidade completa + folha + consultoria',
  publicoAlvo: 'PMEs em crescimento',
  periodicidade: 'mensal',
  reajusteIndice: 'IGPM',
  beneficios: [
    'Contabilidade completa e balancetes',
    'Departamento Pessoal até 10 colaboradores',
    'Reunião trimestral de planejamento tributário',
  ],
  status: 'ativo',
  precos: [{ id: 't3', r: 'Empresarial padrão', valor: 1200 }],
};

const clientA: Client = {
  id: 'cli-a',
  codigo: 'CLI-0001',
  nome: 'Atlântico Tecnologia Ltda',
  doc: '22.333.444/0001-55',
  regime: 'simples_nacional',
  email: 'financeiro@atlantico.com.br',
  tel: '(11) 98888-7777',
  end: 'Rua das Flores, 200 - São Paulo/SP',
  st: 'ativo',
};

test('createAutomaticClientContract auto-generates unique CTR code, frozen plan snapshot, legal text, and installments', () => {
  const result = createAutomaticClientContract({
    client: clientA,
    plan: planStart,
    existingContracts: [],
    provider,
    valorMensal: 550,
    faixaLabel: 'Até R$ 50 mil/mês',
    diaVencimento: 10,
    formaPagamento: 'Pix',
    dataContratacao: '2026-12-04',
    inicioVigencia: '2026-12-04',
    prazoMeses: 12,
    responsavel: 'Adenilson Luna',
  });

  assert.equal(result.contract.codigo, 'CTR-0001');
  assert.equal(result.contract.cli, 'cli-a');
  assert.equal(result.contract.pl, 'plan-start');
  assert.equal(result.contract.valor, 550);
  assert.equal(result.contract.status, 'ativo');
  assert.equal(result.contract.fim, '2027-12-04');
  assert.equal(result.contract.planoSnapshot?.planNome, 'Plano Start');
  assert.equal(result.contract.planoSnapshot?.beneficios.length, 3);
  assert.equal(result.contract.historicoPlanos?.length, 1);
  assert.equal(result.installments.length, 12);
  assert.ok(result.contract.textoContrato?.includes('Atlântico Tecnologia Ltda'));
  assert.ok(result.contract.textoContrato?.includes('APEX Contabilidade Ltda'));
  assert.ok(result.contract.textoContrato?.includes('Plano Start'));
  assert.ok(result.contract.textoContrato?.includes('Escrituração fiscal mensal'));
});

test('updating catalog plan does NOT retroactively alter frozen contract snapshot or signed contracts', () => {
  const { contract } = createAutomaticClientContract({
    client: clientA,
    plan: planStart,
    existingContracts: [],
    provider,
    valorMensal: 350,
    diaVencimento: 10,
    dataContratacao: '2026-12-04',
    inicioVigencia: '2026-12-04',
    prazoMeses: 12,
  });

  const signedContract: Contract = {
    ...contract,
    assinaturaDigital: {
      protocolo: 'PROT-001',
      status: 'assinado',
      token: 'tok-1',
      solicitadoEmIso: '2026-12-04T10:00:00Z',
      solicitadoPor: 'Adenilson',
      signatarioNome: 'Atlântico',
      assinadoEmIso: '2026-12-04T11:00:00Z',
    },
  };

  // Catalog plan is edited later with a completely different name, description, and benefits
  const editedCatalogPlan: Plan = {
    ...planStart,
    nome: 'Plano Start 2027 Reajustado',
    desc: 'Nova descrição comercial',
    beneficios: ['Benefício alterado posteriormente'],
  };

  const display = resolveContractPlanDisplay(signedContract, [editedCatalogPlan]);
  assert.equal(display.planNome, 'Plano Start');
  assert.equal(display.planDesc, 'Essencial para MEI e microempresas');
  assert.deepEqual(display.beneficios, planStart.beneficios);
  assert.equal(display.isFrozenSnapshot, true);
  assert.equal(display.isLockedBySignature, true);
});

test('changeClientContractPlan preserves prior plan history and protects signed contracts from mutation', () => {
  const { contract, installments } = createAutomaticClientContract({
    client: clientA,
    plan: planStart,
    existingContracts: [],
    provider,
    valorMensal: 350,
    diaVencimento: 10,
    dataContratacao: '2026-12-04',
    inicioVigencia: '2026-12-04',
    prazoMeses: 6,
  });

  // 1) Unsigned contract upgrade updates in place and records full prior plan history
  const upgraded = changeClientContractPlan({
    contract,
    client: clientA,
    newPlan: planPro,
    allPlans: [planStart, planPro],
    allContracts: [contract],
    allEntries: installments,
    provider,
    newValor: 1200,
    today: '2026-12-04',
    observacao: 'Upgrade para incluir folha de pagamento',
  });

  assert.equal(upgraded.createdNewVersionBecauseSigned, false);
  assert.equal(upgraded.activeContract.pl, 'plan-pro');
  assert.equal(upgraded.activeContract.valor, 1200);
  const lastHistory = upgraded.activeContract.historicoPlanos?.at(-1);
  assert.equal(lastHistory?.tipo, 'alteracao_plano');
  assert.equal(lastHistory?.planoAnteriorNome, 'Plano Start');
  assert.equal(lastHistory?.planoAnteriorValor, 350);
  assert.deepEqual(lastHistory?.planoAnteriorBeneficios, planStart.beneficios);
  assert.equal(lastHistory?.planoNovoNome, 'Plano Empresarial Pro');

  // 2) Signed contract upgrade preserves the signed contract untouched and creates a new CTR version
  const signedOriginal: Contract = {
    ...contract,
    assinaturaDigital: {
      protocolo: 'PROT-SIGNED',
      status: 'assinado',
      token: 'tok-signed',
      solicitadoEmIso: '2026-12-04T10:00:00Z',
      solicitadoPor: 'APEX',
      signatarioNome: 'Atlântico',
      assinadoEmIso: '2026-12-04T11:00:00Z',
    },
  };

  const upgradedSigned = changeClientContractPlan({
    contract: signedOriginal,
    client: clientA,
    newPlan: planPro,
    allPlans: [planStart, planPro],
    allContracts: [signedOriginal],
    allEntries: installments,
    provider,
    newValor: 1200,
    today: '2026-12-04',
  });

  assert.equal(upgradedSigned.createdNewVersionBecauseSigned, true);
  assert.equal(upgradedSigned.updatedContracts.length, 2);
  // Original signed contract remains 100% untouched
  assert.equal(upgradedSigned.updatedContracts[0].pl, 'plan-start');
  assert.equal(upgradedSigned.updatedContracts[0].valor, 350);
  assert.equal(upgradedSigned.activeContract.codigo, 'CTR-0002');
  assert.equal(upgradedSigned.activeContract.pl, 'plan-pro');
});

test('resolveContractEffectiveStatus supports all 5 contract statuses and transitionClientContractStatus records history', () => {
  const baseContract: Contract = {
    id: 'm1',
    codigo: 'CTR-0001',
    cli: 'cli-a',
    pl: 'plan-start',
    desc: 'Mensalidade',
    valor: 350,
    dia: 10,
    fim: '2026-10-01',
    status: 'ativo',
  };

  assert.equal(resolveContractEffectiveStatus(baseContract, [], '2026-12-04'), 'vencido');
  assert.equal(
    resolveContractEffectiveStatus({ ...baseContract, fim: '2027-12-04' }, [], '2026-12-04'),
    'ativo',
  );
  assert.equal(
    resolveContractEffectiveStatus({ ...baseContract, status: 'pendente' }, [], '2026-12-04'),
    'pendente',
  );
  assert.equal(
    resolveContractEffectiveStatus({ ...baseContract, status: 'suspenso' }, [], '2026-12-04'),
    'suspenso',
  );

  const cancelled = transitionClientContractStatus({
    contract: { ...baseContract, fim: '2027-12-04' },
    nextStatus: 'cancelado',
    today: '2026-12-04',
    motivo: 'Solicitação do cliente',
  });
  assert.equal(resolveContractEffectiveStatus(cancelled, [], '2026-12-04'), 'cancelado');
  assert.equal(cancelled.encerradoEm, '2026-12-04');
  assert.equal(cancelled.historicoPlanos?.at(-1)?.tipo, 'encerramento');
});

test('legacy migration and orphan contract preservation keep all records intact without data loss', () => {
  const legacyLinked: Contract = {
    id: 'legacy-1',
    codigo: 'CTR-0001',
    cli: 'cli-a',
    pl: 'plan-start',
    desc: 'Mensalidade – Plano Start',
    valor: 350,
    dia: 10,
    criadoEm: '2025-06-01',
  };
  const orphanContract: Contract = {
    id: 'orphan-1',
    codigo: 'CTR-0002',
    cli: 'deleted-client-id',
    pl: 'plan-pro',
    desc: 'Mensalidade – Plano Pro',
    valor: 1200,
    dia: 15,
  };

  const migrated = migrateLegacyContractsForClientIntegration(
    [legacyLinked, orphanContract],
    [planStart, planPro],
    [clientA],
    provider,
    '2026-12-04',
  );

  assert.equal(migrated.length, 2);
  assert.equal(migrated[0].planoSnapshot?.planNome, 'Plano Start');
  assert.ok(migrated[0].textoContrato?.includes('Atlântico Tecnologia Ltda'));

  const orphans = findOrphanContracts(migrated, [clientA]);
  assert.equal(orphans.length, 1);
  assert.equal(orphans[0].id, 'orphan-1');

  const associated = associateOrphanContractToClient({
    contract: orphans[0],
    client: clientA,
    plans: [planStart, planPro],
    provider,
    today: '2026-12-04',
  });
  assert.equal(associated.cli, 'cli-a');
  assert.ok(associated.textoContrato?.includes('Atlântico Tecnologia Ltda'));
  assert.equal(associated.historicoPlanos?.at(-1)?.tipo, 'associacao_cliente');
});

test('buildStructuredAccountingServiceContract includes all Brazilian legal protections and matches Central de Soluções structure', () => {
  const doc = buildStructuredAccountingServiceContract({
    contractCode: 'CTR-0042',
    client: clientA,
    planDisplay: {
      planNome: planPro.nome,
      planDesc: planPro.desc,
      beneficios: planPro.beneficios || [],
      periodicidade: 'mensal',
      reajusteIndice: 'IGPM',
      faixaLabel: 'Empresarial padrão',
    },
    provider,
    valorMensal: 1200,
    diaVencimento: 15,
    formaPagamento: 'Boleto bancário',
    dataContratacao: '2026-12-05',
    inicioVigencia: '2026-12-05',
    prazoMeses: 12,
    fimVigencia: '2027-12-05',
    observacoes: 'Inclui atendimento prioritário via canal dedicado.',
  });

  assert.equal(doc.legalTitle, STANDARD_ACCOUNTING_LEGAL_TITLE);
  assert.equal(doc.numeroContrato, 'CTR-0042');
  assert.ok(doc.clauses.length >= 12);
  assert.equal(doc.clauses[0].numero, 'CLÁUSULA PRIMEIRA');
  assert.equal(doc.clauses[1].numero, 'CLÁUSULA SEGUNDA');
  assert.equal(doc.clauses[doc.clauses.length - 1].numero, 'FORO E DISPOSIÇÕES FINAIS');

  // Verify core Brazilian legal citations & office financial/ethical safeguards
  for (const snippet of [
    'Resolução CFC nº 1.590/2020',
    'arts. 593 a 609 do Código Civil',
    '13º (décimo terceiro) honorário contábil',
    'multa moratória de 2%',
    'juros de mora de 1%',
    'art. 476 do Código Civil',
    'NBC PG 01',
    'não implicará retenção abusiva de livros',
    '5º (quinto) dia útil',
    'Carta de Responsabilidade da Administração',
    'arts. 1.177 e 1.178 do Código Civil',
    'Lei nº 13.709/2018',
    'Lei nº 9.613/1998',
    'Resolução CFC nº 1.721/2024',
    'COAF',
    'aviso prévio mínimo de 30 (trinta) dias',
    'Termo de Transferência de Responsabilidade Técnica',
    'Lei nº 14.063/2020',
    'MP' === 'MP' ? 'Medida Provisória nº 2.200-2/2001' : '',
    'Inclui atendimento prioritário via canal dedicado.',
  ]) {
    assert.ok(doc.fullText.includes(snippet), `Missing expected legal provision: ${snippet}`);
  }

  // Parties-only signature block: CONTRATADA and CONTRATANTE (no witnesses required by law)
  assert.equal(doc.signatures.length, 2);
  assert.equal(doc.signatures[0].nome, 'APEX CONTABILIDADE LTDA');
  assert.equal(doc.signatures[1].nome, 'ATLÂNTICO TECNOLOGIA LTDA');
  assert.ok(!doc.fullText.includes('TESTEMUNHA'));
  assert.ok(!doc.fullText.includes('na presença das testemunhas'));
});

test('parseContractTextToStandardizedDocument and DOC export preserve Central de Soluções layout for edited contracts', async () => {
  const { contract } = createAutomaticClientContract({
    client: clientA,
    plan: planStart,
    existingContracts: [],
    provider,
    valorMensal: 550,
    diaVencimento: 10,
    dataContratacao: '2026-12-05',
    inicioVigencia: '2026-12-05',
    prazoMeses: 12,
  });

  const editedContract: Contract = {
    ...contract,
    textoContrato: `${contract.textoContrato}\n`,
  };
  const planDisplay = resolveContractPlanDisplay(editedContract, [planStart]);
  const structured = resolveContractStructuredDocument(
    editedContract,
    clientA,
    planDisplay,
    provider,
  );

  assert.equal(structured.legalTitle, STANDARD_ACCOUNTING_LEGAL_TITLE);
  assert.ok(structured.clauses.length >= 12);
  assert.ok(structured.preamble.includes('ATLÂNTICO TECNOLOGIA LTDA'));
  assert.equal(structured.signatures.length, 2);

  const parsedCustom = parseContractTextToStandardizedDocument({
    texto:
      'CONTRATO Nº CTR-0099 — CONTRATO PERSONALIZADO\nPartes / Empresa: APEX × Cliente\n\nPreâmbulo customizado.\n\nCLÁUSULA PRIMEIRA — DO OBJETO\nTexto personalizado.\n\nE, por estarem assim justos e contratados, assinam.\n\nSão Paulo/SP, 05 de dezembro de 2026.',
    numeroContrato: 'CTR-0099',
    subtitle: 'APEX × Cliente',
    fallbackCityAndDate: 'São Paulo/SP, 05 de dezembro de 2026.',
    fallbackSignatures: structured.signatures,
  });
  assert.equal(parsedCustom.clauses.length, 1);
  assert.equal(parsedCustom.clauses[0].numero, 'CLÁUSULA PRIMEIRA');
  assert.equal(parsedCustom.clauses[0].titulo, 'DO OBJETO');

  const { blob, filename } = generateServiceContractDocBlob({
    contract: editedContract,
    client: clientA,
    planDisplay,
    provider,
  });
  const html = await blob.text();
  assert.ok(filename.endsWith('.doc'));
  assert.ok(html.includes(STANDARD_ACCOUNTING_LEGAL_TITLE));
  assert.ok(html.includes('border-bottom: 2px solid #d4a437'));
  assert.ok(html.includes('CLÁUSULA PRIMEIRA'));
});

test('migration upgrades unedited unsigned legacy short contracts while protecting signed and manually edited contracts', () => {
  const legacyShortText = [
    'CONTRATO DE PRESTAÇÃO DE SERVIÇOS CONTÁBEIS — CTR-0001',
    'CLÁUSULA 1ª — DO OBJETO E ESCOPO DO PLANO',
    '1.1. Texto curto antigo.',
    'CLÁUSULA 5ª — DO FORO',
    '5.1. Foro antigo.',
  ].join('\n');

  const unsignedLegacy: Contract = {
    id: 'c-unsigned',
    codigo: 'CTR-0001',
    cli: 'cli-a',
    pl: 'plan-start',
    desc: 'Mensalidade',
    valor: 350,
    dia: 10,
    criadoEm: '2026-01-10',
    textoContrato: legacyShortText,
  };

  const signedLegacy: Contract = {
    ...unsignedLegacy,
    id: 'c-signed',
    codigo: 'CTR-0002',
    assinaturaDigital: {
      protocolo: 'PROT-LOCK',
      status: 'assinado',
      token: 'tok-lock',
      solicitadoEmIso: '2026-01-10T10:00:00Z',
      solicitadoPor: 'APEX',
      signatarioNome: 'Atlântico',
      assinadoEmIso: '2026-01-10T11:00:00Z',
    },
  };

  const manuallyEditedLegacy: Contract = {
    ...unsignedLegacy,
    id: 'c-edited',
    codigo: 'CTR-0003',
    historicoPlanos: [
      {
        id: 'h1',
        data: '2026-02-01',
        tipo: 'edicao_contrato',
        responsavel: 'Adenilson',
        observacao: 'Cláusula editada manualmente.',
      },
    ],
  };

  const migrated = migrateLegacyContractsForClientIntegration(
    [unsignedLegacy, signedLegacy, manuallyEditedLegacy],
    [planStart],
    [clientA],
    provider,
    '2026-12-05',
  );

  // 1) Unsigned & unedited legacy contract upgraded to robust legal model
  assert.ok(migrated[0].textoContrato?.includes('Resolução CFC nº 1.590/2020'));
  assert.equal(migrated[0].valor, 350);

  // 2) Signed contract preserved byte-for-byte
  assert.equal(migrated[1].textoContrato, legacyShortText);

  // 3) Manually edited contract preserved byte-for-byte
  assert.equal(migrated[2].textoContrato, legacyShortText);
});
