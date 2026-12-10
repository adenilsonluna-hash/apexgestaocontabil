import { useEffect, useMemo, useState } from 'react';
import { Calculator, Download, Eye, FileCheck2, Save } from 'lucide-react';
import { AppState, HrContractType, HrMonthlyPayroll, PayrollCalcKind } from '../types/apex';
import { brl, monthLabel, todayIso, uid } from '../utils/format';
import { ClientDriveSyncHandler } from '../utils/googleDrive';
import {
  calculatePayroll,
  PAYROLL_CALC_KIND_LABELS,
} from '../utils/payrollCalc';
import { DpDocumentTemplateId, loadSavedDpDocumentTemplate } from '../utils/dpDocumentTemplates';
import { generatePayslipPdf } from '../utils/payslipPdf';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { storeUploadedBlob, triggerDownload } from '../utils/storage';
import { PreviewTarget } from './FilePreviewModal';

interface PayrollCalculatorTabProps {
  state: AppState;
  scopeClientId?: string;
  preselectedEmployeeId?: string;
  documentTemplate?: DpDocumentTemplateId;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onSyncFileToClientDrive?: ClientDriveSyncHandler;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function PayrollCalculatorTab({
  state,
  scopeClientId,
  preselectedEmployeeId,
  documentTemplate,
  onUpdateState,
  onSyncFileToClientDrive,
  onPreviewFile,
  onNotify,
}: PayrollCalculatorTabProps) {
  const today = todayIso();
  const activeEmployees = useMemo(
    () =>
      (state.hrEmployees || []).filter(
        (e) =>
          e.status !== 'desligado' &&
          (!scopeClientId || e.cli === scopeClientId),
      ),
    [state.hrEmployees, scopeClientId],
  );

  const [selectedEmpId, setSelectedEmpId] = useState<string>(
    preselectedEmployeeId || activeEmployees[0]?.id || '__manual__',
  );
  const [clientId, setClientId] = useState<string>(
    scopeClientId || activeEmployees[0]?.cli || state.c[0]?.id || '',
  );
  const [competencia, setCompetencia] = useState<string>(today.slice(0, 7));
  const [kind, setKind] = useState<PayrollCalcKind>('mensal');
  const [empName, setEmpName] = useState<string>('');
  const [empCpf, setEmpCpf] = useState<string>('');
  const [empCargo, setEmpCargo] = useState<string>('');
  const [empAdmissao, setEmpAdmissao] = useState<string>(today);
  const [tipoContrato, setTipoContrato] = useState<HrContractType>('clt');
  const [salarioBase, setSalarioBase] = useState<string>('2450');
  const [dependentes, setDependentes] = useState<string>('0');
  const [horasExtras, setHorasExtras] = useState<string>('0');
  const [adicionais, setAdicionais] = useState<string>('0');
  const [faltas, setFaltas] = useState<string>('0');
  const [vtPercent, setVtPercent] = useState<string>('0');
  const [outrosDesc, setOutrosDesc] = useState<string>('0');
  const [diasFerias, setDiasFerias] = useState<string>('30');
  const [meses13, setMeses13] = useState<string>('12');
  const [saving, setSaving] = useState(false);

  // Sync employee selection into fields
  useEffect(() => {
    if (preselectedEmployeeId) {
      setSelectedEmpId(preselectedEmployeeId);
    }
  }, [preselectedEmployeeId]);

  useEffect(() => {
    if (selectedEmpId === '__manual__') return;
    const emp = activeEmployees.find((e) => e.id === selectedEmpId);
    if (!emp) return;
    setClientId(emp.cli);
    setEmpName(emp.nome);
    setEmpCpf(emp.cpf);
    setEmpCargo(emp.cargo);
    setEmpAdmissao(emp.dataAdmissao);
    setTipoContrato(emp.tipoContrato);
    setSalarioBase(String(emp.salario || 0));
    setDependentes(String(emp.dependentes || 0));
    setVtPercent(emp.valeTransporte ? '6' : '0');
  }, [selectedEmpId, activeEmployees]);

  const calc = useMemo(
    () =>
      calculatePayroll({
        kind,
        salarioBase: Number(salarioBase) || 0,
        tipoContrato,
        dependentes: Number(dependentes) || 0,
        horasExtrasValor: Number(horasExtras) || 0,
        adicionaisValor: Number(adicionais) || 0,
        faltasDesconto: Number(faltas) || 0,
        valeTransportePercent: Number(vtPercent) || 0,
        outrosDescontos: Number(outrosDesc) || 0,
        diasFerias: Number(diasFerias) || 30,
        mesesTrabalhados13: Number(meses13) || 12,
      }),
    [
      kind,
      salarioBase,
      tipoContrato,
      dependentes,
      horasExtras,
      adicionais,
      faltas,
      vtPercent,
      outrosDesc,
      diasFerias,
      meses13,
    ],
  );

  const selectedClient = state.c.find((c) => c.id === clientId) || state.c[0];

  const buildPdf = () => {
    if (!selectedClient) return null;
    const linkedEmp = activeEmployees.find((e) => e.id === selectedEmpId);
    return generatePayslipPdf({
      client: selectedClient,
      employee: {
        nome: empName.trim() || 'Colaborador Simulado',
        cpf: empCpf.trim() || '000.000.000-00',
        cargo: empCargo.trim() || 'Função não informada',
        dataAdmissao: empAdmissao || today,
        salario: Number(salarioBase) || 0,
        matricula: linkedEmp?.matricula,
        cbo: linkedEmp?.cbo,
        ctps: linkedEmp?.ctps,
        ctpsSerie: linkedEmp?.ctpsSerie,
        ctpsUf: linkedEmp?.ctpsUf,
        dadosBancarios: linkedEmp?.dadosBancarios,
      },
      competencia,
      calc,
      provider: state.config.prest,
      template: documentTemplate || loadSavedDpDocumentTemplate(),
    });
  };

  const handleDownloadPdf = async () => {
    const generated = buildPdf();
    if (!generated) {
      onNotify('Cadastre uma empresa cliente para emitir o holerite.');
      return;
    }
    await triggerDownload(generated.filename, generated.blob);
    onNotify(`Holerite PDF (${monthLabel(competencia)}) baixado.`, true);
  };

  const handlePreviewPdf = () => {
    if (!onPreviewFile) return;
    const generated = buildPdf();
    if (!generated) {
      onNotify('Cadastre uma empresa cliente para visualizar o holerite.');
      return;
    }
    onPreviewFile(buildPdfPreviewTarget({ name: generated.filename, blob: generated.blob }));
  };

  const handleSaveToEmployeeAndDrive = async () => {
    if (!onUpdateState || !selectedClient) return;
    const generated = buildPdf();
    if (!generated) return;
    setSaving(true);
    try {
      const aid = uid();
      const stored = await storeUploadedBlob(aid, generated.blob);
      const targetEmp = activeEmployees.find((e) => e.id === selectedEmpId);
      const docId = uid();
      const payrollId = uid();

      const payrollEntry: HrMonthlyPayroll = {
        id: payrollId,
        cli: selectedClient.id,
        competencia,
        titulo: `Holerite · ${empName.trim() || 'Colaborador'} (${PAYROLL_CALC_KIND_LABELS[kind]})`,
        colaboradoresCount: 1,
        valorTotal: calc.valorLiquido,
        nome: generated.filename,
        aid,
        url: stored.url,
        tam: stored.sizeBytes,
        data: today,
        enviadoPor: 'escritorio',
        vis: true,
        observacoes: `Líquido ${brl(calc.valorLiquido)} · INSS ${brl(calc.valorInss)} · IRRF ${brl(calc.valorIrrf)} · FGTS ${brl(calc.valorFgts)}`,
      };

      onUpdateState(
        (prev) => ({
          ...prev,
          hrPayrolls: [payrollEntry, ...(prev.hrPayrolls || [])],
          hrEmployees: targetEmp
            ? (prev.hrEmployees || []).map((e) =>
                e.id === targetEmp.id
                  ? {
                      ...e,
                      documentos: [
                        {
                          id: docId,
                          nome: generated.filename,
                          categoria: 'Holerite',
                          referencia: monthLabel(competencia),
                          aid,
                          url: stored.url,
                          tam: stored.sizeBytes,
                          data: today,
                          enviadoPor: 'escritorio',
                        },
                        ...e.documentos,
                      ],
                    }
                  : e,
              )
            : prev.hrEmployees,
        }),
        `Emitiu holerite ${generated.filename} (${selectedClient.nome})`,
      );

      if (onSyncFileToClientDrive) {
        void onSyncFileToClientDrive({
          clientId: selectedClient.id,
          filename: generated.filename,
          blob: generated.blob,
          description: `Holerite ${monthLabel(competencia)} — ${empName || 'Colaborador'}`,
        });
      }

      onNotify(
        targetEmp
          ? `Holerite salvo em Folhas e no Prontuário de ${targetEmp.nome}.`
          : 'Holerite salvo na aba Folhas de Pagamento.',
        true,
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-4 space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Form Controls */}
        <div className="lg:col-span-5 space-y-3 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-4">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-[#0B1F40] dark:text-[#D4A437]">
            <Calculator className="h-4 w-4" />
            Parâmetros de Cálculo (DP Brasil)
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
              Colaborador cadastrado
              <select
                value={selectedEmpId}
                onChange={(e) => setSelectedEmpId(e.target.value)}
                aria-label="Selecionar colaborador calculadora folha"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
              >
                {activeEmployees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.nome} — {emp.cargo} ({brl(emp.salario)})
                  </option>
                ))}
                <option value="__manual__">Simulação manual avulsa...</option>
              </select>
            </label>

            {selectedEmpId === '__manual__' && (
              <>
                <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
                  Nome do colaborador / sócio
                  <input
                    value={empName}
                    onChange={(e) => setEmpName(e.target.value)}
                    placeholder="Ex.: Carlos Eduardo Silva"
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs"
                  />
                </label>
                {!scopeClientId && (
                  <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] sm:col-span-2">
                    Empresa pagadora
                    <select
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs"
                    >
                      {state.c.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nome}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}

            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Tipo de cálculo
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as PayrollCalcKind)}
                aria-label="Tipo de cálculo da folha"
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-2 text-xs font-semibold"
              >
                {Object.entries(PAYROLL_CALC_KIND_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Competência
              <input
                type="month"
                value={competencia}
                onChange={(e) => setCompetencia(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-2 text-xs"
              />
            </label>

            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Salário / Base (R$)
              <input
                type="number"
                step="0.01"
                min="0"
                value={salarioBase}
                onChange={(e) => setSalarioBase(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-mono-num"
              />
            </label>

            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Dependentes (IRRF)
              <input
                type="number"
                min="0"
                value={dependentes}
                onChange={(e) => setDependentes(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-mono-num"
              />
            </label>

            {kind === 'mensal' && (
              <>
                <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Horas Extras / DSR (R$)
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={horasExtras}
                    onChange={(e) => setHorasExtras(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-mono-num"
                  />
                </label>
                <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Faltas / Atrasos (R$)
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={faltas}
                    onChange={(e) => setFaltas(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-mono-num"
                  />
                </label>
                <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  Vale-Transporte (% 0–6)
                  <input
                    type="number"
                    min="0"
                    max="6"
                    step="1"
                    value={vtPercent}
                    onChange={(e) => setVtPercent(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-mono-num"
                  />
                </label>
              </>
            )}

            {kind === 'ferias' && (
              <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Dias de Férias (1–30)
                <input
                  type="number"
                  min="1"
                  max="30"
                  value={diasFerias}
                  onChange={(e) => setDiasFerias(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-mono-num"
                />
              </label>
            )}

            {(kind === 'decimo_terceiro_1' || kind === 'decimo_terceiro_2') && (
              <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                Meses Trabalhados (avos 1–12)
                <input
                  type="number"
                  min="1"
                  max="12"
                  value={meses13}
                  onChange={(e) => setMeses13(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-mono-num"
                />
              </label>
            )}

            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Adicionais (R$)
              <input
                type="number"
                step="0.01"
                min="0"
                value={adicionais}
                onChange={(e) => setAdicionais(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-mono-num"
              />
            </label>

            <label className="text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Outros Descontos (R$)
              <input
                type="number"
                step="0.01"
                min="0"
                value={outrosDesc}
                onChange={(e) => setOutrosDesc(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-mono-num"
              />
            </label>
          </div>
        </div>

        {/* Live Payslip Preview */}
        <div className="lg:col-span-7 space-y-3">
          <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] overflow-hidden bg-white dark:bg-[#111F36]">
            <div className="bg-[#0B1F40] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-[#D4A437]">
                  Demonstrativo de Pagamento — {PAYROLL_CALC_KIND_LABELS[calc.kind]}
                </div>
                <div className="text-xs text-white/80">
                  {empName || 'Colaborador Simulado'} · Competência {monthLabel(competencia)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wider text-white/75">
                  Líquido a Receber
                </div>
                <div className="text-lg font-extrabold font-mono-num text-[#D4A437]">
                  {brl(calc.valorLiquido)}
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                    <th className="px-3 py-2">Cód.</th>
                    <th className="px-3 py-2">Descrição da Verba</th>
                    <th className="px-3 py-2">Ref.</th>
                    <th className="px-3 py-2 text-right">Proventos</th>
                    <th className="px-3 py-2 text-right">Descontos</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
                  {calc.itens.map((it) => (
                    <tr key={`${it.codigo}-${it.descricao}`}>
                      <td className="px-3 py-2 font-mono-num">{it.codigo}</td>
                      <td className="px-3 py-2 font-medium">{it.descricao}</td>
                      <td className="px-3 py-2 font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                        {it.referencia}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num font-bold text-[#0E7A4F] dark:text-[#4CC38A]">
                        {it.provento > 0 ? brl(it.provento) : ''}
                      </td>
                      <td className="px-3 py-2 text-right font-mono-num font-bold text-[#B03A2E] dark:text-[#F07B6E]">
                        {it.desconto > 0 ? brl(it.desconto) : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="border-t border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <div className="text-[#4B5A73] dark:text-[#B3BFD3]">Total Proventos</div>
                <div className="font-mono-num font-extrabold text-[#0E7A4F] dark:text-[#4CC38A]">
                  {brl(calc.totalProventos)}
                </div>
              </div>
              <div>
                <div className="text-[#4B5A73] dark:text-[#B3BFD3]">Total Descontos</div>
                <div className="font-mono-num font-extrabold text-[#B03A2E] dark:text-[#F07B6E]">
                  {brl(calc.totalDescontos)}
                </div>
              </div>
              <div>
                <div className="text-[#4B5A73] dark:text-[#B3BFD3]">FGTS do Mês</div>
                <div className="font-mono-num font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  {brl(calc.valorFgts)}
                </div>
              </div>
              <div>
                <div className="text-[#4B5A73] dark:text-[#B3BFD3]">Faixa IRRF</div>
                <div className="font-mono-num font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  {calc.faixaIrrf}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {onPreviewFile && (
              <button
                type="button"
                data-testid="payroll-preview-pdf-btn"
                onClick={handlePreviewPdf}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#0284C7]/40 bg-[#F0F9FF] dark:bg-[#0284C7]/15 px-4 py-2 text-xs font-bold text-[#0369A1] dark:text-[#7DD3FC] hover:brightness-95 cursor-pointer whitespace-nowrap"
              >
                <Eye className="h-3.5 w-3.5" />
                Visualizar Holerite (PDF)
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-4 py-2 text-xs font-bold hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#D4A437]" />
              Gerar e Baixar Holerite (PDF)
            </button>

            {onUpdateState && (
              <button
                type="button"
                disabled={saving || !selectedClient}
                onClick={handleSaveToEmployeeAndDrive}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-4 py-2 text-xs font-bold hover:brightness-110 cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                {saving ? (
                  <FileCheck2 className="h-3.5 w-3.5" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {saving ? 'Salvando...' : 'Salvar Holerite no Prontuário & Drive'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
