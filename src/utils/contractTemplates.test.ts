import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONTRACT_ALTERATION_OPTIONS,
  CONTRACT_TEMPLATES,
  buildContractDocument,
  createDefaultContractFormData,
} from './contractTemplates';
import { generateContractDocBlob } from './contractGeneratorPdf';
import { createDefaultAccountantSeed, resolveDocumentAccountant } from './accountants';
import { DEFAULT_PROVIDER, createSeededState } from './finance';

test('CONTRACT_TEMPLATES exposes full suite of common corporate contract models', () => {
  const ids = CONTRACT_TEMPLATES.map((t) => t.id);
  assert.ok(ids.length >= 16);
  for (const required of [
    'constituicao',
    'alteracao_contratual_completa',
    'alteracao_endereco',
    'capital_social',
    'socios',
    'transformacao_ei_ltda',
    'transformacao_ltda_ei',
    'distrato_social',
    'abertura_filial',
    'cessao_quotas',
    'acordo_socios',
    'prestacao_servicos_contabeis',
    'prestacao_servicos_geral',
    'locacao_comercial',
    'parceria_comercial',
    'confissao_divida',
    'nda_confidencialidade',
    'procuracao_empresarial',
  ] as const) {
    assert.ok(ids.includes(required), `Missing template ${required}`);
  }
});

test('alteracao_contratual_completa supports choosing multiple simultaneous alterations with sequential clause numbers', () => {
  const state = createSeededState();
  const accountant = resolveDocumentAccountant({
    accountants: [createDefaultAccountantSeed(DEFAULT_PROVIDER)],
    config: state.config,
  });
  const client = state.c[0];

  const form = createDefaultContractFormData(
    'alteracao_contratual_completa',
    client,
    accountant,
    DEFAULT_PROVIDER,
  );
  form.alteracoesSelecionadas = [
    'razao_social',
    'endereco',
    'objeto_cnae',
    'capital_social',
    'socios',
    'administracao',
    'pro_labore',
    'filial',
    'consolidacao',
  ];
  form.novaRazaoSocial = 'COMÉRCIO NORTE CONSOLIDADO LTDA';
  form.novoEndereco = 'Av. Central, 999, Centro';
  form.capitalNovo = 200000;
  form.filialEndereco = 'Rua das Flores, 50, Rio Branco/AC';
  form.socios[0].nome = 'João Carlos';
  form.socios[0].cpf = '111.111.111-11';
  form.socios[1].nome = 'Ana Paula';
  form.socios[1].cpf = '222.222.222-22';

  const built = buildContractDocument(form, accountant, DEFAULT_PROVIDER, 'CT-2026-MULTI');
  assert.equal(CONTRACT_ALTERATION_OPTIONS.length, 10);
  // 9 chosen alteration clauses + 1 Foro clause = 10 clauses total, sequentially numbered
  assert.equal(built.clauses.length, 10);
  assert.equal(built.clauses[0].numero, 'CLÁUSULA PRIMEIRA');
  assert.equal(built.clauses[1].numero, 'CLÁUSULA SEGUNDA');
  assert.equal(built.clauses[8].numero, 'CLÁUSULA NONA');
  assert.ok(built.fullText.includes('COMÉRCIO NORTE CONSOLIDADO LTDA'));
  assert.ok(built.fullText.includes('Av. Central, 999, Centro'));
  assert.ok(built.fullText.includes('Rua das Flores, 50, Rio Branco/AC'));
  assert.ok(built.fullText.includes('PRÓ-LABORE'));
  assert.ok(built.fullText.includes('CONSOLIDAÇÃO INTEGRAL'));
});

