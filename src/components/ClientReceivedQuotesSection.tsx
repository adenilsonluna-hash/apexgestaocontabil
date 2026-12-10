import { useMemo, useState } from 'react';
import { Check, Download, Eye, FileSpreadsheet, XCircle } from 'lucide-react';
import { AppState, Client, CommercialQuote, QuoteStatus } from '../types/apex';
import { resolveDocumentAccountant } from '../utils/accountants';
import { brl, formatDate, todayIso } from '../utils/format';
import { generateCommercialQuotePdf } from '../utils/quotePdf';
import { loadSavedCommercialDocumentModel } from '../utils/receiptModels';
import {
  getClientAreaOfficeQuotes,
  QUOTE_STATUS_LABELS,
  QUOTE_STATUS_TONES,
  resolveEffectiveQuoteStatus,
} from '../utils/quotes';
import { triggerDownload } from '../utils/storage';
import { PreviewTarget } from './FilePreviewModal';
import { StatusLabel } from './StatusBadge';

interface ClientReceivedQuotesSectionProps {
  client: Client;
  state: AppState;
  allowStatusActions?: boolean;
  emptyHidden?: boolean;
  onUpdateState?: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onPreviewFile: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function ClientReceivedQuotesSection({
  client,
  state,
  allowStatusActions = true,
  emptyHidden = false,
  onUpdateState,
  onPreviewFile,
  onNotify,
}: ClientReceivedQuotesSectionProps) {
  const today = todayIso();
  const [busyId, setBusyId] = useState<string | null>(null);

  const officeQuotes = useMemo(
    () => getClientAreaOfficeQuotes(state.quotes, client.id),
    [state.quotes, client.id],
  );

  if (emptyHidden && officeQuotes.length === 0) {
    return null;
  }

  const handlePdfAction = async (quote: CommercialQuote, mode: 'preview' | 'download') => {
    setBusyId(quote.id);
    try {
      const accountant = resolveDocumentAccountant(state);
      const { blob, filename } = await generateCommercialQuotePdf(quote, state.config.prest, {
        accountant,
        variant: loadSavedCommercialDocumentModel('padrao'),
      });
      if (mode === 'preview') {
        onPreviewFile({ mode: 'preview', name: filename, url: '', blob });
      } else {
        await triggerDownload(filename, blob);
        onNotify(`Orçamento ${quote.numero} baixado em PDF.`, true);
      }
    } catch {
      onNotify('Não foi possível abrir o PDF do orçamento.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusDecision = (quote: CommercialQuote, nextStatus: QuoteStatus) => {
    if (!onUpdateState) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        quotes: (prev.quotes || []).map((q) =>
          q.id === quote.id ? { ...q, status: nextStatus } : q,
        ),
        d: quote.docAreaClienteId
          ? (prev.d || []).map((doc) =>
              doc.id === quote.docAreaClienteId
                ? {
                    ...doc,
                    desc: `Orçamento ${quote.numero} (${QUOTE_STATUS_LABELS[nextStatus]})`,
                  }
                : doc,
            )
          : prev.d,
      }),
      `Orçamento ${quote.numero} marcado como ${QUOTE_STATUS_LABELS[nextStatus]} na Área do Cliente (${client.nome})`,
    );
    onNotify(
      `Orçamento ${quote.numero} atualizado para ${QUOTE_STATUS_LABELS[nextStatus]}.`,
      true,
    );
  };

  return (
    <section
      aria-label="Orçamentos enviados pelo escritório"
      className="space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileSpreadsheet className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437]" />
          <h4 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
            Orçamentos enviados pelo escritório ({officeQuotes.length})
          </h4>
        </div>
        <span className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
          Propostas comerciais publicadas diretamente pela administração
        </span>
      </div>

      <div className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-x-auto">
        {officeQuotes.length ? (
          <table className="w-full text-sm border-collapse min-w-[660px]">
            <thead>
              <tr className="bg-[#F1F3F9] dark:bg-[#17263F] text-left text-xs font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
                <th className="px-4 py-2.5">Número</th>
                <th className="px-4 py-2.5">Descrição</th>
                <th className="px-4 py-2.5">Validade</th>
                <th className="px-4 py-2.5 text-right">Valor</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
              {officeQuotes.map((quote) => {
                const eff = resolveEffectiveQuoteStatus(quote, today);
                const isPending = eff === 'pendente' || eff === 'enviado' || eff === 'rascunho';
                const isBusy = busyId === quote.id;
                return (
                  <tr
                    key={quote.id}
                    className="hover:bg-[#F8FAFD] dark:hover:bg-[#17263F]/60"
                  >
                    <td className="px-4 py-2.5 font-mono-num font-bold whitespace-nowrap text-[#0B1F40] dark:text-[#F1F3F8]">
                      {quote.numero}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
                        {quote.titulo}
                      </div>
                      <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                        {quote.itens.length} item(ns)
                        {quote.enviadoParaAreaClienteEm
                          ? ` · Enviado em ${new Date(quote.enviadoParaAreaClienteEm).toLocaleDateString('pt-BR')}`
                          : ''}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 font-mono-num text-xs whitespace-nowrap text-[#4B5A73] dark:text-[#B3BFD3]">
                      {formatDate(quote.dataValidade)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono-num font-bold whitespace-nowrap text-[#0B1F40] dark:text-[#F1F3F8]">
                      {brl(quote.total)}
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <StatusLabel
                        tone={QUOTE_STATUS_TONES[eff]}
                        label={QUOTE_STATUS_LABELS[eff]}
                        showCheck={eff === 'aprovado'}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        {allowStatusActions && onUpdateState && isPending && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStatusDecision(quote, 'aprovado')}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#0E7A4F]/40 bg-[#0E7A4F]/10 px-2 py-1 text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:brightness-95 cursor-pointer"
                            >
                              <Check className="h-3 w-3" />
                              Aprovar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleStatusDecision(quote, 'cancelado')}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#B03A2E]/35 bg-[#B03A2E]/10 px-2 py-1 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:brightness-95 cursor-pointer"
                            >
                              <XCircle className="h-3 w-3" />
                              Cancelar
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePdfAction(quote, 'preview')}
                          className="inline-flex items-center gap-1 text-xs font-bold text-[#0B1F40] dark:text-[#D4A437] hover:underline cursor-pointer disabled:opacity-50"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Visualizar PDF
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handlePdfAction(quote, 'download')}
                          className="inline-flex items-center gap-1 text-xs font-bold text-[#0E7A4F] dark:text-[#4CC38A] hover:underline cursor-pointer disabled:opacity-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Baixar
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <div className="p-6 text-center text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
            Nenhum orçamento enviado pelo escritório para esta empresa ainda. Em <strong>Central de Soluções → Orçamentos</strong>, clique em <strong>Enviar p/ Área do Cliente</strong>.
          </div>
        )}
      </div>
    </section>
  );
}
