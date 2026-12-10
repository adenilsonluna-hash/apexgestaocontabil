import assert from 'node:assert/strict';
import test from 'node:test';
import { Client, HrEmployee, ProviderConfig } from '../types/apex';
import {
  calculateTerminationValues,
  calculateVacationValues,
  computeCompanyPayrollBatch,
} from './dpCalculations';
import { DP_DOCUMENT_TEMPLATES, DpDocumentTemplateId } from './dpDocumentTemplates';
import {
  generateCompanyPayrollReportPdf,
  generateTrctPdf,
  generateVacationReceiptPdf,
} from './dpPdfExports';
import { calculatePayroll } from './payrollCalc';
import { generateCompanyPayslipsBatchPdf, generatePayslipPdf } from './payslipPdf';

const provider: ProviderConfig = {
  nome: 'APEX Inteligência Empresarial Ltda',
  contador: 'Adenilson de Lima Luna',
  cpf: '12.345.678/0001-90',
  contato: '(68) 99957-0092',
  email: 'contato@apex.com.br',
  endereco: 'Cruzeiro do Sul / AC',
  cidade: 'Cruzeiro do Sul / AC',
  pixTipo: 'cnpj',
  pixChave: '12.345.678/0001-90',
  pixNome: 'APEX Inteligência Empresarial Ltda',
};

const client: Client = {
  id: 'cli-wv',
  codigo: '006',
  nome: 'W V OLIVEIRA',
  doc: '15.348.355/0001-43',
  end: 'R ANTONIO COSTEIRA, 383 - MANOEL TERCAS - CRUZEIRO DO SUL / AC',
  email: 'financeiro@wvoliveira.com.br',
  tel: '(68) 99999-0000',
  regime: 'simples_nacional',
  st: 'ativo',
};

const employees: HrEmployee[] = [
  {
    id: 'emp-1',
    cli: 'cli-wv',
    matricula: '0012',
    nome: 'UEVERTON BRITO OLIVEIRA',
    cpf: '019.479.592-63',
    ctps: '00194795',
    ctpsSerie: '9263',
    ctpsUf: 'AC',
    cargo: 'Adesivador',
    cbo: '5199-05',
    tipoContrato: 'clt',
    dataAdmissao: '2024-06-01',
    salario: 1621,
    cargaHorariaMensal: 220,
    dependentes: 0,
    status: 'ativo',
    documentos: [],
    origem: 'escritorio',
    criadoEm: '2024-06-01',
  },
  {
    id: 'emp-2',
    cli: 'cli-wv',
    matricula: '0013',
    nome: 'ADALBERTO BARRETO DE CASTRO',
    cpf: '836.107.662-04',
    ctps: '00131542',
    ctpsSerie: '00004',
    ctpsUf: 'AC',
    cargo: 'Soldador',
    cbo: '7242-15',
    tipoContrato: 'clt',
    dataAdmissao: '2025-01-01',
    salario: 1621,
    cargaHorariaMensal: 220,
    dependentes: 0,
    status: 'ativo',
    documentos: [],
    origem: 'escritorio',
    criadoEm: '2025-01-01',
  },
];

const ALL_TEMPLATES: DpDocumentTemplateId[] = [
  'classico_contabil',
  'corporativo_moderno',
  'bancario_sintetico',
];

test('catalog defines exactly 3 distinct legally compliant accounting document templates', () => {
  assert.equal(DP_DOCUMENT_TEMPLATES.length, 3);
  const ids = new Set(DP_DOCUMENT_TEMPLATES.map((t) => t.id));
  assert.equal(ids.size, 3);
  assert.ok(DP_DOCUMENT_TEMPLATES.every((t) => t.baseLegal.includes('CLT')));
});