test('buildContractDocument omits accountant signature and office branding for every template', () => {
  const state = createSeededState();
  const accountant = resolveDocumentAccountant({
    accountants: [createDefaultAccountantSeed(DEFAULT_PROVIDER)],
    config: state.config,
  });
  const client = state.c.find((c) => c.id === 'modelo-c1')!;

  for (const tpl of CONTRACT_TEMPLATES) {
    const form = createDefaultContractFormData(tpl.id, client, accountant, DEFAULT_PROVIDER);
    form.novoEndereco = 'Av. Brasil, nº 500, Centro, Cruzeiro do Sul/AC';
    form.capitalNovo = 120000;
    form.titularNome = 'João Carlos Almeida';
    form.titularCpf = '333.444.555-66';
    form.socios[0].nome = 'João Carlos Almeida';
    form.socios[0].cpf = '333.444.555-66';
    form.prestadoraNome = 'Contabilidade Modelo Ltda';
    form.contraparteNome = 'Parceiro Exemplo Ltda';

    const doc = buildContractDocument(form, accountant, DEFAULT_PROVIDER, 'CT-2026-001');
    assert.equal(doc.numeroContrato, 'CT-2026-001');
    assert.ok(doc.clauses.length >= 3);
    assert.ok(doc.fullText.includes(client.nome) || doc.fullText.includes(client.nome.toUpperCase()));
    assert.ok(!doc.fullText.includes(accountant.nome));
    assert.ok(!doc.fullText.includes(accountant.crc));
    assert.ok(!doc.fullText.includes(DEFAULT_PROVIDER.nome.toUpperCase()));
    assert.ok(doc.signatures.every((sig) => !sig.nome.includes(accountant.nome.toUpperCase())));
  }
});

test('prestacao_servicos_contabeis includes partners and tomador signatures without accountant', () => {
  const state = createSeededState();
  const accountant = resolveDocumentAccountant({
    accountants: [createDefaultAccountantSeed(DEFAULT_PROVIDER)],
    config: state.config,
  });
  const client = state.c[0];
  const form = createDefaultContractFormData(
    'prestacao_servicos_contabeis',
    client,
    accountant,
    DEFAULT_PROVIDER,
  );
  form.prestadoraNome = 'Contabilidade Alpha S/S';
  form.prestadoraDoc = '11.222.333/0001-44';
  form.socios[0].nome = 'Marcos Andrade';
  form.socios[0].cpf = '111.222.333-44';
  form.socios[1].nome = 'Carla Mendes';
  form.socios[1].cpf = '555.666.777-88';
  form.tomadorRepresentante = 'Roberto Souza';
  form.tomadorRepresentanteCpf = '999.888.777-66';
  form.honorariosMensais = 1200;
  form.diaVencimentoHonorarios = 15;

  const doc = buildContractDocument(form, accountant, DEFAULT_PROVIDER, 'CT-2026-077');
  assert.equal(doc.legalTitle, 'CONTRATO DE PRESTAÇÃO DE SERVIÇOS CONTÁBEIS E ASSESSORIA EMPRESARIAL');
  assert.equal(doc.signatures.length, 3);
  assert.equal(doc.signatures[0].nome, 'MARCOS ANDRADE');
  assert.ok(doc.signatures[0].sub.includes('Sócio(a) Administrador(a) · Contratada'));
  assert.equal(doc.signatures[1].nome, 'CARLA MENDES');
  assert.ok(doc.signatures[1].sub.includes('Sócio(a) · Contratada'));
  assert.equal(doc.signatures[2].nome, 'ROBERTO SOUZA');
  assert.ok(doc.signatures[2].sub.includes('Tomador dos Serviços (Contratante)'));
  assert.ok(doc.fullText.includes('R$ 1.200,00'));
  assert.ok(doc.fullText.includes('todo dia 15'));
  assert.ok(doc.clauses.length >= 12);
  assert.ok(doc.fullText.includes('Resolução CFC nº 1.590/2020'));
  assert.ok(doc.fullText.includes('13º (décimo terceiro) honorário contábil'));
  assert.ok(doc.fullText.includes('arts. 1.177 e 1.178 do Código Civil'));
  assert.ok(doc.fullText.includes('NBC PG 01'));
  assert.ok(doc.fullText.includes('Lei nº 13.709/2018'));
  assert.ok(doc.fullText.includes('Lei nº 9.613/1998'));
  assert.ok(doc.fullText.includes('Termo de Transferência de Responsabilidade Técnica'));
  assert.ok(doc.fullText.includes('Lei nº 14.063/2020'));
});

