import { AlignCenter, AlignLeft, AlignRight, FileText, RotateCcw } from 'lucide-react';
import { PdfFooterAlignment, PdfFooterConfig, ProviderConfig } from '../types/apex';
import {
  DEFAULT_PDF_FOOTER,
  normalizePdfFooterConfig,
  resolvePdfFooterLines,
} from '../utils/pdfFooter';

interface PdfFooterSettingsSectionProps {
  value?: PdfFooterConfig;
  providerPreview: ProviderConfig;
  onChange: (next: PdfFooterConfig) => void;
}

const ALIGNMENT_OPTIONS: Array<{
  id: PdfFooterAlignment;
  label: string;
  icon: typeof AlignLeft;
}> = [
  { id: 'esquerda', label: 'Esquerda', icon: AlignLeft },
  { id: 'centro', label: 'Centro', icon: AlignCenter },
  { id: 'direita', label: 'Direita', icon: AlignRight },
];

export function PdfFooterSettingsSection({
  value,
  providerPreview,
  onChange,
}: PdfFooterSettingsSectionProps) {
  const cfg = normalizePdfFooterConfig(value);

  const update = (patch: Partial<PdfFooterConfig>) => {
    onChange({ ...cfg, ...patch });
  };

  const previewResolved = resolvePdfFooterLines(
    { ...providerPreview, pdfFooter: cfg },
    `${providerPreview.nome || 'Escritório'} · Resp. Técnico: ${providerPreview.contador || 'Contador'}`,
  );

  const isModified =
    cfg.ativo !== DEFAULT_PDF_FOOTER.ativo ||
    cfg.textoPrincipal !== DEFAULT_PDF_FOOTER.textoPrincipal ||
    cfg.textoSecundario !== DEFAULT_PDF_FOOTER.textoSecundario ||
    cfg.exibirContato !== DEFAULT_PDF_FOOTER.exibirContato ||
    cfg.exibirEndereco !== DEFAULT_PDF_FOOTER.exibirEndereco ||
    cfg.exibirNumeracao !== DEFAULT_PDF_FOOTER.exibirNumeracao ||
    cfg.alinhamento !== DEFAULT_PDF_FOOTER.alinhamento;

  const textAlignClass =
    previewResolved.alignment === 'centro'
      ? 'text-center'
      : previewResolved.alignment === 'direita'
        ? 'text-right'
        : 'text-left';

  return (
    <section
      aria-label="Rodapé padrão dos PDFs"
      className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E0E4EC] dark:border-[#22314D] pb-3">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-[#0B1F40]/8 dark:bg-[#17263F] border border-[#E0E4EC] dark:border-[#22314D] text-[#0B1F40] dark:text-[#D4A437] flex items-center justify-center shrink-0">
            <FileText className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Rodapé Padrão Personalizado para PDFs
            </h3>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
              Aplicado automaticamente em todos os PDFs gerados: balanços, balancetes, DRE, recibos, relatórios gerenciais, holerites e contratos.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          {isModified && (
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_PDF_FOOTER })}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0D192D] px-3 py-1.5 text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restaurar padrão
            </button>
          )}

          <label className="inline-flex items-center gap-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={cfg.ativo}
              onChange={(e) => update({ ativo: e.target.checked })}
              className="h-4 w-4 rounded accent-[#0B1F40] dark:accent-[#D4A437]"
            />
            Ativar rodapé personalizado
          </label>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className={`lg:col-span-7 space-y-3 ${cfg.ativo ? '' : 'opacity-60'}`}>
          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Linha principal do rodapé
            <input
              type="text"
              maxLength={180}
              disabled={!cfg.ativo}
              value={cfg.textoPrincipal}
              onChange={(e) => update({ textoPrincipal: e.target.value })}
              placeholder="Ex.: APEX Inteligência Empresarial · Contabilidade Consultiva e Auditoria"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8] disabled:cursor-not-allowed"
            />
            <span className="mt-1 block text-[11px] font-normal text-[#6C7A92] dark:text-[#8E9FB9]">
              Se ficar em branco, cada PDF exibirá sua identificação técnica padrão (ex.: número do recibo ou responsável técnico).
            </span>
          </label>

          <label className="block text-xs font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
            Linha secundária (aviso legal, site, CRC ou observação)
            <input
              type="text"
              maxLength={200}
              disabled={!cfg.ativo}
              value={cfg.textoSecundario}
              onChange={(e) => update({ textoSecundario: e.target.value })}
              placeholder="Ex.: Documento gerado eletronicamente · www.apexgestao.com.br · CRC/AC 001245/O-9"
              className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-sm font-normal text-[#0B1F40] dark:text-[#F1F3F8] disabled:cursor-not-allowed"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <label className="flex items-center gap-2 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer">
              <input
                type="checkbox"
                disabled={!cfg.ativo}
                checked={cfg.exibirContato}
                onChange={(e) => update({ exibirContato: e.target.checked })}
                className="h-4 w-4 rounded accent-[#0B1F40] dark:accent-[#D4A437]"
              />
              Incluir telefone e e-mail do escritório
            </label>

            <label className="flex items-center gap-2 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer">
              <input
                type="checkbox"
                disabled={!cfg.ativo}
                checked={cfg.exibirEndereco}
                onChange={(e) => update({ exibirEndereco: e.target.checked })}
                className="h-4 w-4 rounded accent-[#0B1F40] dark:accent-[#D4A437]"
              />
              Incluir endereço completo do escritório
            </label>

            <label className="flex items-center gap-2 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3 py-2 text-xs font-semibold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.exibirNumeracao}
                onChange={(e) => update({ exibirNumeracao: e.target.checked })}
                className="h-4 w-4 rounded accent-[#0B1F40] dark:accent-[#D4A437]"
              />
              Exibir numeração (Página X de Y)
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-3 py-1.5 min-w-0">
              <span className="text-xs font-semibold text-[#4B5A73] dark:text-[#B3BFD3] shrink-0">
                Alinhamento
              </span>
              <div className="inline-flex rounded-lg bg-[#E9EEF6] dark:bg-[#17263F] p-0.5 shrink-0" role="group" aria-label="Alinhamento do rodapé PDF">
                {ALIGNMENT_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = cfg.alinhamento === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={!cfg.ativo}
                      aria-pressed={active}
                      title={opt.label}
                      onClick={() => update({ alinhamento: opt.id })}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold transition cursor-pointer disabled:cursor-not-allowed whitespace-nowrap ${
                        active
                          ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] shadow-2xs'
                          : 'text-[#4B5A73] dark:text-[#B3BFD3] hover:text-[#0B1F40] dark:hover:text-white'
                      }`}
                    >
                      <Icon className="h-3 w-3" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Live A4 Footer Preview */}
        <div className="lg:col-span-5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] p-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4B5A73] dark:text-[#B3BFD3]">
              Pré-visualização do Rodapé (A4)
            </span>
            <span className="text-[11px] font-semibold text-[#8C6A12] dark:text-[#D4A437]">
              {cfg.ativo ? 'Ativo em todos os PDFs' : 'Rodapé padrão mínimo'}
            </span>
          </div>

          <div
            data-testid="pdf-footer-live-preview"
            className="rounded-lg border border-[#D8DEE9] dark:border-[#22314D] bg-white text-[#0B1F40] shadow-xs overflow-hidden"
          >
            {/* Simulated lower portion of an A4 page */}
            <div className="px-4 pt-4 pb-3 space-y-2">
              <div className="space-y-1.5 opacity-45">
                <div className="h-2 w-2/3 rounded bg-[#CBD5E1]" />
                <div className="h-2 w-5/6 rounded bg-[#E2E8F0]" />
                <div className="h-2 w-1/2 rounded bg-[#E2E8F0]" />
              </div>

              <div className="pt-4 border-t border-[#D8DEE9] space-y-1">
                <div className="flex items-center justify-between gap-2 text-[10.5px] leading-snug text-[#4B5A73]">
                  {previewResolved.alignment === 'direita' && previewResolved.showPageNumber && (
                    <span className="font-bold text-[#0B1F40] shrink-0">Página 1 de 4</span>
                  )}
                  <span className={`flex-1 truncate ${textAlignClass}`}>
                    {previewResolved.line1 || 'Sem texto principal'}
                  </span>
                  {previewResolved.alignment !== 'direita' && previewResolved.showPageNumber && (
                    <span className="font-bold text-[#0B1F40] shrink-0">Página 1 de 4</span>
                  )}
                </div>

                {previewResolved.enabled && previewResolved.line2 && (
                  <div
                    className={`text-[9.5px] leading-snug text-[#6C7A92] truncate ${textAlignClass}`}
                  >
                    {previewResolved.line2}
                  </div>
                )}
              </div>
            </div>
          </div>

          <p className="text-[11px] text-[#6C7A92] dark:text-[#8E9FB9] leading-relaxed">
            Aplica-se automaticamente ao <strong>Balanço Patrimonial</strong>, <strong>Balanço de Abertura</strong>, <strong>Balancete/DRE</strong>, <strong>Recibos</strong>, <strong>Relatórios Gerenciais</strong>, <strong>Espelho do Cliente</strong>, <strong>Holerites</strong> e <strong>Contratos</strong>.
          </p>
        </div>
      </div>
    </section>
  );
}
