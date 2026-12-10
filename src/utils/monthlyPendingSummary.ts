import {
  AppState,
  Client,
  MonthlyPendingEmailConfig,
  MonthlyPendingEmailLogItem,
  ProviderConfig,
} from '../types/apex';
import { getDocCategory, getEntryRemainingAmount, getEntryStatus } from './finance';
import { brl, formatDate, monthLabel } from './format';
import { isValidEmailAddress } from './driveAutoRestore';

export interface PendingReceivableItem {
  entryId: string;
  desc: string;
  venc: string;
  remainingAmount: number;
  isOverdue: boolean;
  isPartial: boolean;
}

export interface PendingDocumentItem {
  id: string;
  kind: 'solicitacao' | 'guia_pendente' | 'documento_vencido' | 'dossie_faltante';
  label: string;
  detail: string;
  dueDate?: string;
  amount?: number;
}

export interface ClientMonthlyPendingSummary {
  clientId: string;
  clientName: string;
  clientDoc?: string;
  clientEmail: string;
  hasValidEmail: boolean;
  receivables: PendingReceivableItem[];
  receivablesTotal: number;
  overdueReceivablesCount: number;
  overdueReceivablesTotal: number;
  pendingDocuments: PendingDocumentItem[];
  pendingDocsCount: number;
  hasPending: boolean;
  alreadySentForMonth: boolean;
  lastSentAtIso?: string;
}

export interface MonthlyPendingEmailContent {
  subject: string;
  textBody: string;
  htmlBody: string;
}

export const DEFAULT_MONTHLY_PENDING_EMAIL_CONFIG: MonthlyPendingEmailConfig = {
  enabled: true,
  dayOfMonth: 5,
  includeClientsWithoutPending: false,
  history: [],
};

export const clampMonthlySendDay = (day: number | undefined): number => {
  if (!Number.isFinite(day)) return DEFAULT_MONTHLY_PENDING_EMAIL_CONFIG.dayOfMonth;
  return Math.max(1, Math.min(28, Math.round(Number(day))));
};

export const normalizeMonthlyPendingEmailConfig = (
  raw?: Partial<MonthlyPendingEmailConfig> | null,
): MonthlyPendingEmailConfig => ({
  enabled:
    raw?.enabled !== undefined
      ? Boolean(raw.enabled)
      : DEFAULT_MONTHLY_PENDING_EMAIL_CONFIG.enabled,
  dayOfMonth: clampMonthlySendDay(raw?.dayOfMonth),
  includeClientsWithoutPending: Boolean(raw?.includeClientsWithoutPending),
  lastSentMonth: raw?.lastSentMonth || undefined,
  history: Array.isArray(raw?.history) ? raw.history.slice(0, 120) : [],
});

export const isMonthlyPendingDispatchDue = (
  config: MonthlyPendingEmailConfig | undefined,
  todayIsoStr: string,
): boolean => {
  const normalized = normalizeMonthlyPendingEmailConfig(config);
  if (!normalized.enabled) return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayIsoStr)) return false;
  const currentMonth = todayIsoStr.slice(0, 7);
  const currentDay = Number(todayIsoStr.slice(8, 10));
  if (normalized.lastSentMonth === currentMonth) return false;
  return currentDay >= normalized.dayOfMonth;
};

const monthEndIso = (competencia: string): string => {
  if (!/^\d{4}-\d{2}$/.test(competencia)) return '9999-12-31';
  const [yStr, mStr] = competencia.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const lastDay = new Date(y, m, 0).getDate();
  return `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`;
};

const isActiveExternalClient = (c: Client): boolean =>
  c.st !== 'inativo' && !c.isSelfOffice;

