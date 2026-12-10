import {
  AppState,
  BookkeepingEntry,
  Client,
  ClientFinancialBill,
  Contract,
  LedgerEntry,
  PartialSettlement,
} from '../types/apex';
import { findSelfOfficeClient, isSelfOfficeClient, SELF_OFFICE_CLIENT_ID } from './selfOfficeClient';
import { isIntercompanyEntry } from './intercompany';
import {
  applyEntrySettlement,
  getEntryPaidAmount,
  getEntryRealizedEntries,
  getEntryRemainingAmount,
  roundCurrency,
} from './finance';
import { dueDate, todayIso, uid } from './format';

export const SYNCED_RECEIVABLE_BK_PREFIX = 'bk-rec-';
export const SYNCED_PAYABLE_BK_PREFIX = 'bk-pay-';
export const SYNCED_CLIENT_APEX_PAYABLE_BK_PREFIX = 'bk-cli-ap-';
export const INTERCOMPANY_PAYABLE_PREFIX = 'ic-pay-';
export const SYNCED_PORTAL_BILL_LEDGER_PREFIX = 'pb-led-';
export const SYNCED_LEDGER_PORTAL_BILL_PREFIX = 'led-pb-';
export const SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX = 'cli-ap-apex-';

export function isLedgerMirroredPortalBillId(billId: string): boolean {
  return (
    billId.startsWith(SYNCED_LEDGER_PORTAL_BILL_PREFIX) ||
    billId.startsWith(SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX)
  );
}

export function extractSourceLedgerIdFromPortalBill(billId: string): string | null {
  if (billId.startsWith(SYNCED_LEDGER_PORTAL_BILL_PREFIX)) {
    return billId.slice(SYNCED_LEDGER_PORTAL_BILL_PREFIX.length);
  }
  if (billId.startsWith(SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX)) {
    return billId.slice(SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX.length);
  }
  return null;
}

export interface ActiveContractReceivablesSyncResult {
  addedEntries: LedgerEntry[];
  addedCount: number;
  addedTotal: number;
  affectedClientNames: string[];
  nextLedger: LedgerEntry[];
}

export interface FinancialIntegrationSyncResult {
  changed: boolean;
  addedContractReceivables: LedgerEntry[];
  addedContractCount: number;
  addedContractTotal: number;
  mirroredIntercompanyCount: number;
  recoveredLegacyCount: number;
  syncedCashFlowCount: number;
  syncedPortalBillsCount: number;
  affectedClientNames: string[];
  nextLedger: LedgerEntry[];
  nextBookkeepingEntries: BookkeepingEntry[];
  nextClientFinancialBills: ClientFinancialBill[];
}

function getMonthKey(isoDate?: string): string {
  const clean = String(isoDate || '').trim();
  return /^\d{4}-\d{2}/.test(clean) ? clean.slice(0, 7) : '';
}

