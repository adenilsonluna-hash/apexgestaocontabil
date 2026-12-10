import { useState } from 'react';
import { Copy, Download, Eye, Mail, MessageCircle, Send } from 'lucide-react';
import {
  normalizeBrazilianWhatsappHref,
  buildOfficeMailtoHref,
} from '../utils/documentSignaturePipeline';
import { brl, formatDate } from '../utils/format';
import { Modal } from './Modal';

export interface FinancialSendPayload {
  kind: 'cobranca' | 'pagamento' | 'recibo';
  title: string;
  companyName: string;
  counterpartyName: string;
  counterpartyPhone?: string;
  counterpartyEmail?: string;
  description: string;
  amount: number;
  paidAmount?: number;
  remainingAmount?: number;
  dueDate: string;
  paidDate?: string | null;
  statusLabel: string;
  forma?: string;
  documentoRef?: string;
  pixKey?: string;
  pixType?: string;
  settledBy?: string;
  onPreviewPdf?: () => Promise<void> | void;
  onDownloadPdf?: () => Promise<void> | void;
}

interface FinancialSendModalProps {
  open: boolean;
  payload: FinancialSendPayload | null;
  onClose: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function buildFinancialSendMessage(payload: FinancialSendPayload): string {
  const header =
    payload.kind === 'recibo'
      ? `COMPROVANTE / RECIBO — ${payload.companyName}`
      : payload.kind === 'cobranca'
        ? `COBRANÇA / TÍTULO A RECEBER — ${payload.companyName}`
        : `TÍTULO A PAGAR — ${payload.companyName}`;

  const lines = [
    header,
    `Contraparte: ${payload.counterpartyName}`,
    `Descrição: ${payload.description}`,
    `Valor: ${brl(payload.amount)}`,
    ...(payload.paidAmount && payload.paidAmount > 0
      ? [`Valor baixado: ${brl(payload.paidAmount)}`]
      : []),
    ...(payload.remainingAmount && payload.remainingAmount > 0 && payload.paidAmount
      ? [`Saldo restante: ${brl(payload.remainingAmount)}`]
      : []),
    `Vencimento: ${formatDate(payload.dueDate)}`,
    ...(payload.paidDate ? [`Data da baixa: ${formatDate(payload.paidDate)}`] : []),
    `Situação: ${payload.statusLabel}`,
    ...(payload.forma ? [`Forma: ${payload.forma}`] : []),
    ...(payload.documentoRef ? [`Documento: ${payload.documentoRef}`] : []),
    ...(payload.settledBy ? [`Baixado por: ${payload.settledBy}`] : []),
    ...(payload.kind === 'cobranca' && payload.pixKey
      ? [`Pix (${payload.pixType || 'Chave'}): ${payload.pixKey}`]
      : []),
  ];

  return lines.join('\n');
}

export function FinancialSendModal({
  open,
  payload,
  onClose,
  onNotify,
}: FinancialSendModalProps) {
  const [phoneInput, setPhoneInput] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState<string | null>(null);
  const [busyPdf, setBusyPdf] = useState<'preview' | 'download' | null>(null);

  if (!payload) return null;

  const effectivePhone = (phoneInput ?? payload.counterpartyPhone ?? '').trim();
  const effectiveEmail = (emailInput ?? payload.counterpartyEmail ?? '').trim();
  const message = buildFinancialSendMessage(payload);
  const subject = `${payload.title} — ${payload.description} (${brl(payload.amount)})`;

  const whatsappHref =
    normalizeBrazilianWhatsappHref(effectivePhone, message) ||
    `https://api.whatsapp.com/send?text=${encodeURIComponent(message)}`;
  const mailtoHref =
    buildOfficeMailtoHref(effectiveEmail, subject, message) ||
    `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message);
      onNotify('Mensagem copiada para a área de transferência.', true);
    } catch {
      onNotify('Não foi possível copiar a mensagem automaticamente.');
    }
  };

  const handlePdfAction = async (mode: 'preview' | 'download') => {
    const fn = mode === 'preview' ? payload.onPreviewPdf : payload.onDownloadPdf;
    if (!fn) return;
    setBusyPdf(mode);
    try {
      await fn();
    } finally {
      setBusyPdf(null);
    }
  };

  return (
    <Modal
      open={open}
      title={`Enviar ${payload.title}`}
      onClose={() => {
        setPhoneInput(null);
        setEmailInput(null);
        onClose();
      }}
      maxWidthClass="max-w-lg"
    >
      <div data-testid="financial-send-modal" className="space-y-4 text-xs">
        <div className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#F7FAFE] dark:bg-[#0A1424] p-3.5 space-y-1">
          <div className="font-extrabold text-sm text-[#0A1D3B] dark:text-[#F1F5FB]">
            {payload.description}
          </div>
          <div className="text-[#4A5E7A] dark:text-[#9DB2CE]">
            {payload.counterpartyName} ·{' '}
            <strong className="font-mono-num text-[#0A1D3B] dark:text-white">
              {brl(payload.amount)}
            </strong>{' '}
            · Venc. <span className="font-mono-num">{formatDate(payload.dueDate)}</span>
          </div>
          <div className="text-[11px] font-semibold text-[#0F766E] dark:text-[#5EEAD4]">
            Situação: {payload.statusLabel}
            {payload.settledBy ? ` · Baixado por: ${payload.settledBy}` : ''}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
            WhatsApp destinatário
            <input
              type="text"
              data-testid="financial-send-phone-input"
              placeholder="(11) 99999-0000"
              value={phoneInput ?? payload.counterpartyPhone ?? ''}
              onChange={(e) => setPhoneInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]"
            />
          </label>
          <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
            E-mail destinatário
            <input
              type="email"
              data-testid="financial-send-email-input"
              placeholder="financeiro@empresa.com.br"
              value={emailInput ?? payload.counterpartyEmail ?? ''}
              onChange={(e) => setEmailInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-[#CBD7E8] dark:border-[#1E3558] bg-white dark:bg-[#0D1B33] px-2.5 py-2 text-sm text-[#0A1D3B] dark:text-[#F1F5FB]"
            />
          </label>
        </div>

        <div>
          <div className="font-bold text-[#4A5E7A] dark:text-[#9DB2CE] mb-1">
            Resumo pronto para envio
          </div>
          <pre className="whitespace-pre-wrap rounded-xl border border-[#DCE5F2] dark:border-[#1E3558] bg-white dark:bg-[#091529] p-3 text-[11px] leading-relaxed text-[#0A1D3B] dark:text-[#D9E3F0] font-mono-num max-h-44 overflow-y-auto">
            {message}
          </pre>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E3EAF4] dark:border-[#1B3050]">
          <div className="flex flex-wrap items-center gap-2">
            {payload.onPreviewPdf && (
              <button
                type="button"
                disabled={busyPdf !== null}
                onClick={() => void handlePdfAction('preview')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD7E8] dark:border-[#243B60] bg-[#F7FAFE] dark:bg-[#0D1B33] px-3 py-2 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] cursor-pointer disabled:opacity-50"
              >
                <Eye className="h-3.5 w-3.5" />
                {busyPdf === 'preview' ? 'Gerando...' : 'Visualizar PDF'}
              </button>
            )}
            {payload.onDownloadPdf && (
              <button
                type="button"
                disabled={busyPdf !== null}
                onClick={() => void handlePdfAction('download')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD7E8] dark:border-[#243B60] bg-[#F7FAFE] dark:bg-[#0D1B33] px-3 py-2 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] cursor-pointer disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                {busyPdf === 'download' ? 'Baixando...' : 'Baixar PDF'}
              </button>
            )}
            <button
              type="button"
              data-testid="financial-send-copy-btn"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD7E8] dark:border-[#243B60] bg-white dark:bg-[#0D1B33] px-3 py-2 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:bg-slate-50 dark:hover:bg-[#132542] cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Copiar texto
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={mailtoHref}
              data-testid="financial-send-email-link"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F3A]/20 dark:border-white/20 bg-white dark:bg-[#132542] px-3 py-2 text-xs font-bold text-[#0B1F3A] dark:text-white hover:brightness-95"
            >
              <Mail className="h-3.5 w-3.5" />
              E-mail
            </a>
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="financial-send-whatsapp-link"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A54] text-white px-3.5 py-2 text-xs font-extrabold hover:brightness-110"
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <Send className="h-3 w-3" />
              WhatsApp
            </a>
          </div>
        </div>
      </div>
    </Modal>
  );
}