export const buildMonthlyPendingClientSummaries = (
  state: AppState,
  competencia: string,
  todayIsoStr: string,
): ClientMonthlyPendingSummary[] => {
  const config = normalizeMonthlyPendingEmailConfig(state.config.monthlyPendingEmail);
  const endOfMonth = monthEndIso(competencia);
  const history = config.history || [];
  const docTypes = (state.tp || []).filter((t) => t.cat === 'doc');

  const summaries: ClientMonthlyPendingSummary[] = [];

  for (const client of state.c.filter(isActiveExternalClient)) {
    const receivables: PendingReceivableItem[] = [];
    let receivablesTotal = 0;
    let overdueReceivablesCount = 0;
    let overdueReceivablesTotal = 0;

    for (const entry of state.l || []) {
      if (entry.tipo !== 'r' || entry.cli !== client.id) continue;
      const status = getEntryStatus(entry, todayIsoStr);
      if (status === 'pago') continue;
      const remaining = getEntryRemainingAmount(entry);
      if (remaining <= 0) continue;

      // Include overdue entries and entries due up through the selected competence month
      const isOverdue = entry.venc < todayIsoStr;
      const isUpToMonth = entry.venc <= endOfMonth;
      if (!isOverdue && !isUpToMonth) continue;

      receivables.push({
        entryId: entry.id,
        desc: entry.desc,
        venc: entry.venc,
        remainingAmount: remaining,
        isOverdue,
        isPartial: status === 'parcial',
      });
      receivablesTotal += remaining;
      if (isOverdue) {
        overdueReceivablesCount += 1;
        overdueReceivablesTotal += remaining;
      }
    }

    receivables.sort((a, b) => a.venc.localeCompare(b.venc));

    const pendingDocuments: PendingDocumentItem[] = [];

    // 1. Pending explicit document requests (docRequests)
    for (const req of state.docRequests || []) {
      if (req.cli !== client.id || req.status !== 'pendente') continue;
      pendingDocuments.push({
        id: `req-${req.id}`,
        kind: 'solicitacao',
        label: req.titulo,
        detail: req.prazo
          ? `Solicitação pendente · Prazo ${formatDate(req.prazo)}`
          : 'Solicitação de documento pendente',
        dueDate: req.prazo,
      });
    }

    // 2. Unpaid fiscal guides (state.d with cat === 'guia' and gst !== 'g')
    const clientDocs = (state.d || []).filter((d) => d.cli === client.id);
    for (const doc of clientDocs) {
      const cat = getDocCategory(doc);
      if (cat === 'guia' && doc.gst !== 'g') {
        const dueRelevant = !doc.venc || doc.venc <= endOfMonth || doc.venc < todayIsoStr;
        if (dueRelevant) {
          pendingDocuments.push({
            id: `guia-${doc.id}`,
            kind: 'guia_pendente',
            label: doc.nome,
            detail: doc.venc
              ? `Guia pendente · Vencimento ${formatDate(doc.venc)}`
              : 'Guia aguardando quitação/comprovante',
            dueDate: doc.venc,
            amount: doc.valor,
          });
        }
      } else if (cat === 'doc' && doc.venc && doc.venc <= endOfMonth) {
        const expired = doc.venc < todayIsoStr;
        pendingDocuments.push({
          id: `exp-${doc.id}`,
          kind: 'documento_vencido',
          label: doc.nome,
          detail: expired
            ? `Documento vencido em ${formatDate(doc.venc)}`
            : `Documento vence em ${formatDate(doc.venc)}`,
          dueDate: doc.venc,
        });
      }
    }

    // 3. Missing core dossier document types (only highlight if client has no docs of that type and it's a core non-multi doc)
    const existingTypeIds = new Set(clientDocs.map((d) => d.tp).filter(Boolean));
    const missingTypes = docTypes.filter((t) => !t.multi && !existingTypeIds.has(t.id));
    if (missingTypes.length > 0 && pendingDocuments.length < 12) {
      for (const mt of missingTypes.slice(0, 4)) {
        pendingDocuments.push({
          id: `missing-${client.id}-${mt.id}`,
          kind: 'dossie_faltante',
          label: mt.nome,
          detail: 'Documento ainda não enviado para o dossiê',
        });
      }
    }

    const sentLogsForMonth = history.filter(
      (h) =>
        h.clientId === client.id &&
        h.competencia === competencia &&
        h.status === 'enviado',
    );
    const lastSentLog = sentLogsForMonth[0];

    const email = String(client.email || '').trim();
    const hasPending = receivables.length > 0 || pendingDocuments.length > 0;

    summaries.push({
      clientId: client.id,
      clientName: client.nome,
      clientDoc: client.doc,
      clientEmail: email,
      hasValidEmail: isValidEmailAddress(email),
      receivables,
      receivablesTotal,
      overdueReceivablesCount,
      overdueReceivablesTotal,
      pendingDocuments,
      pendingDocsCount: pendingDocuments.length,
      hasPending,
      alreadySentForMonth: Boolean(lastSentLog),
      lastSentAtIso: lastSentLog?.sentAtIso,
    });
  }

  // Sort: clients with overdue/pending first, then by receivablesTotal desc, then alphabetically
  summaries.sort((a, b) => {
    if (a.hasPending !== b.hasPending) return a.hasPending ? -1 : 1;
    if (b.overdueReceivablesTotal !== a.overdueReceivablesTotal) {
      return b.overdueReceivablesTotal - a.overdueReceivablesTotal;
    }
    if (b.receivablesTotal !== a.receivablesTotal) {
      return b.receivablesTotal - a.receivablesTotal;
    }
    if (b.pendingDocsCount !== a.pendingDocsCount) {
      return b.pendingDocsCount - a.pendingDocsCount;
    }
    return a.clientName.localeCompare(b.clientName);
  });

  return summaries;
};

