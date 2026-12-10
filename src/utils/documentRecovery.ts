import { jsPDF } from 'jspdf';
import {
  AppState,
  ClientUploadItem,
  DocumentItem,
  HrAttachment,
} from '../types/apex';
import { resolveDocumentAccountant } from './accountants';
import { buildContractDocument, getContractTemplateMeta } from './contractTemplates';
import { generateContractPdf } from './contractGeneratorPdf';
import { generateDigitalSignatureAuditPdf } from './digitalSignaturePdf';
import { getClientName, getDocCategory } from './finance';
import { brl, formatDate, formatReference, todayIso } from './format';
import { stampPdfFooterOnAllPages } from './pdfFooter';
import { generateReceiptPdf } from './pdfReceipt';
import { generateClientIssuedReceiptPdf, generateCommercialQuotePdf } from './quotePdf';
import {
  cacheBlobInMemory,
  ResolvedBlobResource,
  resolveStoredBlob,
  storeUploadedBlob,
  triggerDownload,
} from './storage';

export interface RecoverableDocumentRef {
  name: string;
  url?: string;
  aid?: string;
  blob?: Blob;
  docId?: string;
  driveWebViewLink?: string;
}

export interface RecoveredBlobResource extends ResolvedBlobResource {
  effectiveName: string;
  recoveredSource?: 'contract' | 'contract_audit' | 'quote' | 'receipt' | 'registry_mirror';
  recoveredNotice?: string;
  driveWebViewLink?: string;
}

const normalizeCmp = (raw?: string): string =>
  String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

const findMatchedRegistryRecord = (
  state: AppState,
  target: RecoverableDocumentRef,
): {
  doc?: DocumentItem;
  upload?: ClientUploadItem;
  hrAtt?: { att: HrAttachment; contextLabel: string; clientId?: string };
} => {
  const doc = (state.d || []).find(
    (d) =>
      (target.docId && d.id === target.docId) ||
      (target.aid && d.aid === target.aid) ||
      (target.name && d.nome === target.name && (!target.url || d.url === target.url)),
  );
  if (doc) return { doc };

  const upload = (state.clientUploads || []).find(
    (u) =>
      (target.docId && u.id === target.docId) ||
      (target.aid && u.aid === target.aid) ||
      (target.name && u.n === target.name),
  );
  if (upload) return { upload };

  for (const emp of state.hrEmployees || []) {
    const found = (emp.documentos || []).find(
      (a) => (target.aid && a.aid === target.aid) || (target.name && a.nome === target.name),
    );
    if (found) {
      return {
        hrAtt: {
          att: found,
          contextLabel: `Colaborador: ${emp.nome} (${emp.cargo})`,
          clientId: emp.cli,
        },
      };
    }
  }

  for (const req of state.hrRequests || []) {
    const found = (req.anexos || []).find(
      (a) => (target.aid && a.aid === target.aid) || (target.name && a.nome === target.name),
    );
    if (found) {
      return {
        hrAtt: {
          att: found,
          contextLabel: `Solicitação DP: ${req.tipo} — ${req.funcionarioNome}`,
          clientId: req.cli,
        },
      };
    }
  }

  for (const pay of state.hrPayrolls || []) {
    const matchedPay =
      (target.aid && pay.aid === target.aid) ||
      (target.docId && pay.id === target.docId) ||
      (target.name && pay.nome === target.name);
    if (matchedPay) {
      return {
        hrAtt: {
          att: {
            id: pay.id,
            nome: pay.nome,
            categoria: 'Folha Mensal',
            aid: pay.aid,
            url: pay.url,
            tam: pay.tam,
            enviadoPor: pay.enviadoPor,
            data: pay.data,
            driveFileId: pay.driveFileId,
            driveWebViewLink: pay.driveWebViewLink,
          },
          contextLabel: `Folha de Pagamento: ${pay.titulo} (${formatReference(pay.competencia)})`,
          clientId: pay.cli,
        },
      };
    }
  }

  return {};
};