test('generateContractDocBlob HTML starts directly with contract type heading without redundant header', async () => {
  const state = createSeededState();
  const accountant = resolveDocumentAccountant({
    accountants: [createDefaultAccountantSeed(DEFAULT_PROVIDER)],
    config: state.config,
  });
  const client = state.c.find((c) => c.id === 'modelo-c1')!;
  const form = createDefaultContractFormData(
    'constituicao',
    client,
    accountant,
    DEFAULT_PROVIDER,
  );
  const built = buildContractDocument(form, accountant, DEFAULT_PROVIDER, 'CT-2026-099');
  const { blob } = generateContractDocBlob(built, accountant, DEFAULT_PROVIDER);
  const html = await blob.text();

  assert.ok(!html.includes(DEFAULT_PROVIDER.nome));
  assert.ok(!html.includes(accountant.nome));
  assert.ok(!html.includes(accountant.crc));
  assert.ok(!html.includes('INSTRUMENTO PARTICULAR SOCIETÁRIO'));
  assert.ok(!html.includes('class="header"'));
  assert.ok(html.includes(`<h1>${built.legalTitle}`));
});

test('transformation templates include source and target corporate forms', () => {
  const state = createSeededState();
  const accountant = resolveDocumentAccountant({
    accountants: [createDefaultAccountantSeed(DEFAULT_PROVIDER)],
    config: state.config,
  });

  const eiToLtda = createDefaultContractFormData(
    'transformacao_ei_ltda',
    state.c[0],
    accountant,
    DEFAULT_PROVIDER,
  );
  eiToLtda.razaoSocial = 'COMÉRCIO NORTE EI';
  eiToLtda.novaRazaoSocial = 'COMÉRCIO NORTE LTDA';
  const builtEiLtda = buildContractDocument(eiToLtda, accountant, DEFAULT_PROVIDER);
  assert.ok(builtEiLtda.fullText.includes('EMPRESÁRIO INDIVIDUAL EM SOCIEDADE LIMITADA'));
  assert.ok(builtEiLtda.fullText.includes('COMÉRCIO NORTE LTDA'));

  const ltdaToEi = createDefaultContractFormData(
    'transformacao_ltda_ei',
    state.c[0],
    accountant,
    DEFAULT_PROVIDER,
  );
  ltdaToEi.razaoSocial = 'COMÉRCIO NORTE LTDA';
  ltdaToEi.novaRazaoSocial = 'COMÉRCIO NORTE EI';
  const builtLtdaEi = buildContractDocument(ltdaToEi, accountant, DEFAULT_PROVIDER);
  assert.ok(builtLtdaEi.fullText.includes('SOCIEDADE LIMITADA EM EMPRESÁRIO INDIVIDUAL'));
  assert.ok(builtLtdaEi.fullText.includes('COMÉRCIO NORTE EI'));
});

test('witness signatures appear ONLY on confissao_divida (art. 784, III, CPC) and are omitted from all other templates', () => {
  const state = createSeededState();
  const accountant = resolveDocumentAccountant({
    accountants: [createDefaultAccountantSeed(DEFAULT_PROVIDER)],
    config: state.config,
  });
  const client = state.c[0];

  for (const tpl of CONTRACT_TEMPLATES) {
    const form = createDefaultContractFormData(tpl.id, client, accountant, DEFAULT_PROVIDER);
    form.prestadoraNome = 'Contabilidade Modelo Ltda';
    form.contraparteNome = 'Credor Exemplo Ltda';
    const doc = buildContractDocument(form, accountant, DEFAULT_PROVIDER, 'CT-2026-WIT');

    const hasWitnessSig = doc.signatures.some((s) => /TESTEMUNHA/i.test(s.nome));
    if (tpl.id === 'confissao_divida') {
      assert.equal(hasWitnessSig, true, 'confissao_divida must include 2 witness signatures (art. 784, III, CPC)');
      assert.equal(doc.signatures.filter((s) => /TESTEMUNHA/i.test(s.nome)).length, 2);
      assert.ok(doc.closing.includes('art. 784, inciso III, do CPC'));
    } else {
      assert.equal(hasWitnessSig, false, `Template ${tpl.id} must NOT include witness signatures`);
      assert.ok(
        !/testemunha/i.test(doc.closing),
        `Template ${tpl.id} closing must NOT mention testemunhas`,
      );
    }
  }
});
