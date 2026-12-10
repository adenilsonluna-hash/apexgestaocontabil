import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MessageSquare, Plus, UserPlus, X } from 'lucide-react';
import { CrmApexState, CrmContact, CrmDeal } from '../../types/crmApex';
import {
  ensureContactConversation,
  getInitials,
  normalizeWhatsappPhone,
} from '../../utils/crmApexEngine';
import { canonicalPhoneMatchKey } from '../../utils/crmContactsSync';
import { todayIso, uid } from '../../utils/format';
import { VoiceFormButton } from '../VoiceFormButton';
import type { VoiceAppliedResult, VoiceFormContext } from '../../types/voiceForm';

interface CrmQuickLeadModalProps {
  open: boolean;
  crmState: CrmApexState;
  actorName: string;
  onClose: () => void;
  onUpdateCrmState: (updater: (prev: CrmApexState) => CrmApexState) => void;
  onOpenContactChat: (contactId: string) => void;
  onOpenKanban: () => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

const AVATAR_TONES = ['#0D9488', '#2563EB', '#7C3AED', '#D97706', '#059669', '#DC2626'];

export const CrmQuickLeadModal: React.FC<CrmQuickLeadModalProps> = ({
  open,
  crmState,
  actorName,
  onClose,
  onUpdateCrmState,
  onOpenContactChat,
  onOpenKanban,
  onNotify,
}) => {
  const openStages = (crmState.stages || []).filter((s) => !s.isWon && !s.isLost);
  const defaultStageId = openStages[0]?.id || crmState.stages[0]?.id || '';

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [company, setCompany] = useState('');
  const [dealValue, setDealValue] = useState('');
  const [stageId, setStageId] = useState(defaultStageId);
  const [addToKanban, setAddToKanban] = useState(true);
  const [openChatAfter, setOpenChatAfter] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setStageId((prev) => prev || defaultStageId);
    const id = window.setTimeout(() => nameInputRef.current?.focus(), 60);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, defaultStageId, onClose]);

  const leadVoiceContext = useMemo<VoiceFormContext>(
    () => ({
      moduleId: 'crm_lead',
      moduleTitle: 'CRM APEX — Novo Lead',
      operationLabel: 'Cadastro rápido de lead / contato',
      purpose: 'Cadastrar um novo lead no CRM com nome, telefone/WhatsApp, empresa, valor estimado e etapa do funil.',
      todayIso: todayIso(),
      fields: [
        { key: 'name', label: 'Nome do contato / lead', type: 'text', required: true },
        { key: 'phone', label: 'WhatsApp / Telefone com DDD', type: 'phone', required: true },
        { key: 'company', label: 'Empresa / Negócio', type: 'text' },
        { key: 'dealValue', label: 'Valor estimado da oportunidade (R$)', type: 'currency' },
        {
          key: 'stageId',
          label: 'Etapa inicial no funil',
          type: 'select',
          options: openStages.map((s) => ({ value: s.id, label: s.name })),
        },
        { key: 'addToKanban', label: 'Adicionar ao funil Kanban?', type: 'boolean' },
      ],
      currentValues: {
        name,
        phone,
        company,
        dealValue,
        stageId,
        addToKanban,
      },
    }),
    [openStages, name, phone, company, dealValue, stageId, addToKanban],
  );

  const handleApplyLeadVoice = (result: VoiceAppliedResult) => {
    const v = result.nextValues;
    const applied = new Set(result.appliedKeys);
    if (applied.has('name')) setName(String(v.name || ''));
    if (applied.has('phone')) setPhone(String(v.phone || ''));
    if (applied.has('company')) setCompany(String(v.company || ''));
    if (applied.has('dealValue')) setDealValue(String(v.dealValue ?? ''));
    if (applied.has('stageId') && v.stageId) setStageId(String(v.stageId));
    if (applied.has('addToKanban') && typeof v.addToKanban === 'boolean') {
      setAddToKanban(v.addToKanban);
    }
    setError(null);
  };

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanPhone = phone.trim();
    if (!cleanName) {
      setError('Informe o nome do lead ou contato.');
      return;
    }
    const normalized = normalizeWhatsappPhone(cleanPhone);
    if (!normalized.digits || normalized.digits.length < 8) {
      setError('Informe um telefone/WhatsApp válido com DDD.');
      return;
    }

    const parsedValue = Number(
      String(dealValue || '0')
        .replace(/\./g, '')
        .replace(',', '.')
        .replace(/[^\d.]/g, ''),
    );
    const safeValue = Number.isFinite(parsedValue) && parsedValue >= 0 ? parsedValue : 0;

    const phoneKey = canonicalPhoneMatchKey(normalized.digits);
    const existing = (crmState.contacts || []).find(
      (c) => canonicalPhoneMatchKey(c.phone) === phoneKey,
    );

    const nowIso = new Date().toISOString();
    const contactId = existing?.id || `ct-${uid()}`;
    const targetStageId = stageId || defaultStageId;

    onUpdateCrmState((prev) => {
      let next = prev;
      const alreadyExists = prev.contacts.find((c) => c.id === contactId);
      if (!alreadyExists) {
        const created: CrmContact = {
          id: contactId,
          name: cleanName,
          company: company.trim(),
          phone: normalized.formatted || cleanPhone,
          email: '',
          avatarInitials: getInitials(cleanName),
          avatarTone: AVATAR_TONES[prev.contacts.length % AVATAR_TONES.length],
          notes: 'Cadastrado via atalho rápido do CRM APEX.',
          createdAtIso: nowIso,
          source: 'manual',
        };
        next = {
          ...next,
          contacts: [created, ...next.contacts],
        };
      } else if (company.trim() && !alreadyExists.company) {
        next = {
          ...next,
          contacts: next.contacts.map((c) =>
            c.id === contactId ? { ...c, company: company.trim() } : c,
          ),
        };
      }

      if (addToKanban && targetStageId) {
        const dealTitle = company.trim()
          ? `${company.trim()} · ${cleanName}`
          : `Oportunidade · ${cleanName}`;
        const newDeal: CrmDeal = {
          id: `deal-${uid()}`,
          title: dealTitle,
          contactId,
          stageId: targetStageId,
          value: safeValue,
          ownerName: actorName || 'Equipe CRM',
          notes: 'Criado via Cadastro Rápido de Lead.',
          createdAtIso: nowIso,
          updatedAtIso: nowIso,
        };
        next = {
          ...next,
          deals: [newDeal, ...(next.deals || [])],
        };
      }

      if (openChatAfter) {
        const ensured = ensureContactConversation(next, contactId, nowIso);
        next = ensured.nextState;
      }

      return next;
    });

    onNotify(
      existing
        ? `Contato "${existing.name}" atualizado${addToKanban ? ' e oportunidade criada no funil' : ''}.`
        : `Lead "${cleanName}" cadastrado${addToKanban ? ' no funil' : ''} com sucesso.`,
      true,
    );

    setName('');
    setPhone('');
    setCompany('');
    setDealValue('');
    onClose();

    if (openChatAfter) {
      onOpenContactChat(contactId);
    } else if (addToKanban) {
      onOpenKanban();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[1px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="crm-quick-lead-title"
      data-testid="crm-quick-lead-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1B33] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-teal-600/12 dark:bg-teal-500/18 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0">
              <UserPlus className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3
                id="crm-quick-lead-title"
                className="text-sm font-extrabold text-slate-900 dark:text-white truncate"
              >
                Novo Lead / Contato Rápido
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Cadastre, adicione ao funil e inicie o WhatsApp em um só passo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar janela de novo lead"
            className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#D4A437]/30 bg-slate-50 dark:bg-[#091326] px-3 py-2">
            <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Dite nome, WhatsApp, empresa e valor do negócio.
            </p>
            <VoiceFormButton
              context={leadVoiceContext}
              onApplyValues={handleApplyLeadVoice}
              sessionKey="crm-quick-lead"
              compact
              onNotify={onNotify}
              exampleHint="Cadastre o lead Lucas Ferreira, WhatsApp 11 98877-6655, empresa Ferreira Transportes, valor estimado de dois mil reais."
            />
          </div>

          <div>
            <label
              htmlFor="crm-ql-name"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              Nome do contato *
            </label>
            <input
              ref={nameInputRef}
              id="crm-ql-name"
              data-testid="crm-quick-lead-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="Ex.: Lucas Ferreira"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#091326] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="crm-ql-phone"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                WhatsApp (com DDD) *
              </label>
              <input
                id="crm-ql-phone"
                data-testid="crm-quick-lead-phone"
                type="tel"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="(68) 99999-0000"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#091326] px-3 py-2 text-sm font-mono-num text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500"
              />
            </div>

            <div>
              <label
                htmlFor="crm-ql-company"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Empresa (opcional)
              </label>
              <input
                id="crm-ql-company"
                data-testid="crm-quick-lead-company"
                type="text"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Ex.: Ferreira Logística"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#091326] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-500"
              />
            </div>
          </div>

          <div className="pt-1 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={addToKanban}
                onChange={(e) => setAddToKanban(e.target.checked)}
                data-testid="crm-quick-lead-kanban-toggle"
                className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              <span>Adicionar oportunidade no Funil (Kanban)</span>
            </label>

            {addToKanban && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-6">
                <div>
                  <label
                    htmlFor="crm-ql-stage"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Etapa inicial
                  </label>
                  <select
                    id="crm-ql-stage"
                    value={stageId}
                    onChange={(e) => setStageId(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#091326] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                  >
                    {openStages.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="crm-ql-value"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1"
                  >
                    Valor estimado (R$)
                  </label>
                  <input
                    id="crm-ql-value"
                    data-testid="crm-quick-lead-value"
                    type="text"
                    inputMode="decimal"
                    value={dealValue}
                    onChange={(e) => setDealValue(e.target.value)}
                    placeholder="0,00"
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#091326] px-2.5 py-1.5 text-xs font-mono-num text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/40"
                  />
                </div>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={openChatAfter}
                onChange={(e) => setOpenChatAfter(e.target.checked)}
                data-testid="crm-quick-lead-chat-toggle"
                className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
              />
              <span>Abrir conversa no WhatsApp ao salvar</span>
            </label>
          </div>

          {error && (
            <p
              role="alert"
              className="text-xs font-semibold text-rose-600 dark:text-rose-400"
            >
              {error}
            </p>
          )}

          <div className="pt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 dark:border-slate-700 px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="crm-quick-lead-submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#E8C15A] text-white dark:text-[#0B1F40] px-4 py-2 text-xs font-bold hover:opacity-95 transition cursor-pointer whitespace-nowrap"
            >
              {openChatAfter ? (
                <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{openChatAfter ? 'Salvar e abrir conversa' : 'Cadastrar lead'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
