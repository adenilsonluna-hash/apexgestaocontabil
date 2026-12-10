import type { TaxRegime } from '../types/apex.ts';

export type DocumentKind = 'cnpj' | 'cpf' | 'outro';
export type PhoneKind = 'celular' | 'fixo' | 'auto';

export interface DocumentValidationResult {
  status: 'empty' | 'incomplete' | 'valid' | 'invalid';
  message: string;
}

export interface CpfFiscalRegion {
  code: number;
  states: string;
  description: string;
}

const CPF_FISCAL_REGIONS: Record<number, { states: string; description: string }> = {
  0: { states: 'RS', description: '10ª Região Fiscal (RS)' },
  1: { states: 'DF, GO, MS, MT, TO', description: '1ª Região Fiscal (DF, GO, MS, MT, TO)' },
  2: { states: 'AC, AM, AP, PA, RO, RR', description: '2ª Região Fiscal (AC, AM, AP, PA, RO, RR)' },
  3: { states: 'CE, MA, PI', description: '3ª Região Fiscal (CE, MA, PI)' },
  4: { states: 'AL, PB, PE, RN', description: '4ª Região Fiscal (AL, PB, PE, RN)' },
  5: { states: 'BA, SE', description: '5ª Região Fiscal (BA, SE)' },
  6: { states: 'MG', description: '6ª Região Fiscal (MG)' },
  7: { states: 'ES, RJ', description: '7ª Região Fiscal (ES, RJ)' },
  8: { states: 'SP', description: '8ª Região Fiscal (SP)' },
  9: { states: 'PR, SC', description: '9ª Região Fiscal (PR, SC)' },
};

export const onlyDigits = (value?: string | null): string =>
  String(value || '').replace(/\D/g, '');

export const formatCpf = (value?: string | null): string => {
  const digits = onlyDigits(value).slice(0, 11);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) {
    return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  }
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
};

export const formatCnpj = (value?: string | null): string => {
  const digits = onlyDigits(value).slice(0, 14);
  if (digits.length <= 2) return digits;
  if (digits.length <= 5) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  if (digits.length <= 8) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5)}`;
  }
  if (digits.length <= 12) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8)}`;
  }
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
};

export const formatCpfOrCnpj = (value?: string | null): string => {
  const digits = onlyDigits(value);
  if (digits.length <= 11) return formatCpf(digits);
  return formatCnpj(digits);
};

export const formatDocumentByType = (
  value: string,
  type: DocumentKind | 'auto',
): string => {
  if (type === 'cpf') return formatCpf(value);
  if (type === 'cnpj') return formatCnpj(value);
  if (type === 'auto') return formatCpfOrCnpj(value);
  return String(value || '').slice(0, 32);
};

export const detectDocumentKind = (
  value?: string | null,
  fallback: 'cnpj' | 'cpf' = 'cnpj',
): 'cnpj' | 'cpf' => {
  const digits = onlyDigits(value);
  if (!digits) return fallback;
  if (digits.length === 11) return 'cpf';
  if (digits.length > 11) return 'cnpj';
  return fallback;
};