test('all 3 Holerite templates and batch payslips booklet generate valid legally compliant PDFs', async () => {
  const calc = calculatePayroll({ kind: 'mensal', salarioBase: 1621 });

  for (const template of ALL_TEMPLATES) {
    const single = generatePayslipPdf({
      client,
      employee: employees[0],
      competencia: '2026-11',
      calc,
      provider,
      template,
    });
    const text = await single.blob.text();
    assert.ok(text.startsWith('%PDF-'), `Expected valid PDF header for holerite ${template}`);
    assert.ok(single.blob.size > 1500, `Expected non-trivial PDF size for ${template}`);

    if (template === 'classico_contabil') {
      assert.ok(text.includes('RECIBO DE PAGAMENTO'));
      assert.ok(text.includes('DECLARO QUE RECEBI OS VENCIMENTOS ACIMA DESCRITOS'));
      assert.ok(text.includes('TOTAL L'));
    } else if (template === 'corporativo_moderno') {
      assert.ok(text.includes('RECIBO DE PAGAMENTO DE SAL'));
      assert.ok(text.includes('Art. 464'));
    } else {
      assert.ok(text.includes('CANHOTO DE QUITA'));
      assert.ok(text.includes('DEMONSTRATIVO DE PAGAMENTO'));
    }
  }

  const batch = computeCompanyPayrollBatch({
    client,
    employees,
    timeRecords: [],
    competencia: '2026-11',
    tipo: 'mensal',
    createdBy: 'Adenilson de Lima Luna',
  });

  for (const template of ALL_TEMPLATES) {
    const booklet = generateCompanyPayslipsBatchPdf({
      batch,
      client,
      employees,
      provider,
      template,
    });
    const text = await booklet.blob.text();
    assert.ok(text.startsWith('%PDF-'));
    // 2 employees => /Count 2 pages in jsPDF output
    assert.ok(text.includes('/Count 2'), `Expected 2 pages for 2 employees in booklet (${template})`);
  }
});

test('all 3 Folha de Pagamento templates generate valid PDFs including Classic Summary Page', async () => {
  const batch = computeCompanyPayrollBatch({
    client,
    employees,
    timeRecords: [],
    competencia: '2026-11',
    tipo: 'mensal',
    createdBy: 'Adenilson de Lima Luna',
  });

  for (const template of ALL_TEMPLATES) {
    const report = generateCompanyPayrollReportPdf(batch, client, provider, {
      template,
      employees,
      operatorName: 'ADENILSON DE LIMA LUNA',
    });
    const text = await report.blob.text();
    assert.ok(text.startsWith('%PDF-'), `Expected valid PDF header for folha ${template}`);

    if (template === 'classico_contabil') {
      assert.ok(text.includes('FOLHA DE PAGAMENTO : BASE [ 11/2026 ]'));
      assert.ok(text.includes('RESUMO DA FOLHA DE PAGAMENTO'));
      assert.ok(text.includes('TABELA INSS'));
      assert.ok(text.includes('POR EVENTOS'));
      assert.ok(text.includes('/Count 2'));
    } else if (template === 'corporativo_moderno') {
      assert.ok(text.includes('MODELO CORPORATIVO'));
      assert.ok(text.includes('DCTFWeb'));
      assert.ok(text.includes('/Count 2'));
    } else {
      assert.ok(text.includes('CONTABILIZA'));
      assert.ok(text.includes('NBC TG'));
    }
  }
});

test('all 3 Recibo de Ferias and TRCT templates generate valid PDFs', async () => {
  const vacVals = calculateVacationValues({
    salario: 1621,
    diasGozo: 20,
    abonoPecuniarioDias: 10,
    adiantar13: false,
    dependentes: 0,
    tipoContrato: 'clt',
  });
  const vac = {
    id: 'vac-1',
    cli: client.id,
    employeeId: employees[0].id,
    funcionarioNome: employees[0].nome,
    inicioAquisitivo: '2025-06-01',
    fimAquisitivo: '2026-05-31',
    limiteConcessivo: '2027-05-31',
    inicioGozo: '2026-12-01',
    fimGozo: '2026-12-20',
    diasGozo: 20,
    abonoPecuniarioDias: 10,
    adiantar13: false,
    ...vacVals,
    status: 'programada' as const,
    criadoEm: '2026-11-15',
    criadoPor: 'Adenilson',
  };

  const termVals = calculateTerminationValues({
    employee: employees[0],
    motivo: 'sem_justa_causa',
    avisoPrevio: 'indenizado',
    dataAviso: '2026-11-30',
    dataDesligamento: '2026-11-30',
    feriasVencidasDias: 0,
  });
  const term = {
    id: 'term-1',
    ...termVals,
    status: 'conferida' as const,
    criadoEm: '2026-11-30',
    criadoPor: 'Adenilson',
  };

  for (const template of ALL_TEMPLATES) {
    const vacPdf = generateVacationReceiptPdf(vac, employees[0], client, provider, template);
    const vacText = await vacPdf.blob.text();
    assert.ok(vacText.startsWith('%PDF-'));
    assert.ok(vacPdf.blob.size > 1200);

    const trctPdf = generateTrctPdf(term, client, provider, template);
    const trctText = await trctPdf.blob.text();
    assert.ok(trctText.startsWith('%PDF-'));
    if (template === 'classico_contabil') {
      assert.ok(trctText.includes('PORTARIA MTE 1.057/2012'));
    }
  }
});
