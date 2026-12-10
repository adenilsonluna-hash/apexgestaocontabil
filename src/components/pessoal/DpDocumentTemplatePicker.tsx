import { Check, FileText, ShieldCheck } from 'lucide-react';
import {
  DP_DOCUMENT_TEMPLATES,
  DpDocumentTemplateId,
} from '../../utils/dpDocumentTemplates';

interface DpDocumentTemplatePickerProps {
  value: DpDocumentTemplateId;
  onChange: (next: DpDocumentTemplateId) => void;
  compact?: boolean;
}

export function DpDocumentTemplatePicker({
  value,
  onChange,
  compact = false,
}: DpDocumentTemplatePickerProps) {
  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-2" data-testid="dp-doc-template-compact">
        <label
          htmlFor="dp-doc-template-select"
          className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 inline-flex items-center gap-1 whitespace-nowrap"
        >
          <FileText className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
          <span>Modelo Contábil PDF:</span>
        </label>
        <select
          id="dp-doc-template-select"
          data-testid="dp-doc-template-select"
          value={value}
          onChange={(e) => onChange(e.target.value as DpDocumentTemplateId)}
          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white cursor-pointer"
        >
          {DP_DOCUMENT_TEMPLATES.map((tpl) => (
            <option key={tpl.id} value={tpl.id}>
              {tpl.nomeCurto}
            </option>
          ))}
        </select>
      </div>
    );
  }

  return (
    <section
      data-testid="dp-doc-template-picker"
      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
          <FileText className="h-4 w-4 text-teal-600" aria-hidden="true" />
          <span>Modelos Padrão de Documentos Contábeis (Folha, Holerite, Férias e TRCT)</span>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
          Em conformidade com CLT Art. 464, Lei 8.036/90, Portaria MTE 1.057/2012 e eSocial S-1.3
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {DP_DOCUMENT_TEMPLATES.map((tpl) => {
          const active = value === tpl.id;
          return (
            <button
              key={tpl.id}
              type="button"
              data-testid={`dp-template-card-${tpl.id}`}
              onClick={() => onChange(tpl.id)}
              aria-pressed={active}
              className={`text-left rounded-lg border p-3 transition cursor-pointer flex flex-col justify-between gap-2 ${
                active
                  ? 'border-teal-600 bg-teal-50/60 dark:bg-teal-950/30 ring-1 ring-teal-600/30'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-[11px] font-bold uppercase tracking-wide ${
                      active
                        ? 'text-teal-700 dark:text-teal-300'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {tpl.codigo} · {tpl.viasHolerite}
                  </span>
                  {active && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-700 dark:text-teal-300">
                      <Check className="h-3.5 w-3.5" aria-hidden="true" /> Ativo
                    </span>
                  )}
                </div>
                <div className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                  {tpl.nome}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  {tpl.descricao}
                </p>
              </div>
              <div className="pt-1.5 border-t border-slate-200/80 dark:border-slate-800 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                {tpl.baseLegal}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
