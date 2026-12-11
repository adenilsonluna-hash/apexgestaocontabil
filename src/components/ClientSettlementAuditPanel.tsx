import { useMemo, useState } from 'react';
import {
  FileText,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  Client,
  ClientFinancialBill,
  ClientFinancialBillType,
} from '../types/apex';
import {
  buildClientSettlementAuditRecords,
  ClientSettlementAuditRecord,
  filterClientSettlementAuditRecords,
  formatSettlementTimestampBr,
  summarizeClientSettlementAudit,
} from '../utils/clientSettlementAudit';
import { brl } from '../utils/format';

export interface ClientSettlementAuditPanelProps {
  client: Client;
  bills: ClientFinancialBill[] | undefined;
  defaultTipoFilter?: 'todos' | ClientFinancialBillType;
  /** Optional subtitle override when embedded inside Contas a Pagar or Contas a Receber. */
  subtitle?: string;
  onOpenReceiptPdf: (record: ClientSettlementAuditRecord) => void;
}

const ORIGIN_LABELS: Record<ClientSettlementAuditRecord['origem'], string> = {
  contrato_apex: 'Contrato APEX',
  interempresa: 'Interempresa',
  empresa: 'Lançamento próprio',
};

export function ClientSettlementAuditPanel({
  client,
  bills,
  defaultTipoFilter = 'todos',
  subtitle,
  onOpenReceiptPdf,
}: ClientSettlementAuditPanelProps) {
  const [tipoFilter, setTipoFilter] = useState<'todos' | ClientFinancialBillType>(
    defaultTipoFilter,
  );
  const [userFilter, setUserFilter] = useState<string>('todos');
  const [search, setSearch] = useState('');

  const allRecords = useMemo(
    () => buildClientSettlementAuditRecords(bills, client.id),
    [bills, client.id],
  );

  const summary = useMemo(
    () => summarizeClientSettlementAudit(allRecords),
    [allRecords],
  );

  const filteredRecords = useMemo(
    () =>
      filterClientSettlementAuditRecords(allRecords, {
        tipo: tipoFilter,
        usuario: userFilter,
        search,
      }),
    [allRecords, tipoFilter, userFilter, search],
  );

  return (
    <section
      data-testid="client-settlement-audit-panel"
      className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden"
    >
      {/* Header & Compact Summary */}
      <div className="px-5 py-4 border-b border-[#E3EAF4] dark:border-[#1B3050] flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck
              className="h-4 w-4 text-[#C89B3C] dark:text-[#D4AF37] shrink-0"
              aria-hidden="true"
            />
            <h4 className="font-display text-sm font-extrabold text-[#0B1F3A] dark:text-[#F1F5FB]">
              Auditoria de Baixas Financeiras — {client.nome}
            </h4>
          </div>
          <p className="mt-0.5 text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
            {subtitle ||
              'Registro detalhado de quem baixou cada conta a pagar ou a receber, com data, hora, forma de pagamento e acesso direto ao recibo em PDF.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#4A5E7A] dark:text-[#9DB2CE] font-mono-num tabular-nums">
          <span>
            <strong className="text-[#0B1F3A] dark:text-white">{summary.totalCount}</strong>{' '}
            baixa(s)
          </span>
          <span aria-hidden="true">·</span>
          <span>
            A Pagar:{' '}
            <strong className="text-[#B9382C] dark:text-[#F07B6E]">
              {brl(summary.pagarTotal)}
            </strong>{' '}
            ({summary.pagarCount})
          </span>
          <span aria-hidden="true">·</span>
          <span>
            A Receber:{' '}
            <strong className="text-[#0E7A54] dark:text-[#34D399]">
              {brl(summary.receberTotal)}
            </strong>{' '}
            ({summary.receberCount})
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className="text-[#0B1F3A] dark:text-white">
              {summary.usuarios.length}
            </strong>{' '}
            usuário(s)
          </span>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="px-5 py-3 border-b border-[#E3EAF4] dark:border-[#1B3050] bg-[#F7FAFE] dark:bg-[#091529] flex flex-wrap items-center justify-between gap-2.5">
        <div
          role="group"
          aria-label="Filtrar auditoria por tipo de conta"
          className="inline-flex items-center gap-1 rounded-lg bg-[#E9EFF8] dark:bg-[#132542] p-1"
        >
          {(
            [
              ['todos', `Todas (${summary.totalCount})`],
              ['receber', `A Receber (${summary.receberCount})`],
              ['pagar', `A Pagar (${summary.pagarCount})`],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              data-testid={`audit-filter-tipo-${val}`}
              onClick={() => setTipoFilter(val)}
              className={`px-3 py-1 rounded-md text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                tipoFilter === val
                  ? 'bg-white dark:bg-[#0D1B33] text-[#0B1F3A] dark:text-[#F1F5FB] shadow-xs'
                  : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0B1F3A] dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filtrar auditoria por usuário"
            data-testid="audit-filter-user"
            value={userFilter}
            onChange={(e) => setUserFilter(e.target.value)}
            className="rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-1.5 text-xs font-semibold text-[#0B1F3A] dark:text-[#F1F5FB]"
          >
            <option value="todos">Todos os usuários</option>
            {summary.usuarios.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#5A6D88]"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Buscar no registro de auditoria de baixas"
              data-testid="audit-filter-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar conta, usuário ou recibo..."
              className="w-56 sm:w-64 rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] pl-8 pr-2.5 py-1.5 text-xs text-[#0B1F3A] dark:text-[#F1F5FB] placeholder:text-[#7A8DA8]"
            />
          </div>
        </div>
      </div>

      {/* Audit Table */}
      <div className="overflow-x-auto">
        {filteredRecords.length > 0 ? (
          <table
            data-testid="client-settlement-audit-table"
            className="w-full text-xs border-collapse min-w-[740px]"
          >
            <thead>
              <tr className="bg-[#EEF3FA] dark:bg-[#132542] text-left text-[11px] font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                <th className="px-4 py-2.5">Data / Hora</th>
                <th className="px-3.5 py-2.5">Tipo</th>
                <th className="px-3.5 py-2.5">Conta / Contraparte</th>
                <th className="px-3.5 py-2.5">Usuário que baixou</th>
                <th className="px-3.5 py-2.5 text-right">Valor baixado</th>
                <th className="px-4 py-2.5 text-right">Recibo PDF</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050]">
              {filteredRecords.map((rec) => {
                const isPay = rec.tipo === 'pagar';
                return (
                  <tr
                    key={rec.id}
                    data-testid={`audit-settlement-row-${rec.billId}`}
                    className="hover:bg-[#F4F7FC] dark:hover:bg-[#132542]/60 transition"
                  >
                    <td className="px-4 py-2.5 font-mono-num tabular-nums text-[#0B1F3A] dark:text-[#F1F5FB] whitespace-nowrap">
                      {formatSettlementTimestampBr(rec.baixadoEmIso, rec.dataBaixa)}
                    </td>

                    <td className="px-3.5 py-2.5 whitespace-nowrap font-bold">
                      <span
                        className={
                          isPay
                            ? 'text-[#B9382C] dark:text-[#F07B6E]'
                            : 'text-[#0E7A54] dark:text-[#34D399]'
                        }
                      >
                        {isPay ? 'Conta a Pagar' : 'Conta a Receber'}
                      </span>
                    </td>

                    <td className="px-3.5 py-2.5">
                      <div className="font-semibold text-[#0B1F3A] dark:text-[#F1F5FB]">
                        {rec.descricao}
                      </div>
                      <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                        {[
                          rec.contraparte,
                          ORIGIN_LABELS[rec.origem],
                          rec.isParcial ? 'Baixa parcial' : 'Quitação total',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </td>

                    <td className="px-3.5 py-2.5">
                      <div
                        data-testid="audit-row-actor"
                        className="inline-flex items-center gap-1.5 font-bold text-[#0B1F3A] dark:text-[#F1F5FB]"
                      >
                        <UserCheck
                          className="h-3.5 w-3.5 text-[#C89B3C] dark:text-[#D4AF37] shrink-0"
                          aria-hidden="true"
                        />
                        <span>{rec.baixadoPor}</span>
                      </div>
                      <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                        Forma: {rec.formaPagamento}
                      </div>
                    </td>

                    <td className="px-3.5 py-2.5 text-right font-mono-num tabular-nums whitespace-nowrap">
                      <div
                        className={`font-extrabold ${
                          isPay
                            ? 'text-[#B9382C] dark:text-[#F07B6E]'
                            : 'text-[#0E7A54] dark:text-[#34D399]'
                        }`}
                      >
                        {isPay ? '-' : '+'} {brl(rec.valorBaixado)}
                      </div>
                      {rec.isParcial && (
                        <div className="text-[10px] text-[#5A6D88] dark:text-[#9DB2CE]">
                          de {brl(rec.valorOriginal)}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-2">
                        {rec.reciboNumero && (
                          <span className="font-mono-num text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                            Nº {rec.reciboNumero}
                          </span>
                        )}
                        <button
                          type="button"
                          data-testid="audit-row-receipt-pdf-btn"
                          onClick={() => onOpenReceiptPdf(rec)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#C89B3C]/45 bg-[#FFFDF7] dark:bg-[#162540] px-2.5 py-1 text-[11px] font-bold text-[#0B1F3A] dark:text-[#F1F5FB] hover:border-[#C89B3C] hover:bg-[#FDF6E3] dark:hover:bg-[#1E3154] transition cursor-pointer whitespace-nowrap"
                        >
                          <FileText
                            className="h-3.5 w-3.5 text-[#9A6F10] dark:text-[#D4AF37]"
                            aria-hidden="true"
                          />
                          <span>Recibo PDF</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="px-5 py-8 text-center text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
            {allRecords.length === 0
              ? 'Nenhuma baixa registrada ainda para esta empresa. Ao utilizar Baixa rápida ou registrar um pagamento/recebimento, o histórico de auditoria com o usuário responsável e o recibo em PDF aparecerá aqui.'
              : 'Nenhuma baixa encontrada para os filtros selecionados.'}
          </div>
        )}
      </div>
    </section>
  );
}
