import {
  AppState,
  Client,
  ClientFinancialBill,
  ClientIssuedReceipt,
  HostedA1CertificateMeta,
  LedgerEntry,
  PartialSettlement,
  ProviderConfig,
  ReceiptPayerOverride,
} from '../types/apex';
import { resolveDocumentAccountant, ResolvedDocumentAccountant } from './accountants';
import { formatStructuredAddress } from './address';
import {
  applyDocumentFinalizationSignatures,
  DocumentSigningSelection,
  resolveCompanyManualSignature,
} from './documentSignaturePipeline';
import {
  resolveDocumentManualSignature,
  SigningUserProfile,
} from './userManualSignature';
import { getEntryRemainingAmount } from './finance';
import { uid } from './format';
import {
  GeneratedReceiptPdfResult,
  generateReceiptPdf,
} from './pdfReceipt';
import {
  getBillPaidAmount,
  getBillRemainingAmount,
  getBillSettlements,
} from './unifiedFinancialEngine';
import { nextClientReceiptNumber } from './quotes';
import {
  CommercialDocumentModelId,
  normalizeCommercialDocumentModelId,
  normalizeCustomAccentHex,
} from './receiptModels';
import { findSelfOfficeClient, isSelfOfficeClient } from './selfOfficeClient';

export interface SettlementReceiptContext {
  source: 'ledger' | 'portal_bill';
  direction: 'recebimento' | 'pagamento';
  receiptNumber: string;
  description: string;
  counterpartyName: string;
  amount: number;
  originalAmount: number;
  remainingAfter: number;
  date: string;
  forma: string;
  notes?: string;
  /** Name/code of the authenticated user who settled the account. */
  settledBy?: string;
  /** Exact ISO timestamp of when the settlement was recorded. */
  settledAtIso?: string;
  /** The issuing company (client company when scoped to a client, or APEX office). */
  issuerCompany?: Client | null;
  ledgerEntry?: LedgerEntry;
  portalBill?: ClientFinancialBill;
}

export function resolveNextOfficeReceiptNumber(
  state: Pick<AppState, 'rn'>,
  dateIso: string,
): { numero: string; nextRn: number } {
  const year = Number((dateIso || '').slice(0, 4)) || new Date().getFullYear();
  const nextRn = (state.rn || 0) + 1;
  return {
    numero: `${String(nextRn).padStart(4, '0')}/${year}`,
    nextRn,
  };
}

export function resolveNextPortalReceiptNumber(
  state: Pick<AppState, 'clientIssuedReceipts'> &
    Partial<Pick<AppState, 'clientFinancialBills'>>,
  clientId: string,
  dateIso: string,
): string {
  const year = Number((dateIso || '').slice(0, 4)) || new Date().getFullYear();
  const existingNums: string[] = (state.clientIssuedReceipts || [])
    .filter((r) => r.cli === clientId)
    .map((r) => r.numero);
  (state.clientFinancialBills || [])
    .filter((b) => b.cli === clientId)
    .forEach((b) => {
      if (b.reciboNumero) existingNums.push(b.reciboNumero);
      (b.baixas || []).forEach((bx) => {
        if (bx.reciboNumero) existingNums.push(bx.reciboNumero);
      });
    });
  return nextClientReceiptNumber(existingNums, year);
}

export function buildCompanyProviderConfig(
  company: Client,
  fallbackProvider: ProviderConfig,
): ProviderConfig {
  const resolvedAddr =
    company.end?.trim() ||
    (company.enderecoDetalhado ? formatStructuredAddress(company.enderecoDetalhado) : '');
  return {
    ...fallbackProvider,
    nome: company.nome,
    contador: company.assinaturaManualNome || company.nome,
    cpf: company.doc || '',
    contato: company.tel || '',
    email: company.email || '',
    endereco: resolvedAddr,
    enderecoDetalhado: company.enderecoDetalhado,
    cidade: company.enderecoDetalhado?.cidade || fallbackProvider.cidade || 'Brasil',
    pixTipo: company.pixTipo || fallbackProvider.pixTipo,
    pixChave: company.pixChave || '',
    pixNome: company.pixNome || company.nome,
    brand: company.brand,
    assinaturaManualUrl: company.assinaturaManualUrl,
    assinaturaManualNome: company.assinaturaManualNome,
    pdfFooter: fallbackProvider.pdfFooter,
  };
}

