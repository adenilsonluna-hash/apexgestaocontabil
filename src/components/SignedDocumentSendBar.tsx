import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Copy,
  Eye,
  FileCheck2,
  FolderPlus,
  Mail,
  MessageCircle,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import { buildSignedDocumentSendPayload } from '../utils/quickCertificatePicker';

interface CompanyOption {
  id: string;
  nome: string;
}

interface SignedDocumentSendBarProps {
  fileName: string;
  companyName?: string;
  signerName: string;
  protocolo: string;
  signedAtDisplay: string;
  clientEmail?: string;
  clientPhone?: string;
  canSendToPortal: boolean;
  sentToPortal: boolean;
  savedInSystem: boolean;
  availableCompanies?: CompanyOption[];
  canDelete?: boolean;
  onOpenPdf: () => void;
  onSavePdf: () => void;
  onSaveToCompany?: (companyId: string) => void;
  onSendToPortal: () => void;
  onDeleteSigned: () => void;
  onDownloadAudit: () => void;
  onCopySummary: (text: string) => void;
}

export function SignedDocumentSendBar({
  fileName,
  companyName,
  signerName,
  protocolo,
  signedAtDisplay,
  clientEmail,
  clientPhone,
  canSendToPortal,
  sentToPortal,
  savedInSystem,
  availableCompanies = [],
  canDelete = true,
  onOpenPdf,
  onSavePdf,
  onSaveToCompany,
  onSendToPortal,
  onDeleteSigned,
  onDownloadAudit,
  onCopySummary,
}: SignedDocumentSendBarProps) {
  const [sendPanelOpen, setSendPanelOpen] = useState(false);
  const [savePanelOpen, setSavePanelOpen] = useState(false);
  const [targetCompanyId, setTargetCompanyId] = useState(availableCompanies[0]?.id || '');
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const payload = buildSignedDocumentSendPayload({
    signedFileName: fileName,
    companyName,
    signerName,
    protocolo,
    signedAtDisplay,
    clientEmail,
    clientPhone,
  });

  const canArchiveToCompany = !savedInSystem && Boolean(onSaveToCompany) && availableCompanies.length > 0;

  return (
    <div
      data-testid="signed-document-send-bar"
      className="rounded-2xl border border-[#0E7A4F]/45 bg-[#F2FBF7] dark:bg-[#0B231C] p-4 space-y-3 shadow-xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="h-9 w-9 rounded-xl bg-[#0E7A4F] text-white flex items-center justify-center shrink-0">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-extrabold text-[#062E20] dark:text-[#D1FAE5]">
                Documento assinado com sucesso!
              </span>
              {savedInSystem && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#0E7A4F]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#0E7A4F] dark:text-[#6EE7B7]">
                  Salvo no sistema
                </span>
              )}
              {sentToPortal && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#0B1F40]/10 dark:bg-[#D4A437]/20 px-2 py-0.5 text-[10px] font-extrabold text-[#0B1F40] dark:text-[#ECC662]">
                  Enviado ao Portal
                </span>
              )}
            </div>
            <div className="text-xs text-[#1B5740] dark:text-[#9CE2C3] truncate">
              <strong>{fileName}</strong>
              {companyName ? ` · ${companyName}` : ''}
            </div>
            <div className="text-[11px] font-mono-num text-[#2F6A52] dark:text-[#7CD4AF]">
              Protocolo: {protocolo} · {signedAtDisplay}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="download-audit-pdf-btn"
            onClick={onDownloadAudit}
            className="inline-flex items-center gap-1 rounded-lg border border-[#0E7A4F]/35 bg-white dark:bg-[#102F26] px-2.5 py-1.5 text-xs font-bold text-[#0E7A4F] dark:text-[#6EE7B7] hover:brightness-95 cursor-pointer"
          >
            <FileCheck2 className="h-3.5 w-3.5" />
            Auditoria
          </button>
        </div>
      </div>

      {/* Primary 4 Post-Signature Actions: Abrir, Salvar, Enviar, Excluir */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#0E7A4F]/20">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="open-signed-pdf-btn"
            onClick={onOpenPdf}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F40]/25 dark:border-[#2E4B73] bg-white dark:bg-[#10253F] text-[#0B1F40] dark:text-[#EAF0FA] px-3.5 py-2 text-xs font-extrabold hover:border-[#D4A437] transition cursor-pointer shadow-2xs"
          >
            <Eye className="h-3.5 w-3.5 text-[#8C6A12] dark:text-[#ECC662]" />
            Abrir
          </button>

          <button
            type="button"
            data-testid="save-signed-pdf-btn"
            onClick={onSavePdf}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-extrabold hover:brightness-110 transition cursor-pointer shadow-xs"
          >
            <Save className="h-3.5 w-3.5" />
            Salvar
          </button>

          {canArchiveToCompany && (
            <button
              type="button"
              data-testid="archive-signed-system-btn"
              onClick={() => {
                setSavePanelOpen((prev) => !prev);
                setSendPanelOpen(false);
                setConfirmingDelete(false);
              }}
              aria-expanded={savePanelOpen}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#D4A437]/50 bg-[#FDF9EC] dark:bg-[#231E12] text-[#8C6A12] dark:text-[#ECC662] px-3 py-2 text-xs font-extrabold hover:brightness-95 transition cursor-pointer"
            >
              <FolderPlus className="h-3.5 w-3.5" />
              Salvar na Empresa
            </button>
          )}

          <button
            type="button"
            data-testid="send-signed-pdf-btn"
            onClick={() => {
              setSendPanelOpen((prev) => !prev);
              setSavePanelOpen(false);
              setConfirmingDelete(false);
            }}
            aria-expanded={sendPanelOpen}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#0E7A4F] hover:brightness-110 text-white px-4 py-2 text-xs font-extrabold transition cursor-pointer shadow-xs"
          >
            <Send className="h-3.5 w-3.5" />
            Enviar
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${sendPanelOpen ? 'rotate-180' : ''}`}
            />
          </button>
        </div>

        {canDelete && (
          <div className="flex items-center gap-1.5">
            {confirmingDelete ? (
              <>
                <button
                  type="button"
                  data-testid="confirm-delete-signed-btn"
                  onClick={() => {
                    setConfirmingDelete(false);
                    onDeleteSigned();
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#C62828] hover:brightness-110 text-white px-3 py-2 text-xs font-extrabold transition cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Confirmar exclusão
                </button>
                <button
                  type="button"
                  data-testid="cancel-delete-signed-btn"
                  onClick={() => setConfirmingDelete(false)}
                  className="inline-flex items-center rounded-xl border border-[#CBD4E1] dark:border-[#2B3D5E] bg-white dark:bg-[#10253F] px-3 py-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:brightness-95 transition cursor-pointer"
                >
                  Cancelar
                </button>
              </>
            ) : (
              <button
                type="button"
                data-testid="delete-signed-pdf-btn"
                onClick={() => {
                  setConfirmingDelete(true);
                  setSendPanelOpen(false);
                  setSavePanelOpen(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D64545]/45 bg-white dark:bg-[#241316] text-[#B03A2E] dark:text-[#FCA5A5] px-3.5 py-2 text-xs font-extrabold hover:bg-[#FEF2F2] dark:hover:bg-[#33181D] transition cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Excluir
              </button>
            )}
          </div>
        )}
      </div>

      {/* Inline Send Channels Drawer (Portal, WhatsApp, E-mail, Copiar resumo) */}
      {sendPanelOpen && (
        <div
          data-testid="signed-send-options-panel"
          className="rounded-xl border border-[#0E7A4F]/25 bg-white/90 dark:bg-[#0F2C23] p-3 flex flex-wrap items-center gap-2"
        >
          <span className="text-[11px] font-extrabold uppercase tracking-wide text-[#1B5740] dark:text-[#9CE2C3] mr-1">
            Enviar por:
          </span>

          {canSendToPortal && (
            <button
              type="button"
              data-testid="send-to-client-portal-btn"
              onClick={onSendToPortal}
              disabled={sentToPortal}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                sentToPortal
                  ? 'border border-[#0E7A4F]/40 bg-[#0E7A4F]/15 text-[#0E7A4F] dark:text-[#6EE7B7] cursor-default'
                  : 'bg-[#0E7A4F] hover:brightness-110 text-white shadow-xs'
              }`}
            >
              <Send className="h-3.5 w-3.5" />
              {sentToPortal ? 'Enviado ao Portal ✓' : 'Portal do Cliente'}
            </button>
          )}

          <a
            href={payload.whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="send-whatsapp-link"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#0E7A4F]/35 bg-white dark:bg-[#102F26] px-3 py-1.5 text-xs font-bold text-[#0E7A4F] dark:text-[#6EE7B7] hover:brightness-95 transition"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            WhatsApp
          </a>

          <a
            href={payload.mailtoHref}
            data-testid="send-email-link"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD4E1] dark:border-[#25443A] bg-white dark:bg-[#102F26] px-3 py-1.5 text-xs font-bold text-[#0B1F40] dark:text-[#E2F5EC] hover:brightness-95 transition"
          >
            <Mail className="h-3.5 w-3.5" />
            E-mail
          </a>

          <button
            type="button"
            onClick={() => onCopySummary(payload.summaryText)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD4E1] dark:border-[#25443A] bg-white dark:bg-[#102F26] px-3 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#A8D5C2] hover:brightness-95 transition cursor-pointer"
          >
            <Copy className="h-3.5 w-3.5" />
            Copiar resumo
          </button>
        </div>
      )}

      {/* Inline Save-to-Company Drawer (when document was signed without a company linked) */}
      {savePanelOpen && canArchiveToCompany && onSaveToCompany && (
        <div
          data-testid="signed-save-company-panel"
          className="rounded-xl border border-[#D4A437]/40 bg-[#FDF9EC] dark:bg-[#231E12] p-3 flex flex-wrap items-center gap-2"
        >
          <span className="text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]">
            Arquivar no dossiê da empresa:
          </span>
          <select
            aria-label="Escolher empresa para salvar documento assinado"
            value={targetCompanyId}
            onChange={(e) => setTargetCompanyId(e.target.value)}
            className="rounded-lg border border-[#CBD4E1] dark:border-[#3A321F] bg-white dark:bg-[#111F36] px-2.5 py-1.5 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
          >
            {availableCompanies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nome}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!targetCompanyId}
            onClick={() => {
              if (!targetCompanyId) return;
              onSaveToCompany(targetCompanyId);
              setSavePanelOpen(false);
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-extrabold hover:brightness-110 cursor-pointer disabled:opacity-45"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            Confirmar salvamento
          </button>
        </div>
      )}
    </div>
  );
}
