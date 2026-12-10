import { useMemo, useState } from 'react';
import {
  Download,
  Eye,
  FileCode,
  ShieldCheck,
} from 'lucide-react';
import { AppState, BalanceBookTerms, Client } from '../types/apex';
import { ResolvedDocumentAccountant } from '../utils/accountants';
import { generateSpedValidationReportPdf } from '../utils/advancedStatementsPdf';
import {
  generateSpedEcdTxt,
  generateSpedEcfTxt,
  SpedEcdForm,
  SpedEcfTaxMode,
  SpedGeneratedFile,
  validateSpedCompliance,
} from '../utils/spedExport';
import { brl, todayIso } from '../utils/format';
import { triggerDownload } from '../utils/storage';
import { buildPdfPreviewTarget } from '../utils/confirmDelete';
import { PreviewTarget } from './FilePreviewModal';
import { KpiCard, StatusLabel } from './StatusBadge';

interface SpedExportWorkspaceProps {
  state: AppState;
  client: Client;
  accountant: ResolvedDocumentAccountant;
  terms?: BalanceBookTerms;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const defaultTaxModeForClient = (regime?: Client['regime']): SpedEcfTaxMode => {
  if (regime === 'lucro_real') return 'lucro_real';
  return 'lucro_presumido';
};

export function SpedExportWorkspace({
  state,
  client,
  accountant,
  terms,
  onPreviewFile,
  onNotify,
}: SpedExportWorkspaceProps) {
  const defaultYear = Number(todayIso().slice(0, 4)) || 2026;
  const [ano, setAno] = useState<number>(defaultYear);
  const [ecdForm, setEcdForm] = useState<SpedEcdForm>('G');
  const [ecfTaxMode, setEcfTaxMode] = useState<SpedEcfTaxMode>(() =>
    defaultTaxModeForClient(client.regime),
  );
  const [previewFile, setPreviewFile] = useState<SpedGeneratedFile | null>(null);

  const validation = useMemo(
    () =>
      validateSpedCompliance({
        state,
        client,
        accountant,
        ano,
        terms,
      }),
    [state, client, accountant, ano, terms],
  );

  const buildEcd = () =>
    generateSpedEcdTxt({
      state,
      client,
      accountant,
      ano,
      forma: ecdForm,
      terms,
    });

  const buildEcf = () =>
    generateSpedEcfTxt({
      state,
      client,
      accountant,
      ano,
      taxMode: ecfTaxMode,
    });

  const handleDownloadSped = (kind: 'ECD' | 'ECF') => {
    const file = kind === 'ECD' ? buildEcd() : buildEcf();
    triggerDownload(file.filename, new Blob([file.content], { type: 'text/plain;charset=utf-8' }));
    setPreviewFile(file);
    onNotify(
      `Arquivo estruturado SPED ${kind} "${file.filename}" (${file.lineCount} registros) baixado com sucesso.`,
      true,
    );
  };

  const handleInspectSped = (kind: 'ECD' | 'ECF') => {
    const file = kind === 'ECD' ? buildEcd() : buildEcf();
    setPreviewFile(file);
    onNotify(`Prévia estruturada SPED ${kind} (${file.lineCount} linhas) carregada abaixo.`, true);
  };

  const handleValidationPdf = (preview: boolean) => {
    const { filename, blob } = generateSpedValidationReportPdf({
      client,
      provider: state.config.prest,
      accountant,
      validation,
      terms,
    });
    if (preview && onPreviewFile) {
      onPreviewFile(
        buildPdfPreviewTarget({
          name: filename,
          blob,
        }),
      );
    } else {
      triggerDownload(filename, blob);
      onNotify(`Relatório de Pré-Validação SPED "${filename}" baixado em PDF.`, true);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Parameters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
            Pré-Validação PVA & Exportação Estruturada SPED (ECD · Leiaute 9.00 & ECF · Leiaute 0010)
          </h3>
          <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            Auditoria automática dos blocos 0, I, J, K, P e 9 antes da importação no PVA da Receita Federal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            <span>Ano-Calendário:</span>
            <input
              type="number"
              aria-label="Ano-calendário SPED"
              min={2020}
              max={2035}
              value={ano}
              onChange={(e) => setAno(Number(e.target.value) || defaultYear)}
              className="w-20 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
            />
          </label>
          <select
            aria-label="Forma de escrituração ECD"
            value={ecdForm}
            onChange={(e) => setEcdForm(e.target.value as SpedEcdForm)}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-bold"
          >
            <option value="G">ECD Forma G — Diário Geral</option>
            <option value="R">ECD Forma R — Diário Resumido</option>
          </select>
          <select
            aria-label="Tributação ECF"
            value={ecfTaxMode}
            onChange={(e) => setEcfTaxMode(e.target.value as SpedEcfTaxMode)}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2.5 py-1.5 text-xs font-bold"
          >
            <option value="lucro_presumido">ECF — Lucro Presumido (Bloco P)</option>
            <option value="lucro_real">ECF — Lucro Real</option>
            <option value="imune_isenta">ECF — Imune / Isenta</option>
          </select>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          title="Conformidade Pré-Validação"
          value={`${validation.scorePct}%`}
          subtitle={`${validation.okCount} OK · ${validation.warningCount} alerta(s) · ${validation.errorCount} erro(s)`}
          accentColor={validation.readyForExport ? '#0E7A4F' : '#B03A2E'}
        />
        <KpiCard
          title="Status para PVA RFB"
          value={validation.readyForExport ? 'Apto' : 'Pendências'}
          subtitle={
            validation.readyForExport
              ? 'Zero erros críticos detectados'
              : `Corrija ${validation.errorCount} erro(s) crítico(s)`
          }
          accentColor={validation.readyForExport ? '#0E7A4F' : '#B03A2E'}
        />
        <KpiCard
          title={`Lançamentos em ${ano}`}
          value={String(validation.entryCountYear)}
          subtitle="Registros I200 / I250"
          accentColor="#0B1F40"
        />
        <KpiCard
          title="Movimento Contábil Anual"
          value={brl(validation.totalDebitsYear)}
          subtitle={`Créditos: ${brl(validation.totalCreditsYear)}`}
          accentColor="#C9A23A"
        />
      </div>

      {/* Export Actions Bar */}
      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleInspectSped('ECD')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            <FileCode className="h-3.5 w-3.5 text-[#0B1F40] dark:text-[#D4A437]" />
            Visualizar Prévia ECD (.txt)
          </button>
          <button
            type="button"
            onClick={() => handleDownloadSped('ECD')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3.5 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar SPED ECD (.txt)
          </button>
          <button
            type="button"
            onClick={() => handleInspectSped('ECF')}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
          >
            <FileCode className="h-3.5 w-3.5 text-[#0E7A4F]" />
            Visualizar Prévia ECF (.txt)
          </button>
          <button
            type="button"
            onClick={() => handleDownloadSped('ECF')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] text-white px-3.5 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Exportar SPED ECF (.txt)
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onPreviewFile && (
            <button
              type="button"
              onClick={() => handleValidationPdf(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Eye className="h-3.5 w-3.5" />
              PDF Pré-Validação
            </button>
          )}
          <button
            type="button"
            onClick={() => handleValidationPdf(false)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F40]/30 dark:border-[#D4A437]/40 bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#D4A437] cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Baixar Checklist PDF
          </button>
        </div>
      </div>

      {/* 8-Point Compliance Checklist Table */}
      <div className="overflow-x-auto rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
        <table className="w-full text-xs border-collapse min-w-[660px]">
          <thead>
            <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
              <th className="px-4 py-2.5">Bloco / Registro</th>
              <th className="px-4 py-2.5">Verificação PVA RFB</th>
              <th className="px-4 py-2.5">Diagnóstico Atual</th>
              <th className="px-4 py-2.5 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
            {validation.checks.map((chk) => (
              <tr key={chk.id} className="hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/40">
                <td className="px-4 py-2.5 font-mono-num font-bold text-[#0B1F40] dark:text-[#F1F3F8] whitespace-nowrap">
                  {chk.bloco}
                </td>
                <td className="px-4 py-2.5 font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                  {chk.titulo}
                </td>
                <td className="px-4 py-2.5 text-[#4B5A73] dark:text-[#B3BFD3]">{chk.detalhe}</td>
                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                  <StatusLabel
                    tone={
                      chk.status === 'ok'
                        ? 'success'
                        : chk.status === 'warning'
                          ? 'warning'
                          : 'danger'
                    }
                    label={
                      chk.status === 'ok'
                        ? 'OK'
                        : chk.status === 'warning'
                          ? 'Atenção'
                          : 'Erro Crítico'
                    }
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Live Pipe-Delimited SPED Preview Panel */}
      {previewFile && (
        <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#0B1F40] text-[#E6ECF8] overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[#22314D] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="font-bold flex items-center gap-2">
              <FileCode className="h-4 w-4 text-[#D4A437]" />
              <span>
                Prévia Estruturada: <strong className="text-[#D4A437]">{previewFile.filename}</strong> (
                {previewFile.lineCount} linhas · Blocos:{' '}
                {Object.entries(previewFile.blockCounts)
                  .sort(([a], [b]) => {
                    const order = ['0', 'C', 'I', 'J', 'K', 'L', 'M', 'N', 'P', '9'];
                    const ia = order.indexOf(a);
                    const ib = order.indexOf(b);
                    return (ia === -1 ? 50 : ia) - (ib === -1 ? 50 : ib);
                  })
                  .map(([b, c]) => `${b}=${c}`)
                  .join(' · ')}
                )
              </span>
            </div>
            <button
              type="button"
              onClick={() => handleDownloadSped(previewFile.kind)}
              className="rounded-lg bg-[#D4A437] text-[#1A1305] px-3 py-1 text-[11px] font-extrabold cursor-pointer"
            >
              Baixar {previewFile.filename}
            </button>
          </div>
          <pre
            data-testid="sped-txt-preview"
            className="p-3.5 text-[11px] font-mono-num leading-relaxed overflow-x-auto max-h-72 overflow-y-auto"
          >
            {previewFile.content}
          </pre>
        </div>
      )}
    </div>
  );
}
