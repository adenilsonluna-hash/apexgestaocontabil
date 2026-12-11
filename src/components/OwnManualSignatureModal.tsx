import React, { ChangeEvent, useEffect, useId, useState } from 'react';
import { CheckCircle2, Lock, PenTool, ShieldCheck, Trash2, Upload } from 'lucide-react';
import { Client } from '../types/apex';
import { useSigningUser } from '../contexts/SigningUserContext';
import { useMatchedSignatureUrl } from '../hooks/useMatchedSignatureUrl';
import { readImageFileAsPngDataUrl } from '../utils/documentSignaturePipeline';
import {
  isUserManualSignatureAuthorizedForCompany,
  validateSignatureImageFile,
} from '../utils/userManualSignature';
import { Modal } from './Modal';

interface OwnManualSignatureModalProps {
  open: boolean;
  company?: Client | null;
  onClose: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export const OwnManualSignatureModal: React.FC<OwnManualSignatureModalProps> = ({
  open,
  company,
  onClose,
  onNotify,
}) => {
  const uploadInputId = useId();
  const { currentUser, isInternalOfficeUser, onSaveOwnManualSignature } = useSigningUser();
  const [previewUrl, setPreviewUrl] = useState<string>(currentUser?.assinaturaManualUrl || '');
  const [signerName, setSignerName] = useState<string>(
    currentUser?.assinaturaManualNome || currentUser?.nome || '',
  );
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setPreviewUrl(currentUser?.assinaturaManualUrl || '');
    setSignerName(currentUser?.assinaturaManualNome || currentUser?.nome || '');
    setError('');
    setUploading(false);
  }, [open, currentUser?.id, currentUser?.assinaturaManualUrl, currentUser?.assinaturaManualNome, currentUser?.nome]);

  const matchedPreview = useMatchedSignatureUrl(previewUrl || undefined, [255, 255, 255]);

  const authorized = isUserManualSignatureAuthorizedForCompany({
    company,
    isInternalOfficeUser,
  });

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    const validation = validateSignatureImageFile(file);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    setUploading(true);
    try {
      const cleaned = await readImageFileAsPngDataUrl(file);
      setPreviewUrl(cleaned);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível processar a imagem da assinatura.',
      );
    } finally {
      setUploading(false);
    }
  };

  const handleSave = () => {
    if (!onSaveOwnManualSignature) {
      setError('Ação indisponível neste modo de visualização.');
      return;
    }
    const res = onSaveOwnManualSignature({
      imageUrl: previewUrl.trim() || null,
      signerName: signerName.trim() || currentUser?.nome,
      company,
    });
    if (!res.ok) {
      setError(res.error || 'Não foi possível salvar a assinatura manual.');
      return;
    }
    onNotify(
      previewUrl.trim()
        ? 'Sua assinatura manual individual foi atualizada e registrada no Relatório de Auditoria.'
        : 'Sua assinatura manual individual foi removida e registrada no Relatório de Auditoria.',
      true,
    );
    onClose();
  };

  const handleRemove = () => {
    setError('');
    setPreviewUrl('');
  };

  return (
    <Modal
      open={open}
      title="Minha Assinatura Manual Individual"
      onClose={onClose}
    >
      <div data-testid="own-signature-modal-content" className="space-y-4">
        <div className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#091529] p-3.5 text-xs space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              {currentUser?.nome || 'Usuário autenticado'}
            </span>
            {currentUser?.cargo && (
              <span className="text-[11px] font-semibold text-[#4B5A73] dark:text-[#9EB0CC]">
                {currentUser.cargo}
              </span>
            )}
          </div>
          <p className="text-[11px] text-[#4B5A73] dark:text-[#9EB0CC] leading-relaxed">
            Cada usuário possui sua própria assinatura individual vinculada à empresa{' '}
            <strong>{company?.nome || 'atual'}</strong>. Esta assinatura permanece separada da
            assinatura institucional da empresa e só pode ser utilizada pelo próprio titular.
          </p>
        </div>

        {!authorized ? (
          <div
            data-testid="own-signature-unauthorized-banner"
            className="rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 p-4 flex items-start gap-3 text-xs text-amber-950 dark:text-amber-100"
          >
            <Lock className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-extrabold">
                Uso de assinatura manual individual ainda não liberado para esta empresa
              </div>
              <p className="text-[11px] leading-relaxed">
                Para que os usuários vinculados a <strong>{company?.nome || 'esta empresa'}</strong>{' '}
                possam cadastrar e aplicar suas assinaturas individuais nos documentos, o{' '}
                <strong>Auditor Master</strong> precisa marcar a opção{' '}
                <strong>“Assinatura manual dos usuários”</strong> na Área do Cliente.
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            {error && (
              <div className="rounded-xl border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-800 dark:text-rose-200">
                {error}
              </div>
            )}

            <div className="rounded-xl border border-[#DCE5F2] dark:border-[#22314D] bg-white dark:bg-[#0D1A2E] p-4 flex flex-col items-center justify-center min-h-[120px]">
              {previewUrl ? (
                <>
                  <img
                    data-testid="own-signature-preview-img"
                    src={matchedPreview || previewUrl}
                    alt={`Assinatura manual de ${currentUser?.nome || 'usuário'}`}
                    className="h-16 max-w-[260px] object-contain mx-auto border-0 shadow-none bg-transparent mix-blend-multiply"
                  />
                  <div className="w-48 border-t border-slate-400/70 mt-1.5" />
                  <div className="mt-1 text-[11px] font-bold text-[#0E7A4F] inline-flex items-center gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Pronta para recibos, declarações e documentos autorizados
                  </div>
                </>
              ) : (
                <div className="text-center space-y-1.5 py-2">
                  <PenTool className="h-6 w-6 text-slate-400 mx-auto" />
                  <p className="text-xs font-semibold text-[#4B5A73] dark:text-[#9EB0CC]">
                    Você ainda não cadastrou sua imagem de assinatura manual.
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Envie um arquivo PNG, JPG ou WebP — o fundo será removido automaticamente.
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor={uploadInputId}
                data-testid="own-signature-upload-btn"
                className={`inline-flex items-center gap-1.5 rounded-xl border border-[#0B1F40]/25 dark:border-[#D4A437]/40 bg-[#F8FAFD] dark:bg-[#111F36] px-3.5 py-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:border-[#0B1F40] dark:hover:border-[#D4A437] transition ${
                  uploading ? 'opacity-60 pointer-events-none' : 'cursor-pointer'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
                <span>
                  {uploading
                    ? 'Processando imagem...'
                    : previewUrl
                      ? 'Substituir assinatura'
                      : 'Enviar imagem da assinatura'}
                </span>
              </label>
              <input
                id={uploadInputId}
                data-testid="own-signature-file-input"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => void handleFileChange(e)}
                className="sr-only"
              />
              {previewUrl && (
                <button
                  type="button"
                  data-testid="own-signature-remove-btn"
                  onClick={handleRemove}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-500/40 bg-white dark:bg-[#111F36] px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Remover assinatura</span>
                </button>
              )}
            </div>

            <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
              Nome exibido junto à assinatura
              <input
                type="text"
                data-testid="own-signature-signer-name"
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
                placeholder={currentUser?.nome || 'Seu nome completo'}
                className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-medium text-[#0B1F40] dark:text-[#F1F3F8]"
              />
            </label>

            <div className="flex items-center gap-2 text-[11px] text-[#4B5A73] dark:text-[#9EB0CC]">
              <ShieldCheck className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
              <span>Todas as alterações ficam registradas exclusivamente no Relatório de Auditoria e Segurança.</span>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-[#E0E4EC] dark:border-[#22314D]">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] px-4 py-2 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Fechar
          </button>
          {authorized && (
            <button
              type="button"
              data-testid="own-signature-save-btn"
              onClick={handleSave}
              disabled={uploading}
              className="rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-4 py-2 text-xs font-extrabold hover:brightness-110 disabled:opacity-60 cursor-pointer"
            >
              Salvar minha assinatura
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};