export function buildClientReceiptFromPortalBill(
  bill: ClientFinancialBill,
  client: Client,
  numero: string,
  opts: {
    date: string;
    forma: string;
    notes?: string;
    valor?: number;
  },
): ClientIssuedReceipt {
  return {
    id: uid(),
    cli: client.id,
    numero,
    pagadorNome:
      bill.contraparte?.trim() ||
      (bill.tipo === 'pagar' ? 'Fornecedor / Beneficiário' : 'Cliente / Pagador'),
    documentoRef: bill.documentoRef,
    competencia: (opts.date || bill.vencimento || '').slice(0, 7) || undefined,
    descricao: bill.descricao,
    valor: opts.valor ?? bill.valor,
    data: opts.date,
    forma: opts.forma || bill.formaPagamento || 'Pix',
    pixTipo: client.pixTipo,
    pixChave: client.pixChave,
    observacoes: opts.notes?.trim() || bill.observacoes?.trim() || undefined,
    criadoEm: Date.now(),
  };
}

export function resolveReceiptModelAndAccent(state: AppState): {
  modelId: CommercialDocumentModelId;
  customAccentHex: string | undefined;
} {
  return {
    modelId: normalizeCommercialDocumentModelId(
      state.config.prest.receiptModel ?? state.config.prest.pdfTheme,
      'padrao',
    ),
    customAccentHex: normalizeCustomAccentHex(state.config.prest.receiptAccentColor),
  };
}

export async function generateSettlementReceiptPdf(
  state: AppState,
  ctx: SettlementReceiptContext,
): Promise<GeneratedReceiptPdfResult> {
  const { modelId, customAccentHex } = resolveReceiptModelAndAccent(state);
  const selfOffice = findSelfOfficeClient(state.c);
  const isPortal = ctx.source === 'portal_bill' && Boolean(ctx.portalBill && ctx.issuerCompany);

  if (isPortal && ctx.portalBill && ctx.issuerCompany) {
    const company = ctx.issuerCompany;
    const isSelf = isSelfOfficeClient(company);
    const provider = isSelf
      ? {
          ...state.config.prest,
          assinaturaManualUrl:
            company.assinaturaManualUrl || state.config.prest.assinaturaManualUrl,
          assinaturaManualNome:
            company.assinaturaManualNome || state.config.prest.assinaturaManualNome,
        }
      : buildCompanyProviderConfig(company, state.config.prest);

    const accountant: ResolvedDocumentAccountant = isSelf
      ? resolveDocumentAccountant(state)
      : {
          id: company.id,
          nome: company.assinaturaManualNome || company.nome,
          cpf: company.doc || '',
          crc: '',
          cargo: 'Responsável pela emissão',
          email: company.email || '',
          telefone: company.tel || '',
        };

    const counterpartyOverride: ReceiptPayerOverride = {
      nome:
        ctx.counterpartyName ||
        ctx.portalBill.contraparte?.trim() ||
        (ctx.direction === 'pagamento' ? 'Fornecedor / Beneficiário' : 'Cliente / Pagador'),
    };

    const pseudoEntry: LedgerEntry = {
      id: ctx.portalBill.id,
      tipo: ctx.direction === 'pagamento' ? 'p' : 'r',
      desc: ctx.description,
      valor: ctx.originalAmount,
      venc: ctx.portalBill.vencimento,
      pago: ctx.date,
      forma: ctx.forma,
      documentoRef: ctx.portalBill.documentoRef,
      competencia: (ctx.date || ctx.portalBill.vencimento || '').slice(0, 7) || undefined,
      rnum: ctx.receiptNumber,
      robs: ctx.notes,
      avulsoPagador: counterpartyOverride,
    };

    return generateReceiptPdf(
      pseudoEntry,
      undefined,
      provider,
      ctx.receiptNumber,
      {
        amount: ctx.amount,
        date: ctx.date,
        forma: ctx.forma,
        notes: ctx.notes,
        remainingAfter: ctx.remainingAfter,
        variant: modelId,
        customAccentHex,
        avulsoPayer: counterpartyOverride,
        direction: ctx.direction,
        settledBy: ctx.settledBy,
      },
      accountant,
    );
  }

  // Admin LedgerEntry (Contas a Receber or Contas a Pagar)
  const entry = ctx.ledgerEntry;
  if (!entry) {
    throw new Error('Lançamento de origem não informado para geração do recibo.');
  }

  if (ctx.direction === 'pagamento') {
    const ownerCompany =
      (entry.cli ? state.c.find((c) => c.id === entry.cli) : undefined) ||
      ctx.issuerCompany ||
      selfOffice ||
      undefined;
    const isSelf = !ownerCompany || isSelfOfficeClient(ownerCompany);

    const provider =
      ownerCompany && !isSelf
        ? buildCompanyProviderConfig(ownerCompany, state.config.prest)
        : state.config.prest;

    const accountant: ResolvedDocumentAccountant =
      ownerCompany && !isSelf
        ? {
            id: ownerCompany.id,
            nome: ownerCompany.assinaturaManualNome || ownerCompany.nome,
            cpf: ownerCompany.doc || '',
            crc: '',
            cargo: 'Responsável financeiro',
            email: ownerCompany.email || '',
            telefone: ownerCompany.tel || '',
          }
        : resolveDocumentAccountant(state);

    const supplierOverride: ReceiptPayerOverride = {
      nome:
        ctx.counterpartyName ||
        entry.forn?.trim() ||
        'Fornecedor / Beneficiário',
    };

    return generateReceiptPdf(
      entry,
      undefined,
      provider,
      ctx.receiptNumber,
      {
        amount: ctx.amount,
        date: ctx.date,
        forma: ctx.forma,
        notes: ctx.notes,
        remainingAfter: ctx.remainingAfter,
        variant: modelId,
        customAccentHex,
        avulsoPayer: supplierOverride,
        direction: 'pagamento',
        settledBy: ctx.settledBy,
      },
      accountant,
    );
  }

  // Contas a Receber (Office receiving from client or avulso payer)
  const cli = entry.cli ? state.c.find((c) => c.id === entry.cli) : undefined;
  const accountant = resolveDocumentAccountant(state);
  return generateReceiptPdf(
    entry,
    cli,
    state.config.prest,
    ctx.receiptNumber,
    {
      amount: ctx.amount,
      date: ctx.date,
      forma: ctx.forma,
      pixTipo: entry.pixTipo,
      pixChave: entry.pixChave,
      notes: ctx.notes,
      remainingAfter: ctx.remainingAfter,
      variant: modelId,
      customAccentHex,
      avulsoPayer: entry.avulsoPagador,
      direction: 'recebimento',
      settledBy: ctx.settledBy,
    },
    accountant,
  );
}