const ensurePdfFilename = (rawName: string): string => {
  const trimmed = String(rawName || 'documento-recuperado').trim();
  if (/\.pdf$/i.test(trimmed)) return trimmed;
  const withoutExt = trimmed.replace(/\.[^.]{1,6}$/, '');
  return `${withoutExt || 'documento'}-comprovante.pdf`;
};

const buildRegistryMirrorPdf = (
  state: AppState,
  info: {
    title: string;
    categoryLabel: string;
    clientName: string;
    clientDoc?: string;
    dateIso?: string;
    reference?: string;
    dueDateIso?: string;
    amount?: number;
    statusLabel?: string;
    description?: string;
    fileName: string;
    driveWebViewLink?: string;
  },
): { blob: Blob; filename: string } => {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageWidth = 210;
  const margin = 15;
  const contentW = pageWidth - margin * 2;
  const provider = state.config.prest;

  doc.setFillColor(11, 31, 64);
  doc.rect(0, 0, pageWidth, 2.5, 'F');
  doc.setFillColor(212, 164, 55);
  doc.rect(0, 2.5, pageWidth, 0.8, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(11, 31, 64);
  doc.text('COMPROVANTE DE REGISTRO DOCUMENTAL', margin, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(75, 90, 115);
  doc.text(
    `${provider.nome} · Emitido em ${formatDate(todayIso())}`,
    margin,
    22,
  );

  doc.setDrawColor(216, 226, 234);
  doc.setLineWidth(0.35);
  doc.line(margin, 26, pageWidth - margin, 26);

  // Notice banner
  doc.setFillColor(254, 249, 235);
  doc.setDrawColor(212, 164, 55);
  doc.roundedRect(margin, 31, contentW, 18, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.3);
  doc.setTextColor(140, 106, 18);
  doc.text('Espelho recuperado dos dados salvos no sistema', margin + 4, 37.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(92, 72, 22);
  const noticeLines = doc.splitTextToSize(
    'O arquivo binário original não estava mais no cache local deste navegador. Este PDF consolida os metadados oficiais preservados no lançamento anterior para consulta, conferência e arquivamento.',
    contentW - 8,
  );
  doc.text(noticeLines, margin + 4, 42.8);

  let y = 57;
  const drawRow = (label: string, value: string) => {
    doc.setFillColor(247, 250, 253);
    doc.setDrawColor(224, 228, 236);
    doc.rect(margin, y, 52, 8.5, 'FD');
    doc.setFillColor(255, 255, 255);
    doc.rect(margin + 52, y, contentW - 52, 8.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(71, 88, 108);
    doc.text(label, margin + 3, y + 5.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    const valLines = doc.splitTextToSize(value || '—', contentW - 58);
    doc.text(valLines[0] || '—', margin + 55, y + 5.5);
    y += 8.5;
  };

  drawRow('Documento / Arquivo', info.fileName);
  drawRow('Tipo / Categoria', info.categoryLabel);
  drawRow('Empresa / Cliente', info.clientName);
  if (info.clientDoc) drawRow('CNPJ / CPF', info.clientDoc);
  drawRow('Data de lançamento', info.dateIso ? formatDate(info.dateIso) : '—');
  if (info.reference) drawRow('Competência / Validade', formatReference(info.reference));
  if (info.dueDateIso) drawRow('Vencimento', formatDate(info.dueDateIso));
  if (typeof info.amount === 'number' && info.amount > 0) {
    drawRow('Valor registrado', brl(info.amount).replace(/\u00a0/g, ' '));
  }
  if (info.statusLabel) drawRow('Situação', info.statusLabel);

  if (info.description) {
    y += 5;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(11, 31, 64);
    doc.text('Observações / Descrição do Lançamento', margin, y);
    y += 4;
    doc.setFillColor(247, 250, 253);
    doc.setDrawColor(216, 226, 234);
    const descLines = doc.splitTextToSize(info.description, contentW - 8);
    const boxH = Math.max(14, descLines.length * 4.5 + 7);
    doc.roundedRect(margin, y, contentW, boxH, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(30, 41, 59);
    doc.text(descLines, margin + 4, y + 5.5);
    y += boxH + 4;
  }

  if (info.driveWebViewLink) {
    y += 3;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(14, 122, 84);
    doc.text('Cópia sincronizada no Google Drive:', margin, y);
    y += 4.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(37, 99, 235);
    const linkLines = doc.splitTextToSize(info.driveWebViewLink, contentW);
    doc.text(linkLines, margin, y);
  }

  stampPdfFooterOnAllPages(doc, provider, {
    margin,
    fallbackLeft: `${provider.nome} · Espelho Cadastral do Lançamento`,
    borderColor: [216, 226, 234],
    textColor: [71, 88, 108],
  });

  return {
    blob: doc.output('blob'),
    filename: ensurePdfFilename(info.fileName),
  };
};

/**
 * Resolves a stored file from memory, IndexedDB, inline data URL, or live URL.
 * When a previously launched record lost its browser-local cache (e.g. expired blob: URL
 * from an earlier session or backup import), automatically reconstructs the official PDF
 * for contracts, quotes, and receipts, or generates a branded registry proof PDF for
 * archived documents/guides/uploads so viewing and downloading never fail silently.
 */
export const resolveOrRecoverDocument = async (
  state: AppState | undefined,
  target: RecoverableDocumentRef,
): Promise<RecoveredBlobResource | null> => {
  // 0. Direct in-memory Blob passed by caller (zero extra fetch/leak)
  if (target.blob && target.blob.size > 0) {
    if (target.aid) cacheBlobInMemory(target.aid, target.blob);
    return {
      blob: target.blob,
      objectUrl: URL.createObjectURL(target.blob),
      revoke: true,
      mimeType: target.blob.type || '',
      effectiveName: target.name,
      driveWebViewLink: target.driveWebViewLink,
    };
  }

  // 1. Standard resolution (memory -> IndexedDB -> data: URL -> live URL)
  const direct = await resolveStoredBlob(target.aid, target.url);
  if (direct) {
    const matched = state ? findMatchedRegistryRecord(state, target) : {};
    const driveLink =
      target.driveWebViewLink ||
      matched.doc?.driveWebViewLink ||
      matched.upload?.driveWebViewLink ||
      matched.hrAtt?.att.driveWebViewLink;
    return {
      ...direct,
      effectiveName: target.name,
      driveWebViewLink: driveLink,
    };
  }

  if (!state) return null;

  const matched = findMatchedRegistryRecord(state, target);
  const matchedDoc = matched.doc;
  const matchedUpload = matched.upload;
  const matchedHr = matched.hrAtt;
  const driveLink =
    target.driveWebViewLink ||
    matchedDoc?.driveWebViewLink ||
    matchedUpload?.driveWebViewLink ||
    matchedHr?.att.driveWebViewLink;

  const targetNameNorm = normalizeCmp(target.name);
  const targetDescNorm = normalizeCmp(matchedDoc?.desc);

  // 2. Auto-regenerate Generated Contract or Digital Signature Audit PDF
  const matchedContract = (state.generatedContracts || []).find((c) => {
    if (matchedDoc?.id && c.docId === matchedDoc.id) return true;
    if (matchedDoc?.id && c.assinaturaDigital?.auditDocId === matchedDoc.id) return true;
    if (target.docId && (c.docId === target.docId || c.assinaturaDigital?.auditDocId === target.docId)) {
      return true;
    }
    const numNorm = normalizeCmp(c.numero);
    return Boolean(numNorm && (targetNameNorm.includes(numNorm) || targetDescNorm.includes(numNorm)));
  });

  if (matchedContract) {
    const isAudit =
      (matchedDoc?.id && matchedContract.assinaturaDigital?.auditDocId === matchedDoc.id) ||
      targetNameNorm.includes('auditoria') ||
      targetNameNorm.includes('certificado-assinatura');

    if (isAudit && matchedContract.assinaturaDigital) {
      const client = state.c.find((c) => c.id === matchedContract.clientId);
      const regenerated = await generateDigitalSignatureAuditPdf({
        provider: state.config.prest,
        contractRef: matchedContract.numero,
        contractTitle: matchedContract.titulo || getContractTemplateMeta(matchedContract.template).label,
        clientName: matchedContract.clientName,
        clientDoc: client?.doc || matchedContract.formData?.cnpj,
        record: matchedContract.assinaturaDigital,
      });
      if (target.aid) void storeUploadedBlob(target.aid, regenerated.blob);
      return {
        blob: regenerated.blob,
        objectUrl: URL.createObjectURL(regenerated.blob),
        revoke: true,
        mimeType: 'application/pdf',
        effectiveName: regenerated.filename,
        recoveredSource: 'contract_audit',
        recoveredNotice: 'Certificado de auditoria da assinatura regenerado automaticamente a partir do registro salvo.',
        driveWebViewLink: driveLink,
      };
    }

    if (matchedContract.formData) {
      const accountant = resolveDocumentAccountant(state, matchedContract.accountantId);
      const builtDoc = buildContractDocument(
        matchedContract.formData,
        accountant,
        state.config.prest,
        matchedContract.numero,
      );
      const regenerated = await generateContractPdf(
        builtDoc,
        accountant,
        state.config.prest,
        matchedContract.status === 'assinado'
          ? {
              signedBy: matchedContract.assinanteCliente,
              signedAt: matchedContract.assinadoPorClienteEm || matchedContract.assinadoPorContadorEm,
              signedTimestampIso: matchedContract.assinaturaDigital?.assinadoEmIso,
              signerIp: matchedContract.assinaturaDigital?.signatarioIp,
              protocolo: matchedContract.assinaturaDigital?.protocolo,
              hashSha256: matchedContract.assinaturaDigital?.hashSha256,
            }
          : undefined,
      );
      if (target.aid) void storeUploadedBlob(target.aid, regenerated.blob);
      return {
        blob: regenerated.blob,
        objectUrl: URL.createObjectURL(regenerated.blob),
        revoke: true,
        mimeType: 'application/pdf',
        effectiveName: regenerated.filename,
        recoveredSource: 'contract',
        recoveredNotice: 'PDF oficial do contrato regenerado automaticamente a partir do registro salvo.',
        driveWebViewLink: driveLink,
      };
    }
  }

  // 3. Auto-regenerate Commercial Quote PDF
  const matchedQuote = (state.quotes || []).find((q) => {
    if (matchedDoc?.id && q.docAreaClienteId === matchedDoc.id) return true;
    if (target.docId && q.docAreaClienteId === target.docId) return true;
    const numNorm = normalizeCmp(q.numero);
    return Boolean(numNorm && (targetNameNorm.includes(numNorm) || targetDescNorm.includes(numNorm)));
  });

  if (matchedQuote) {
    const issuerClient = matchedQuote.issuerClientId
      ? state.c.find((c) => c.id === matchedQuote.issuerClientId)
      : undefined;
    const accountant = issuerClient ? undefined : resolveDocumentAccountant(state);
    const regenerated = await generateCommercialQuotePdf(matchedQuote, state.config.prest, {
      issuerClient,
      accountant,
      variant: state.config.prest.pdfTheme,
    });
    if (target.aid) void storeUploadedBlob(target.aid, regenerated.blob);
    return {
      blob: regenerated.blob,
      objectUrl: URL.createObjectURL(regenerated.blob),
      revoke: true,
      mimeType: 'application/pdf',
      effectiveName: regenerated.filename,
      recoveredSource: 'quote',
      recoveredNotice: 'PDF oficial do orçamento regenerado automaticamente a partir do registro salvo.',
      driveWebViewLink: driveLink,
    };
  }

  // 4. Auto-regenerate Receipt PDF (Client-issued or Office ledger receipt)
  const matchedClientReceipt = (state.clientIssuedReceipts || []).find((r) => {
    const numNorm = normalizeCmp(r.numero);
    return Boolean(numNorm && (targetNameNorm.includes(numNorm) || targetDescNorm.includes(numNorm)));
  });

  if (matchedClientReceipt) {
    const issuerClient = state.c.find((c) => c.id === matchedClientReceipt.cli);
    if (issuerClient) {
      const regenerated = await generateClientIssuedReceiptPdf(
        matchedClientReceipt,
        issuerClient,
        state.config.prest,
        state.config.prest.pdfTheme,
      );
      if (target.aid) void storeUploadedBlob(target.aid, regenerated.blob);
      return {
        blob: regenerated.blob,
        objectUrl: URL.createObjectURL(regenerated.blob),
        revoke: true,
        mimeType: 'application/pdf',
        effectiveName: regenerated.filename,
        recoveredSource: 'receipt',
        recoveredNotice: 'Recibo oficial regenerado automaticamente a partir do lançamento salvo.',
        driveWebViewLink: driveLink,
      };
    }
  }

  const matchedLedgerReceipt = (state.l || []).find((entry) => {
    if (entry.tipo !== 'r') return false;
    const rnumNorm = normalizeCmp(entry.rnum);
    if (rnumNorm && (targetNameNorm.includes(rnumNorm) || targetDescNorm.includes(rnumNorm))) {
      return true;
    }
    return (entry.baixas || []).some((b) => {
      const bNum = normalizeCmp(b.rnum);
      return Boolean(bNum && (targetNameNorm.includes(bNum) || targetDescNorm.includes(bNum)));
    });
  });

  if (matchedLedgerReceipt && (matchedDoc ? getDocCategory(matchedDoc) === 'recibo' : targetNameNorm.includes('recibo'))) {
    const cli = matchedLedgerReceipt.cli
      ? state.c.find((c) => c.id === matchedLedgerReceipt.cli)
      : undefined;
    const accountant = resolveDocumentAccountant(state);
    const rnum =
      matchedLedgerReceipt.rnum ||
      matchedLedgerReceipt.baixas?.find((b) => b.rnum)?.rnum ||
      `REC-${matchedLedgerReceipt.id.slice(0, 6)}`;
    const generated = await generateReceiptPdf(
      matchedLedgerReceipt,
      cli,
      state.config.prest,
      rnum,
      {
        amount: matchedLedgerReceipt.valor,
        date: matchedLedgerReceipt.pago || matchedLedgerReceipt.venc,
        forma: matchedLedgerReceipt.forma || undefined,
        notes: matchedLedgerReceipt.robs,
        variant: state.config.prest.pdfTheme,
        avulsoPayer: matchedLedgerReceipt.avulsoPagador,
      },
      accountant,
    );
    if (target.aid) void storeUploadedBlob(target.aid, generated.blob);
    return {
      blob: generated.blob,
      objectUrl: URL.createObjectURL(generated.blob),
      revoke: true,
      mimeType: 'application/pdf',
      effectiveName: generated.filename,
      recoveredSource: 'receipt',
      recoveredNotice: 'Recibo oficial regenerado automaticamente a partir da baixa financeira salva.',
      driveWebViewLink: driveLink,
    };
  }

  // 5. Registry proof PDF fallback for archived documents, guides, client uploads, or HR attachments
  if (matchedDoc) {
    const cli = state.c.find((c) => c.id === matchedDoc.cli);
    const cat = getDocCategory(matchedDoc);
    const docTypeName =
      (state.tp || []).find((t) => t.id === matchedDoc.tp)?.nome ||
      (cat === 'guia' ? 'Guia de Imposto' : cat === 'recibo' ? 'Recibo' : 'Documento Arquivado');
    const statusLabel =
      cat === 'guia'
        ? matchedDoc.gst === 'g'
          ? 'Paga / Quitada'
          : matchedDoc.venc && matchedDoc.venc < todayIso()
            ? 'Vencida / Pendente'
            : 'Em aberto'
        : matchedDoc.conferencia === 'conferido'
          ? 'Conferido pelo contador'
          : 'Registrado no sistema';

    const mirror = buildRegistryMirrorPdf(state, {
      title: matchedDoc.nome,
      categoryLabel: `${cat === 'guia' ? 'Guia Fiscal' : cat === 'recibo' ? 'Recibo' : 'Documento'} · ${docTypeName}`,
      clientName: cli?.nome || getClientName(state.c, matchedDoc.cli),
      clientDoc: cli?.doc,
      dateIso: matchedDoc.data,
      reference: matchedDoc.ref,
      dueDateIso: matchedDoc.venc,
      amount: matchedDoc.valor,
      statusLabel,
      description: matchedDoc.desc,
      fileName: matchedDoc.nome,
      driveWebViewLink: driveLink,
    });
    return {
      blob: mirror.blob,
      objectUrl: URL.createObjectURL(mirror.blob),
      revoke: true,
      mimeType: 'application/pdf',
      effectiveName: mirror.filename,
      recoveredSource: 'registry_mirror',
      recoveredNotice:
        'O arquivo original não está mais no cache local deste navegador. Exibindo o comprovante com os dados salvos deste lançamento.',
      driveWebViewLink: driveLink,
    };
  }

  if (matchedUpload) {
    const cli = state.c.find((c) => c.id === matchedUpload.cli);
    const docTypeName =
      (state.tp || []).find((t) => t.id === matchedUpload.tp)?.nome || 'Envio pelo Portal do Cliente';
    const mirror = buildRegistryMirrorPdf(state, {
      title: matchedUpload.n,
      categoryLabel: `Envio do Cliente · ${docTypeName}`,
      clientName: cli?.nome || getClientName(state.c, matchedUpload.cli),
      clientDoc: cli?.doc,
      dateIso: matchedUpload.dt,
      statusLabel:
        matchedUpload.conferencia === 'conferido' ? 'Conferido pelo escritório' : 'Recebido pelo portal',
      description:
        matchedUpload.observacaoConferencia ||
        `Enviado por: ${matchedUpload.enviadoPor || cli?.nome || 'Cliente'}`,
      fileName: matchedUpload.n,
      driveWebViewLink: driveLink,
    });
    return {
      blob: mirror.blob,
      objectUrl: URL.createObjectURL(mirror.blob),
      revoke: true,
      mimeType: 'application/pdf',
      effectiveName: mirror.filename,
      recoveredSource: 'registry_mirror',
      recoveredNotice:
        'O anexo original enviado anteriormente não está mais no cache local. Exibindo o espelho de protocolo salvo.',
      driveWebViewLink: driveLink,
    };
  }

  if (matchedHr) {
    const cli = matchedHr.clientId ? state.c.find((c) => c.id === matchedHr.clientId) : undefined;
    const mirror = buildRegistryMirrorPdf(state, {
      title: matchedHr.att.nome,
      categoryLabel: 'Departamento Pessoal · Anexo',
      clientName: cli?.nome || state.config.prest.nome,
      clientDoc: cli?.doc,
      dateIso: matchedHr.att.data,
      statusLabel: 'Registrado em Departamento Pessoal',
      description: matchedHr.contextLabel,
      fileName: matchedHr.att.nome,
      driveWebViewLink: driveLink,
    });
    return {
      blob: mirror.blob,
      objectUrl: URL.createObjectURL(mirror.blob),
      revoke: true,
      mimeType: 'application/pdf',
      effectiveName: mirror.filename,
      recoveredSource: 'registry_mirror',
      recoveredNotice:
        'O anexo original não está mais no cache local deste navegador. Exibindo o comprovante com os dados salvos no Departamento Pessoal.',
      driveWebViewLink: driveLink,
    };
  }

  return null;
};

export const downloadDocumentWithRecovery = async (
  state: AppState | undefined,
  target: RecoverableDocumentRef,
): Promise<{
  filename: string;
  effectiveName: string;
  recovered: boolean;
  recoveredSource?: RecoveredBlobResource['recoveredSource'];
  recoveredNotice?: string;
}> => {
  const resolved = await resolveOrRecoverDocument(state, target);
  if (!resolved) {
    throw new Error('Arquivo indisponível no cache local. Reenvie o documento para disponibilizar o download.');
  }
  const effectiveName = resolved.effectiveName || target.name;
  try {
    await triggerDownload(effectiveName, resolved.blob);
    return {
      filename: effectiveName,
      effectiveName,
      recovered: Boolean(resolved.recoveredSource),
      recoveredSource: resolved.recoveredSource,
      recoveredNotice: resolved.recoveredNotice,
    };
  } finally {
    if (resolved.revoke && resolved.objectUrl) {
      try {
        URL.revokeObjectURL(resolved.objectUrl);
      } catch {
        // Ignore
      }
    }
  }
};
