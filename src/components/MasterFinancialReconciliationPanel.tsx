import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ExternalLink,
  Link2,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { AppState } from '../types/apex';
import { brl, formatDate, todayIso } from '../utils/format';
import { buildMasterFinancialAudit } from '../utils/unifiedFinancialEngine';
import { StatusLabel } from './StatusBadge';

interface MasterFinancialReconciliationPanelProps {
  state: AppState;
  onOpenClientArea?: (clientId: string) => void;
}

export function MasterFinancialReconciliationPanel({
  state,
  onOpenClientArea,
}: MasterFinancialReconciliationPanelProps) {
  const today = todayIso();
  const [companySearch, setCompanySearch] = useState('');
  const [onlyWithActivity, setOnlyWithActivity] = useState(false);

  const audit = useMemo(() => buildMasterFinancialAudit(state, today), [state, today]);

  const filteredCompanies = useMemo(() => {
    const q = companySearch.trim().toLowerCase();
    return audit.companies.filter((row) => {
      if (
        onlyWithActivity &&
        row.totalReceberAberto === 0 &&
        row.totalPagarAberto === 0 &&
        row.entradasRealizadas === 0 &&
        row.saidasRealizadas === 0
      ) {
        return false;
      }
      if (!q) return true;
      return (
        row.clientName.toLowerCase().includes(q) ||
        row.doc.toLowerCase().includes(q)
      );
    });
  }, [audit.companies, companySearch, onlyWithActivity]);

  const totals = useMemo(() => {
    const clientsOnly = audit.companies.filter((c) => !c.isSelfOffice);
    return {
      totalReceberAberto: Number(
        clientsOnly.reduce((acc, r) => acc + r.totalReceberAberto, 0).toFixed(2),
      ),
      totalPagarAberto: Number(
        clientsOnly.reduce((acc, r) => acc + r.totalPagarAberto, 0).toFixed(2),
      ),
      totalSaldoRealizado: Number(
        clientsOnly.reduce((acc, r) => acc + r.saldoRealizado, 0).toFixed(2),
      ),
      totalSaldoPrevisto: Number(
        clientsOnly.reduce((acc, r) => acc + r.saldoPrevisto, 0).toFixed(2),
      ),
      apexRow: audit.companies.find((c) => c.isSelfOffice) || null,
    };
  }, [audit.companies]);

  return (
    <div data-testid="master-reconciliation-panel" className="space-y-4">
      {/* Consolidated Master Executive Header */}
      <section className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-[0.12em] text-[#9A6F10] dark:text-[#E5BD59]">
              Visão Administrativa Master · Auditoria &amp; Conciliação
            </div>
            <h3 className="mt-0.5 font-display text-base sm:text-lg font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              Consolidado por Empresa, Operações Interempresas e Integridade Financeira
            </h3>
            <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
              Acompanhe individualmente cada empresa sem misturar dados, audite integrações automáticas Contas a Receber ↔ Contas a Pagar e verifique inconsistências ou duplicidades.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] px-3 py-2 text-xs font-bold">
            {audit.issues.length === 0 ? (
              <>
                <ShieldCheck className="h-4 w-4 text-[#0E7A54] dark:text-[#34D399]" />
                <span className="text-[#0E7A54] dark:text-[#34D399]">
                  Base íntegra · 0 inconsistências
                </span>
              </>
            ) : (
              <>
                <AlertTriangle className="h-4 w-4 text-[#B9382C] dark:text-[#F07B6E]" />
                <span className="text-[#B9382C] dark:text-[#F07B6E]">
                  {audit.issues.length} alerta(s) de auditoria
                </span>
              </>
            )}
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
              Empresas Monitoradas
            </div>
            <div className="mt-1 font-mono-num text-lg font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              {audit.companies.length}
            </div>
            <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
              APEX separado dos demais clientes
            </div>
          </div>

          <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
              A Receber Aberto (Clientes)
            </div>
            <div className="mt-1 font-mono-num text-lg font-extrabold text-[#0E7A54] dark:text-[#34D399]">
              {brl(totals.totalReceberAberto)}
            </div>
            <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
              Consolidado de títulos de clientes
            </div>
          </div>

          <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
              A Pagar Aberto (Clientes)
            </div>
            <div className="mt-1 font-mono-num text-lg font-extrabold text-[#B9382C] dark:text-[#F07B6E]">
              {brl(totals.totalPagarAberto)}
            </div>
            <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
              Obrigações em aberto de clientes
            </div>
          </div>

          <div className="rounded-xl border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
              Operações Interempresas
            </div>
            <div className="mt-1 font-mono-num text-lg font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              {audit.intercompanyOperations.length}
            </div>
            <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
              {audit.intercompanyOperations.filter((op) => op.status === 'sincronizado').length} sincronizada(s)
            </div>
          </div>
        </div>
      </section>

      {/* Individualized Per-Company Table (APEX clearly separated) */}
      <section className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              Visão Financeira Individualizada por Empresa
            </h4>
            <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
              Saldos realizados e previstos apurados de forma estritamente isolada por empresa (sem dupla contagem).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#4A5E7A]" />
              <input
                type="text"
                value={companySearch}
                onChange={(e) => setCompanySearch(e.target.value)}
                placeholder="Filtrar empresa ou CNPJ..."
                className="rounded-lg border border-[#DCE5F2] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] pl-8 pr-3 py-1.5 text-xs text-[#0A1D3B] dark:text-[#F1F5FB]"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyWithActivity}
                onChange={(e) => setOnlyWithActivity(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#0A1D3B] dark:accent-[#E5BD59]"
              />
              <span>Somente com movimentação</span>
            </label>
          </div>
        </div>

        <div className="overflow-x-auto border-t border-[#E3EAF4] dark:border-[#1B3050] pt-2">
          <table className="w-full text-xs border-collapse min-w-[820px]">
            <thead>
              <tr className="bg-[#EEF3FA] dark:bg-[#132542] text-left font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                <th className="px-3 py-2.5">Empresa</th>
                <th className="px-3 py-2.5 text-right">A Receber</th>
                <th className="px-3 py-2.5 text-right">A Pagar</th>
                <th className="px-3 py-2.5 text-right">Vencidas</th>
                <th className="px-3 py-2.5 text-right">Saldo Realizado</th>
                <th className="px-3 py-2.5 text-right">Saldo Previsto</th>
                <th className="px-3 py-2.5 text-center">Interemp.</th>
                {onOpenClientArea && <th className="px-3 py-2.5 text-right">Ação</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
              {filteredCompanies.map((row) => (
                <tr
                  key={row.clientId}
                  data-testid={`master-company-row-${row.clientId}`}
                  className={
                    row.isSelfOffice
                      ? 'bg-[#FFFDF7] dark:bg-[#15243F]'
                      : 'hover:bg-[#F4F7FC] dark:hover:bg-[#132542]/60'
                  }
                >
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-1.5 font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      <Building2
                        className={`h-3.5 w-3.5 shrink-0 ${
                          row.isSelfOffice
                            ? 'text-[#B8860B] dark:text-[#E5BD59]'
                            : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                        }`}
                      />
                      <span>{row.clientName}</span>
                      {row.isSelfOffice && (
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#9A6F10] dark:text-[#E5BD59]">
                          · Escritório Próprio
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
                      {row.doc || 'Sem CNPJ/CPF'}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono-num font-bold text-[#0E7A54] dark:text-[#34D399]">
                    {brl(row.totalReceberAberto)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono-num font-bold text-[#B9382C] dark:text-[#F07B6E]">
                    {brl(row.totalPagarAberto)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono-num">
                    <span
                      className={
                        row.vencidas > 0
                          ? 'font-bold text-[#B9382C] dark:text-[#F07B6E]'
                          : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                      }
                    >
                      {brl(row.vencidas)}
                    </span>
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono-num font-bold ${
                      row.saldoRealizado >= 0
                        ? 'text-[#0A1D3B] dark:text-[#F1F5FB]'
                        : 'text-[#B9382C] dark:text-[#F07B6E]'
                    }`}
                  >
                    {brl(row.saldoRealizado)}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono-num font-extrabold ${
                      row.saldoPrevisto >= 0
                        ? 'text-[#0E7A54] dark:text-[#34D399]'
                        : 'text-[#B9382C] dark:text-[#F07B6E]'
                    }`}
                  >
                    {brl(row.saldoPrevisto)}
                  </td>
                  <td className="px-3 py-2.5 text-center font-mono-num font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    {row.intercompanyCount}
                  </td>
                  {onOpenClientArea && (
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onOpenClientArea(row.clientId)}
                        className="inline-flex items-center gap-1 font-bold text-[#0A1D3B] dark:text-[#E5BD59] hover:underline cursor-pointer"
                      >
                        Abrir Área
                        <ExternalLink className="h-3 w-3" />
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Intercompany Operations Tracker */}
      <section className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] flex items-center gap-1.5">
              <Link2 className="h-4 w-4 text-[#B8860B] dark:text-[#E5BD59]" />
              Rastreabilidade Interempresas (Contas a Receber ↔ Contas a Pagar)
            </h4>
            <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
              Cada cobrança lançada entre duas empresas cadastradas no APEX aparece aqui com sincronização bilateral de valores, baixas parciais, estornos e cancelamentos.
            </p>
          </div>
        </div>

        {audit.intercompanyOperations.length > 0 ? (
          <div className="overflow-x-auto border-t border-[#E3EAF4] dark:border-[#1B3050] pt-2">
            <table className="w-full text-xs border-collapse min-w-[760px]">
              <thead>
                <tr className="bg-[#EEF3FA] dark:bg-[#132542] text-left font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                  <th className="px-3 py-2.5">Operação</th>
                  <th className="px-3 py-2.5">Credora (Receber)</th>
                  <th className="px-3 py-2.5">Devedora (Pagar)</th>
                  <th className="px-3 py-2.5">Descrição</th>
                  <th className="px-3 py-2.5">Vencimento</th>
                  <th className="px-3 py-2.5 text-right">Valor / Baixado</th>
                  <th className="px-3 py-2.5">Conciliação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
                {audit.intercompanyOperations.map((op) => (
                  <tr
                    key={op.opId}
                    data-testid={`master-intercompany-row-${op.opId}`}
                    className="hover:bg-[#F4F7FC] dark:hover:bg-[#132542]/60"
                  >
                    <td className="px-3 py-2.5 font-mono-num font-bold text-[#9A6F10] dark:text-[#E5BD59] whitespace-nowrap">
                      {op.opId}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      {op.creditorName}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      {op.debtorName}
                    </td>
                    <td className="px-3 py-2.5 text-[#4A5E7A] dark:text-[#9DB2CE]">
                      {op.descricao}
                    </td>
                    <td className="px-3 py-2.5 font-mono-num whitespace-nowrap">
                      {formatDate(op.vencimento)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono-num whitespace-nowrap">
                      <div className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                        {brl(op.valorReceber || op.valorPagar)}
                      </div>
                      <div className="text-[10px] text-[#0E7A54] dark:text-[#34D399]">
                        Baixado: {brl(Math.max(op.valorRecebido, op.valorPago))}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {op.status === 'sincronizado' ? (
                        <StatusLabel tone="success" label="Sincronizado" showCheck />
                      ) : op.status === 'divergente' ? (
                        <StatusLabel tone="danger" label="Divergente" />
                      ) : (
                        <StatusLabel tone="warning" label="Órfão" />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="py-6 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE] border-t border-[#E3EAF4] dark:border-[#1B3050]">
            Nenhuma operação interempresa registrada ainda. Quando uma empresa cadastrada cobrar outra empresa cadastrada, a integração bilateral será exibida aqui.
          </div>
        )}
      </section>

      {/* Consistency & Duplicate Audit Report */}
      <section className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] p-5 space-y-3">
        <h4 className="font-display text-sm font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
          Auditoria de Inconsistências, Divergências e Duplicidades
        </h4>
        {audit.issues.length === 0 ? (
          <div
            data-testid="master-audit-clean"
            className="rounded-xl border border-[#86EFAC]/60 dark:border-[#34D399]/30 bg-[#ECFDF5]/60 dark:bg-[#0E7A54]/15 px-4 py-3 text-xs text-[#065F46] dark:text-[#86EFAC] flex items-center gap-2 font-semibold"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>
              Nenhuma duplicidade, divergência interempresa ou vínculo órfão detectado na base financeira.
            </span>
          </div>
        ) : (
          <div className="space-y-2">
            {audit.issues.map((issue) => (
              <div
                key={issue.id}
                className="rounded-xl border border-[#FCA5A5]/60 dark:border-[#F07B6E]/35 bg-[#FEF2F2] dark:bg-[#B9382C]/15 px-4 py-2.5 text-xs text-[#991B1B] dark:text-[#FCA5A5] flex items-start gap-2"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold uppercase text-[10px] tracking-wider">
                    {issue.kind.replace(/_/g, ' ')}
                  </div>
                  <div>{issue.description}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
