import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { PasswordRevocationRequest } from '../types/apex';
import { generateTemporaryPassword } from '../utils/passwordRecovery';

interface PasswordRevocationPanelProps {
  requests: PasswordRevocationRequest[];
  isRealMaster: boolean;
  onApproveRevocation: (
    request: PasswordRevocationRequest,
    tempPassword: string,
    observacaoMaster?: string,
  ) => Promise<boolean> | boolean;
  onRejectRevocation: (
    request: PasswordRevocationRequest,
    observacaoMaster?: string,
  ) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const formatDateTimeBr = (ts?: number): string => {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
};

export const PasswordRevocationPanel: React.FC<PasswordRevocationPanelProps> = ({
  requests,
  isRealMaster,
  onApproveRevocation,
  onRejectRevocation,
  onNotify,
}) => {
  const [activeApproveId, setActiveApproveId] = useState<string | null>(null);
  const [tempPassword, setTempPassword] = useState('');
  const [masterNote, setMasterNote] = useState('');
  const [activeRejectId, setActiveRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [processing, setProcessing] = useState(false);
  const [issuedCredential, setIssuedCredential] = useState<{
    protocolo: string;
    userName: string;
    login: string;
    tempPassword: string;
  } | null>(null);

  const sorted = useMemo(
    () => [...requests].sort((a, b) => b.createdAt - a.createdAt),
    [requests],
  );
  const pendingRequests = useMemo(
    () => sorted.filter((r) => r.status === 'pendente'),
    [sorted],
  );
  const resolvedRequests = useMemo(
    () => sorted.filter((r) => r.status !== 'pendente'),
    [sorted],
  );

  const openApproveBox = (req: PasswordRevocationRequest) => {
    setActiveRejectId(null);
    setActiveApproveId(req.id);
    setTempPassword(generateTemporaryPassword(10));
    setMasterNote('');
  };

  const openRejectBox = (req: PasswordRevocationRequest) => {
    setActiveApproveId(null);
    setActiveRejectId(req.id);
    setRejectReason('');
  };

  const handleConfirmApprove = async (req: PasswordRevocationRequest) => {
    const cleanPass = tempPassword.trim();
    if (cleanPass.length < 6) {
      onNotify('Defina uma senha temporária com no mínimo 6 caracteres.');
      return;
    }
    setProcessing(true);
    try {
      const ok = await onApproveRevocation(req, cleanPass, masterNote);
      if (ok) {
        setIssuedCredential({
          protocolo: req.protocolo,
          userName: req.targetUserName,
          login: req.targetLogin,
          tempPassword: cleanPass,
        });
        setActiveApproveId(null);
        setTempPassword('');
        setMasterNote('');
      }
    } finally {
      setProcessing(false);
    }
  };

  const handleConfirmReject = (req: PasswordRevocationRequest) => {
    onRejectRevocation(req, rejectReason.trim() || 'Solicitação recusada pelo Auditor Master.');
    setActiveRejectId(null);
    setRejectReason('');
  };

  const handleCopyTempPassword = async () => {
    if (!issuedCredential) return;
    try {
      await navigator.clipboard.writeText(issuedCredential.tempPassword);
      onNotify('Senha temporária copiada para a área de transferência.', true);
    } catch {
      onNotify('Não foi possível copiar automaticamente. Anote a senha temporária exibida.');
    }
  };

  if (!isRealMaster) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] p-6 text-center space-y-2">
        <ShieldAlert className="h-6 w-6 text-amber-500 mx-auto" />
        <div className="text-sm font-bold text-slate-900 dark:text-white">
          Exclusivo do Auditor Master (sessão real)
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
          Somente o Auditor Master autenticado em sua sessão real (fora do modo de simulação) pode
          aprovar ou recusar solicitações de revogação de senha.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4" data-testid="password-revocation-panel">
      {/* One-time display of issued temporary password */}
      {issuedCredential && (
        <div
          data-testid="issued-temp-password-banner"
          className="rounded-xl border border-teal-300 dark:border-teal-500/40 bg-teal-50/90 dark:bg-teal-500/10 p-4 space-y-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-teal-900 dark:text-teal-200">
              <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <span>
                Senha revogada com sucesso — Protocolo {issuedCredential.protocolo}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIssuedCredential(null)}
              className="text-[11px] font-bold text-teal-800 dark:text-teal-300 underline cursor-pointer"
            >
              Ocultar senha temporária
            </button>
          </div>
          <p className="text-xs text-teal-900/90 dark:text-teal-100/90">
            Repasse a senha temporária abaixo apenas para{' '}
            <strong>{issuedCredential.userName}</strong> (login:{' '}
            <span className="font-mono font-bold">{issuedCredential.login}</span>). No primeiro
            acesso o sistema exigirá que o usuário cadastre uma nova senha pessoal.
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <code
              data-testid="issued-temp-password-value"
              className="rounded-lg border border-teal-300 dark:border-teal-600 bg-white dark:bg-slate-950 px-3 py-1.5 font-mono text-sm font-extrabold tracking-wider text-slate-900 dark:text-white select-all"
            >
              {issuedCredential.tempPassword}
            </code>
            <button
              type="button"
              onClick={() => void handleCopyTempPassword()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-3 py-1.5 text-xs font-bold transition cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copiar senha</span>
            </button>
          </div>
        </div>
      )}

      {/* Pending requests */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-800 dark:text-slate-100">
              Solicitações pendentes de revogação ({pendingRequests.length})
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Enviadas por usuários que não conseguiram recuperar a senha pelo e-mail ou celular cadastrado.
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-teal-700 dark:text-teal-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Autoridade exclusiva: Auditor Master</span>
          </div>
        </div>

        {pendingRequests.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Nenhuma solicitação pendente de revogação de senha no momento.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {pendingRequests.map((req) => (
              <div
                key={req.id}
                data-testid={`revocation-request-row-${req.id}`}
                className="p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-extrabold text-amber-700 dark:text-amber-300">
                        {req.protocolo}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {req.targetUserName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        ({req.targetUserCode ? `${req.targetUserCode} · ` : ''}
                        {req.targetLogin})
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Empresa: <strong className="text-slate-700 dark:text-slate-200">{req.empresaNome || 'Escritório'}</strong> · Solicitado em {formatDateTimeBr(req.createdAt)}
                    </div>
                    <div className="text-xs text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-900/60 rounded-lg px-3 py-2 border border-slate-200/80 dark:border-slate-800">
                      <span className="font-bold">Motivo informado:</span> {req.motivo}
                    </div>
                    {(req.contatoRetorno || req.targetEmail || req.targetPhone) && (
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {req.targetEmail && <span>E-mail cadastrado: {req.targetEmail}</span>}
                        {req.targetPhone && <span>Celular cadastrado: {req.targetPhone}</span>}
                        {req.contatoRetorno && (
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            Contato alternativo: {req.contatoRetorno}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      data-testid={`btn-approve-revocation-${req.id}`}
                      onClick={() => openApproveBox(req)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white px-3 py-1.5 text-xs font-extrabold transition cursor-pointer"
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                      <span>Revogar senha</span>
                    </button>
                    <button
                      type="button"
                      data-testid={`btn-reject-revocation-${req.id}`}
                      onClick={() => openRejectBox(req)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-500/20 px-3 py-1.5 text-xs font-bold transition cursor-pointer"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Recusar</span>
                    </button>
                  </div>
                </div>

                {activeApproveId === req.id && (
                  <div className="rounded-xl border border-teal-200 dark:border-teal-500/30 bg-teal-50/50 dark:bg-teal-500/5 p-3.5 space-y-3">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      Confirmar revogação da senha anterior e definir senha temporária
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                          Senha temporária (uso único) *
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            data-testid="master-temp-password-input"
                            value={tempPassword}
                            onChange={(e) => setTempPassword(e.target.value)}
                            className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 font-mono text-xs font-bold"
                          />
                          <button
                            type="button"
                            title="Gerar outra senha temporária"
                            onClick={() => setTempPassword(generateTemporaryPassword(10))}
                            className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                          Observação de auditoria (opcional)
                        </label>
                        <input
                          type="text"
                          value={masterNote}
                          onChange={(e) => setMasterNote(e.target.value)}
                          placeholder="Ex.: Identidade confirmada por ligação"
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveApproveId(null)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        disabled={processing}
                        data-testid="btn-confirm-revoke-password"
                        onClick={() => void handleConfirmApprove(req)}
                        className="rounded-lg bg-teal-600 hover:bg-teal-700 text-white px-4 py-1.5 text-xs font-extrabold transition cursor-pointer disabled:opacity-60"
                      >
                        {processing ? 'Revogando...' : 'Confirmar revogação'}
                      </button>
                    </div>
                  </div>
                )}

                {activeRejectId === req.id && (
                  <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/50 dark:bg-rose-500/5 p-3.5 space-y-2.5">
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                      Motivo da recusa
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Ex.: Usuário não confirmou identidade"
                        className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-normal"
                      />
                    </label>
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveRejectId(null)}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        Cancelar
                      </button>
                      <button
                        type="button"
                        onClick={() => handleConfirmReject(req)}
                        className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-4 py-1.5 text-xs font-extrabold transition cursor-pointer"
                      >
                        Confirmar recusa
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Historical decisions */}
      {resolvedRequests.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1A2E] overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
              Histórico de revogações analisadas ({resolvedRequests.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2 px-4">Protocolo</th>
                  <th className="py-2 px-3">Usuário</th>
                  <th className="py-2 px-3">Decisão</th>
                  <th className="py-2 px-3">Analisado por</th>
                  <th className="py-2 px-3">Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {resolvedRequests.map((req) => (
                  <tr key={req.id}>
                    <td className="py-2.5 px-4 font-mono font-bold text-slate-800 dark:text-slate-200">
                      {req.protocolo}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {req.targetUserName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {req.targetLogin}
                      </div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span
                        className={`font-bold ${
                          req.status === 'revogada'
                            ? 'text-teal-700 dark:text-teal-300'
                            : 'text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {req.status === 'revogada' ? 'Senha revogada' : 'Recusada'}
                      </span>
                      {req.observacaoMaster && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {req.observacaoMaster}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 dark:text-slate-300">
                      {req.resolvedBy || 'Auditor Master'}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {formatDateTimeBr(req.resolvedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
