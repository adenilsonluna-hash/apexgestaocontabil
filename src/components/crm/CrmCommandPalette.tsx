import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  KanbanSquare,
  MessageSquare,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { CrmApexState, CrmApexSubView } from '../../types/crmApex';
import {
  CrmQuickSearchItem,
  searchCrmQuickPalette,
} from '../../utils/crmHubNavigation';

interface CrmCommandPaletteProps {
  open: boolean;
  crmState: CrmApexState;
  onClose: () => void;
  onSelectSubView: (sub: CrmApexSubView) => void;
  onOpenContactChat: (contactId: string) => void;
  onOpenQuickLead: () => void;
}

export const CrmCommandPalette: React.FC<CrmCommandPaletteProps> = ({
  open,
  crmState,
  onClose,
  onSelectSubView,
  onOpenContactChat,
  onOpenQuickLead,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const items = useMemo(
    () => searchCrmQuickPalette(query, crmState, 6),
    [query, crmState],
  );

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 40);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const executeItem = (item: CrmQuickSearchItem) => {
    onClose();
    if (item.actionId === 'new_lead') {
      onOpenQuickLead();
      return;
    }
    if (item.contactId) {
      onOpenContactChat(item.contactId);
      return;
    }
    if (item.targetSubView) {
      onSelectSubView(item.targetSubView);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length > 0 ? (prev + 1) % items.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        items.length > 0 ? (prev - 1 + items.length) % items.length : 0,
      );
      return;
    }
    if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      executeItem(items[activeIndex]);
    }
  };

  const kindMeta = (kind: CrmQuickSearchItem['kind']) => {
    if (kind === 'contact') {
      return {
        label: 'Contato',
        icon: MessageSquare,
        tone: 'text-teal-700 dark:text-teal-300',
      };
    }
    if (kind === 'deal') {
      return {
        label: 'Funil',
        icon: KanbanSquare,
        tone: 'text-indigo-700 dark:text-indigo-300',
      };
    }
    return {
      label: 'Atalho',
      icon: Sparkles,
      tone: 'text-amber-700 dark:text-amber-300',
    };
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-[1px] flex items-start justify-center pt-[10vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Busca rápida do CRM"
      data-testid="crm-command-palette"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1B33] shadow-2xl overflow-hidden"
        onKeyDown={handleKeyDown}
      >
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2.5">
          <Search className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            data-testid="crm-command-input"
            placeholder="Buscar contato, telefone, negócio no funil ou atalho..."
            aria-label="Buscar no CRM"
            className="flex-1 bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar busca rápida"
            className="h-7 w-7 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          role="listbox"
          aria-label="Resultados da busca rápida"
          className="max-h-[55vh] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80"
        >
          {items.length === 0 ? (
            <div className="px-5 py-8 text-center">
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                Nenhum resultado para “{query}”
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Tente buscar pelo nome, empresa, DDD ou cadastre um novo lead agora.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenQuickLead();
                }}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#E8C15A] text-white dark:text-[#0B1F40] px-3.5 py-1.5 text-xs font-bold cursor-pointer"
              >
                <span>Cadastrar novo lead</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            items.map((item, idx) => {
              const meta = kindMeta(item.kind);
              const Icon = meta.icon;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-testid={`crm-cmd-item-${item.id}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => executeItem(item)}
                  className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                    isSelected
                      ? 'bg-slate-100/90 dark:bg-slate-800/70'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon className={`h-4 w-4 shrink-0 ${meta.tone}`} aria-hidden="true" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                        {item.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {item.subtitle}
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 whitespace-nowrap shrink-0">
                    {meta.label}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-[#091326] flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>Use ↑ ↓ para navegar · Enter para abrir</span>
          <span>ESC para fechar</span>
        </div>
      </div>
    </div>
  );
};
