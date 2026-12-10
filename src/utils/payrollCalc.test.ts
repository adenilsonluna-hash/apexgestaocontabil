import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePayroll,
  calculateProgressiveInss,
  calculateProLaboreInss,
} from './payrollCalc';

test('calculateProgressiveInss and calculatePayroll compute 2026 and historical 2025 tables accurately', () => {
  // 2026 INSS on R$ 1.621,00 (SM 2026): 1621 * 7.5% = 121.575 -> INSS truncation = 121.57 (matches real 11/2026 PDF)
  assert.equal(calculateProgressiveInss(1621, '2026-11'), 121.57);

  // Historical 2025 INSS on R$ 3.000,00:
  // 1518 * 7.5% + (2793.88 - 1518) * 9% + (3000 - 2793.88) * 12% = 253.41
  assert.equal(calculateProgressiveInss(3000, '2025-01'), 253.41);

  // 2026 Lei 15.270/2025: salary R$ 4.500,00 is IRRF-exempt (<= R$ 5.000,00)
  const mensal2026Exempt = calculatePayroll({
    kind: 'mensal',
    competencia: '2026-11',
    salarioBase: 4500,
    tipoContrato: 'clt',
    dependentes: 1,
    valeTransportePercent: 6,
  });
  assert.equal(mensal2026Exempt.totalProventos, 4500);
  assert.equal(mensal2026Exempt.baseFgts, 4500);
  assert.equal(mensal2026Exempt.valorFgts, 360);
  assert.ok(mensal2026Exempt.valorInss > 0);
  assert.equal(mensal2026Exempt.valorIrrf, 0);
  assert.equal(
    Number((mensal2026Exempt.totalProventos - mensal2026Exempt.totalDescontos).toFixed(2)),
    mensal2026Exempt.valorLiquido,
  );

  // 2026 salary R$ 8.500,00 (> R$ 7.350,00) has IRRF withheld
  const mensal2026Taxable = calculatePayroll({
    kind: 'mensal',
    competencia: '2026-11',
    salarioBase: 8500,
    tipoContrato: 'clt',
    dependentes: 0,
  });
  assert.ok(mensal2026Taxable.valorIrrf > 0);
});

test('calculatePayroll handles Pro-Labore 11%, Ferias + 1/3, and 13o Salario 1st/2nd installments', () => {
  assert.equal(calculateProLaboreInss(3000), 330);

  const ferias = calculatePayroll({
    kind: 'ferias',
    salarioBase: 3000,
    diasFerias: 30,
  });
  assert.equal(ferias.totalProventos, 4000); // 3000 + 1000 (1/3)
  assert.equal(ferias.valorFgts, 320);

  const dec1 = calculatePayroll({
    kind: 'decimo_terceiro_1',
    salarioBase: 3000,
    mesesTrabalhados13: 12,
  });
  assert.equal(dec1.totalProventos, 1500);
  assert.equal(dec1.totalDescontos, 0);
  assert.equal(dec1.valorLiquido, 1500);

  const dec2 = calculatePayroll({
    kind: 'decimo_terceiro_2',
    salarioBase: 3000,
    mesesTrabalhados13: 12,
    primeiraParcelaPaga13: 1500,
  });
  assert.equal(dec2.totalProventos, 3000);
  assert.ok(dec2.valorInss > 0);
  assert.ok(dec2.valorLiquido < 1500);
});
