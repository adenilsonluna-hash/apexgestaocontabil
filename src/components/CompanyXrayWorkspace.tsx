import { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  ClipboardList,
  Eye,
  EyeOff,
  FileCheck2,
  History,
  Scale,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  AppState,
  BalanceStatus,
  CompanyBalanceRecord,
  DocumentItem,
  InformationVisibility,
  ReviewConferenceStatus,
} from '../types/apex';
import { buildCompanyXray } from '../utils/companyXray';
import {
  CONFERENCE_LABELS,
  resolveDocumentConferenceStatus,
  resolveDocumentVisibility,
  VISIBILITY_LABELS,
} from '../utils/governancePermissions';
import { TAX_REGIME_LABELS } from '../utils/regimeObligations';
import { brl, formatDate, todayIso } from '../utils/format';
import { CompanyChecklistPanel } from './CompanyChecklistPanel';

interface CompanyXrayWorkspaceProps {
  state: AppState;
  clientId: string;
  actorName?: string;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

type XraySection =
  | 'geral'
  | 'origens'
  | 'documentos'
  | 'balanco'
  | 'checklist'
  | 'historico';

const BALANCE_STATUS_OPTIONS: Array<{ value: BalanceStatus; label: string }> = [
  { value: 'pendente', label: 'Pendente' },
  { value: 'em_elaboracao', label: 'Em elaboração' },
  { value: 'concluido', label: 'Concluído' },
  { value: 'entregue', label: 'Entregue ao cliente' },
];

export function CompanyXrayWorkspace({
  state,
  clientId,
  actorName = 'Contador Responsável',
  onUpdateState,
  onNotify,
}: CompanyXrayWorkspaceProps) {
  const today = todayIso();
  const [section, setSection] = useState<XraySection>('geral');

  const xray = useMemo(
    () => buildCompanyXray(state, clientId, today),
    [state, clientId, today],
  );

  if (!xray) return null;

  const { client } = xray;
  const regimeLabel = TAX_REGIME_LABELS[client.regime || 'simples_nacional'];

  const handleUpdateDocumentGovernance = (
    doc: DocumentItem,
    patch: { vis?: boolean; visibilidade?: InformationVisibility; conferencia?: ReviewConferenceStatus },
    auditLabel: string,
  ) => {
    onUpdateState(
      (prev) => ({
        ...prev,
        d: prev.d.map((item) =>
          item.id === doc.id
            ? {
                ...item,
                ...patch,
                conferidoPor: patch.conferencia ? actorName : item.conferidoPor,
                conferidoEm: patch.conferencia ? today : item.conferidoEm,
                atualizadoPor: actorName,
                atualizadoEm: today,
              }
            : item,
        ),
      }),
      auditLabel,
    );
  };

  const handleUpdateBalance = (patch: Partial<CompanyBalanceRecord>, label: string) => {
    const base = xray.accounting.balance;
    const nextRecord: CompanyBalanceRecord = {
      ...base,
      ...patch,
      clientId: client.id,
      exercicio: xray.currentYear,
      atualizadoPor: actorName,
      atualizadoEm: today,
      ...(patch.status === 'entregue' ? { entregueEm: today } : {}),
    };

    onUpdateState((prev) => {
      const list = prev.companyBalances || [];
      const exists = list.some(
        (b) => b.clientId === client.id && b.exercicio === xray.currentYear,
      );
      return {
        ...prev,
        companyBalances: exists
          ? list.map((b) =>
              b.clientId === client.id && b.exercicio === xray.currentYear
                ? nextRecord
                : b,
            )
          : [nextRecord, ...list],
      };
    }, label);
    onNotify('Situação do balanço atualizada.', true);
  };

  const handleConfirmRegistration = () => {
    onUpdateState(
      (prev) => ({
        ...prev,
        c: prev.c.map((c) =>
          c.id === client.id
            ? {
                ...c,
                conferenciaCadastro: 'aprovado',
                atualizadoPor: actorName,
                atualizadoEm: today,
              }
            : c,
        ),
      }),
      `Conferiu e aprovou dados cadastrais de ${client.nome}`,
    );
    onNotify('Cadastro societário conferido e aprovado.', true);
  };

  const sections: Array<{ id: XraySection; label: string; count?: number }> = [
    { id: 'geral', label: 'Cadastro & Áreas' },
    {
      id: 'origens',
      label: 'Cliente vs. Escritório',
      count: xray.fedByClient.length + xray.registeredByOffice.length,
    },
    {
      id: 'documentos',
      label: 'Docs & Liberação',
      count: xray.documents.length + xray.pendingClientUploads.length,
    },
    { id: 'balanco', label: `Balanço ${xray.currentYear}` },
    { id: 'checklist', label: 'Checklist & Pendências', count: xray.obligations.openCount },
    { id: 'historico', label: 'Histórico & Auditoria', count: xray.auditHistory.length },
  ];

  return (
    <section
      aria-label={`Raio-X Completo de ${client.nome}`}
      className="rounded-2xl border border-[#D8E1EE] dark:border-[#1B3050] bg-white dark:bg-[#0D1B33] overflow-hidden shadow-[0_12px_28px_-22px_rgba(6,17,36,0.4)]"
    >
      {/* Unified Raio-X Header */}
      <div className="px-5 py-4 border-b border-[#E3EAF4] dark:border-[#1B3050] flex flex-wrap items-center justify-between gap-3 bg-[#F6F9FD] dark:bg-[#0A162B]">
        <div>
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#8A6512] dark:text-[#E5BD59]">
            Raio-X Completo da Empresa · Base Única Integrada
          </div>
          <h3 className="font-display text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] mt-0.5">
            {client.nome}
          </h3>
          <div className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE] flex flex-wrap items-center gap-x-2 mt-0.5">
            <span className="font-mono-num">{client.doc || 'Documento não informado'}</span>
            <span>·</span>
            <span>{regimeLabel}</span>
            <span>·</span>
            <span>
              Responsável:{' '}
              <strong className="text-[#0A1D3B] dark:text-[#F1F5FB]">
                {client.responsavelContabil || state.config.prest.contador || 'Equipe APEX'}
              </strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-[#4A5E7A] dark:text-[#9DB2CE]">
            Conferência cadastral:{' '}
            <strong
              className={
                client.conferenciaCadastro === 'aprovado'
                  ? 'text-[#0E7A54] dark:text-[#34D399]'
                  : 'text-[#9A5B04] dark:text-[#FCD34D]'
              }
            >
              {CONFERENCE_LABELS[client.conferenciaCadastro || 'pendente_conferencia']}
            </strong>
          </span>
          {client.conferenciaCadastro !== 'aprovado' && (
            <button
              type="button"
              onClick={handleConfirmRegistration}
              className="inline-flex items-center gap-1 rounded-xl bg-[#0E7A54] text-white px-3 py-1.5 text-xs font-bold hover:brightness-110 cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Conferir cadastro
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="px-5 py-2.5 border-b border-[#E3EAF4] dark:border-[#1B3050] flex flex-wrap gap-1.5 bg-white dark:bg-[#0D1B33]">
        {sections.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSection(tab.id)}
            className={`px-3 py-1.5 rounded-xl text-xs font-extrabold transition cursor-pointer ${
              section === tab.id
                ? 'bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305]'
                : 'text-[#4A5E7A] dark:text-[#9DB2CE] hover:bg-[#F1F3F9] dark:hover:bg-[#132542]'
            }`}
          >
            {tab.label}
            {typeof tab.count === 'number' && (
              <span className="ml-1.5 font-mono-num opacity-80">({tab.count})</span>
            )}
          </button>
        ))}
      </div>

      {/* Section Content */}
      <div className="p-5">
        {section === 'geral' && (
          <div className="space-y-4">
            {/* Dados Cadastrais e Societários */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    <Building2 className="h-4 w-4 text-[#8A6512] dark:text-[#E5BD59]" />
                    Dados Cadastrais &amp; Societários
                  </span>
                  <span className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                    Atualizado por {client.atualizadoPor || 'Escritório'} ·{' '}
                    {formatDate(client.atualizadoEm || today)}
                  </span>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <div>
                    <dt className="text-[#4A5E7A] dark:text-[#9DB2CE]">Situação</dt>
                    <dd className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      {client.st === 'em_implantacao'
                        ? 'Em implantação'
                        : client.st === 'inativo'
                          ? 'Inativa'
                          : 'Ativa'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#4A5E7A] dark:text-[#9DB2CE]">CNAE Principal</dt>
                    <dd className="font-mono-num font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      {client.cnae || 'Não informado'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#4A5E7A] dark:text-[#9DB2CE]">E-mail / Contato</dt>
                    <dd className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                      {client.email || '—'} · {client.tel || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#4A5E7A] dark:text-[#9DB2CE]">Origem do Cadastro</dt>
                    <dd className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      {client.origemCadastro === 'cliente'
                        ? 'Alimentado pelo cliente'
                        : 'Cadastrado pelo escritório'}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-[#4A5E7A] dark:text-[#9DB2CE]">Endereço</dt>
                    <dd className="font-semibold text-[#0A1D3B] dark:text-[#F1F5FB]">
                      {client.end || 'Endereço não cadastrado'}
                    </dd>
                  </div>
                  {client.obs && (
                    <div className="sm:col-span-2 rounded-lg bg-[#FEF7E6] dark:bg-[#2B2212]/60 border border-[#F0D18A] dark:border-[#624A1D] p-2.5">
                      <dt className="text-[10px] font-extrabold uppercase tracking-wider text-[#8A6512] dark:text-[#E5BD59]">
                        Observações internas do contador (invisível ao cliente)
                      </dt>
                      <dd className="mt-0.5 text-xs text-[#0A1D3B] dark:text-[#F1F5FB] whitespace-pre-line">
                        {client.obs}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              {/* Resumo Integrado de Todas as Áreas */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] p-3.5">
                  <div className="text-[11px] font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                    Financeiro &amp; Contratos
                  </div>
                  <div className="mt-1 font-mono-num text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    {brl(xray.financialTotals.mrr)}/mês
                  </div>
                  <div className="mt-1 text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                    {xray.contracts.length} contrato(s) · Em aberto:{' '}
                    <strong className="font-mono-num">{brl(xray.financialTotals.emAberto)}</strong>
                  </div>
                </div>

                <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] p-3.5">
                  <div className="text-[11px] font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                    Contabilidade &amp; Balanço
                  </div>
                  <div className="mt-1 font-mono-num text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    {xray.accounting.journalEntries.length} lanç.
                  </div>
                  <div className="mt-1 text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                    {xray.accounting.bookkeepingCount} escrit. diárias · Balanço:{' '}
                    <strong>{xray.accounting.balance.status.replace('_', ' ')}</strong>
                  </div>
                </div>

                <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] p-3.5">
                  <div className="text-[11px] font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                    Fiscal &amp; Tributário
                  </div>
                  <div className="mt-1 font-mono-num text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    {xray.fiscal.invoices.length} NF(s) · {xray.fiscal.guides.length} guia(s)
                  </div>
                  <div className="mt-1 text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                    Volume fiscal:{' '}
                    <strong className="font-mono-num">{brl(xray.fiscal.totalVolume)}</strong>
                  </div>
                </div>

                <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] p-3.5">
                  <div className="text-[11px] font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                    Departamento Pessoal
                  </div>
                  <div className="mt-1 font-mono-num text-base font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
                    {xray.hr.employees.length} colab.
                  </div>
                  <div className="mt-1 text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                    Folha ativa:{' '}
                    <strong className="font-mono-num">{brl(xray.hr.activePayrollTotal)}</strong> ·{' '}
                    {xray.hr.requests.length} pedido(s)
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {section === 'origens' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Alimentado pelo Cliente */}
            <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#0E7A54] dark:text-[#34D399]">
                  <UserCheck className="h-4 w-4" />
                  Informações Alimentadas pelo Cliente ({xray.fedByClient.length})
                </h4>
              </div>
              {xray.fedByClient.length > 0 ? (
                <div className="divide-y divide-[#E7EEF7] dark:divide-[#192C4A] text-xs">
                  {xray.fedByClient.slice(0, 12).map((item) => (
                    <div key={item.id} className="py-2 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                          {item.titulo}
                        </div>
                        <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                          {item.categoria} · Por: {item.cadastradoPor} · {formatDate(item.atualizadoEm)}
                        </div>
                      </div>
                      <span
                        className={`text-[11px] font-bold shrink-0 ${
                          item.conferencia === 'aprovado' || item.conferencia === 'conferido'
                            ? 'text-[#0E7A54] dark:text-[#34D399]'
                            : 'text-[#9A5B04] dark:text-[#FCD34D]'
                        }`}
                      >
                        {CONFERENCE_LABELS[item.conferencia]}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Nenhum documento ou solicitação enviada pelo cliente ainda.
                </p>
              )}
            </div>

            {/* Cadastrado pelo Escritório */}
            <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#14366B] dark:text-[#8BB7F6]">
                  <ShieldCheck className="h-4 w-4" />
                  Informações Cadastradas pelo Escritório ({xray.registeredByOffice.length})
                </h4>
              </div>
              {xray.registeredByOffice.length > 0 ? (
                <div className="divide-y divide-[#E7EEF7] dark:divide-[#192C4A] text-xs">
                  {xray.registeredByOffice.slice(0, 12).map((item) => (
                    <div key={item.id} className="py-2 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB] truncate">
                          {item.titulo}
                        </div>
                        <div className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                          {item.categoria} · Por: {item.cadastradoPor} · {formatDate(item.atualizadoEm)}
                        </div>
                      </div>
                      <span className="text-[11px] font-bold text-[#4A5E7A] dark:text-[#9DB2CE] shrink-0">
                        {VISIBILITY_LABELS[item.visibilidade]}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                  Nenhum documento registrado pelo escritório ainda.
                </p>
              )}
            </div>
          </div>
        )}

        {section === 'documentos' && (
          <div className="space-y-3">
            <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
              Controle de liberação: documentos produzidos pelo escritório somente aparecem na Área do Cliente quando marcados como{' '}
              <strong>Compartilhado com cliente</strong>.
            </p>
            {xray.documents.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-[#E3EAF4] dark:border-[#1B3050]">
                <table className="w-full text-xs border-collapse min-w-[720px]">
                  <thead>
                    <tr className="bg-[#F6F9FD] dark:bg-[#11223E] text-left font-bold uppercase tracking-wider text-[#4A5E7A] dark:text-[#9DB2CE]">
                      <th className="px-3.5 py-2.5">Documento</th>
                      <th className="px-3.5 py-2.5">Origem / Autor</th>
                      <th className="px-3.5 py-2.5">Atualização</th>
                      <th className="px-3.5 py-2.5">Visibilidade</th>
                      <th className="px-3.5 py-2.5">Conferência</th>
                      <th className="px-3.5 py-2.5 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7EEF7] dark:divide-[#192C4A]">
                    {xray.documents.map((doc) => {
                      const vis = resolveDocumentVisibility(doc);
                      const conf = resolveDocumentConferenceStatus(doc);
                      const isShared = vis === 'compartilhado' && doc.vis !== false;
                      return (
                        <tr key={doc.id}>
                          <td className="px-3.5 py-2.5 font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">
                            {doc.nome}
                          </td>
                          <td className="px-3.5 py-2.5 text-[#4A5E7A] dark:text-[#9DB2CE]">
                            {doc.origem === 'cliente' ? 'Cliente' : 'Escritório'} ·{' '}
                            {doc.cadastradoPor || 'Equipe'}
                          </td>
                          <td className="px-3.5 py-2.5 font-mono-num">
                            {formatDate(doc.atualizadoEm || doc.data)}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <span
                              className={`font-bold ${
                                isShared
                                  ? 'text-[#0E7A54] dark:text-[#34D399]'
                                  : vis === 'aguardando_aprovacao'
                                    ? 'text-[#9A5B04] dark:text-[#FCD34D]'
                                    : 'text-[#64748B] dark:text-[#94A3B8]'
                              }`}
                            >
                              {VISIBILITY_LABELS[vis]}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 font-bold">
                            {CONFERENCE_LABELS[conf]}
                          </td>
                          <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-2">
                            {conf !== 'aprovado' && (
                              <button
                                type="button"
                                onClick={() => {
                                  handleUpdateDocumentGovernance(
                                    doc,
                                    { conferencia: 'aprovado' },
                                    `Conferiu e aprovou documento "${doc.nome}" de ${client.nome}`,
                                  );
                                  onNotify('Documento conferido e aprovado.', true);
                                }}
                                className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#0E7A54] dark:text-[#34D399] hover:underline cursor-pointer"
                              >
                                <FileCheck2 className="h-3.5 w-3.5" />
                                Conferir
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                const nextShared = !isShared;
                                handleUpdateDocumentGovernance(
                                  doc,
                                  {
                                    vis: nextShared,
                                    visibilidade: nextShared ? 'compartilhado' : 'interno',
                                  },
                                  `${nextShared ? 'Liberou' : 'Recolheu'} documento "${doc.nome}" na Área do Cliente (${client.nome})`,
                                );
                                onNotify(
                                  nextShared
                                    ? 'Documento liberado para a Área do Cliente.'
                                    : 'Documento marcado como interno do escritório.',
                                  true,
                                );
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#14366B] dark:text-[#8BB7F6] hover:underline cursor-pointer"
                            >
                              {isShared ? (
                                <>
                                  <EyeOff className="h-3.5 w-3.5" />
                                  Tornar interno
                                </>
                              ) : (
                                <>
                                  <Eye className="h-3.5 w-3.5" />
                                  Liberar p/ cliente
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                Nenhum documento anexado para esta empresa ainda.
              </p>
            )}
          </div>
        )}

        {section === 'balanco' && (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-[#E3EAF4] dark:border-[#1B3050] p-4 grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div>
                <div className="flex items-center gap-1.5 font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB] text-sm">
                  <Scale className="h-4 w-4 text-[#8A6512] dark:text-[#E5BD59]" />
                  Balanço Patrimonial &amp; DRE ({xray.currentYear})
                </div>
                <p className="text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE] mt-1">
                  Atualizado por {xray.accounting.balance.atualizadoPor || actorName} em{' '}
                  {formatDate(xray.accounting.balance.atualizadoEm || today)}
                </p>
              </div>

              <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                Situação do Balanço
                <select
                  value={xray.accounting.balance.status}
                  onChange={(e) =>
                    handleUpdateBalance(
                      { status: e.target.value as BalanceStatus },
                      `Atualizou status do balanço ${xray.currentYear} de ${client.nome} para ${e.target.value}`,
                    )
                  }
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB]"
                >
                  {BALANCE_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block font-bold text-[#4A5E7A] dark:text-[#9DB2CE]">
                Visibilidade na Área do Cliente
                <select
                  value={xray.accounting.balance.visibilidade}
                  onChange={(e) =>
                    handleUpdateBalance(
                      { visibilidade: e.target.value as InformationVisibility },
                      `Alterou visibilidade do balanço ${xray.currentYear} de ${client.nome} para ${e.target.value}`,
                    )
                  }
                  className="mt-1 w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] px-3 py-2 text-xs font-bold text-[#0A1D3B] dark:text-[#F1F5FB]"
                >
                  <option value="interno">Interno (somente escritório)</option>
                  <option value="aguardando_aprovacao">Aguardando aprovação/assinatura</option>
                  <option value="compartilhado">Liberado para o cliente</option>
                </select>
              </label>
            </div>
          </div>
        )}

        {section === 'checklist' && (
          <CompanyChecklistPanel
            state={state}
            fixedClientId={client.id}
            actorName={actorName}
            onUpdateState={onUpdateState}
            onNotify={onNotify}
          />
        )}

        {section === 'historico' && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0A1D3B] dark:text-[#F1F5FB]">
              <History className="h-4 w-4 text-[#8A6512] dark:text-[#E5BD59]" />
              Trilha de Auditoria e Histórico de Alterações ({xray.auditHistory.length})
            </div>
            {xray.auditHistory.length > 0 ? (
              <div className="divide-y divide-[#E7EEF7] dark:divide-[#192C4A] text-xs">
                {xray.auditHistory.map((item) => (
                  <div key={item.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-bold text-[#0A1D3B] dark:text-[#F1F5FB]">{item.a}</span>
                      <span className="ml-2 text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                        por {item.q}
                      </span>
                    </div>
                    <span className="font-mono-num text-[11px] text-[#4A5E7A] dark:text-[#9DB2CE]">
                      {new Date(item.t).toLocaleString('pt-BR')}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#4A5E7A] dark:text-[#9DB2CE]">
                Nenhuma alteração auditada registrada ainda para esta empresa.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
