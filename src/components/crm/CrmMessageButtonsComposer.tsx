import React, { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Headphones,
  Link2,
  LogOut,
  MessageSquare,
  Plus,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import type { CrmMessageButton, CrmMessageButtonAction } from '../../types/crmApex';
import {
  DEFAULT_FIRST_CONTACT_BUTTON_PRESETS,
  DEFAULT_GROUP_INVITE_URL,
  MESSAGE_BUTTON_ACTION_LABELS,
} from '../../utils/crmMessageButtons';
import { uid } from '../../utils/format';

interface CrmMessageButtonsComposerProps {
  buttons: CrmMessageButton[];
  onChange: (buttons: CrmMessageButton[]) => void;
  onApplyPresetMessage?: (suggestedMessage: string) => void;
  compact?: boolean;
}

const ACTION_OPTIONS: Array<{
  value: CrmMessageButtonAction;
  label: string;
  defaultLabel: string;
  defaultStyle: 'primary' | 'secondary' | 'danger';
}> = [
  {
    value: 'entrar_grupo',
    label: 'Entrar no Grupo (Link)',
    defaultLabel: 'Entrar no Grupo',
    defaultStyle: 'primary',
  },
  {
    value: 'continuar',
    label: 'Continuar Atendimento',
    defaultLabel: 'Continuar',
    defaultStyle: 'secondary',
  },
  {
    value: 'falar_atendente',
    label: 'Falar com Atendente',
    defaultLabel: 'Falar com Atendente',
    defaultStyle: 'secondary',
  },
  {
    value: 'abrir_link',
    label: 'Abrir Link / Catálogo',
    defaultLabel: 'Ver Catálogo',
    defaultStyle: 'secondary',
  },
  {
    value: 'sair',
    label: 'Sair / Não receber',
    defaultLabel: 'Sair',
    defaultStyle: 'danger',
  },
  {
    value: 'custom',
    label: 'Resposta Rápida',
    defaultLabel: 'Quero saber mais',
    defaultStyle: 'secondary',
  },
];

export function renderButtonActionIcon(action: CrmMessageButtonAction, className = 'h-3.5 w-3.5') {
  switch (action) {
    case 'entrar_grupo':
      return <Users className={className} aria-hidden="true" />;
    case 'continuar':
      return <CheckCircle2 className={className} aria-hidden="true" />;
    case 'sair':
      return <LogOut className={className} aria-hidden="true" />;
    case 'falar_atendente':
      return <Headphones className={className} aria-hidden="true" />;
    case 'abrir_link':
      return <ExternalLink className={className} aria-hidden="true" />;
    default:
      return <MessageSquare className={className} aria-hidden="true" />;
  }
}

export function getInteractiveButtonClasses(
  btn: Pick<CrmMessageButton, 'action' | 'style'>,
  selected = false,
): string {
  const effectiveStyle =
    btn.style ||
    (btn.action === 'sair'
      ? 'danger'
      : btn.action === 'entrar_grupo'
        ? 'primary'
        : 'secondary');

  if (effectiveStyle === 'primary') {
    return selected
      ? 'border-teal-600 bg-teal-600 text-white shadow-sm'
      : 'border-teal-300 dark:border-teal-500/45 bg-teal-50 dark:bg-teal-500/15 text-teal-800 dark:text-teal-200 hover:bg-teal-100 dark:hover:bg-teal-500/25';
  }
  if (effectiveStyle === 'danger') {
    return selected
      ? 'border-rose-600 bg-rose-600 text-white shadow-sm'
      : 'border-rose-200 dark:border-rose-500/40 bg-rose-50 dark:bg-rose-500/12 text-rose-700 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-500/22';
  }
  return selected
    ? 'border-slate-700 dark:border-sky-400 bg-slate-800 dark:bg-sky-500/30 text-white shadow-sm'
    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-100 hover:border-teal-400 dark:hover:border-teal-500/50 hover:bg-slate-50 dark:hover:bg-slate-800';
}

export const CrmMessageButtonsComposer: React.FC<CrmMessageButtonsComposerProps> = ({
  buttons,
  onChange,
  onApplyPresetMessage,
  compact = false,
}) => {
  const [groupUrl, setGroupUrl] = useState<string>(() => {
    const existingGroupBtn = buttons.find((b) => b.action === 'entrar_grupo' && b.url);
    return existingGroupBtn?.url || DEFAULT_GROUP_INVITE_URL;
  });

  const handleApplyPreset = (presetId: string) => {
    const preset = DEFAULT_FIRST_CONTACT_BUTTON_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    const nextButtons = preset.buttons.map((b) => ({
      ...b,
      id: `btn-${b.action}-${uid()}`,
      url: b.action === 'entrar_grupo' ? groupUrl.trim() || b.url : b.url,
    }));
    onChange(nextButtons);
    if (onApplyPresetMessage) {
      onApplyPresetMessage(preset.suggestedMessage);
    }
  };

  const handleGroupUrlChange = (nextUrl: string) => {
    setGroupUrl(nextUrl);
    if (buttons.some((b) => b.action === 'entrar_grupo')) {
      onChange(
        buttons.map((b) =>
          b.action === 'entrar_grupo' ? { ...b, url: nextUrl.trim() } : b,
        ),
      );
    }
  };

  const handleAddButton = (action: CrmMessageButtonAction = 'custom') => {
    if (buttons.length >= 5) return;
    const meta = ACTION_OPTIONS.find((o) => o.value === action) || ACTION_OPTIONS[5];
    const next: CrmMessageButton = {
      id: `btn-${action}-${uid()}`,
      label: meta.defaultLabel,
      action,
      style: meta.defaultStyle,
      url:
        action === 'entrar_grupo'
          ? groupUrl.trim() || DEFAULT_GROUP_INVITE_URL
          : action === 'abrir_link'
            ? 'https://'
            : undefined,
      replyText:
        action === 'continuar'
          ? 'Quero continuar o atendimento.'
          : action === 'sair'
            ? 'Sair — prefiro não receber mais mensagens.'
            : action === 'falar_atendente'
              ? 'Quero falar com um atendente humano.'
              : undefined,
    };
    onChange([...buttons, next]);
  };

  const handleUpdateButton = (id: string, patch: Partial<CrmMessageButton>) => {
    onChange(
      buttons.map((b) => {
        if (b.id !== id) return b;
        const merged = { ...b, ...patch };
        if (patch.action) {
          const meta = ACTION_OPTIONS.find((o) => o.value === patch.action);
          if (meta) {
            merged.style = meta.defaultStyle;
            if (!b.label || Object.values(MESSAGE_BUTTON_ACTION_LABELS).includes(b.label)) {
              merged.label = meta.defaultLabel;
            }
          }
          if (patch.action === 'entrar_grupo' && !merged.url) {
            merged.url = groupUrl.trim() || DEFAULT_GROUP_INVITE_URL;
          }
        }
        return merged;
      }),
    );
  };

  const handleRemoveButton = (id: string) => {
    onChange(buttons.filter((b) => b.id !== id));
  };

  return (
    <div
      data-testid="crm-buttons-composer"
      className={`rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/90 dark:bg-[#0E182B] ${
        compact ? 'p-2.5 space-y-2.5' : 'p-3.5 space-y-3'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800 dark:text-slate-100">
          <Sparkles className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
          <span>Botões interativos na mensagem</span>
          <span className="font-mono-num text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            ({buttons.length}/5)
          </span>
        </div>

        {buttons.length > 0 && (
          <button
            type="button"
            onClick={() => onChange([])}
            className="text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
          >
            Limpar botões
          </button>
        )}
      </div>

      {/* 1-Click Presets for First-Contact */}
      <div className="flex flex-wrap items-center gap-1.5">
        {DEFAULT_FIRST_CONTACT_BUTTON_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            data-testid={`crm-btn-preset-${preset.id}`}
            onClick={() => handleApplyPreset(preset.id)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 dark:border-teal-500/35 bg-white dark:bg-[#13223A] px-2.5 py-1 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-500/15 transition cursor-pointer"
          >
            <Plus className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{preset.name}</span>
          </button>
        ))}
      </div>

      {/* Group Invite Link Input */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
        <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 shrink-0">
          <Link2 className="h-3 w-3 text-teal-600 dark:text-teal-400" aria-hidden="true" />
          <span>Link do grupo WhatsApp:</span>
        </label>
        <input
          type="url"
          value={groupUrl}
          onChange={(e) => handleGroupUrlChange(e.target.value)}
          placeholder="https://chat.whatsapp.com/..."
          data-testid="crm-buttons-group-url"
          className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2.5 py-1 text-[11px] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:border-teal-500 focus:outline-none"
        />
      </div>

      {/* Configured Buttons List */}
      {buttons.length > 0 && (
        <div className="space-y-1.5">
          {buttons.map((btn, idx) => (
            <div
              key={btn.id}
              className="rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#111B2E] p-2 flex flex-col sm:flex-row sm:items-center gap-2"
            >
              <span className="font-mono-num text-[10px] font-extrabold text-slate-400 dark:text-slate-500 shrink-0">
                #{idx + 1}
              </span>
              <input
                type="text"
                value={btn.label}
                maxLength={40}
                onChange={(e) => handleUpdateButton(btn.id, { label: e.target.value })}
                placeholder="Texto do botão"
                aria-label={`Texto do botão ${idx + 1}`}
                className="flex-1 min-w-[120px] rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-xs font-semibold text-slate-800 dark:text-slate-100 focus:border-teal-500 focus:outline-none"
              />
              <select
                value={btn.action}
                onChange={(e) =>
                  handleUpdateButton(btn.id, {
                    action: e.target.value as CrmMessageButtonAction,
                  })
                }
                aria-label={`Ação do botão ${idx + 1}`}
                className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 focus:border-teal-500 focus:outline-none"
              >
                {ACTION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {(btn.action === 'entrar_grupo' || btn.action === 'abrir_link') && (
                <input
                  type="url"
                  value={btn.url || ''}
                  onChange={(e) => handleUpdateButton(btn.id, { url: e.target.value })}
                  placeholder="https://..."
                  aria-label={`URL do botão ${idx + 1}`}
                  className="sm:w-44 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2 py-1 text-[11px] text-slate-700 dark:text-slate-200 focus:border-teal-500 focus:outline-none"
                />
              )}
              <button
                type="button"
                onClick={() => handleRemoveButton(btn.id)}
                aria-label={`Remover botão ${btn.label}`}
                className="self-end sm:self-center p-1 rounded-md text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 transition cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Quick Add Buttons Bar */}
      {buttons.length < 5 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Adicionar:
          </span>
          {(
            [
              ['entrar_grupo', '+ Entrar no Grupo'],
              ['continuar', '+ Continuar'],
              ['falar_atendente', '+ Atendente'],
              ['sair', '+ Sair'],
              ['abrir_link', '+ Link'],
            ] as const
          ).map(([action, label]) => (
            <button
              key={action}
              type="button"
              onClick={() => handleAddButton(action)}
              className="rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111B2E] px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-400 dark:hover:border-teal-500/50 transition cursor-pointer"
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {/* Compact Visual Preview */}
      {buttons.length > 0 && (
        <div className="pt-2 border-t border-slate-200 dark:border-slate-700/70">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
            Prévia dos botões na mensagem
          </div>
          <div className="flex flex-wrap gap-1.5">
            {buttons.map((btn) => (
              <span
                key={btn.id}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${getInteractiveButtonClasses(btn)}`}
              >
                {renderButtonActionIcon(btn.action, 'h-3 w-3')}
                <span>{btn.label || 'Botão'}</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