export async function finalizeSettlementReceiptWithSignatures(params: {
  state: AppState;
  ctx: SettlementReceiptContext;
  selection: DocumentSigningSelection;
  hostedCerts: HostedA1CertificateMeta[];
  signingUser?: SigningUserProfile | null;
  isInternalOfficeUser?: boolean;
}): Promise<{
  blob: Blob;
  filename: string;
  signedManually: boolean;
  signedDigitally: boolean;
  digitalWarning?: string;
  manualSignatureSource?: 'user' | 'company' | 'office';
  manualSignerName?: string;
}> {
  const pdf = await generateSettlementReceiptPdf(params.state, params.ctx);
  const { selection, state, ctx, hostedCerts } = params;

  if (!selection.useManualSignature && !selection.useDigitalCertificate) {
    return {
      blob: pdf.blob,
      filename: pdf.filename,
      signedManually: false,
      signedDigitally: false,
    };
  }

  const signingCompany = ctx.issuerCompany || undefined;
  const resolved = resolveDocumentManualSignature({
    currentUser: params.signingUser,
    company: signingCompany,
    provider: state.config.prest,
    isInternalOfficeUser: params.isInternalOfficeUser,
    preferredScope: selection.manualSignatureScope,
  });
  const resolvedManual =
    resolved.active ||
    (selection.manualSignatureScope === 'user'
      ? null
      : resolveCompanyManualSignature(signingCompany, state.config.prest));
  const selectedCert =
    hostedCerts.find((c) => c.id === selection.certificateId) || hostedCerts[0] || null;

  const result = await applyDocumentFinalizationSignatures({
    pdfBlob: pdf.blob,
    filename: pdf.filename,
    useManualSignature: selection.useManualSignature,
    manualSignature: resolvedManual,
    manualPlacement: pdf.manualSignaturePlacement,
    manualBackgroundRgb: pdf.backgroundRgb,
    useDigitalCertificate: selection.useDigitalCertificate,
    digitalPlacement: pdf.digitalSignaturePlacement,
    certificateId: selection.certificateId || selectedCert?.id,
    selectedCertificate: selectedCert,
    signerName:
      resolvedManual?.signerName ||
      signingCompany?.assinaturaManualNome ||
      signingCompany?.nome ||
      state.config.prest.contador ||
      state.config.prest.nome,
    signerDoc: resolvedManual?.signerDoc || signingCompany?.doc || state.config.prest.cpf,
    location: state.config.prest.cidade || 'Brasil',
  });

  return {
    ...result,
    manualSignatureSource: result.signedManually ? resolvedManual?.source : undefined,
    manualSignerName: result.signedManually ? resolvedManual?.signerName : undefined,
  };
}