export const validateCpf = (value?: string | null): boolean => {
  const digits = onlyDigits(value);
  if (digits.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 9; i++) {
    sum += Number(digits[i]) * (10 - i);
  }
  let remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  if (remainder !== Number(digits[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i++) {
    sum += Number(digits[i]) * (11 - i);
  }
  remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  return remainder === Number(digits[10]);
};

export const validateCnpj = (value?: string | null): boolean => {
  const digits = onlyDigits(value);
  if (digits.length !== 14) return false;
  if (/^(\d)\1{13}$/.test(digits)) return false;

  const weights1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(digits[i]) * weights1[i];
  }
  let remainder = sum % 11;
  const digit1 = remainder < 2 ? 0 : 11 - remainder;
  if (digit1 !== Number(digits[12])) return false;

  const weights2 = [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
  sum = 0;
  for (let i = 0; i < 13; i++) {
    sum += Number(digits[i]) * weights2[i];
  }
  remainder = sum % 11;
  const digit2 = remainder < 2 ? 0 : 11 - remainder;
  return digit2 === Number(digits[13]);
};

export const validateDocumentByType = (
  value: string,
  type: DocumentKind,
): DocumentValidationResult => {
  const trimmed = String(value || '').trim();
  if (!trimmed) {
    return { status: 'empty', message: '' };
  }
  if (type === 'outro') {
    return trimmed.length >= 3
      ? { status: 'valid', message: 'Documento preenchido' }
      : { status: 'incomplete', message: 'Informe ao menos 3 caracteres' };
  }
  const digits = onlyDigits(trimmed);
  if (type === 'cpf') {
    if (digits.length < 11) {
      return {
        status: 'incomplete',
        message: `CPF incompleto (${digits.length}/11 dígitos)`,
      };
    }
    return validateCpf(digits)
      ? { status: 'valid', message: 'CPF válido' }
      : { status: 'invalid', message: 'CPF inválido (dígitos verificadores)' };
  }
  if (digits.length < 14) {
    return {
      status: 'incomplete',
      message: `CNPJ incompleto (${digits.length}/14 dígitos)`,
    };
  }
  return validateCnpj(digits)
    ? { status: 'valid', message: 'CNPJ válido' }
    : { status: 'invalid', message: 'CNPJ inválido (dígitos verificadores)' };
};

export const getCpfFiscalRegion = (cpf?: string | null): CpfFiscalRegion | null => {
  const digits = onlyDigits(cpf);
  if (digits.length !== 11 || !validateCpf(digits)) return null;
  const code = Number(digits[8]);
  const info = CPF_FISCAL_REGIONS[code];
  if (!info) return null;
  return {
    code,
    states: info.states,
    description: info.description,
  };
};

export const detectPhoneKind = (value?: string | null): 'celular' | 'fixo' => {
  const digits = onlyDigits(value);
  if (digits.length === 10) return 'fixo';
  if (digits.length >= 11) return 'celular';
  if (digits.length >= 3 && digits[2] !== '9') {
    if (digits.length >= 8) return 'fixo';
  }
  return 'celular';
};

export const formatBrPhone = (
  value?: string | null,
  kind: PhoneKind = 'auto',
): string => {
  let digits = onlyDigits(value);
  if (digits.length > 11 && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  const maxDigits = kind === 'fixo' ? 10 : 11;
  digits = digits.slice(0, maxDigits);

  if (digits.length === 0) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;

  const useMobileSplit =
    kind === 'celular' || (kind === 'auto' && digits.length > 10);

  if (useMobileSplit) {
    if (digits.length <= 7) {
      return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    }
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }

  return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
};

export const isValidBrPhone = (
  value?: string | null,
  kind: PhoneKind = 'auto',
): boolean => {
  const digits = onlyDigits(value);
  if (kind === 'celular') return digits.length === 11;
  if (kind === 'fixo') return digits.length === 10;
  return digits.length === 10 || digits.length === 11;
};

export const formatCnae = (value?: string | number | null): string => {
  const digits = onlyDigits(String(value ?? '')).slice(0, 7);
  if (digits.length !== 7) return String(value ?? '').trim();
  return `${digits.slice(0, 4)}-${digits.slice(4, 5)}/${digits.slice(5, 7)}`;
};

export const inferTaxRegimeFromRfb = (params: {
  opcaoMei?: boolean | null;
  opcaoSimples?: boolean | null;
  porte?: string | null;
  naturezaJuridica?: string | null;
}): TaxRegime => {
  if (params.opcaoMei) return 'mei';
  if (params.opcaoSimples) return 'simples_nacional';
  const porteUpper = String(params.porte || '').toUpperCase();
  const natUpper = String(params.naturezaJuridica || '').toUpperCase();
  if (natUpper.includes('MICROEMPREENDEDOR') || porteUpper.includes('MEI')) {
    return 'mei';
  }
  if (porteUpper.includes('MICRO') || porteUpper.includes('PEQUENO')) {
    return 'simples_nacional';
  }
  if (natUpper.includes('ANONIMA') || natUpper.includes('ANÔNIMA') || natUpper.includes('S.A')) {
    return 'lucro_real';
  }
  return 'lucro_presumido';
};

export const getDocumentInputConfig = (type: DocumentKind) => {
  if (type === 'cpf') {
    return {
      label: 'CPF',
      placeholder: '000.000.000-00',
      maxLength: 14,
      inputMode: 'numeric' as const,
      expectedDigits: 11,
    };
  }
  if (type === 'cnpj') {
    return {
      label: 'CNPJ',
      placeholder: '00.000.000/0001-00',
      maxLength: 18,
      inputMode: 'numeric' as const,
      expectedDigits: 14,
    };
  }
  return {
    label: 'Documento',
    placeholder: 'RG / CRC / Registro',
    maxLength: 32,
    inputMode: 'text' as const,
    expectedDigits: 0,
  };
};

export const getPhoneInputConfig = (kind: 'celular' | 'fixo') => {
  if (kind === 'fixo') {
    return {
      label: 'Telefone fixo',
      placeholder: '(00) 0000-0000',
      maxLength: 14,
      inputMode: 'tel' as const,
      expectedDigits: 10,
    };
  }
  return {
    label: 'Celular / WhatsApp',
    placeholder: '(00) 90000-0000',
    maxLength: 15,
    inputMode: 'tel' as const,
    expectedDigits: 11,
  };
};
