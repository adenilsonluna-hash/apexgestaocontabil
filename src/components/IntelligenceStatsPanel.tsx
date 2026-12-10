import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  Play,
} from 'lucide-react';
import type {
  IntelligenceRankedItem,
  IntelligenceStatsSummary,
} from '../utils/intelligenceStats';

interface IntelligenceStatsPanelProps {
  stats: IntelligenceStatsSummary;
  onOpenArticle: (item: IntelligenceRankedItem) => void;
  onOpenVideo: (item: IntelligenceRankedItem) => void;
}

type ChartMode = 'acervo' | 'acessos';

const isSafeExternalUrl = (raw?: string | null): boolean =>
  typeof raw === 'string' && (raw.startsWith('https://') || raw.startsWith('http://'));

function formatAccessLabel(count: number): string {
  if (count <= 0) return 'Recente';
  return count === 1 ? '1 acesso' : `${count} acessos`;
}

export function IntelligenceStatsPanel({
  stats,
  onOpenArticle,
  onOpenVideo,
}: IntelligenceStatsPanelProps) {
  const [chartMode, setChartMode] = useState<ChartMode>('acervo');
  const [collapsed, setCollapsed] = useState(false);

  if (stats.totalItems === 0) {
    return null;
  }

  return (
    <section
      aria-label="Resumo estatístico e conteúdos mais acessados"
      className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] overflow-hidden"
    >
      {/* Top Executive Metric Strip */}
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF1F7] dark:border-[#1E2E4A]">
        <div className="flex items-center gap-2.5 min-w-0">
          <BarChart3 className="h-4 w-4 text-[#8C6A12] dark:text-[#D4A437] shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] tracking-tight">
              Resumo Estatístico &amp; Destaques
            </h2>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
          <div className="flex items-baseline gap-1.5">
            <span className="text-[#5A6A85] dark:text-[#9AA8C0]">Acervo</span>
            <strong className="font-mono-num tabular-nums text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              {stats.totalItems}
            </strong>
          </div>
          <span className="text-[#D4DCE8] dark:text-[#2A3D5E]" aria-hidden="true">
            ·
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[#5A6A85] dark:text-[#9AA8C0]">Artigos</span>
            <strong className="font-mono-num tabular-nums text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              {stats.totalArticles}
            </strong>
          </div>
          <span className="text-[#D4DCE8] dark:text-[#2A3D5E]" aria-hidden="true">
            ·
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[#5A6A85] dark:text-[#9AA8C0]">Vídeos</span>
            <strong className="font-mono-num tabular-nums text-sm font-extrabold text-[#8C6A12] dark:text-[#ECC662]">
              {stats.totalVideos}
            </strong>
          </div>
          <span className="text-[#D4DCE8] dark:text-[#2A3D5E]" aria-hidden="true">
            ·
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[#5A6A85] dark:text-[#9AA8C0]">Acessos</span>
            <strong
              data-testid="intelligence-total-accesses"
              className="font-mono-num tabular-nums text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]"
            >
              {stats.totalAccesses}
            </strong>
          </div>

          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-expanded={!collapsed}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-[#5A6A85] hover:text-[#0B1F40] dark:text-[#9AA8C0] dark:hover:text-white transition cursor-pointer ml-1"
          >
            <span>{collapsed ? 'Expandir' : 'Recolher'}</span>
            {collapsed ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-[#EDF1F7] dark:divide-[#1E2E4A]">
          {/* Column 1: Recharts Quick Visualization */}
          <div className="xl:col-span-5 p-4 flex flex-col justify-between gap-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                  {chartMode === 'acervo'
                    ? 'Distribuição do acervo por tema'
                    : 'Acessos registrados por tema'}
                </h3>
                <p className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
                  Tema líder: <strong className="text-[#0B1F40] dark:text-[#F1F3F8]">{stats.topCategoryName}</strong>
                </p>
              </div>

              <div
                role="group"
                aria-label="Alternar métrica do gráfico"
                className="inline-flex items-center rounded-lg bg-[#F1F3F9] dark:bg-[#0A1526] p-0.5 border border-[#E0E4EC] dark:border-[#1E2E4A]"
              >
                <button
                  type="button"
                  aria-pressed={chartMode === 'acervo'}
                  onClick={() => setChartMode('acervo')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                    chartMode === 'acervo'
                      ? 'bg-white dark:bg-[#162947] text-[#0B1F40] dark:text-[#F5D67B] shadow-2xs'
                      : 'text-[#5A6A85] dark:text-[#9AA8C0] hover:text-[#0B1F40] dark:hover:text-white'
                  }`}
                >
                  Acervo
                </button>
                <button
                  type="button"
                  aria-pressed={chartMode === 'acessos'}
                  onClick={() => setChartMode('acessos')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                    chartMode === 'acessos'
                      ? 'bg-white dark:bg-[#162947] text-[#0B1F40] dark:text-[#F5D67B] shadow-2xs'
                      : 'text-[#5A6A85] dark:text-[#9AA8C0] hover:text-[#0B1F40] dark:hover:text-white'
                  }`}
                >
                  Acessos
                </button>
              </div>
            </div>

            <div className="h-[178px] w-full min-w-0" data-testid="intelligence-stats-chart">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={stats.categorySeries}
                  margin={{ top: 6, right: 6, left: -24, bottom: 0 }}
                  barGap={3}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E4E9F2" />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fontSize: 11, fill: '#5A6A85', fontWeight: 600 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: '#7B8BA6' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(11, 31, 64, 0.05)' }}
                    contentStyle={{
                      backgroundColor: '#0B1F40',
                      border: '1px solid #22314D',
                      borderRadius: '8px',
                      color: '#F1F3F8',
                      fontSize: '12px',
                      padding: '8px 10px',
                    }}
                    labelStyle={{ color: '#ECC662', fontWeight: 700, marginBottom: '2px' }}
                    formatter={(value, name) => [
                      value,
                      name === 'artigos'
                        ? 'Artigos'
                        : name === 'videos'
                          ? 'Vídeos'
                          : 'Acessos',
                    ]}
                    labelFormatter={(_label, payload) =>
                      String(payload?.[0]?.payload?.category || _label)
                    }
                  />
                  {chartMode === 'acervo' ? (
                    <>
                      <Bar
                        dataKey="artigos"
                        name="artigos"
                        fill="#0B1F40"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={22}
                      />
                      <Bar
                        dataKey="videos"
                        name="videos"
                        fill="#D4A437"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={22}
                      />
                    </>
                  ) : (
                    <Bar
                      dataKey="acessos"
                      name="acessos"
                      fill="#1D4ED8"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={30}
                    />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="flex items-center justify-between text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
              {chartMode === 'acervo' ? (
                <div className="flex items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-[#0B1F40] inline-block" />
                    Artigos
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-xs bg-[#D4A437] inline-block" />
                    Vídeos
                  </span>
                </div>
              ) : (
                <span>
                  {stats.hasRecordedAccesses
                    ? 'Cliques em matérias e reproduções de vídeo salvos no banco.'
                    : 'Clique em artigos ou vídeos para registrar o ranking de acessos.'}
                </span>
              )}
            </div>
          </div>

          {/* Column 2: Artigos mais lidos */}
          <div className="xl:col-span-4 p-4 flex flex-col gap-2.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Artigos mais lidos
              </h3>
              <span className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
                {stats.hasRecordedAccesses ? 'Por acessos' : 'Mais recentes'}
              </span>
            </div>

            <ol className="divide-y divide-[#EDF1F7] dark:divide-[#1E2E4A]">
              {stats.topArticles.map((art, index) => (
                <li key={art.url} className="py-2 first:pt-0.5 last:pb-0">
                  {isSafeExternalUrl(art.url) ? (
                    <a
                      href={art.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => onOpenArticle(art)}
                      className="group flex items-start gap-2.5 text-left"
                    >
                      <span className="font-mono-num tabular-nums text-xs font-extrabold text-[#8C6A12] dark:text-[#ECC662] w-4 shrink-0 pt-0.5">
                        0{index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] group-hover:underline line-clamp-2 leading-snug">
                          {art.title}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
                          <span className="truncate max-w-[110px]">{art.sourceName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{art.primaryCategory}</span>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 font-mono-num tabular-nums font-semibold text-[#0B1F40] dark:text-[#DCE5F4]">
                            <Eye className="h-3 w-3 opacity-70" />
                            {formatAccessLabel(art.accessCount)}
                          </span>
                        </div>
                      </div>
                      <ExternalLink className="h-3.5 w-3.5 text-[#7B8BA6] group-hover:text-[#0B1F40] dark:group-hover:text-[#ECC662] shrink-0 mt-0.5" />
                    </a>
                  ) : null}
                </li>
              ))}
              {stats.topArticles.length === 0 && (
                <li className="py-4 text-xs text-[#5A6A85] dark:text-[#9AA8C0]">
                  Nenhum artigo salvo no acervo ainda.
                </li>
              )}
            </ol>
          </div>

          {/* Column 3: Vídeos em destaque */}
          <div className="xl:col-span-3 p-4 flex flex-col gap-2.5 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Vídeos em destaque
              </h3>
              <span className="text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
                {stats.hasRecordedAccesses ? 'Mais assistidos' : 'Canais oficiais'}
              </span>
            </div>

            <ol className="divide-y divide-[#EDF1F7] dark:divide-[#1E2E4A]">
              {stats.topVideos.map((vid, index) => (
                <li key={vid.url} className="py-2 first:pt-0.5 last:pb-0">
                  <button
                    type="button"
                    onClick={() => onOpenVideo(vid)}
                    className="group w-full flex items-start gap-2.5 text-left cursor-pointer"
                  >
                    <span className="font-mono-num tabular-nums text-xs font-extrabold text-[#8C6A12] dark:text-[#ECC662] w-4 shrink-0 pt-0.5">
                      0{index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] group-hover:underline line-clamp-2 leading-snug">
                        {vid.title}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#5A6A85] dark:text-[#9AA8C0]">
                        <span className="truncate max-w-[115px]">{vid.sourceName}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 font-mono-num tabular-nums font-semibold text-[#0B1F40] dark:text-[#DCE5F4]">
                          <Play className="h-2.5 w-2.5 fill-current opacity-80" />
                          {formatAccessLabel(vid.accessCount)}
                        </span>
                      </div>
                    </div>
                  </button>
                </li>
              ))}
              {stats.topVideos.length === 0 && (
                <li className="py-4 text-xs text-[#5A6A85] dark:text-[#9AA8C0]">
                  Nenhum vídeo salvo no acervo ainda.
                </li>
              )}
            </ol>
          </div>
        </div>
      )}
    </section>
  );
}
