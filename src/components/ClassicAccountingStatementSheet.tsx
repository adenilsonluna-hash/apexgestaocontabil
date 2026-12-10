import { Fragment } from 'react';
import type { DocumentThemeId } from '../types/apex';
import type { ClassicStatementRow } from '../utils/classicStatementFormat';
import { resolveDocumentTheme } from '../utils/documentThemes';

interface ClassicAccountingStatementSheetProps {
  title: string;
  subtitle?: string;
  companyName: string;
  companyDoc?: string;
  periodLabel: string;
  rows: ClassicStatementRow[];
  themeId?: DocumentThemeId;
  valueColumnHeader?: string;
  footerNote?: string;
  footerNoteOk?: boolean;
  testId?: string;
}

/**
 * Pure white-paper official Brazilian accounting statement sheet
 * (Código | Classificação | Descrição | Saldo Atual) modeled directly
 * after CFC / classic accounting software output and styled by the active DocumentThemeId.
 */
export function ClassicAccountingStatementSheet({
  title,
  subtitle,
  companyName,
  companyDoc,
  periodLabel,
  rows,
  themeId,
  valueColumnHeader = 'Saldo Atual',
  footerNote,
  footerNoteOk = true,
  testId = 'classic-accounting-sheet',
}: ClassicAccountingStatementSheetProps) {
  const theme = resolveDocumentTheme(themeId);
  let visibleRowIndex = 0;

  return (
    <div
      data-testid={testId}
      data-theme-id={theme.id}
      className="rounded-xl border overflow-hidden shadow-xs"
      style={{
        backgroundColor: theme.css.pageBg,
        borderColor: theme.css.ruleSoft,
        color: theme.css.ink,
      }}
    >
      {/* Top decorative header accent on pure white background */}
      {theme.headerStyle === 'accent_bar' && (
        <div className="flex">
          <div className="h-1.5 flex-1" style={{ backgroundColor: theme.css.primary }} />
          <div className="h-1.5 w-28" style={{ backgroundColor: theme.css.accent }} />
        </div>
      )}
      {theme.headerStyle === 'double_rule' && (
        <div className="px-5 pt-3 space-y-0.5">
          <div className="h-[2px] w-full" style={{ backgroundColor: theme.css.primary }} />
          <div className="h-[1px] w-full" style={{ backgroundColor: theme.css.accent }} />
        </div>
      )}

      {/* White Paper Institutional Title Block */}
      <div className="px-5 pt-4 pb-2.5 text-center space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] pb-1">
          <span className="font-semibold" style={{ color: theme.css.muted }}>
            {companyName}
            {companyDoc ? ` · ${companyDoc}` : ''}
          </span>
          <span className="font-mono-num font-semibold" style={{ color: theme.css.muted }}>
            Período: {periodLabel}
          </span>
        </div>

        <h4
          className="text-sm sm:text-base font-extrabold tracking-wide uppercase"
          style={{ color: theme.css.primary }}
        >
          {title}
        </h4>

        {subtitle && (
          <p className="text-[11px] font-medium" style={{ color: theme.css.muted }}>
            {subtitle}
          </p>
        )}
      </div>

      {/* Classic 4-Column Accounting Table: Código | Classificação | Descrição | Saldo Atual */}
      <div className="overflow-x-auto px-3 sm:px-5 pb-4">
        <table className="w-full border-collapse text-xs min-w-[640px]">
          <thead>
            <tr
              style={{
                borderTop: `1.5px solid ${theme.css.ruleStrong}`,
                borderBottom: `1.5px solid ${theme.css.ruleStrong}`,
                color: theme.css.primary,
              }}
            >
              <th className="py-1.5 pr-3 text-right font-extrabold w-16 whitespace-nowrap">
                Código
              </th>
              <th className="py-1.5 pr-4 text-left font-extrabold w-36 whitespace-nowrap">
                Classificação
              </th>
              <th className="py-1.5 pr-4 text-left font-extrabold">Descrição</th>
              <th className="py-1.5 pl-3 text-right font-extrabold w-40 whitespace-nowrap">
                {valueColumnHeader}
              </th>
            </tr>
          </thead>

          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={4}
                  className="py-8 text-center text-xs italic"
                  style={{ color: theme.css.muted }}
                >
                  Sem saldos ou movimentações registradas para o período selecionado.
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const zebra = visibleRowIndex % 2 === 0;
                visibleRowIndex += 1;

                const rowBg = row.isMajorTotal
                  ? theme.css.subtotalBg
                  : zebra
                    ? theme.css.zebraBg
                    : theme.css.pageBg;

                const indentPx = Math.min(row.level * 14, 56);

                return (
                  <Fragment key={row.key}>
                    {row.spacerBefore && (
                      <tr aria-hidden="true">
                        <td
                          colSpan={4}
                          className="h-2.5"
                          style={{ backgroundColor: theme.css.pageBg }}
                        />
                      </tr>
                    )}
                    <tr
                      style={{
                        backgroundColor: rowBg,
                        color: row.isMajorTotal ? theme.css.primary : theme.css.ink,
                        borderTop: row.isMajorTotal
                          ? `1px solid ${theme.css.ruleStrong}`
                          : undefined,
                        borderBottom: row.isMajorTotal
                          ? `1px solid ${theme.css.ruleStrong}`
                          : undefined,
                      }}
                    >
                      <td
                        className={`py-1 pr-3 text-right font-mono-num whitespace-nowrap ${
                          row.isGroup ? 'font-extrabold' : 'font-normal'
                        }`}
                      >
                        {row.codigoReduzido}
                      </td>
                      <td
                        className={`py-1 pr-4 text-left font-mono-num whitespace-nowrap ${
                          row.isGroup ? 'font-extrabold' : 'font-normal'
                        }`}
                      >
                        {row.classificacao}
                      </td>
                      <td
                        className={`py-1 pr-4 text-left ${
                          row.isGroup ? 'font-extrabold' : 'font-normal'
                        }`}
                        style={{ paddingLeft: `${indentPx}px` }}
                      >
                        {row.descricao}
                      </td>
                      <td
                        className={`py-1 pl-3 text-right font-mono-num whitespace-nowrap ${
                          row.isGroup ? 'font-extrabold' : 'font-normal'
                        }`}
                        style={{
                          color:
                            row.valor < 0 && !row.isMajorTotal
                              ? theme.css.negative
                              : row.isMajorTotal
                                ? theme.css.primary
                                : theme.css.ink,
                        }}
                      >
                        {row.saldoFormatado}
                      </td>
                    </tr>
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>

        {footerNote && (
          <div
            className="mt-3 pt-2 text-[11px] font-bold flex items-center justify-between"
            style={{
              borderTop: `1px solid ${theme.css.ruleSoft}`,
              color: footerNoteOk ? theme.css.positive : theme.css.negative,
            }}
          >
            <span>{footerNote}</span>
            <span className="font-mono-num text-[10px]" style={{ color: theme.css.muted }}>
              Modelo: {theme.shortName}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
