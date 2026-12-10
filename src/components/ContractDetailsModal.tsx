import { ChangeEvent, FormEvent, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Download,
  Eye,
  FileText,
  Link2,
  Paperclip,
  RefreshCw,
  ShieldCheck,
  Unlink,
  Upload,
} from 'lucide-react';
import {
  AppState,
  Contract,
  DocumentItem,
  LedgerEntry,
  Plan,
} from '../types/apex';
import {
  getAttachableClientDocuments,
  getContractLinkedDocuments,
  getContractRenewalHistory,
  getContractStartDate,
} from '../utils/contractDetails';
import {
  getContractExpirationInfo,
  getEntryRemainingAmount,
} from '../utils/finance';
import { brl, formatDate, formatFileSize } from '../utils/format';
import { PLAN_ADJUSTMENT_INDEX_LABELS } from '../utils/plansAndContracts';
import { downloadDocumentWithRecovery } from '../utils/documentRecovery';
import { PreviewTarget } from './FilePreviewModal';
import { Modal } from './Modal';

export interface ContractDetailsModalProps {
  open: boolean;
  contract: Contract | null;
  state: AppState;
  clientCode: string;
  clientName: string;
  plan?: Plan;
  parcels: LedgerEntry[];
  today: string;
  onClose: () => void;
  onRenewContract: (contract: Contract, months?: number, note?: string) => void;
  onAttachExistingDoc: (contract: Contract, docId: string) => void;
  onUploadContractDoc: (contract: Contract, file: File) => Promise<void>;
  onUnlinkDoc: (contract: Contract, docId: string) => void;
  onSelectParcels: (contractId: string) => void;
  onEditContract: (contract: Contract) => void;
  onPreviewFile?: (target: PreviewTarget) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function ContractDetailsModal({
  open,
  contract,
  state,
  clientCode,
  clientName,
  plan,
  parcels,
  today,
  onClose,
  onRenewContract,
  onAttachExistingDoc,
  onUploadContractDoc,
  onUnlinkDoc,
  onSelectParcels,
  onEditContract,
  onPreviewFile,
  onNotify,
}: ContractDetailsModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showCustomRenew, setShowCustomRenew] = useState(false);
  const [renewMonths, setRenewMonths] = useState('12');
  const [renewNote, setRenewNote] = useState('');
  const [showLinkPicker, setShowLinkPicker] = useState(false);
  const [selectedDocId, setSelectedDocId] = useState('');
  const [uploading, setUploading] = useState(false);

  const renewalHistory = useMemo(
    () => (contract ? getContractRenewalHistory(contract) : []),
    [contract],
  );

  const linkedDocs = useMemo(
    () => (contract ? getContractLinkedDocuments(contract, state.d || []) : []),
    [contract, state.d],
  );

  const attachableDocs = useMemo(
    () => (contract ? getAttachableClientDocuments(contract, state.d || []) : []),
    [contract, state.d],
  );

  if (!open || !contract) return null;

  const expiration = getContractExpirationInfo(contract, parcels, today);
  const startDate = getContractStartDate(contract, parcels);
  const paidCount = parcels.filter((p) => getEntryRemainingAmount(p) <= 0).length;
  const isExpired = expiration.daysRemaining !== null && expiration.daysRemaining < 0;
  const isExpiringSoon =
    expiration.daysRemaining !== null &&
    expiration.daysRemaining >= 0 &&
    expiration.daysRemaining <= 30;

  const expirationStatusText =
    expiration.daysRemaining === null
      ? 'Vigência aberta'
      : isExpired
        ? `Expirado há ${Math.abs(expiration.daysRemaining)} dia(s)`
        : expiration.daysRemaining === 0
          ? 'Expira hoje'
          : `Expira em ${expiration.daysRemaining} dia(s)`;

  const handleSubmitCustomRenewal = (e: FormEvent) => {
    e.preventDefault();
    const months = Math.max(1, Math.min(60, Math.round(Number(renewMonths) || 12)));
    onRenewContract(contract, months, renewNote.trim() || undefined);
    setRenewNote('');
    setRenewMonths('12');
    setShowCustomRenew(false);
  };

  const handleUploadChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      await onUploadContractDoc(contract, file);
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadLinkedDoc = async (doc: DocumentItem) => {
    if (!doc.aid && !doc.url && !doc.driveWebViewLink) {
      onNotify(
        `Documento de demonstração "${doc.nome}". Anexe um arquivo real para habilitar o download.`,
      );
      return;
    }
    try {
      const res = await downloadDocumentWithRecovery(state, {
        name: doc.nome,
        url: doc.url,
        aid: doc.aid,
        docId: doc.id,
        driveWebViewLink: doc.driveWebViewLink,
      });
      if (res.recovered) {
        onNotify(`Arquivo "${res.effectiveName}" baixado com sucesso.`, true);
      }
    } catch {
      onNotify('Não foi possível abrir este documento.');
    }
  };

