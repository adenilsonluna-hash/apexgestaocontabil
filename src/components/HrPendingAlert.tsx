import { ArrowRight, Briefcase } from 'lucide-react';
import { Client, HrRequest } from '../types/apex';
import { getClientName } from '../utils/finance';
import { formatDate } from '../utils/format';
import { HR_REQUEST_STATUS_LABELS } from '../utils/hr';

interface HrPendingAlertProps {
  requests: HrRequest[];
  clients: Client[];
  onOpenHr: () => void;
}

export function HrPendingAlert({ requests, clients, onOpenHr }: HrPendingAlertProps) {
  const openRequests = requests
    .filter((r) => r.status === 'pendente' || r.status === 'em_analise')
    .sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));

  if (openRequests.length === 0) {
    return null;
  }

  const admCount = openRequests.filter((r) => r.tipo === 'admissao').length;
  const rescCount = openRequests.filter((r) => r.tipo === 'rescisao').length;

  return (
    <section
      role="region"
      aria-label="Solicitações de Pessoal pendentes"
      className="rounded-xl border border-[#0B1F40]/20 dark:border-[#7FA6EB]/30 bg-white dark:bg-[#111F36] overflow-hidden"
    >
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFC] dark:bg-[#15243D]">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-[#0B1F40]/10 dark:bg-[#7FA6EB]/15 border border-[#0B1F40]/15 dark:border-[#7FA6EB]/25 flex items-center justify-center shrink-0 text-[#0B1F40] dark:text-[#7FA6EB]">
            <Briefcase className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
              Pedidos de Pessoal aguardando atendimento do escritório
            </h2>
            <p className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
              {openRequests.length} {openRequests.length === 1 ? 'solicitação em aberto' : 'solicitações em aberto'}
              {admCount > 0 && ` · ${admCount} admissão(ões)`}
              {rescCount > 0 && ` · ${rescCount} rescisão(ões)`}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenHr}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold hover:opacity-95 transition cursor-pointer whitespace-nowrap"
        >
          Abrir aba Pessoal
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D]">
        {openRequests.slice(0, 4).map((req) => {
          const isAdm = req.tipo === 'admissao';
          return (
            <div
              key={req.id}
              className="px-4 py-2.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 text-sm"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                  <span
                    className={`font-extrabold whitespace-nowrap ${
                      isAdm
                        ? 'text-[#0E7A4F] dark:text-[#4CC38A]'
                        : 'text-[#B03A2E] dark:text-[#F07B6E]'
                    }`}
                  >
                    {isAdm ? 'Admissão' : 'Rescisão'}
                  </span>
                  <span className="font-mono-num text-[#4B5A73] dark:text-[#B3BFD3]">
                    Prevista: {formatDate(req.dataPrevista)}
                  </span>
                  <span className="text-[#8C6A12] dark:text-[#D4A437] font-semibold">
                    {HR_REQUEST_STATUS_LABELS[req.status]}
                  </span>
                </div>
                <div className="font-semibold text-[#0B1F40] dark:text-[#F1F3F8] truncate mt-0.5">
                  {req.funcionarioNome}
                  {req.cargo ? ` — ${req.cargo}` : ''}
                </div>
                <div className="text-xs text-[#4B5A73] dark:text-[#B3BFD3] truncate">
                  Empresa: {getClientName(clients, req.cli)} · Origem:{' '}
                  {req.solicitadoPor === 'empresa' ? 'Portal da empresa' : 'Escritório'}
                  {req.anexos.length > 0 ? ` · ${req.anexos.length} anexo(s)` : ''}
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenHr}
                className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#17263F] px-2.5 py-1 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] hover:bg-[#E8ECF4] dark:hover:bg-[#1F3150] transition cursor-pointer whitespace-nowrap shrink-0"
              >
                Atender
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
