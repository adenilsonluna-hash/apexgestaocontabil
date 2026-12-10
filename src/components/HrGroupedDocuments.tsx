import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, FolderOpen, Trash2 } from 'lucide-react';
import { HrAttachment } from '../types/apex';
import { fileExtension, formatDate, formatFileSize } from '../utils/format';
import { groupAttachmentsByCategory, HR_ATTACHMENT_CATEGORIES } from '../utils/hr';
import { PreviewTarget } from './FilePreviewModal';

interface HrGroupedDocumentsProps {
  attachments: HrAttachment[];
  emptyMessage: string;
  readOnly?: boolean;
  canDelete?: boolean;
  onPreviewFile: (target: PreviewTarget) => void;
  onDownloadAttachment: (att: HrAttachment) => void;
  onChangeCategory?: (attachmentId: string, nextCategory: string) => void;
  onDeleteAttachment?: (att: HrAttachment) => void;
}

export function HrGroupedDocuments({
  attachments,
  emptyMessage,
  readOnly = false,
  canDelete = false,
  onPreviewFile,
  onDownloadAttachment,
  onChangeCategory,
  onDeleteAttachment,
}: HrGroupedDocumentsProps) {
  const [selectedFilter, setSelectedFilter] = useState<string>('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const groups = useMemo(() => groupAttachmentsByCategory(attachments), [attachments]);

  const effectiveFilter =
    selectedFilter && groups.some((g) => g.categoria === selectedFilter) ? selectedFilter : '';

  const visibleGroups = effectiveFilter
    ? groups.filter((g) => g.categoria === effectiveFilter)
    : groups;

  if (attachments.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[#E0E4EC] dark:border-[#22314D] p-5 text-center text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      {/* Category filter bar */}
      {groups.length > 1 && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filtrar arquivos por categoria"
        >
          <button
            type="button"
            aria-pressed={effectiveFilter === ''}
            onClick={() => setSelectedFilter('')}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
              effectiveFilter === ''
                ? 'border-[#0B1F40] dark:border-[#D4A437] bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] text-[#4B5A73] dark:text-[#B3BFD3]'
            }`}
          >
            Todas categorias ({attachments.length})
          </button>
          {groups.map((grp) => {
            const active = effectiveFilter === grp.categoria;
            return (
              <button
                key={grp.categoria}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedFilter(grp.categoria)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition cursor-pointer ${
                  active
                    ? 'border-[#0B1F40] dark:border-[#D4A437] bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                    : 'border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] text-[#4B5A73] dark:text-[#B3BFD3] hover:border-[#8C6A12] dark:hover:border-[#D4A437]'
                }`}
              >
                {grp.categoria} ({grp.items.length})
              </button>
            );
          })}
        </div>
      )}

      {/* Category groups */}
      <div className="space-y-2.5">
        {visibleGroups.map((group) => {
          const isCollapsed = Boolean(collapsed[group.categoria]);
          return (
            <div
              key={group.categoria}
              className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden"
            >
              <button
                type="button"
                aria-expanded={!isCollapsed}
                onClick={() =>
                  setCollapsed((prev) => ({
                    ...prev,
                    [group.categoria]: !prev[group.categoria],
                  }))
                }
                className="w-full px-3.5 py-2.5 bg-[#F8FAFC] dark:bg-[#0D192D] border-b border-[#E0E4EC] dark:border-[#22314D] flex items-center justify-between gap-2 text-left cursor-pointer hover:bg-[#F1F3F9] dark:hover:bg-[#17263F] transition"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <FolderOpen className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437] shrink-0" />
                  <span className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                    {group.categoria}
                  </span>
                </span>
                <span className="inline-flex items-center gap-2 shrink-0 text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                  <span>{group.items.length} arquivo(s)</span>
                  {isCollapsed ? (
                    <ChevronRight className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </span>
              </button>

              {!isCollapsed && (
                <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D] text-xs">
                  {group.items.map((att) => {
                    const rowCatOptions = HR_ATTACHMENT_CATEGORIES.includes(att.categoria)
                      ? HR_ATTACHMENT_CATEGORIES
                      : [att.categoria, ...HR_ATTACHMENT_CATEGORIES];

                    return (
                      <div
                        key={att.id}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded bg-[#F1F3F9] dark:bg-[#17263F] px-1.5 py-0.5 text-[10px] font-extrabold text-[#8C6A12] dark:text-[#D4A437]">
                              {fileExtension(att.nome).toUpperCase().slice(0, 4)}
                            </span>
                            <span className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate max-w-[260px]">
                              {att.nome}
                            </span>
                            {att.referencia && (
                              <span className="rounded bg-[#FDF8EC] dark:bg-[#1D1B14] border border-[#8C6A12]/25 dark:border-[#D4A437]/30 px-1.5 py-0.5 text-[10px] font-bold text-[#8C6A12] dark:text-[#D4A437] font-mono-num">
                                Ref.: {att.referencia}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                            {att.enviadoPor === 'empresa' ? 'Enviado pela empresa' : 'Anexado pelo escritório'} ·{' '}
                            {formatDate(att.data)} · {formatFileSize(att.tam)}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {!readOnly && onChangeCategory && (
                            <select
                              value={att.categoria}
                              onChange={(e) => onChangeCategory(att.id, e.target.value)}
                              aria-label={`Categoria do arquivo ${att.nome}`}
                              className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-2 py-1 text-[11px] font-semibold text-[#0B1F40] dark:text-[#F1F3F8]"
                            >
                              {rowCatOptions.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              onPreviewFile({
                                mode: 'preview',
                                name: att.nome,
                                url: att.url,
                                aid: att.aid,
                                docId: att.id,
                                driveWebViewLink: att.driveWebViewLink,
                              })
                            }
                            className="font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                          >
                            Visualizar
                          </button>
                          <button
                            type="button"
                            onClick={() => onDownloadAttachment(att)}
                            className="font-bold text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                          >
                            Baixar
                          </button>
                          {!readOnly && canDelete && onDeleteAttachment && (
                            <button
                              type="button"
                              onClick={() => onDeleteAttachment(att)}
                              aria-label={`Excluir arquivo ${att.nome}`}
                              className="inline-flex items-center gap-1 font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:underline cursor-pointer"
                            >
                              <Trash2 className="h-3 w-3" />
                              Excluir
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
