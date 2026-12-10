import { AppState, ClientIssuedReceipt, LedgerEntry, StructuredAddress } from '../types/apex';

export interface ReceiptEditPayload {
  source: 'office' | 'client';
  /** For office receipts: LedgerEntry id. For client receipts: ClientIssuedReceipt id. */
  targetId: string;
  /** For office receipts with multiple baixas: the specific baixa id (if present). */
  baixaId?: string;
  selectedClientId?: string;
  pagadorNome: string;
  pagadorDoc?: string;
  pagadorTel?: string;
  pagadorEmail?: string;
  pagadorEnd?: string;
  pagadorEnderecoDetalhado?: StructuredAddress;
  documentoRef?: string;
  competencia?: string;
  descricao: string;
  valor: number;
  data: string;
  forma: string;
  pixTipo?: string;
  pixChave?: string;
  observacoes?: string;
}

/**
 * Pure state transition for editing either an office receipt (LedgerEntry + matching baixa)
 * or a client-issued receipt (ClientIssuedReceipt), keeping numbers and totals consistent.
 */
export function applyReceiptEditToState(
  prev: AppState,
  payload: ReceiptEditPayload,
): { nextState: AppState; receiptNumber: string } {
  const cleanName = payload.pagadorNome.trim();
  const cleanDesc = payload.descricao.trim();
  const cleanObs = payload.observacoes?.trim() || undefined;
  const cleanDoc = payload.pagadorDoc?.trim() || undefined;
  const cleanTel = payload.pagadorTel?.trim() || undefined;
  const cleanEmail = payload.pagadorEmail?.trim() || undefined;
  const cleanEnd = payload.pagadorEnd?.trim() || undefined;
  const cleanDocRef = payload.documentoRef?.trim() || undefined;
  const cleanCompetencia = payload.competencia?.trim() || undefined;
  const cleanPixTipo = payload.pixTipo?.trim() || undefined;
  const cleanPixChave = payload.pixChave?.trim() || undefined;
  const cleanVal = Math.max(0.01, Number(payload.valor) || 0);

  if (payload.source === 'client') {
    let receiptNumber = '';
    const nextClientReceipts: ClientIssuedReceipt[] = (prev.clientIssuedReceipts || []).map((r) => {
      if (r.id !== payload.targetId) return r;
      receiptNumber = r.numero;
      return {
        ...r,
        pagadorNome: cleanName,
        pagadorDoc: cleanDoc,
        pagadorTel: cleanTel,
        pagadorEmail: cleanEmail,
        pagadorEnd: cleanEnd ?? r.pagadorEnd,
        pagadorEnderecoDetalhado: payload.pagadorEnderecoDetalhado ?? r.pagadorEnderecoDetalhado,
        documentoRef: cleanDocRef ?? r.documentoRef,
        competencia: cleanCompetencia ?? r.competencia,
        descricao: cleanDesc,
        valor: cleanVal,
        data: payload.data || r.data,
        forma: payload.forma || r.forma,
        pixTipo: cleanPixTipo,
        pixChave: cleanPixChave,
        observacoes: cleanObs,
      };
    });
    return {
      nextState: {
        ...prev,
        clientIssuedReceipts: nextClientReceipts,
      },
      receiptNumber,
    };
  }

  let receiptNumber = '';
  const nextLedger: LedgerEntry[] = (prev.l || []).map((entry) => {
    if (entry.id !== payload.targetId) return entry;

    const isLinkedClient = Boolean(payload.selectedClientId);
    const avulsoPagador = !isLinkedClient
      ? {
          nome: cleanName,
          doc: cleanDoc,
          tel: cleanTel,
          email: cleanEmail,
          end: cleanEnd ?? entry.avulsoPagador?.end,
          enderecoDetalhado:
            payload.pagadorEnderecoDetalhado ?? entry.avulsoPagador?.enderecoDetalhado,
        }
      : undefined;

    const existingBaixas = entry.baixas || [];
    if (existingBaixas.length > 1 && payload.baixaId) {
      // Multi-installment partial receipt: update only the edited baixa and entry metadata
      const nextBaixas = existingBaixas.map((b) => {
        if (b.id !== payload.baixaId) return b;
        receiptNumber = b.rnum || entry.rnum || '';
        return {
          ...b,
          valor: cleanVal,
          data: payload.data || b.data,
          forma: payload.forma || b.forma,
          robs: cleanObs,
        };
      });
      const sumBaixas = nextBaixas.reduce((acc, b) => acc + (Number(b.valor) || 0), 0);
      return {
        ...entry,
        desc: cleanDesc,
        cli: isLinkedClient ? payload.selectedClientId || null : null,
        avulsoPagador,
        documentoRef: cleanDocRef ?? entry.documentoRef,
        competencia: cleanCompetencia ?? entry.competencia,
        pixTipo: cleanPixTipo,
        pixChave: cleanPixChave,
        valor: Math.max(entry.valor, sumBaixas),
        baixas: nextBaixas,
      };
    }

    // Single receipt / single baixa: update both entry and its single baixa cleanly
    receiptNumber = existingBaixas[0]?.rnum || entry.rnum || '';
    const nextBaixas = existingBaixas.length
      ? existingBaixas.map((b, idx) =>
          idx === 0
            ? {
                ...b,
                valor: cleanVal,
                data: payload.data || b.data,
                forma: payload.forma || b.forma,
                robs: cleanObs,
              }
            : b,
        )
      : [
          {
            id: payload.baixaId || `b_${entry.id}`,
            data: payload.data || entry.pago || entry.venc,
            valor: cleanVal,
            forma: payload.forma || entry.forma || 'Pix',
            rnum: entry.rnum,
            robs: cleanObs,
          },
        ];

    return {
      ...entry,
      desc: cleanDesc,
      valor: cleanVal,
      pago: payload.data || entry.pago,
      forma: payload.forma || entry.forma,
      pixTipo: cleanPixTipo,
      pixChave: cleanPixChave,
      cli: isLinkedClient ? payload.selectedClientId || null : null,
      avulsoPagador,
      documentoRef: cleanDocRef ?? entry.documentoRef,
      competencia: cleanCompetencia ?? entry.competencia,
      robs: cleanObs,
      baixas: nextBaixas,
    };
  });

  return {
    nextState: {
      ...prev,
      l: nextLedger,
    },
    receiptNumber,
  };
}