const escapeHtml = (raw: string): string =>
  String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

export const buildMonthlyPendingEmailContent = (
  summary: ClientMonthlyPendingSummary,
  provider: ProviderConfig,
  competencia: string,
): MonthlyPendingEmailContent => {
  const officeName = provider.nome || 'APEX Inteligência Empresarial';
  const compLabel = monthLabel(competencia);
  const subject = `Resumo Mensal de Pendências (${compLabel}) — ${summary.clientName} | ${officeName}`;

  const textLines: string[] = [
    `Olá, ${summary.clientName}!`,
    '',
    `Segue o resumo mensal automático de pendências referente à competência ${compLabel}, enviado por ${officeName}.`,
    '',
  ];

  if (!summary.hasPending) {
    textLines.push(
      'Parabéns! Não identificamos contas a receber em aberto nem documentos pendentes para esta competência.',
      '',
    );
  } else {
    if (summary.receivables.length > 0) {
      textLines.push(`CONTAS A RECEBER EM ABERTO (${summary.receivables.length} item(ns) — Total: ${brl(summary.receivablesTotal)}):`);
      for (const r of summary.receivables) {
        const st = r.isOverdue ? 'VENCIDO' : r.isPartial ? 'PARCIAL' : 'EM ABERTO';
        textLines.push(`- ${r.desc} | Vencimento: ${formatDate(r.venc)} | Valor: ${brl(r.remainingAmount)} [${st}]`);
      }
      if (provider.pixChave) {
        textLines.push(
          '',
          `Dados para pagamento via PIX (${provider.pixTipo || 'Chave'}): ${provider.pixChave} — Favorecido: ${provider.pixNome || provider.contador || officeName}`,
        );
      }
      textLines.push('');
    }

    if (summary.pendingDocuments.length > 0) {
      textLines.push(`DOCUMENTOS E GUIAS PENDENTES (${summary.pendingDocuments.length} item(ns)):`);
      for (const d of summary.pendingDocuments) {
        const valText = d.amount ? ` (${brl(d.amount)})` : '';
        textLines.push(`- ${d.label}${valText} — ${d.detail}`);
      }
      textLines.push('');
    }
  }

  textLines.push(
    'Caso já tenha realizado algum pagamento ou enviado algum documento, por favor desconsidere o respectivo item ou responda a este e-mail com o comprovante.',
    '',
    'Atenciosamente,',
    provider.contador ? `${provider.contador} — ${officeName}` : officeName,
    [provider.contato, provider.email].filter(Boolean).join(' · '),
  );

  const receivablesRowsHtml = summary.receivables
    .map((r) => {
      const badgeColor = r.isOverdue ? '#B03A2E' : '#8C6A12';
      const badgeBg = r.isOverdue ? '#FEF2F2' : '#FDF8EC';
      const statusText = r.isOverdue ? 'Vencido' : r.isPartial ? 'Parcial' : 'Em aberto';
      return `<tr>
        <td style="padding:8px 10px;border-bottom:1px solid #E5E9F0;font-size:13px;color:#0B1F40;">${escapeHtml(r.desc)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #E5E9F0;font-size:13px;color:#4B5A73;white-space:nowrap;">${escapeHtml(formatDate(r.venc))}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #E5E9F0;font-size:13px;font-weight:700;color:#0B1F40;text-align:right;white-space:nowrap;">${escapeHtml(brl(r.remainingAmount))}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #E5E9F0;text-align:center;white-space:nowrap;">
          <span style="display:inline-block;padding:2px 8px;border-radius:6px;font-size:11px;font-weight:700;color:${badgeColor};background:${badgeBg};">${statusText}</span>
        </td>
      </tr>`;
    })
    .join('');

  const docsRowsHtml = summary.pendingDocuments
    .map(
      (d) => `<li style="margin-bottom:6px;font-size:13px;color:#0B1F40;">
        <strong>${escapeHtml(d.label)}</strong>${d.amount ? ` (${escapeHtml(brl(d.amount))})` : ''}
        <span style="color:#4B5A73;"> — ${escapeHtml(d.detail)}</span>
      </li>`,
    )
    .join('');

  const htmlBody = `<!DOCTYPE html>
<html lang="pt-BR">
<body style="margin:0;padding:24px;background:#F4F7FA;font-family:Arial,Helvetica,sans-serif;color:#0B1F40;">
  <div style="max-width:640px;margin:0 auto;background:#FFFFFF;border:1px solid #DCE4EE;border-radius:14px;overflow:hidden;">
    <div style="background:linear-gradient(135deg,#050C14 0%,#09233B 55%,#0B4A4A 100%);padding:22px 24px;color:#FFFFFF;">
      <div style="font-size:11px;text-transform:uppercase;letter-spacing:0.08em;color:#6EE7B7;font-weight:700;">Resumo Mensal de Pendências</div>
      <div style="font-size:20px;font-weight:800;margin-top:4px;">${escapeHtml(officeName)}</div>
      <div style="font-size:12px;color:#C5D3E8;margin-top:4px;">Competência: <strong>${escapeHtml(compLabel)}</strong> · Cliente: <strong>${escapeHtml(summary.clientName)}</strong></div>
    </div>
    <div style="padding:22px 24px;">
      <p style="margin:0 0 14px;font-size:14px;line-height:1.5;">Olá, <strong>${escapeHtml(summary.clientName)}</strong>!</p>
      <p style="margin:0 0 18px;font-size:13px;line-height:1.55;color:#4B5A73;">
        Apresentamos abaixo o resumo atualizado das suas pendências financeiras e documentais referente à competência <strong>${escapeHtml(compLabel)}</strong>.
      </p>
      ${
        !summary.hasPending
          ? `<div style="padding:14px 16px;border-radius:10px;background:#ECFDF5;border:1px solid #A7F3D0;color:#065F46;font-size:13px;font-weight:700;">
              Nenhuma pendência financeira ou documental identificada para esta competência. Tudo em dia!
            </div>`
          : `
      ${
        summary.receivables.length > 0
          ? `<div style="margin-bottom:20px;">
              <div style="font-size:13px;font-weight:800;color:#0B1F40;margin-bottom:8px;">
                Contas a Receber em Aberto (${summary.receivables.length}) — Total: ${escapeHtml(brl(summary.receivablesTotal))}
              </div>
              <table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #E5E9F0;border-radius:8px;overflow:hidden;">
                <thead>
                  <tr style="background:#F8FAFD;text-align:left;font-size:11px;color:#4B5A73;text-transform:uppercase;">
                    <th style="padding:8px 10px;border-bottom:1px solid #E5E9F0;">Descrição</th>
                    <th style="padding:8px 10px;border-bottom:1px solid #E5E9F0;">Vencimento</th>
                    <th style="padding:8px 10px;border-bottom:1px solid #E5E9F0;text-align:right;">Valor</th>
                    <th style="padding:8px 10px;border-bottom:1px solid #E5E9F0;text-align:center;">Status</th>
                  </tr>
                </thead>
                <tbody>${receivablesRowsHtml}</tbody>
              </table>
              ${
                provider.pixChave
                  ? `<div style="margin-top:10px;padding:10px 12px;border-radius:8px;background:#F0FDF4;border:1px solid #BBF7D0;font-size:12px;color:#065F46;">
                      <strong>Pagamento via PIX (${escapeHtml(provider.pixTipo || 'Chave')}):</strong> ${escapeHtml(provider.pixChave)} · Favorecido: ${escapeHtml(provider.pixNome || provider.contador || officeName)}
                    </div>`
                  : ''
              }
            </div>`
          : ''
      }
      ${
        summary.pendingDocuments.length > 0
          ? `<div style="margin-bottom:20px;">
              <div style="font-size:13px;font-weight:800;color:#0B1F40;margin-bottom:8px;">
                Documentos e Guias Pendentes (${summary.pendingDocuments.length})
              </div>
              <ul style="margin:0;padding-left:18px;line-height:1.5;">${docsRowsHtml}</ul>
            </div>`
          : ''
      }`
      }
      <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#4B5A73;">
        Caso já tenha efetuado o pagamento ou enviado algum dos documentos listados acima, por favor desconsidere o item ou responda este e-mail com o comprovante.
      </p>
    </div>
    <div style="padding:14px 24px;background:#F8FAFD;border-top:1px solid #E5E9F0;font-size:12px;color:#4B5A73;">
      <strong style="color:#0B1F40;">${escapeHtml(provider.contador || officeName)}</strong>${provider.contador ? ` · ${escapeHtml(officeName)}` : ''}<br/>
      ${escapeHtml([provider.contato, provider.email, provider.cidade].filter(Boolean).join(' · '))}
    </div>
  </div>
</body>
</html>`;

  return {
    subject,
    textBody: textLines.join('\n'),
    htmlBody,
  };
};

export const appendMonthlyPendingEmailHistory = (
  current: MonthlyPendingEmailConfig | undefined,
  newLogs: MonthlyPendingEmailLogItem[],
  competencia: string,
): MonthlyPendingEmailConfig => {
  const base = normalizeMonthlyPendingEmailConfig(current);
  const anySuccess = newLogs.some((l) => l.status === 'enviado');
  return {
    ...base,
    lastSentMonth: anySuccess ? competencia : base.lastSentMonth,
    history: [...newLogs, ...(base.history || [])].slice(0, 120),
  };
};