  const handleConfirmAttachExisting = () => {
    if (!selectedDocId) return;
    onAttachExistingDoc(contract, selectedDocId);
    setSelectedDocId('');
    setShowLinkPicker(false);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Detalhes do Contrato"
      maxWidthClass="max-w-2xl"
    >
      <div data-testid="contract-details-modal" className="space-y-5">
        {/* Minimalist Contract Header & Key Facts */}
        <div className="space-y-3 pb-4 border-b border-[#E3EAF4] dark:border-[#1B3050]">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
                {contract.codigo && (
                  <span
                    data-testid="contract-details-code"
                    className="font-extrabold text-[#0A1D3B] dark:text-[#7DD3FC]"
                  >
                    {contract.codigo}
                  </span>
                )}
                {contract.codigo && clientCode && <span aria-hidden="true">·</span>}
                {clientCode && <span className="font-semibold">{clientCode}</span>}
                <span aria-hidden="true">·</span>
                <span className="font-sans font-semibold">
                  {contract.status === 'suspenso' ? 'Suspenso' : 'Ativo'}
                </span>
              </div>
              <h4 className="font-display text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                {clientName}
              </h4>
              <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                {plan?.nome || 'Plano'} · Dia {contract.dia} ·{' '}
                {contract.formaPagamento || 'Forma padrão'}
                {contract.reajusteIndice
                  ? ` · ${PLAN_ADJUSTMENT_INDEX_LABELS[contract.reajusteIndice]}`
                  : ''}
              </p>
            </div>

            <div className="text-right shrink-0">
              <div className="font-mono-num text-lg font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {brl(contract.valor)}
                <span className="text-xs font-medium text-[#5A6D88] dark:text-[#8FA4C2]">
                  /mês
                </span>
              </div>
              <div
                className={`text-[11px] font-semibold font-mono-num ${
                  isExpired
                    ? 'text-[#B03A2E] dark:text-[#F87171]'
                    : isExpiringSoon
                      ? 'text-[#B45309] dark:text-[#FBBF24]'
                      : 'text-[#4A5E7A] dark:text-[#9DB2CE]'
                }`}
              >
                {expirationStatusText}
                {expiration.expirationDate ? ` (${formatDate(expiration.expirationDate)})` : ''}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 pt-2 text-xs">
            <div>
              <div className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">Início</div>
              <div className="mt-0.5 font-mono-num font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {startDate ? formatDate(startDate) : '—'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">Parcelas pagas</div>
              <div className="mt-0.5 font-mono-num font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {paidCount} de {parcels.length}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">Assinatura digital</div>
              <div className="mt-0.5 font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                {contract.assinaturaDigital?.status === 'assinado'
                  ? 'Assinado'
                  : contract.assinaturaDigital?.status === 'pendente_assinatura'
                    ? 'Solicitada'
                    : 'Pendente'}
              </div>
            </div>
          </div>