export function buildSettlementReceiptContextFromLedger(
  state: AppState,
  entry: LedgerEntry,
  settlement?: PartialSettlement,
  fallbackNumber?: string,
): SettlementReceiptContext {
  const isPayable = entry.tipo === 'p';
  const ownerCompany = isPayable
    ? (entry.cli ? state.c.find((c) => c.id === entry.cli) : null) ||
      findSelfOfficeClient(state.c)
    : findSelfOfficeClient(state.c);
  const payerClient = !isPayable && entry.cli ? state.c.find((c) => c.id === entry.cli) : undefined;
  const counterpartyName = isPayable
    ? entry.forn?.trim() || 'Fornecedor / Beneficiário'
    : payerClient?.nome || entry.avulsoPagador?.nome || 'Pagador avulso';

  const effectiveDate = settlement?.data || entry.pago || new Date().toISOString().slice(0, 10);
  const effectiveAmount = settlement?.valor ?? entry.valor;
  const remainingAfter = getEntryRemainingAmount(entry);
  const receiptNumber =
    settlement?.rnum ||
    entry.rnum ||
    fallbackNumber ||
    `${String(state.rn || 1).padStart(4, '0')}/${effectiveDate.slice(0, 4) || new Date().getFullYear()}`;

  return {
    source: 'ledger',
    direction: isPayable ? 'pagamento' : 'recebimento',
    receiptNumber,
    description: entry.desc,
    counterpartyName,
    amount: effectiveAmount,
    originalAmount: entry.valor,
    remainingAfter,
    date: effectiveDate,
    forma: settlement?.forma || entry.forma || 'Pix',
    notes: settlement?.robs || entry.robs,
    settledBy: settlement?.baixadoPor || entry.baixadoPor,
    settledAtIso: settlement?.baixadoEmIso || entry.baixadoEmIso,
    issuerCompany: ownerCompany,
    ledgerEntry: entry,
  };
}

export function buildSettlementReceiptContextFromPortalBill(
  state: AppState,
  bill: ClientFinancialBill,
  client: Client,
  opts?: {
    date?: string;
    forma?: string;
    notes?: string;
    receiptNumber?: string;
    settledBy?: string;
    settledAtIso?: string;
    amount?: number;
    originalAmount?: number;
    remainingAfter?: number;
  },
): SettlementReceiptContext {
  const settlements = getBillSettlements(bill);
  const lastSettlement = settlements[settlements.length - 1];
  const paidAmt = getBillPaidAmount(bill);
  const remAmt = getBillRemainingAmount(bill);
  const effectiveDate =
    opts?.date || lastSettlement?.data || bill.pagoEm || new Date().toISOString().slice(0, 10);
  const receiptNumber =
    opts?.receiptNumber ||
    lastSettlement?.reciboNumero ||
    bill.reciboNumero ||
    resolveNextPortalReceiptNumber(state, client.id, effectiveDate);

  const effectiveAmount =
    opts?.amount !== undefined
      ? opts.amount
      : paidAmt > 0
        ? paidAmt
        : bill.valor;
  const effectiveOriginal = opts?.originalAmount ?? bill.valor;
  const effectiveRemaining =
    opts?.remainingAfter !== undefined ? opts.remainingAfter : remAmt;

  return {
    source: 'portal_bill',
    direction: bill.tipo === 'pagar' ? 'pagamento' : 'recebimento',
    receiptNumber,
    description: bill.descricao,
    counterpartyName:
      bill.contraparte?.trim() ||
      (bill.tipo === 'pagar' ? 'Fornecedor / Beneficiário' : 'Cliente / Pagador'),
    amount: effectiveAmount,
    originalAmount: effectiveOriginal,
    remainingAfter: effectiveRemaining,
    date: effectiveDate,
    forma: opts?.forma || lastSettlement?.forma || bill.formaPagamento || 'Pix',
    notes: opts?.notes ?? lastSettlement?.obs ?? bill.observacoes,
    settledBy: opts?.settledBy || lastSettlement?.baixadoPor || bill.baixadoPor,
    settledAtIso: opts?.settledAtIso || lastSettlement?.baixadoEmIso || bill.baixadoEmIso,
    issuerCompany: client,
    portalBill: bill,
  };
}
