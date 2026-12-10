import { FormEvent, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileCheck2,
  Fingerprint,
  Globe,
  RefreshCw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { Client, DigitalSignatureAuditRecord } from '../types/apex';
import { formatCpfOrCnpj } from '../utils/brDocuments';
import {
  fetchSignerNetworkMeta,
  formatSignatureTimestampBr,
  SignerNetworkMeta,
} from '../utils/digitalSignature';
import { Modal } from './Modal';

export interface SignatureContractContext {
  id: string;
  contractRef: string;
  contractTitle: string;
  clientId: string;
  clientName: string;
  clientDoc?: string;
  client?: Client;
  existingSignature?: DigitalSignatureAuditRecord;
}

interface RequestSignatureModalProps {
  open: boolean;
  context: SignatureContractContext | null;
  onClose: () => void;
  onSubmit: (payload: {
    signerName: string;
    signerDoc: string;
    signerEmail: string;
    signerTel: string;
    message: string;
  }) => void;
}

export function RequestSignatureModal({
  open,
  context,
  onClose,
  onSubmit,
}: RequestSignatureModalProps) {
  const [signerName, setSignerName] = useState('');
  const [signerDoc, setSignerDoc] = useState('');
  const [signerEmail, setSignerEmail] = useState('');
  const [signerTel, setSignerTel] = useState('');
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!open || !context) return;
    const prev = context.existingSignature;
    setSignerName(prev?.signatarioNome || context.clientName || '');
    setSignerDoc(prev?.signatarioDoc || context.clientDoc || context.client?.doc || '');
    setSignerEmail(prev?.signatarioEmail || context.client?.email || '');
    setSignerTel(prev?.signatarioTel || context.client?.tel || '');
    setMessage(
      prev?.mensagemSolicitacao ||
        `Solicitamos a assinatura digital referente ao contrato ${context.contractRef} (${context.contractTitle}).`,
    );
    setErrorMsg('');
  }, [open, context]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!signerName.trim()) {
      setErrorMsg('Informe o nome completo do signatário / representante legal.');
      return;
    }
    setErrorMsg('');
    onSubmit({
      signerName: signerName.trim(),
      signerDoc: signerDoc.trim(),
      signerEmail: signerEmail.trim(),
      signerTel: signerTel.trim(),
      message: message.trim(),
    });
  };

  return (
    <Modal
      open={open && Boolean(context)}
      title={`Solicitar assinatura digital — ${context?.contractRef || ''}`}
      onClose={onClose}
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="rounded-xl border border-[#D4E2E8] dark:border-[#1E3B4A] bg-[#F2F8F9] dark:bg-[#0B202C] p-3 text-xs space-y-1">
          <div className="font-extrabold text-[#0B1F40] dark:text-[#E8F4F8]">
            {context?.contractTitle}
          </div>
          <div className="text-[#4B5A73] dark:text-[#A9C2D4]">
            Cliente vinculado: <strong className="text-[#0B1F40] dark:text-white">{context?.clientName}</strong>
          </div>
          <div className="text-[11px] text-[#0E7A4F] dark:text-[#5AD3A0] font-semibold">
            Ao concluir a assinatura, o sistema registrará timestamp oficial, IP do signatário e hash SHA-256 em um PDF de auditoria vinculado ao cliente.
          </div>
        </div>

        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
          Nome do signatário / representante legal *
          <input
            type="text"
            required
            value={signerName}
            onChange={(e) => setSignerName(e.target.value)}
            placeholder="Ex.: Maria de Souza Silva"
            className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            CPF ou CNPJ do signatário
            <input
              type="text"
              value={signerDoc}
              onChange={(e) => setSignerDoc(formatCpfOrCnpj(e.target.value))}
              placeholder="000.000.000-00"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
            />
          </label>
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            E-mail do signatário
            <input
              type="email"
              value={signerEmail}
              onChange={(e) => setSignerEmail(e.target.value)}
              placeholder="signatario@empresa.com.br"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>
        </div>

        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
          Telefone / WhatsApp (opcional)
          <input
            type="text"
            value={signerTel}
            onChange={(e) => setSignerTel(e.target.value)}
            placeholder="(68) 99999-0000"
            className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
          />
        </label>

        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
          Mensagem da solicitação
          <textarea
            rows={2}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
          />
        </label>

        {errorMsg && (
          <div role="alert" className="text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E]">
            {errorMsg}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B2D48] via-[#0B4A58] to-[#0E7A5C] text-white px-4 py-2 text-sm font-bold cursor-pointer shadow-sm"
          >
            <Send className="h-4 w-4" />
            Gerar solicitação de assinatura
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface CompleteSignatureModalProps {
  open: boolean;
  context: SignatureContractContext | null;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (payload: {
    signerName: string;
    signerDoc: string;
    signerEmail: string;
    signerIp: string;
    signedAtIso: string;
    userAgent: string;
    consentAccepted: boolean;
  }) => Promise<void> | void;
}

export function CompleteSignatureModal({
  open,
  context,
  busy = false,
  onClose,
  onConfirm,
}: CompleteSignatureModalProps) {
  const [signerName, setSignerName] = useState('');
  const [signerDoc, setSignerDoc] = useState('');
  const [signerEmail, setSignerEmail] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [networkMeta, setNetworkMeta] = useState<SignerNetworkMeta | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const loadMeta = async () => {
    setLoadingMeta(true);
    try {
      const meta = await fetchSignerNetworkMeta();
      setNetworkMeta(meta);
    } finally {
      setLoadingMeta(false);
    }
  };

  useEffect(() => {
    if (!open || !context) return;
    const prev = context.existingSignature;
    setSignerName(prev?.signatarioNome || context.clientName || '');
    setSignerDoc(prev?.signatarioDoc || context.clientDoc || context.client?.doc || '');
    setSignerEmail(prev?.signatarioEmail || context.client?.email || '');
    setConsentAccepted(false);
    setErrorMsg('');
    void loadMeta();
  }, [open, context]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!signerName.trim()) {
      setErrorMsg('Informe o nome completo do signatário.');
      return;
    }
    if (!consentAccepted) {
      setErrorMsg('Marque a confirmação de aceite eletrônico para registrar a assinatura.');
      return;
    }
    setErrorMsg('');
    const meta = networkMeta || (await fetchSignerNetworkMeta());
    await onConfirm({
      signerName: signerName.trim(),
      signerDoc: signerDoc.trim(),
      signerEmail: signerEmail.trim(),
      signerIp: meta.ip,
      signedAtIso: meta.serverTimestampIso,
      userAgent: meta.userAgent,
      consentAccepted: true,
    });
  };

  return (
    <Modal
      open={open && Boolean(context)}
      title={`Assinatura digital — ${context?.contractRef || ''}`}
      onClose={onClose}
      maxWidthClass="max-w-lg"
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="rounded-xl border border-[#0E7A5C]/30 bg-[#EEF8F4] dark:bg-[#0A2520] p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#0E7A4F] dark:text-[#5AD3A0]">
              <ShieldCheck className="h-4 w-4" />
              Evidências de auditoria capturadas automaticamente
            </div>
            <button
              type="button"
              onClick={() => void loadMeta()}
              disabled={loadingMeta}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0B3A53] dark:text-[#8AD8EC] hover:underline cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${loadingMeta ? 'animate-spin' : ''}`} />
              Atualizar IP/Hora
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg bg-white/90 dark:bg-[#091822] border border-[#D4E6DF] dark:border-[#1B3A3B] px-2.5 py-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#8FAEC0] flex items-center gap-1">
                <Globe className="h-3 w-3" /> Endereço IP do signatário
              </div>
              <div
                data-testid="signature-captured-ip"
                className="font-mono-num font-extrabold text-[#0B1F40] dark:text-[#E8F4F8] mt-0.5"
              >
                {loadingMeta ? 'Capturando IP...' : networkMeta?.ip || '127.0.0.1'}
              </div>
            </div>
            <div className="rounded-lg bg-white/90 dark:bg-[#091822] border border-[#D4E6DF] dark:border-[#1B3A3B] px-2.5 py-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#8FAEC0] flex items-center gap-1">
                <Clock className="h-3 w-3" /> Timestamp oficial
              </div>
              <div
                data-testid="signature-captured-timestamp"
                className="font-mono-num font-extrabold text-[#0B1F40] dark:text-[#E8F4F8] mt-0.5"
              >
                {loadingMeta
                  ? 'Sincronizando...'
                  : formatSignatureTimestampBr(networkMeta?.serverTimestampIso)}
              </div>
            </div>
          </div>

          {context?.existingSignature?.protocolo && (
            <div className="text-[11px] text-[#4B5A73] dark:text-[#A9C2D4] font-mono-num">
              Protocolo: <strong>{context.existingSignature.protocolo}</strong> · Verificação:{' '}
              <strong>{context.existingSignature.token}</strong>
            </div>
          )}
        </div>

        <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
          Nome completo do(a) signatário(a) *
          <input
            type="text"
            required
            value={signerName}
            onChange={(e) => setSignerName(e.target.value)}
            placeholder="Ex.: Maria de Souza Silva"
            className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            CPF ou CNPJ do signatário
            <input
              type="text"
              value={signerDoc}
              onChange={(e) => setSignerDoc(formatCpfOrCnpj(e.target.value))}
              placeholder="000.000.000-00"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal font-mono-num"
            />
          </label>
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            E-mail de confirmação
            <input
              type="email"
              value={signerEmail}
              onChange={(e) => setSignerEmail(e.target.value)}
              placeholder="signatario@empresa.com.br"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal"
            />
          </label>
        </div>

        <label className="flex items-start gap-2.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFC] dark:bg-[#0D1A2D] p-3 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={consentAccepted}
            onChange={(e) => setConsentAccepted(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#0E7A4F]"
          />
          <span className="text-[#1F2F46] dark:text-[#D9E5F2] leading-relaxed">
            Declaro que li integralmente o contrato <strong>{context?.contractRef}</strong> e concordo com a assinatura eletrônica, autorizando o registro do meu endereço IP, timestamp e hash SHA-256 como documento de auditoria vinculado ao cliente (MP nº 2.200-2/2001 e Lei nº 14.063/2020).
          </span>
        </label>

        {errorMsg && (
          <div role="alert" className="text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E]">
            {errorMsg}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-sm font-bold cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={busy || loadingMeta}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] hover:bg-[#0B6340] text-white px-4 py-2 text-sm font-bold cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            {busy ? 'Gerando auditoria...' : 'Confirmar assinatura digital'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

interface SignatureAuditDetailModalProps {
  open: boolean;
  context: SignatureContractContext | null;
  onClose: () => void;
  onDownloadAuditPdf: () => Promise<void> | void;
  onCopySummary?: (text: string) => void;
}

export function SignatureAuditDetailModal({
  open,
  context,
  onClose,
  onDownloadAuditPdf,
  onCopySummary,
}: SignatureAuditDetailModalProps) {
  const sig = context?.existingSignature;
  if (!open || !context || !sig) return null;

  const summaryText = [
    `Auditoria de Assinatura Digital — ${sig.protocolo}`,
    `Contrato: ${context.contractRef} (${context.contractTitle})`,
    `Cliente: ${context.clientName}`,
    `Signatário: ${sig.signatarioNome}${sig.signatarioDoc ? ` · ${sig.signatarioDoc}` : ''}`,
    `Timestamp: ${formatSignatureTimestampBr(sig.assinadoEmIso)} (${sig.assinadoEmIso || '—'})`,
    `IP do signatário: ${sig.signatarioIp || '—'}`,
    `SHA-256: ${sig.hashSha256 || '—'}`,
  ].join('\n');

  return (
    <Modal
      open={open}
      title={`Certificado de Auditoria — ${sig.protocolo}`}
      onClose={onClose}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-3.5 text-xs">
        <div className="rounded-xl border border-[#0E7A5C]/30 bg-[#EEF8F4] dark:bg-[#0A2520] p-3 flex items-start gap-2.5">
          <FileCheck2 className="h-5 w-5 text-[#0E7A4F] dark:text-[#5AD3A0] shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-extrabold text-[#0E7A4F] dark:text-[#5AD3A0]">
              Assinatura digital autenticada e vinculada ao dossiê do cliente
            </div>
            <div className="text-[#263C4D] dark:text-[#C5DCE4]">
              Arquivo arquivado em <strong>Área do Cliente → Documentos</strong>:{' '}
              <span className="font-mono-num">{sig.auditDocName || `Auditoria-Assinatura-${sig.protocolo}.pdf`}</span>
            </div>
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFC] dark:bg-[#0B1728] p-3">
          <div>
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#96AFC4]">
              Contrato / Cliente
            </dt>
            <dd className="font-bold text-[#0B1F40] dark:text-white mt-0.5">
              {context.contractRef} · {context.clientName}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#96AFC4]">
              Protocolo / Código
            </dt>
            <dd className="font-mono-num font-bold text-[#0B1F40] dark:text-white mt-0.5">
              {sig.protocolo} · {sig.token}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#96AFC4]">
              Signatário
            </dt>
            <dd className="font-bold text-[#0B1F40] dark:text-white mt-0.5">
              {sig.signatarioNome}
              {sig.signatarioDoc ? ` (${sig.signatarioDoc})` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#96AFC4]">
              E-mail
            </dt>
            <dd className="text-[#0B1F40] dark:text-white mt-0.5">
              {sig.signatarioEmail || 'Não informado'}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#96AFC4]">
              Timestamp oficial
            </dt>
            <dd className="font-mono-num font-bold text-[#0E7A4F] dark:text-[#5AD3A0] mt-0.5">
              {formatSignatureTimestampBr(sig.assinadoEmIso)}
            </dd>
            <div className="font-mono-num text-[10px] text-[#4B5A73] dark:text-[#96AFC4]">
              UTC: {sig.assinadoEmIso || '—'}
            </div>
          </div>
          <div>
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#96AFC4]">
              Endereço IP do signatário
            </dt>
            <dd className="font-mono-num font-bold text-[#0E7A4F] dark:text-[#5AD3A0] mt-0.5">
              {sig.signatarioIp || '—'}
            </dd>
          </div>
          {(sig.metodo || sig.certificadoCn || sig.certificadoEmissor) && (
            <>
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#96AFC4]">
                  Modalidade / Certificado
                </dt>
                <dd className="font-bold text-[#0B1F40] dark:text-white mt-0.5">
                  {sig.metodo === 'a1'
                    ? 'Certificado Digital A1 (Automático)'
                    : sig.metodo === 'a3'
                      ? 'Token / Cartão A3'
                      : 'Aceite Eletrônico'}
                </dd>
                {sig.certificadoCn && (
                  <div className="text-[11px] text-[#4B5A73] dark:text-[#96AFC4]">
                    Titular: {sig.certificadoCn}
                  </div>
                )}
              </div>
              <div>
                <dt className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#96AFC4]">
                  Autoridade / Local no PDF
                </dt>
                <dd className="text-[#0B1F40] dark:text-white mt-0.5">
                  {sig.certificadoEmissor || 'ICP-Brasil'}
                  {sig.placement ? ` · Página ${sig.placement.page}` : ''}
                </dd>
                {sig.certificadoSerial && (
                  <div className="font-mono-num text-[10px] text-[#4B5A73] dark:text-[#96AFC4]">
                    Série: {sig.certificadoSerial}
                  </div>
                )}
              </div>
            </>
          )}
          <div className="sm:col-span-2 pt-1 border-t border-[#E0E4EC] dark:border-[#22314D]">
            <dt className="text-[10px] font-bold uppercase tracking-wider text-[#4B5A73] dark:text-[#96AFC4] flex items-center gap-1">
              <Fingerprint className="h-3.5 w-3.5" /> Hash criptográfico SHA-256
            </dt>
            <dd className="font-mono-num text-[11px] break-all text-[#0B1F40] dark:text-[#CFE5F5] mt-0.5">
              {sig.hashSha256 || '—'}
            </dd>
          </div>
        </dl>

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {onCopySummary && (
            <button
              type="button"
              onClick={() => onCopySummary(summaryText)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-3.5 py-2 text-xs font-bold cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Copiar evidências
            </button>
          )}
          <button
            type="button"
            onClick={() => void onDownloadAuditPdf()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#0B2D48] via-[#0B4A58] to-[#0E7A5C] text-white px-4 py-2 text-xs font-bold cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            Baixar Certificado de Auditoria (PDF)
          </button>
        </div>
      </div>
    </Modal>
  );
}