          {contract.observacoes && (
            <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] pt-1">
              {contract.observacoes}
            </p>
          )}
        </div>

        {/* Section 1: Histórico de Renovações */}
        <section data-testid="contract-details-renewals" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[#5A6D88] dark:text-[#8FA4C2]" aria-hidden="true" />
              <h5 className="text-xs font-extrabold uppercase tracking-wider text-[#0A1D3B] dark:text-[#F1F5FB]">
                Histórico de Renovações ({renewalHistory.length})
              </h5>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                data-testid="contract-details-renew-toggle"
                onClick={() => setShowCustomRenew((prev) => !prev)}
                className="text-xs font-semibold text-[#4A5E7A] dark:text-[#9DB2CE] hover:text-[#0A1D3B] dark:hover:text-white cursor-pointer"
              >
                {showCustomRenew ? 'Fechar' : 'Personalizar'}
              </button>
              <button
                type="button"
                data-testid="contract-details-renew-12m"
                onClick={() => onRenewContract(contract, 12)}
                className="inline-flex items-center gap-1 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-2.5 py-1 text-xs font-bold hover:brightness-110 transition cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Renovar +12m
              </button>
            </div>
          </div>

          {showCustomRenew && (
            <form
              onSubmit={handleSubmitCustomRenewal}
              className="rounded-lg border border-[#DCE5F2] dark:border-[#1E3458] bg-[#F8FAFD] dark:bg-[#091529] p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
            >
              <label className="sm:col-span-3 block text-[11px] font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                Meses
                <input
                  type="number"
                  min="1"
                  max="60"
                  required
                  value={renewMonths}
                  onChange={(e) => setRenewMonths(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#D8E1EE] dark:border-[#1E3458] bg-white dark:bg-[#0D1B33] px-2.5 py-1.5 text-xs font-mono-num text-[#0A1D3B] dark:text-[#F1F5FB]"
                />
              </label>
              <label className="sm:col-span-6 block text-[11px] font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                Observação (opcional)
                <input
                  type="text"
                  value={renewNote}
                  onChange={(e) => setRenewNote(e.target.value)}
                  placeholder="Ex.: Renovação anual com reajuste acordado"
                  className="mt-1 w-full rounded-lg border border-[#D8E1EE] dark:border-[#1E3458] bg-white dark:bg-[#0D1B33] px-2.5 py-1.5 text-xs text-[#0A1D3B] dark:text-[#F1F5FB]"
                />
              </label>
              <div className="sm:col-span-3 flex justify-end">
                <button
                  type="submit"
                  className="w-full rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
                >
                  Confirmar
                </button>
              </div>
            </form>
          )}

          {renewalHistory.length > 0 ? (
            <ul className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050] border-t border-b border-[#E3EAF4] dark:border-[#1B3050]">
              {renewalHistory.map((item) => (
                <li
                  key={item.id}
                  data-testid={`contract-renewal-item-${item.id}`}
                  className="py-2.5 flex flex-wrap items-start justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-[#0A1D3B] dark:text-[#F1F5FB] font-semibold">
                      <span className="font-mono-num">{formatDate(item.data)}</span>
                      <span aria-hidden="true" className="text-[#94A3B8]">
                        ·
                      </span>
                      <span>
                        {item.tipo === 'vigencia'
                          ? 'Vigência atualizada'
                          : item.tipo === 'reajuste'
                            ? 'Reajuste contratual'
                            : `Renovação +${item.mesesAdicionados} ${
                                item.mesesAdicionados === 1 ? 'mês' : 'meses'
                              }`}
                      </span>
                    </div>

                    <div className="text-[11px] font-mono-num text-[#4A5E7A] dark:text-[#9DB2CE]">
                      {item.vigenciaAnterior && item.novaVigencia
                        ? `Vigência: ${formatDate(item.vigenciaAnterior)} → ${formatDate(item.novaVigencia)}`
                        : item.novaVigencia
                          ? `Nova vigência: ${formatDate(item.novaVigencia)}`
                          : 'Vigência estendida'}
                      {item.responsavel ? ` · ${item.responsavel}` : ''}
                    </div>

                    {item.observacao && (
                      <p className="text-[11px] text-[#5A6D88] dark:text-[#8FA4C2]">
                        {item.observacao}
                      </p>
                    )}
                  </div>

                  <div className="font-mono-num font-bold text-[#0A1D3B] dark:text-[#F1F5FB] shrink-0">
                    {brl(item.valorMensal)}/mês
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="py-5 text-center border-t border-b border-[#E3EAF4] dark:border-[#1B3050] text-xs text-[#5A6D88] dark:text-[#8FA4C2]">
              Nenhuma renovação registrada para este contrato ainda.
            </div>
          )}
        </section>

        {/* Section 2: Documentos Vinculados ao Contrato */}
        <section data-testid="contract-details-documents" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Paperclip className="h-4 w-4 text-[#5A6D88] dark:text-[#8FA4C2]" aria-hidden="true" />
              <h5 className="text-xs font-extrabold uppercase tracking-wider text-[#0A1D3B] dark:text-[#F1F5FB]">
                Documentos Vinculados ({linkedDocs.length})
              </h5>
            </div>

            <div className="flex items-center gap-2">
              {attachableDocs.length > 0 && (
                <button
                  type="button"
                  data-testid="contract-details-link-existing-btn"
                  onClick={() => {
                    setShowLinkPicker((prev) => !prev);
                    setSelectedDocId((prev) => prev || attachableDocs[0]?.id || '');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EE] dark:border-[#1E3458] px-2.5 py-1 text-xs font-semibold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] transition cursor-pointer whitespace-nowrap"
                >
                  <Link2 className="h-3 w-3" aria-hidden="true" />
                  Vincular existente
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.doc,.docx,.png,.jpg,.jpeg,.webp,.txt"
                onChange={handleUploadChange}
                className="hidden"
                aria-label="Anexar arquivo ao contrato"
              />
              <button
                type="button"
                disabled={uploading}
                data-testid="contract-details-upload-doc-btn"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#D8E1EE] dark:border-[#1E3458] bg-[#F4F7FC] dark:bg-[#091529] px-2.5 py-1 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:border-[#D4A437] transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Upload className="h-3 w-3" aria-hidden="true" />
                {uploading ? 'Enviando...' : 'Anexar arquivo'}
              </button>
            </div>
          </div>

          {showLinkPicker && attachableDocs.length > 0 && (
            <div className="rounded-lg border border-[#DCE5F2] dark:border-[#1E3458] bg-[#F8FAFD] dark:bg-[#091529] p-2.5 flex flex-wrap items-center gap-2">
              <select
                aria-label="Selecionar documento existente do cliente"
                value={selectedDocId}
                onChange={(e) => setSelectedDocId(e.target.value)}
                className="flex-1 min-w-[200px] rounded-lg border border-[#D8E1EE] dark:border-[#1E3458] bg-white dark:bg-[#0D1B33] px-2.5 py-1.5 text-xs text-[#0A1D3B] dark:text-[#F1F5FB]"
              >
                {attachableDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.nome} ({formatDate(d.data)})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleConfirmAttachExisting}
                className="rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer whitespace-nowrap"
              >
                Vincular
              </button>
            </div>
          )}

          {linkedDocs.length > 0 ? (
            <ul className="divide-y divide-[#E3EAF4] dark:divide-[#1B3050] border-t border-b border-[#E3EAF4] dark:border-[#1B3050]">
              {linkedDocs.map(({ doc, linkSource }) => (
                <li
                  key={doc.id}
                  data-testid={`contract-linked-doc-${doc.id}`}
                  className="py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {linkSource === 'direct' ? (
                      <FileText
                        className="h-4 w-4 text-[#4A5E7A] dark:text-[#9DB2CE] mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <ShieldCheck
                        className="h-4 w-4 text-[#0E7A4F] dark:text-[#4CC38A] mt-0.5 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                        {doc.nome}
                      </div>
                      <div className="text-[11px] font-mono-num text-[#5A6D88] dark:text-[#8FA4C2]">
                        {formatDate(doc.data)}
                        {doc.tam ? ` · ${formatFileSize(doc.tam)}` : ''}
                        {' · '}
                        <span className="font-sans">
                          {linkSource === 'signed_pdf'
                            ? 'Via assinada digitalmente'
                            : linkSource === 'audit_dossier'
                              ? 'Dossiê de assinatura'
                              : doc.desc || 'Anexo do contrato'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {onPreviewFile && (doc.aid || doc.url || doc.driveWebViewLink) && (
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewFile({
                            mode: 'preview',
                            name: doc.nome,
                            url: doc.url || '',
                            aid: doc.aid,
                            docId: doc.id,
                            driveWebViewLink: doc.driveWebViewLink,
                          })
                        }
                        aria-label={`Visualizar ${doc.nome}`}
                        className="inline-flex items-center gap-1 font-bold text-[#0E7490] dark:text-[#67E8F9] hover:underline cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        Visualizar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDownloadLinkedDoc(doc)}
                      aria-label={`Baixar ${doc.nome}`}
                      className="inline-flex items-center gap-1 font-bold text-[#0B1F40] dark:text-[#7DD3FC] hover:underline cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      Baixar
                    </button>
                    {linkSource === 'direct' && (
                      <button
                        type="button"
                        onClick={() => onUnlinkDoc(contract, doc.id)}
                        aria-label={`Desvincular ${doc.nome}`}
                        title="Desvincular deste contrato"
                        className="p-1 text-[#5A6D88] hover:text-[#B03A2E] dark:hover:text-[#F87171] cursor-pointer"
                      >
                        <Unlink className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="py-5 text-center border-t border-b border-[#E3EAF4] dark:border-[#1B3050] text-xs text-[#5A6D88] dark:text-[#8FA4C2]">
              Nenhum documento vinculado a este contrato. Use “Anexar arquivo” para guardar vias assinadas ou aditivos.
            </div>
          )}
        </section>

        {/* Minimalist Modal Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <div className="flex items-center gap-3 text-xs">
            <button
              type="button"
              onClick={() => {
                onClose();
                onSelectParcels(contract.id);
              }}
              className="font-bold text-[#8A6512] dark:text-[#E5BD59] hover:underline cursor-pointer"
            >
              Ver parcelas ({parcels.length})
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onEditContract(contract);
              }}
              className="font-bold text-[#0A1D3B] dark:text-[#CBD7E8] hover:underline cursor-pointer"
            >
              Editar contrato
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#D8E1EE] dark:border-[#1E3458] px-4 py-1.5 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB] hover:bg-[#F4F7FC] dark:hover:bg-[#132440] transition cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </Modal>
  );
}
