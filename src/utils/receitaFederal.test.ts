import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRfbSummaryNote,
  findCpfInAppState,
  lookupCnpjReceitaFederal,
  normalizeBrasilApiCnpj,
  normalizeCnpjWsResponse,
} from './receitaFederal';
import { AppState } from '../types/apex';

test('normalizeBrasilApiCnpj maps BrasilAPI payload to normalized RFB data', () => {
  const normalized = normalizeBrasilApiCnpj({
    cnpj: '00000000000191',
    razao_social: 'BANCO DO BRASIL SA',
    nome_fantasia: 'DIRECAO GERAL',
    descricao_situacao_cadastral: 'ATIVA',
    data_inicio_atividade: '1966-08-01',
    porte: 'DEMAIS',
    natureza_juridica: 'Sociedade de Economia Mista',
    capital_social: 120000000000,
    cnae_fiscal: 6422100,
    cnae_fiscal_descricao: 'Bancos múltiplos, com carteira comercial',
    opcao_pelo_simples: false,
    opcao_pelo_mei: false,
    ddd_telefone_1: '6134939002',
    email: 'CONTATO@BB.COM.BR',
    cep: '70040912',
    descricao_tipo_de_logradouro: 'SETOR',
    logradouro: 'SAUN QUADRA 5 LOTE B',
    numero: 'S/N',
    complemento: 'TORRE NORTE',
    bairro: 'ASA NORTE',
    municipio: 'BRASILIA',
    uf: 'df',
    qsa: [{ nome_socio: 'TARCIANA MEDEIROS', qualificacao_socio: 'Presidente' }],
  });

  assert.equal(normalized.cnpj, '00.000.000/0001-91');
  assert.equal(normalized.razaoSocial, 'BANCO DO BRASIL SA');
  assert.equal(normalized.statusSistema, 'ativo');
  assert.equal(normalized.cnaeCodigo, '6422-1/00');
  assert.equal(normalized.telefone, '(61) 3493-9002');
  assert.equal(normalized.email, 'contato@bb.com.br');
  assert.equal(normalized.endereco.cep, '70040-912');
  assert.equal(normalized.endereco.uf, 'DF');
  assert.equal(normalized.qsa.length, 1);
  assert.match(buildRfbSummaryNote(normalized), /DIRECAO GERAL/);
});

test('normalizeCnpjWsResponse maps publica.cnpj.ws payload accurately', () => {
  const normalized = normalizeCnpjWsResponse({
    razao_social: 'APEX CONTABILIDADE LTDA',
    capital_social: '50000.00',
    porte: { descricao: 'Micro Empresa' },
    natureza_juridica: { descricao: 'Sociedade Empresária Limitada' },
    simples: { simples: 'Sim', mei: 'Não' },
    estabelecimento: {
      cnpj: '11222333000181',
      nome_fantasia: 'APEX',
      situacao_cadastral: 'Ativa',
      data_inicio_atividade: '2020-03-10',
      tipo_logradouro: 'RUA',
      logradouro: 'ESPIRITO SANTO',
      numero: '761',
      bairro: 'CRUZEIRAO',
      cep: '69980000',
      ddd1: '68',
      telefone1: '999570092',
      email: 'contato@apex.com.br',
      atividade_principal: { subclasse: '6920601', descricao: 'Atividades de contabilidade' },
      cidade: { nome: 'Cruzeiro do Sul' },
      estado: { sigla: 'AC' },
    },
    socios: [{ nome: 'ADENILSON LUNA', qualificacao_socio: { descricao: 'Sócio-Administrador' } }],
  });

  assert.equal(normalized.cnpj, '11.222.333/0001-81');
  assert.equal(normalized.regimeSugerido, 'simples_nacional');
  assert.equal(normalized.cnaeCodigo, '6920-6/01');
  assert.equal(normalized.telefone, '(68) 99957-0092');
  assert.equal(normalized.endereco.logradouro, 'RUA ESPIRITO SANTO');
  assert.equal(normalized.endereco.cidade, 'Cruzeiro do Sul');
  assert.equal(normalized.endereco.uf, 'AC');
  assert.equal(normalized.qsa[0].nome, 'ADENILSON LUNA');
});

test('lookupCnpjReceitaFederal rejects invalid CNPJ before network calls', async () => {
  const shortRes = await lookupCnpjReceitaFederal('12345');
  assert.equal(shortRes.ok, false);
  const invalidRes = await lookupCnpjReceitaFederal('00.000.000/0001-99');
  assert.equal(invalidRes.ok, false);
});

test('findCpfInAppState matches existing CPF across clients and team', () => {
  const partialState = {
    c: [
      {
        id: 'c1',
        nome: 'Maria Silva',
        doc: '529.982.247-25',
        email: 'maria@exemplo.com',
        tel: '(68) 99911-2233',
      },
    ],
    portalRequests: [],
    hrEmployees: [],
    team: [],
  } as unknown as AppState;

  const found = findCpfInAppState('52998224725', partialState);
  assert.ok(found);
  assert.equal(found.nome, 'Maria Silva');
  assert.equal(found.sourceLabel, 'Cadastro de Clientes');
});