function shiftYearMonth(ym: string, deltaMonths: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function enumerateMonthsInclusive(startYm: string, endYm: string): string[] {
  if (!startYm || !endYm || startYm > endYm) return [];
  const result: string[] = [];
  let cursor = startYm;
  let guard = 0;
  while (cursor <= endYm && guard < 36) {
    result.push(cursor);
    cursor = shiftYearMonth(cursor, 1);
    guard += 1;
  }
  return result;
}

function normalizeNameKey(raw?: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function isContractActiveForMonth(
  contract: Contract,
  client: Client | undefined,
  targetMonth: string,
): boolean {
  if (!client) return false;
  if (client.st === 'inativo') return false;
  if (contract.status === 'cancelado' || contract.status === 'suspenso') return false;
  const val = Number(contract.valor || 0);
  if (!Number.isFinite(val) || val <= 0) return false;

  const startMonth = getMonthKey(
    contract.inicioVigencia || contract.dataContratacao || contract.criadoEm,
  );
  if (startMonth && targetMonth < startMonth) return false;

  const endMonth = getMonthKey(contract.fim);
  if (endMonth && targetMonth > endMonth) return false;

  return true;
}

function entryMatchesContractMonth(
  entry: LedgerEntry,
  contract: Contract,
  targetMonth: string,
): boolean {
  if (entry.tipo !== 'r') return false;
  const entryMonth = getMonthKey(entry.competencia) || getMonthKey(entry.venc);
  if (entryMonth !== targetMonth) return false;

  if (entry.mid && entry.mid === contract.id) return true;
  if (
    !entry.mid &&
    entry.cli === contract.cli &&
    Math.abs(Number(entry.valor || 0) - Number(contract.valor || 0)) < 0.01 &&
    /(mensalidade|honor[aá]rio|plano)/i.test(entry.desc || '')
  ) {
    return true;
  }
  return false;
}

function settlementsFingerprint(baixas?: PartialSettlement[]): string {
  if (!baixas || baixas.length === 0) return '';
  return baixas
    .map((b) => `${b.id}:${b.data}:${roundCurrency(b.valor)}:${b.forma || ''}`)
    .join('|');
}

function cloneSettlements(baixas?: PartialSettlement[]): PartialSettlement[] | undefined {
  if (!baixas || baixas.length === 0) return undefined;
  return baixas.map((b) => ({ ...b }));
}

function isAutoSyncedBookkeepingId(id: string): boolean {
  return (
    id.startsWith(SYNCED_RECEIVABLE_BK_PREFIX) ||
    id.startsWith(SYNCED_PAYABLE_BK_PREFIX) ||
    id.startsWith(SYNCED_CLIENT_APEX_PAYABLE_BK_PREFIX)
  );
}

/**
 * Pure, strictly idempotent synchronization engine for APEX financial integration:
 * 1. Recovers/normalizes legacy receivable links (client code -> client id), links unowned
 *    office payables (tipo: 'p', cli empty) to APEX (`apex-proprio`), and flags APEX intercompany
 *    receivables without ever deleting, duplicating, or altering settled payment history.
 * 2. Synchronizes missing historical/current competence receivables for ALL active contracts
 *    (external clients AND APEX itself as a client of the office).
 * 3. Mirrors APEX-as-client receivables (tipo: 'r', cli: apex-proprio) into APEX's individual
 *    Contas a Pagar (tipo: 'p', cli: apex-proprio, operacaoInterna: true) with paired linkage
 *    and synchronized settlement status.
 * 4. Integrates manual APEX Portal bills (`clientFinancialBills` where `cli === apex-proprio`)
 *    into the central Financeiro (`state.l` via deterministic `pb-led-*` entries) so revenues and
 *    expenses recorded in APEX's Portal automatically feed the office's consolidated balances.
 *    External clients' `clientFinancialBills` are NEVER touched or mixed into APEX.
 * 5. Synchronizes confirmed external client payments (`bk-rec-*`) AND confirmed APEX office
 *    payable payments (`bk-pay-*`) into APEX's Livro Caixa (`bookkeepingEntries`), avoiding
 *    duplicates when a Portal bill already generated its own `cashEntryId`.
 * 6. Mirrors central office receivables (external clients paying APEX) and APEX payables from
 *    `state.l` into APEX's own Portal do Cliente (`led-pb-*`), so APEX sees its complete
 *    Contas a Receber and Contas a Pagar inside its own Portal as a client of the office.
 */
export function syncFinancialIntegration(
  state: Pick<AppState, 'c' | 'm' | 'l'> &
    Partial<Pick<AppState, 'bookkeepingEntries' | 'clientFinancialBills' | 'config'>>,
  refToday = todayIso(),
): FinancialIntegrationSyncResult {
  const currentMonth = getMonthKey(refToday) || todayIso().slice(0, 7);
  const clients = state.c || [];
  const contracts = state.m || [];
  const existingLedger = state.l || [];
  const existingBookkeeping = state.bookkeepingEntries || [];
  const existingPortalBills = state.clientFinancialBills || [];

  const clientsById = new Map<string, Client>(clients.map((c) => [c.id, c]));
  const clientsByCode = new Map<string, Client>();
  const externalClientsByName = new Map<string, Client>();
  for (const c of clients) {
    const code = String(c.codigo || '').trim().toUpperCase();
    if (code && !clientsByCode.has(code)) {
      clientsByCode.set(code, c);
    }
    if (!isSelfOfficeClient(c)) {
      const nameKey = normalizeNameKey(c.nome);
      if (nameKey && !externalClientsByName.has(nameKey)) {
        externalClientsByName.set(nameKey, c);
      }
    }
  }
  const selfOfficeClient = findSelfOfficeClient(clients);
  const selfOfficeId = selfOfficeClient?.id || SELF_OFFICE_CLIENT_ID;
  const officeName = (
    state.config?.prest?.nome ||
    selfOfficeClient?.nome ||
    'APEX Inteligência Empresarial Ltda.'
  ).trim();
  const officeDoc = (state.config?.prest?.cpf || selfOfficeClient?.doc || '').trim();

  let ledgerChanged = false;
  let recoveredLegacyCount = 0;
  let mirroredIntercompanyCount = 0;

  // Step 1: Non-destructive normalization & legacy recovery on existing ledger entries
  let workingLedger: LedgerEntry[] = existingLedger.map((entry) => {
    let next = entry;
    const rawCli = String(entry.cli || '').trim();

    if (rawCli && !clientsById.has(rawCli)) {
      const matchedByCode = clientsByCode.get(rawCli.toUpperCase());
      if (matchedByCode) {
        next = { ...next, cli: matchedByCode.id };
        ledgerChanged = true;
        recoveredLegacyCount += 1;
      }
    }

    // Link unowned office payables directly to APEX (`apex-proprio`) for consolidated traceability
    if (next.tipo === 'p' && !String(next.cli || '').trim() && selfOfficeClient) {
      next = { ...next, cli: selfOfficeClient.id };
      ledgerChanged = true;
      recoveredLegacyCount += 1;
    }

    const effectiveCli = String(next.cli || '').trim();
    const isApexReceivable =
      next.tipo === 'r' &&
      Boolean(effectiveCli) &&
      (effectiveCli === selfOfficeId || isSelfOfficeClient(clientsById.get(effectiveCli)));

    if (isApexReceivable && !next.operacaoInterna) {
      next = { ...next, operacaoInterna: true };
      ledgerChanged = true;
      recoveredLegacyCount += 1;
    }

    return next;
  });

  // Step 2: Synchronize missing receivables for ALL active contracts (external clients + APEX self-client)
  const addedContractReceivables: LedgerEntry[] = [];
  const affectedNamesSet = new Set<string>();

  for (const contract of contracts) {
    const client = clientsById.get(contract.cli);
    if (!client || client.st === 'inativo') continue;
    if (contract.status === 'cancelado' || contract.status === 'suspenso') continue;
    const val = Number(contract.valor || 0);
    if (!Number.isFinite(val) || val <= 0) continue;

    const contractStartMonth =
      getMonthKey(contract.inicioVigencia || contract.dataContratacao || contract.criadoEm) ||
      currentMonth;
    const contractEndMonth = getMonthKey(contract.fim);
    const upperBoundMonth =
      contractEndMonth && contractEndMonth < currentMonth ? contractEndMonth : currentMonth;

    if (contractStartMonth > upperBoundMonth) continue;

    const existingContractMonths = workingLedger
      .filter((e) => e.tipo === 'r' && e.mid === contract.id)
      .map((e) => getMonthKey(e.competencia) || getMonthKey(e.venc))
      .filter(Boolean)
      .sort();

    let scanStartMonth: string;
    if (existingContractMonths.length > 0) {
      const earliestExisting = existingContractMonths[0];
      const floorFromStart =
        earliestExisting < contractStartMonth ? contractStartMonth : earliestExisting;
      scanStartMonth = floorFromStart > upperBoundMonth ? upperBoundMonth : floorFromStart;
    } else {
      const sixMonthsAgo = shiftYearMonth(currentMonth, -5);
      scanStartMonth = contractStartMonth < sixMonthsAgo ? sixMonthsAgo : contractStartMonth;
    }

    const monthsToEnsure = enumerateMonthsInclusive(scanStartMonth, upperBoundMonth);
    const isApexContract = isSelfOfficeClient(client);

    for (const targetMonth of monthsToEnsure) {
      if (!isContractActiveForMonth(contract, client, targetMonth)) continue;

      const alreadyPresent = workingLedger.some((entry) =>
        entryMatchesContractMonth(entry, contract, targetMonth),
      );
      if (alreadyPresent) continue;

      const [year, monthOneBased] = targetMonth.split('-').map(Number);
      const safeDay = Math.max(1, Math.min(31, Math.round(Number(contract.dia) || 10)));
      const vencIso = dueDate(year, monthOneBased - 1, safeDay);
      const baseDesc = (contract.desc || 'Mensalidade Contábil').trim();
      const monthSuffix = `${String(monthOneBased).padStart(2, '0')}/${year}`;
      const desc = baseDesc.includes(monthSuffix) ? baseDesc : `${baseDesc} – ${monthSuffix}`;

      const generated: LedgerEntry = {
        id: uid(),
        tipo: 'r',
        desc,
        valor: roundCurrency(val),
        venc: vencIso,
        pago: null,
        cli: contract.cli,
        mid: contract.id,
        categoria: 'Honorários Contábeis',
        forma: contract.formaPagamento || 'Pix',
        competencia: targetMonth,
        ...(isApexContract ? { operacaoInterna: true } : {}),
      };

      addedContractReceivables.push(generated);
      workingLedger = [...workingLedger, generated];
      ledgerChanged = true;
      if (client.nome) affectedNamesSet.add(client.nome);
    }
  }

  // Step 3: Mirror APEX-as-client receivables <-> APEX individual Contas a Pagar
  if (selfOfficeClient) {
    const receivableIdsSet = new Set(
      workingLedger.filter((e) => e.tipo === 'r').map((e) => e.id),
    );

    const beforePruneLen = workingLedger.length;
    workingLedger = workingLedger.filter((entry) => {
      if (
        entry.tipo === 'p' &&
        entry.operacaoInterna &&
        entry.linkedEntryId &&
        entry.id.startsWith(INTERCOMPANY_PAYABLE_PREFIX) &&
        !receivableIdsSet.has(entry.linkedEntryId)
      ) {
        return false;
      }
      return true;
    });
    if (workingLedger.length !== beforePruneLen) {
      ledgerChanged = true;
    }

    const byId = new Map<string, LedgerEntry>(workingLedger.map((e) => [e.id, e]));
    const newMirrors: LedgerEntry[] = [];
    const updatedPayables = new Map<string, LedgerEntry>();
    const updatedReceivables = new Map<string, LedgerEntry>();

    for (const entry of workingLedger) {
      if (entry.tipo !== 'r' || entry.cli !== selfOfficeClient.id) continue;

      const existingMirror =
        (entry.linkedEntryId ? byId.get(entry.linkedEntryId) : undefined) ||
        workingLedger.find(
          (candidate) =>
            candidate.tipo === 'p' &&
            candidate.linkedEntryId === entry.id &&
            candidate.cli === selfOfficeClient.id,
        );

      const expectedMirrorId = existingMirror?.id || `${INTERCOMPANY_PAYABLE_PREFIX}${entry.id}`;
      const expectedForn = `${officeName} (Escritório Contábil)`;
      const expectedComp = entry.competencia || getMonthKey(entry.venc);

      if (!existingMirror) {
        const mirrorPayable: LedgerEntry = {
          id: expectedMirrorId,
          tipo: 'p',
          desc: entry.desc,
          valor: roundCurrency(entry.valor),
          venc: entry.venc,
          pago: entry.pago,
          forma: entry.forma || 'Pix',
          cli: selfOfficeClient.id,
          forn: expectedForn,
          fornClientId: selfOfficeClient.id,
          fornDoc: officeDoc || undefined,
          categoria: 'Serviços Contábeis (Escritório APEX)',
          documentoRef: entry.documentoRef,
          competencia: expectedComp,
          centroCusto: entry.centroCusto,
          observacoes: entry.observacoes
            ? `${entry.observacoes} · Operação interna (Empresa APEX ↔ Escritório APEX)`
            : 'Despesa contábil da própria empresa APEX espelhada automaticamente da cobrança do escritório.',
          mid: entry.mid,
          baixas: cloneSettlements(entry.baixas),
          operacaoInterna: true,
          linkedEntryId: entry.id,
          modelo: entry.modelo,
        };
        newMirrors.push(mirrorPayable);
        mirroredIntercompanyCount += 1;
        ledgerChanged = true;
      } else {
        const needsSync =
          existingMirror.desc !== entry.desc ||
          Math.abs(roundCurrency(existingMirror.valor) - roundCurrency(entry.valor)) >= 0.01 ||
          existingMirror.venc !== entry.venc ||
          existingMirror.pago !== entry.pago ||
          (existingMirror.forma || '') !== (entry.forma || '') ||
          !existingMirror.operacaoInterna ||
          existingMirror.linkedEntryId !== entry.id ||
          settlementsFingerprint(existingMirror.baixas) !== settlementsFingerprint(entry.baixas);

        if (needsSync) {
          updatedPayables.set(existingMirror.id, {
            ...existingMirror,
            desc: entry.desc,
            valor: roundCurrency(entry.valor),
            venc: entry.venc,
            pago: entry.pago,
            forma: entry.forma || existingMirror.forma,
            competencia: expectedComp,
            baixas: cloneSettlements(entry.baixas),
            operacaoInterna: true,
            linkedEntryId: entry.id,
          });
          ledgerChanged = true;
        }
      }

      if (!entry.operacaoInterna || entry.linkedEntryId !== expectedMirrorId) {
        updatedReceivables.set(entry.id, {
          ...entry,
          operacaoInterna: true,
          linkedEntryId: expectedMirrorId,
        });
        ledgerChanged = true;
      }
    }

    if (newMirrors.length > 0 || updatedPayables.size > 0 || updatedReceivables.size > 0) {
      workingLedger = workingLedger.map((item) => {
        if (updatedReceivables.has(item.id)) return updatedReceivables.get(item.id)!;
        if (updatedPayables.has(item.id)) return updatedPayables.get(item.id)!;
        return item;
      });
      if (newMirrors.length > 0) {
        workingLedger = [...workingLedger, ...newMirrors];
      }
    }
  }

  // Step 4: Integrate manual APEX Portal bills (`clientFinancialBills` for `apex-proprio`) -> `state.l` (`pb-led-*`)
  // External client bills (`bill.cli !== selfOfficeId`) are NEVER touched or mixed into APEX's office ledger.
  const apexManualPortalBills = selfOfficeClient
    ? existingPortalBills.filter(
        (bill) =>
          bill.cli === selfOfficeClient.id &&
          !bill.id.startsWith(SYNCED_LEDGER_PORTAL_BILL_PREFIX),
      )
    : [];
  const apexManualBillById = new Map<string, ClientFinancialBill>(
    apexManualPortalBills.map((b) => [b.id, b]),
  );

  if (selfOfficeClient) {
    // Prune orphaned `pb-led-*` entries whose source APEX Portal bill was deleted
    const beforePrunePbLen = workingLedger.length;
    workingLedger = workingLedger.filter((entry) => {
      if (!entry.id.startsWith(SYNCED_PORTAL_BILL_LEDGER_PREFIX)) return true;
      const sourceBillId = entry.id.slice(SYNCED_PORTAL_BILL_LEDGER_PREFIX.length);
      return apexManualBillById.has(sourceBillId);
    });
    if (workingLedger.length !== beforePrunePbLen) {
      ledgerChanged = true;
    }

    const ledgerById = new Map<string, LedgerEntry>(workingLedger.map((e) => [e.id, e]));
    const addedFromPortal: LedgerEntry[] = [];
    const updatedFromPortal = new Map<string, LedgerEntry>();

    for (const bill of apexManualPortalBills) {
      const val = roundCurrency(Number(bill.valor || 0));
      if (!Number.isFinite(val) || val <= 0 || !bill.vencimento) continue;

      const targetLedgerId = `${SYNCED_PORTAL_BILL_LEDGER_PREFIX}${bill.id}`;
      const existingMirrored = ledgerById.get(targetLedgerId);
      const isReceivable = bill.tipo === 'receber';
      const matchedExternalClient =
        isReceivable && bill.contraparte
          ? externalClientsByName.get(normalizeNameKey(bill.contraparte))
          : undefined;
      const expectedCli = isReceivable ? matchedExternalClient?.id || '' : selfOfficeClient.id;
      const expectedForn = isReceivable ? '' : (bill.contraparte || 'Despesa Portal APEX').trim();
      const expectedAvulso =
        isReceivable && !expectedCli
          ? { nome: (bill.contraparte || 'Receita lançada no Portal APEX').trim() }
          : undefined;
      const expectedPago = bill.pagoEm || null;
      const expectedComp = getMonthKey(bill.vencimento) || currentMonth;

      if (!existingMirrored) {
        let created: LedgerEntry = {
          id: targetLedgerId,
          tipo: isReceivable ? 'r' : 'p',
          desc: bill.descricao.trim(),
          valor: val,
          venc: bill.vencimento,
          pago: null,
          cli: expectedCli,
          forn: expectedForn,
          ...(expectedAvulso ? { avulsoPagador: expectedAvulso } : {}),
          categoria: bill.categoria || (isReceivable ? 'Serviços Extras' : 'Outras Despesas'),
          forma: bill.formaPagamento || 'Pix',
          documentoRef: bill.documentoRef,
          competencia: expectedComp,
          observacoes: bill.observacoes || 'Integrado automaticamente do Portal Financeiro APEX',
        };
        if (expectedPago) {
          created = applyEntrySettlement(created, {
            id: `pb-set-${bill.id}`,
            data: expectedPago,
            valor: val,
            forma: bill.formaPagamento || 'Pix',
          });
        }
        addedFromPortal.push(created);
        ledgerChanged = true;
      } else {
        const currentPaid = getEntryPaidAmount(existingMirrored);
        const isSettledInLedger = getEntryRemainingAmount(existingMirrored) <= 0;
        const shouldBeSettled = Boolean(expectedPago);
        const settlementMismatch =
          isSettledInLedger !== shouldBeSettled ||
          (shouldBeSettled && existingMirrored.pago !== expectedPago);
        const fieldsMismatch =
          existingMirrored.desc !== bill.descricao.trim() ||
          Math.abs(roundCurrency(existingMirrored.valor) - val) >= 0.01 ||
          existingMirrored.venc !== bill.vencimento ||
          existingMirrored.cli !== expectedCli ||
          (existingMirrored.forn || '') !== expectedForn ||
          (existingMirrored.forma || '') !== (bill.formaPagamento || 'Pix') ||
          (existingMirrored.categoria || '') !==
            (bill.categoria || (isReceivable ? 'Serviços Extras' : 'Outras Despesas'));

        if (fieldsMismatch || settlementMismatch) {
          let nextEntry: LedgerEntry = {
            ...existingMirrored,
            desc: bill.descricao.trim(),
            valor: val,
            venc: bill.vencimento,
            cli: expectedCli,
            forn: expectedForn,
            avulsoPagador: expectedAvulso,
            categoria: bill.categoria || (isReceivable ? 'Serviços Extras' : 'Outras Despesas'),
            forma: bill.formaPagamento || 'Pix',
            documentoRef: bill.documentoRef,
            competencia: expectedComp,
          };
          if (shouldBeSettled && expectedPago) {
            if (!isSettledInLedger || currentPaid !== val || nextEntry.pago !== expectedPago) {
              nextEntry = {
                ...nextEntry,
                pago: expectedPago,
                baixas: [
                  {
                    id: `pb-set-${bill.id}`,
                    data: expectedPago,
                    valor: val,
                    forma: bill.formaPagamento || 'Pix',
                  },
                ],
              };
            }
          } else {
            nextEntry = {
              ...nextEntry,
              pago: null,
              baixas: undefined,
            };
          }
          updatedFromPortal.set(existingMirrored.id, nextEntry);
          ledgerChanged = true;
        }
      }
    }

    if (updatedFromPortal.size > 0 || addedFromPortal.length > 0) {
      workingLedger = workingLedger.map((item) =>
        updatedFromPortal.has(item.id) ? updatedFromPortal.get(item.id)! : item,
      );
      if (addedFromPortal.length > 0) {
        workingLedger = [...workingLedger, ...addedFromPortal];
      }
    }
  }

  // Step 5: Sync confirmed external client payments (`bk-rec-*`) AND APEX office payable payments (`bk-pay-*`)
  // into APEX's Livro Caixa (bookkeepingEntries). Manual bookkeeping entries are NEVER touched.
  const manualBk = existingBookkeeping.filter((item) => !isAutoSyncedBookkeepingId(item.id));
  const manualBkIdsSet = new Set<string>(manualBk.map((b) => b.id));
  const desiredBkMap = new Map<string, BookkeepingEntry>();

  if (selfOfficeClient) {
    for (const entry of workingLedger) {
      if (isIntercompanyEntry(entry, clients)) continue;

      // If this entry originated from an APEX Portal bill that ALREADY created its own manual cash entry,
      // skip generating a `bk-rec-*` / `bk-pay-*` duplicate!
      if (entry.id.startsWith(SYNCED_PORTAL_BILL_LEDGER_PREFIX)) {
        const sourceBillId = entry.id.slice(SYNCED_PORTAL_BILL_LEDGER_PREFIX.length);
        const sourceBill = apexManualBillById.get(sourceBillId);
        if (sourceBill?.cashEntryId && manualBkIdsSet.has(sourceBill.cashEntryId)) {
          continue;
        }
      }

      const realized = getEntryRealizedEntries(entry);
      if (realized.length === 0) continue;

      if (entry.tipo === 'r') {
        const payerClient = entry.cli ? clientsById.get(entry.cli) : undefined;
        const counterpartName =
          entry.avulsoPagador?.nome || payerClient?.nome || 'Cliente do Escritório';
        const counterpartDoc = entry.avulsoPagador?.doc || payerClient?.doc || undefined;

        for (const settlement of realized) {
          const val = roundCurrency(Number(settlement.valor || 0));
          if (!Number.isFinite(val) || val <= 0 || !settlement.data) continue;
          const bkId = `${SYNCED_RECEIVABLE_BK_PREFIX}${entry.id}-${settlement.id}`;
          desiredBkMap.set(bkId, {
            id: bkId,
            cli: selfOfficeClient.id,
            data: settlement.data,
            competencia: entry.competencia || settlement.data.slice(0, 7),
            tipo: 'entrada',
            status: 'efetivado',
            categoria: entry.categoria || 'Honorários Contábeis',
            centroCusto: entry.centroCusto || 'Carteira de Clientes APEX',
            descricao: `Recebimento cliente: ${entry.desc}`,
            contraparte: counterpartName,
            contraparteDoc: counterpartDoc,
            documentoRef: settlement.rnum || entry.documentoRef || entry.rnum,
            forma: settlement.forma || entry.forma || 'Pix',
            recorrencia: entry.mid ? 'mensal' : 'unico',
            valor: val,
            origem: 'escritorio',
            observacoes: settlement.robs || entry.observacoes,
            baixadoPor: settlement.baixadoPor || entry.baixadoPor,
            baixadoEmIso: settlement.baixadoEmIso || entry.baixadoEmIso,
            ...(entry.modelo ? { modelo: true } : {}),
          });

          // Also reflect confirmed payment in the external client company's Realized Cash Flow
          // (ONLY if the client does not already have a manual cash entry for this bill/settlement!)
          if (payerClient && !isSelfOfficeClient(payerClient)) {
            const clientBillId = `${SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX}${entry.id}`;
            const hasManualClientCash = manualBk.some(
              (mb) =>
                mb.cli === payerClient.id &&
                mb.billId === clientBillId &&
                mb.data === settlement.data &&
                Math.abs(roundCurrency(mb.valor) - val) < 0.01,
            );
            if (!hasManualClientCash) {
              const cliBkId = `${SYNCED_CLIENT_APEX_PAYABLE_BK_PREFIX}${entry.id}-${settlement.id}`;
              desiredBkMap.set(cliBkId, {
                id: cliBkId,
                cli: payerClient.id,
                data: settlement.data,
                competencia: entry.competencia || settlement.data.slice(0, 7),
                tipo: 'saida',
                status: 'efetivado',
                categoria: entry.categoria || 'Honorários Contábeis',
                centroCusto: 'Serviços Contábeis (APEX)',
                descricao: `${entry.desc} (${officeName})`,
                contraparte: officeName,
                contraparteDoc: officeDoc || undefined,
                documentoRef: settlement.rnum || entry.documentoRef || entry.rnum,
                forma: settlement.forma || entry.forma || 'Pix',
                recorrencia: entry.mid ? 'mensal' : 'unico',
                valor: val,
                origem: 'escritorio',
                billId: clientBillId,
                intercompanyOpId: `APEX-${entry.id}`,
                observacoes: settlement.robs || entry.observacoes,
                baixadoPor: settlement.baixadoPor || entry.baixadoPor,
                baixadoEmIso: settlement.baixadoEmIso || entry.baixadoEmIso,
                ...(entry.modelo ? { modelo: true } : {}),
              });
            }
          }
        }
      } else if (entry.tipo === 'p' && (entry.cli === selfOfficeClient.id || !entry.cli)) {
        const supplierName = entry.forn || 'Despesa do Escritório';
        for (const settlement of realized) {
          const val = roundCurrency(Number(settlement.valor || 0));
          if (!Number.isFinite(val) || val <= 0 || !settlement.data) continue;
          const bkId = `${SYNCED_PAYABLE_BK_PREFIX}${entry.id}-${settlement.id}`;
          desiredBkMap.set(bkId, {
            id: bkId,
            cli: selfOfficeClient.id,
            data: settlement.data,
            competencia: entry.competencia || settlement.data.slice(0, 7),
            tipo: 'saida',
            status: 'efetivado',
            categoria: entry.categoria || 'Despesas Administrativas',
            centroCusto: entry.centroCusto || 'Escritório APEX',
            descricao: `Pagamento APEX: ${entry.desc}`,
            contraparte: supplierName,
            contraparteDoc: entry.fornDoc || undefined,
            documentoRef: entry.documentoRef,
            forma: settlement.forma || entry.forma || 'Pix',
            recorrencia: 'unico',
            valor: val,
            origem: 'escritorio',
            observacoes: entry.observacoes,
            ...(entry.modelo ? { modelo: true } : {}),
          });
        }
      }
    }
  }

  const prevSyncedBkMap = new Map<string, BookkeepingEntry>(
    existingBookkeeping
      .filter((item) => isAutoSyncedBookkeepingId(item.id))
      .map((item) => [item.id, item]),
  );

  let bkChanged = prevSyncedBkMap.size !== desiredBkMap.size;
  let syncedCashFlowCount = 0;

  if (!bkChanged) {
    for (const [id, desired] of desiredBkMap.entries()) {
      const prev = prevSyncedBkMap.get(id);
      if (
        !prev ||
        prev.data !== desired.data ||
        prev.tipo !== desired.tipo ||
        Math.abs(roundCurrency(prev.valor) - roundCurrency(desired.valor)) >= 0.01 ||
        prev.descricao !== desired.descricao ||
        prev.contraparte !== desired.contraparte ||
        (prev.forma || '') !== (desired.forma || '') ||
        prev.categoria !== desired.categoria
      ) {
        bkChanged = true;
        break;
      }
    }
  }

  for (const id of desiredBkMap.keys()) {
    if (!prevSyncedBkMap.has(id)) {
      syncedCashFlowCount += 1;
    }
  }

  const nextBookkeepingEntries = bkChanged
    ? [...manualBk, ...Array.from(desiredBkMap.values())]
    : existingBookkeeping;

  // Step 6: Mirror central `state.l` into:
  //   (a) APEX's own Portal (`led-pb-*` for `selfOfficeId`: Contas a Receber & Contas a Pagar)
  //   (b) Each external client company's Contas a Pagar (`cli-ap-apex-*` for `entry.cli`):
  //       every contract mensalidade & receivable billed by APEX to that company automatically
  //       appears in that company's Área do Cliente -> Contas a Pagar with bidirectional sync!
  const preservedBills = existingPortalBills.filter(
    (b) =>
      !(b.cli === selfOfficeId && b.id.startsWith(SYNCED_LEDGER_PORTAL_BILL_PREFIX)) &&
      !b.id.startsWith(SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX),
  );
  const prevSyncedPortalBillsMap = new Map<string, ClientFinancialBill>(
    existingPortalBills
      .filter(
        (b) =>
          (b.cli === selfOfficeId && b.id.startsWith(SYNCED_LEDGER_PORTAL_BILL_PREFIX)) ||
          b.id.startsWith(SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX),
      )
      .map((b) => [b.id, b]),
  );
  const desiredPortalBillsMap = new Map<string, ClientFinancialBill>();

  if (selfOfficeClient) {
    for (const entry of workingLedger) {
      // Never mirror back an entry that already came FROM APEX's Portal (`pb-led-*`)
      if (entry.id.startsWith(SYNCED_PORTAL_BILL_LEDGER_PREFIX)) continue;

      const isOfficeExternalReceivable =
        entry.tipo === 'r' && !isIntercompanyEntry(entry, clients);
      const isApexPayable =
        entry.tipo === 'p' && (entry.cli === selfOfficeClient.id || !entry.cli);

      if (!isOfficeExternalReceivable && !isApexPayable) continue;

      const billId = `${SYNCED_LEDGER_PORTAL_BILL_PREFIX}${entry.id}`;
      const payerClient = entry.cli ? clientsById.get(entry.cli) : undefined;
      const isRegisteredExternalPayer = Boolean(
        isOfficeExternalReceivable && payerClient && !isSelfOfficeClient(payerClient),
      );
      const clientPayableId = isRegisteredExternalPayer
        ? `${SYNCED_APEX_RECEIVABLE_CLIENT_PAYABLE_PREFIX}${entry.id}`
        : undefined;
      const sharedOpId = isRegisteredExternalPayer ? `APEX-${entry.id}` : undefined;

      const counterpart = isOfficeExternalReceivable
        ? entry.avulsoPagador?.nome || payerClient?.nome || 'Cliente do Escritório'
        : entry.forn || 'Despesa do Escritório';
      const realized = getEntryRealizedEntries(entry);
      const paidTotal = getEntryPaidAmount(entry);
      const remaining = getEntryRemainingAmount(entry);
      const latestSettlement = realized[realized.length - 1];
      const latestPaidDate =
        remaining <= 0
          ? entry.pago || [...realized].map((r) => r.data).sort().pop() || null
          : null;
      const settledBy = latestSettlement?.baixadoPor || entry.baixadoPor;
      const settledAtIso = latestSettlement?.baixadoEmIso || entry.baixadoEmIso;
      const receiptNumber = latestSettlement?.rnum || entry.rnum;

      const mappedBaixas = realized.map((r) => ({
        id: r.id,
        data: r.data,
        valor: roundCurrency(r.valor),
        forma: r.forma || entry.forma || 'Pix',
        obs: r.robs,
        baixadoPor: r.baixadoPor || entry.baixadoPor,
        baixadoEmIso: r.baixadoEmIso || entry.baixadoEmIso,
        reciboNumero: r.rnum,
      }));

      desiredPortalBillsMap.set(billId, {
        id: billId,
        cli: selfOfficeClient.id,
        tipo: isOfficeExternalReceivable ? 'receber' : 'pagar',
        descricao: entry.desc,
        contraparte: counterpart,
        contraparteDoc: isOfficeExternalReceivable
          ? payerClient?.doc || entry.avulsoPagador?.doc || undefined
          : entry.fornDoc || undefined,
        ...(isRegisteredExternalPayer && payerClient
          ? {
              contraparteEmpresaId: payerClient.id,
              intercompanyOpId: sharedOpId,
              linkedBillId: clientPayableId,
            }
          : {}),
        categoria:
          entry.categoria ||
          (isOfficeExternalReceivable ? 'Honorários Contábeis' : 'Despesas Administrativas'),
        valor: roundCurrency(entry.valor),
        valorPago: paidTotal,
        baixas: mappedBaixas,
        vencimento: entry.venc,
        pagoEm: latestPaidDate,
        ...(settledBy ? { baixadoPor: settledBy } : {}),
        ...(settledAtIso ? { baixadoEmIso: settledAtIso } : {}),
        ...(receiptNumber ? { reciboNumero: receiptNumber } : {}),
        formaPagamento: entry.forma || 'Pix',
        documentoRef: entry.documentoRef || entry.rnum,
        observacoes: entry.operacaoInterna
          ? 'Operação interna (Empresa APEX ↔ Escritório APEX)'
          : entry.observacoes || 'Integrado automaticamente com o Financeiro Administrativo APEX',
        origem: 'escritorio',
        criadoPor: officeName,
        atualizadoEm: latestPaidDate || entry.venc,
      });

      // Mirror APEX's receivable into the client company's own Contas a Pagar!
      if (isRegisteredExternalPayer && payerClient && clientPayableId && sharedOpId) {
        desiredPortalBillsMap.set(clientPayableId, {
          id: clientPayableId,
          cli: payerClient.id,
          tipo: 'pagar',
          descricao: entry.desc,
          contraparte: officeName,
          contraparteDoc: officeDoc || undefined,
          contraparteEmpresaId: selfOfficeClient.id,
          intercompanyOpId: sharedOpId,
          linkedBillId: billId,
          categoria: entry.categoria || 'Honorários Contábeis',
          valor: roundCurrency(entry.valor),
          valorPago: paidTotal,
          baixas: mappedBaixas,
          vencimento: entry.venc,
          pagoEm: latestPaidDate,
          ...(settledBy ? { baixadoPor: settledBy } : {}),
          ...(settledAtIso ? { baixadoEmIso: settledAtIso } : {}),
          ...(receiptNumber ? { reciboNumero: receiptNumber } : {}),
          formaPagamento: entry.forma || 'Pix',
          documentoRef: entry.documentoRef || entry.rnum,
          observacoes:
            entry.observacoes ||
            `Honorários / cobrança contratual emitida por ${officeName} (sincronizado automaticamente)`,
          origem: 'escritorio',
          criadoPor: officeName,
          atualizadoEm: latestPaidDate || entry.venc,
        });
      }
    }
  }

  let portalBillsChanged = prevSyncedPortalBillsMap.size !== desiredPortalBillsMap.size;
  let syncedPortalBillsCount = 0;

  if (!portalBillsChanged) {
    for (const [id, desired] of desiredPortalBillsMap.entries()) {
      const prev = prevSyncedPortalBillsMap.get(id);
      if (
        !prev ||
        prev.cli !== desired.cli ||
        prev.descricao !== desired.descricao ||
        prev.tipo !== desired.tipo ||
        Math.abs(roundCurrency(prev.valor) - roundCurrency(desired.valor)) >= 0.01 ||
        Math.abs(roundCurrency(prev.valorPago || 0) - roundCurrency(desired.valorPago || 0)) >= 0.01 ||
        (prev.baixas?.length || 0) !== (desired.baixas?.length || 0) ||
        prev.vencimento !== desired.vencimento ||
        (prev.pagoEm || null) !== (desired.pagoEm || null) ||
        (prev.baixadoPor || '') !== (desired.baixadoPor || '') ||
        (prev.reciboNumero || '') !== (desired.reciboNumero || '') ||
        (prev.contraparte || '') !== (desired.contraparte || '') ||
        (prev.intercompanyOpId || '') !== (desired.intercompanyOpId || '') ||
        prev.categoria !== desired.categoria
      ) {
        portalBillsChanged = true;
        break;
      }
    }
  }

  for (const id of desiredPortalBillsMap.keys()) {
    if (!prevSyncedPortalBillsMap.has(id)) {
      syncedPortalBillsCount += 1;
    }
  }

  const nextClientFinancialBills = portalBillsChanged
    ? [...preservedBills, ...Array.from(desiredPortalBillsMap.values())]
    : existingPortalBills;

  const addedContractTotal = roundCurrency(
    addedContractReceivables.reduce((acc, item) => acc + Number(item.valor || 0), 0),
  );

  return {
    changed: ledgerChanged || bkChanged || portalBillsChanged,
    addedContractReceivables,
    addedContractCount: addedContractReceivables.length,
    addedContractTotal,
    mirroredIntercompanyCount,
    recoveredLegacyCount,
    syncedCashFlowCount,
    syncedPortalBillsCount,
    affectedClientNames: Array.from(affectedNamesSet),
    nextLedger: ledgerChanged ? workingLedger : existingLedger,
    nextBookkeepingEntries,
    nextClientFinancialBills,
  };
}

/**
 * Synchronizes a settlement, reversal, edit, or deletion between a linked intercompany
 * payable (APEX individual Contas a Pagar) and its source receivable (APEX office Contas a Receber),
 * ensuring edits initiated from EITHER side stay 100% consistent.
 */
export function propagateIntercompanyCounterpart(
  entries: LedgerEntry[],
  editedEntry: LedgerEntry,
): LedgerEntry[] {
  if (!editedEntry.operacaoInterna || !editedEntry.linkedEntryId) {
    return entries;
  }
  const counterpartId = editedEntry.linkedEntryId;
  return entries.map((item) => {
    if (item.id !== counterpartId) return item;
    return {
      ...item,
      desc: editedEntry.desc,
      valor: roundCurrency(editedEntry.valor),
      venc: editedEntry.venc,
      pago: editedEntry.pago,
      forma: editedEntry.forma,
      competencia: editedEntry.competencia || item.competencia,
      baixas: cloneSettlements(editedEntry.baixas),
    };
  });
}

/**
 * Propagates a settlement (partial or full) or reversal action triggered inside
 * APEX's Portal (`led-pb-*`) OR a client company's Área do Cliente (`cli-ap-apex-*`)
 * directly onto its authoritative `state.l` LedgerEntry (and any linked intercompany counterpart).
 */
export function propagatePortalBillSettlementToLedger(
  entries: LedgerEntry[],
  bill: ClientFinancialBill,
  settledDate: string | null,
  opts?: {
    amount?: number;
    forma?: string;
    notes?: string;
    receiptNumber?: string;
    baixadoPor?: string;
    baixadoEmIso?: string;
  },
): LedgerEntry[] {
  const sourceLedgerId = extractSourceLedgerIdFromPortalBill(bill.id);
  if (!sourceLedgerId) {
    return entries;
  }
  let editedTarget: LedgerEntry | null = null;
  const mapped = entries.map((item) => {
    if (item.id !== sourceLedgerId) return item;
    if (settledDate) {
      const remaining = getEntryRemainingAmount(item);
      if (remaining > 0) {
        const settleAmt =
          opts?.amount !== undefined && opts.amount > 0
            ? Math.min(remaining, roundCurrency(opts.amount))
            : remaining;
        editedTarget = applyEntrySettlement(item, {
          id: uid(),
          data: settledDate,
          valor: settleAmt,
          forma: opts?.forma || bill.formaPagamento || item.forma || 'Pix',
          ...(opts?.notes?.trim() ? { robs: opts.notes.trim() } : {}),
          ...(opts?.receiptNumber ? { rnum: opts.receiptNumber } : {}),
          ...(opts?.baixadoPor ? { baixadoPor: opts.baixadoPor } : {}),
          baixadoEmIso: opts?.baixadoEmIso || new Date().toISOString(),
        });
        return editedTarget;
      }
      return item;
    }
    editedTarget = {
      ...item,
      pago: null,
      baixas: undefined,
      baixadoPor: undefined,
      baixadoEmIso: undefined,
    };
    return editedTarget;
  });

  return editedTarget ? propagateIntercompanyCounterpart(mapped, editedTarget) : mapped;
}

/**
 * Propagates an edit triggered on a mirrored Portal bill (`led-pb-*` or `cli-ap-apex-*`)
 * back onto its authoritative `state.l` LedgerEntry.
 */
export function propagatePortalBillEditToLedger(
  entries: LedgerEntry[],
  updatedBill: ClientFinancialBill,
): LedgerEntry[] {
  const sourceLedgerId = extractSourceLedgerIdFromPortalBill(updatedBill.id);
  if (!sourceLedgerId) return entries;
  let editedTarget: LedgerEntry | null = null;
  const mapped = entries.map((item) => {
    if (item.id !== sourceLedgerId) return item;
    editedTarget = {
      ...item,
      desc: updatedBill.descricao,
      valor: roundCurrency(updatedBill.valor),
      venc: updatedBill.vencimento,
      categoria: updatedBill.categoria || item.categoria,
      forma: updatedBill.formaPagamento || item.forma,
      documentoRef: updatedBill.documentoRef,
      observacoes: updatedBill.observacoes,
    };
    return editedTarget;
  });
  return editedTarget ? propagateIntercompanyCounterpart(mapped, editedTarget) : mapped;
}

/**
 * Propagates a deletion triggered in Financeiro Administrativo on a `pb-led-*` entry
 * back to its origin `clientFinancialBills` record so it is not re-created on next sync.
 */
export function removeOriginPortalBillForLedgerEntry(
  bills: ClientFinancialBill[] | undefined,
  ledgerEntryId: string,
): ClientFinancialBill[] {
  const list = bills || [];
  if (!ledgerEntryId.startsWith(SYNCED_PORTAL_BILL_LEDGER_PREFIX)) {
    return list;
  }
  const sourceBillId = ledgerEntryId.slice(SYNCED_PORTAL_BILL_LEDGER_PREFIX.length);
  return list.filter((b) => b.id !== sourceBillId);
}

/**
 * Applies full idempotent financial integration onto an AppState instance, returning the original
 * reference unchanged when already synchronized.
 */
export function applyFinancialIntegrationToState(
  state: AppState,
  refToday = todayIso(),
): AppState {
  const res = syncFinancialIntegration(state, refToday);
  if (!res.changed) return state;
  return {
    ...state,
    l: res.nextLedger,
    bookkeepingEntries: res.nextBookkeepingEntries,
    clientFinancialBills: res.nextClientFinancialBills,
  };
}

/**
 * Backward-compatible wrapper around `syncFinancialIntegration` returning contract receivable additions.
 */
export function syncActiveContractReceivables(
  state: Pick<AppState, 'c' | 'm' | 'l'> &
    Partial<Pick<AppState, 'bookkeepingEntries' | 'clientFinancialBills' | 'config'>>,
  refToday = todayIso(),
): ActiveContractReceivablesSyncResult {
  const full = syncFinancialIntegration(state, refToday);
  return {
    addedEntries: full.addedContractReceivables,
    addedCount: full.addedContractCount,
    addedTotal: full.addedContractTotal,
    affectedClientNames: full.affectedClientNames,
    nextLedger: full.nextLedger,
  };
}
