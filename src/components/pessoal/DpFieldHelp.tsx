import React from 'react';
import { HelpCircle } from 'lucide-react';

interface FieldHintProps {
  label: string;
  hint: string;
  required?: boolean;
  htmlFor?: string;
  children: React.ReactNode;
  className?: string;
}

/**
 * Rótulo simples com dica curta integrada abaixo do campo para guiar o usuário no preenchimento.
 */
export const FieldWithHint: React.FC<FieldHintProps> = ({
  label,
  hint,
  required,
  htmlFor,
  children,
  className = '',
}) => (
  <div className={className}>
    <label
      htmlFor={htmlFor}
      className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
    >
      <span>
        {label}
        {required ? <span className="ml-0.5 text-rose-600 dark:text-rose-400">*</span> : null}
      </span>
    </label>
    {children}
    <p className="mt-1 text-[10px] leading-snug text-slate-500 dark:text-slate-400">{hint}</p>
  </div>
);

interface SectionGuideBannerProps {
  title: string;
  description: string;
  tip?: string;
}

/**
 * Faixa discreta de orientação rápida no topo de cada tela do Departamento Pessoal.
 */
export const SectionGuideBanner: React.FC<SectionGuideBannerProps> = ({
  title,
  description,
  tip,
}) => (
  <div className="flex flex-col gap-1 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 dark:border-slate-800 dark:bg-slate-900/60 sm:flex-row sm:items-center sm:justify-between">
    <div>
      <h3 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h3>
      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{description}</p>
    </div>
    {tip && (
      <div className="flex items-start gap-1.5 rounded-lg border border-sky-200/80 bg-sky-50/70 px-3 py-1.5 text-[11px] text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200 sm:max-w-sm">
        <HelpCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
        <span>{tip}</span>
      </div>
    )}
  </div>
);
