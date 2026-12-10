import type { StructuredAddress } from '../types/apex.ts';

export const BRAZIL_UFS = [
  'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR',
  'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO',
] as const;

export const createEmptyAddress = (): StructuredAddress => ({
  cep: '',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  cidade: '',
  uf: '',
});

export const formatCep = (value: string): string => {
  const digits = String(value || '').replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
};

export const normalizeStructuredAddress = (
  addr?: Partial<StructuredAddress> | null,
): StructuredAddress => ({
  cep: formatCep(addr?.cep || ''),
  logradouro: String(addr?.logradouro || '').trim(),
  numero: String(addr?.numero || '').trim(),
  complemento: String(addr?.complemento || '').trim() || undefined,
  bairro: String(addr?.bairro || '').trim(),
  cidade: String(addr?.cidade || '').trim(),
  uf: String(addr?.uf || '').trim().toUpperCase().slice(0, 2),
});

export const hasStructuredAddressData = (
  addr?: Partial<StructuredAddress> | null,
): boolean => {
  if (!addr) return false;
  return Boolean(
    addr.cep?.trim() ||
      addr.logradouro?.trim() ||
      addr.numero?.trim() ||
      addr.complemento?.trim() ||
      addr.bairro?.trim() ||
      addr.cidade?.trim() ||
      addr.uf?.trim(),
  );
};

export const formatStructuredAddress = (
  addr?: Partial<StructuredAddress> | null,
  legacyFallback?: string,
): string => {
  if (!addr || !hasStructuredAddressData(addr)) {
    return String(legacyFallback || '').trim();
  }

  const n = normalizeStructuredAddress(addr);
  const parts: string[] = [];

  if (n.logradouro) {
    parts.push(n.numero ? `${n.logradouro}, nº ${n.numero}` : n.logradouro);
  } else if (n.numero) {
    parts.push(`nº ${n.numero}`);
  }

  if (n.complemento) {
    parts.push(n.complemento);
  }
  if (n.bairro) {
    parts.push(
      /^bairro\b/i.test(n.bairro) ? n.bairro : `Bairro ${n.bairro}`,
    );
  }
  if (n.cep) {
    parts.push(`CEP ${n.cep}`);
  }
  if (n.cidade && n.uf) {
    parts.push(`${n.cidade}/${n.uf}`);
  } else if (n.cidade) {
    parts.push(n.cidade);
  } else if (n.uf) {
    parts.push(n.uf);
  }

  return parts.join(', ');
};

export const formatCityUf = (
  addr?: Partial<StructuredAddress> | null,
  fallback = '',
): string => {
  const c = String(addr?.cidade || '').trim();
  const u = String(addr?.uf || '').trim().toUpperCase().slice(0, 2);
  if (c && u) return `${c}/${u}`;
  if (c) return c;
  return fallback.trim();
};

export const parseLegacyAddress = (raw?: string | null): StructuredAddress => {
  const text = String(raw || '').trim();
  if (!text) return createEmptyAddress();

  let working = text;
  let cep = '';
  const cepMatch = working.match(/(?:CEP[:\s]*)?(\d{5}-?\d{3})/i);
  if (cepMatch) {
    cep = formatCep(cepMatch[1]);
    working = working.replace(cepMatch[0], ' ').replace(/\s*,\s*,/g, ',').trim();
  }

  let cidade = '';
  let uf = '';
  const cityUfMatch = working.match(/,\s*([^,/-]+?)\s*[/–-]\s*([A-Za-z]{2})\s*$/);
  if (cityUfMatch && (BRAZIL_UFS as readonly string[]).includes(cityUfMatch[2].toUpperCase())) {
    cidade = cityUfMatch[1].trim();
    uf = cityUfMatch[2].toUpperCase();
    working = working.slice(0, cityUfMatch.index).trim();
  }

  const segments = working
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  let logradouro = '';
  let numero = '';
  let complemento = '';
  let bairro = '';

  if (segments.length > 0) {
    logradouro = segments[0];
  }

  const remaining = segments.slice(1);
  for (let idx = 0; idx < remaining.length; idx++) {
    const seg = remaining[idx];
    const numMatch = seg.match(/^(?:n[ºo°.]?\s*|s\/n)(.*)$/i);
    if (!numero && (numMatch || /^\d+[A-Za-z0-9/-]*$/.test(seg) || /^s\/n$/i.test(seg))) {
      numero = numMatch ? seg.replace(/^n[ºo°.]?\s*/i, '').trim() : seg;
      continue;
    }
    const bairroMatch = seg.match(/^bairro\s+(.+)$/i);
    if (bairroMatch) {
      bairro = bairroMatch[1].trim();
      continue;
    }
    if (idx === remaining.length - 1 && !bairro) {
      bairro = seg;
    } else if (!complemento) {
      complemento = seg;
    } else if (!bairro) {
      bairro = seg;
    }
  }

  return {
    cep,
    logradouro,
    numero,
    complemento,
    bairro,
    cidade,
    uf,
  };
};

export const resolveAddressForEdit = (
  structured?: StructuredAddress | null,
  legacy?: string | null,
): StructuredAddress => {
  if (structured && hasStructuredAddressData(structured)) {
    return {
      ...createEmptyAddress(),
      ...normalizeStructuredAddress(structured),
    };
  }
  return parseLegacyAddress(legacy);
};

export interface ViaCepLookupResult {
  ok: true;
  cep: string;
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
}

export interface ViaCepLookupError {
  ok: false;
  message: string;
}

export const lookupViaCep = async (
  rawCep: string,
): Promise<ViaCepLookupResult | ViaCepLookupError> => {
  const digits = String(rawCep || '').replace(/\D/g, '');
  if (digits.length !== 8) {
    return { ok: false, message: 'Informe os 8 dígitos do CEP para consultar.' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`https://viacep.com.br/ws/${digits}/json/`, {
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, message: 'Não foi possível consultar o CEP no momento.' };
    }
    const data = (await res.json()) as {
      erro?: boolean;
      cep?: string;
      logradouro?: string;
      bairro?: string;
      localidade?: string;
      uf?: string;
    };
    if (data.erro) {
      return { ok: false, message: 'CEP não encontrado. Preencha os campos manualmente.' };
    }
    return {
      ok: true,
      cep: formatCep(data.cep || digits),
      logradouro: String(data.logradouro || '').trim(),
      bairro: String(data.bairro || '').trim(),
      cidade: String(data.localidade || '').trim(),
      uf: String(data.uf || '').trim().toUpperCase(),
    };
  } catch {
    return { ok: false, message: 'Consulta automática de CEP indisponível; preencha manualmente.' };
  } finally {
    clearTimeout(timeout);
  }
};
