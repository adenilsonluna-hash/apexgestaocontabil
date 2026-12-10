let _uidCounter = 0;

export const uid = (): string => {
  _uidCounter = (_uidCounter + 1) % 1296;
  return (
    Date.now().toString(36) +
    _uidCounter.toString(36).padStart(2, '0') +
    Math.random().toString(36).slice(2, 6)
  );
};

export const iso = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const todayIso = (): string => iso(new Date());

export const offsetIso = (days: number): string =>
  iso(new Date(Date.now() + days * 864e5));

export const brl = (v: number | string | null | undefined): string =>
  Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const formatDate = (s?: string | null): string =>
  s ? s.split('-').reverse().join('/') : '—';

export const formatReference = (v?: string | null): string => {
  if (!v) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return formatDate(v);
  if (/^\d{4}-\d{2}$/.test(v)) return `${v.slice(5)}/${v.slice(0, 4)}`;
  return v;
};

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const MESES_COMPLETOS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

export const monthLabel = (ym: string): string => {
  const [y, m] = ym.split('-');
  const idx = Number(m) - 1;
  return `${MESES_CURTOS[idx] || m}/${y.slice(2)}`;
};

export const dateExtended = (v: string): string => {
  const [y, m, d] = v.split('-');
  return `${d} de ${MESES_COMPLETOS[Number(m) - 1] || m} de ${y}`;
};

export const lastMonths = (n: number, baseDate = new Date()): string[] => {
  const out: string[] = [];
  for (let i = n - 1; i >= 0; i--) {
    out.push(iso(new Date(baseDate.getFullYear(), baseDate.getMonth() - i, 1)).slice(0, 7));
  }
  return out;
};

export const nextMonths = (n: number, baseDate = new Date()): string[] => {
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.push(iso(new Date(baseDate.getFullYear(), baseDate.getMonth() + i, 1)).slice(0, 7));
  }
  return out;
};

export const monthsBetween = (lo: string, hi: string): string[] => {
  const out: string[] = [];
  let [y, m] = lo.slice(0, 7).split('-').map(Number);
  const [y2, m2] = hi.slice(0, 7).split('-').map(Number);
  if (!y || !m || !y2 || !m2) return out;
  while (y < y2 || (y === y2 && m <= m2)) {
    out.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    if (out.length > 120) break;
  }
  return out;
};

export const dueDate = (year: number, zeroBasedMonth: number, day: number): string => {
  const targetYear = year + Math.floor(zeroBasedMonth / 12);
  const targetMonth = ((zeroBasedMonth % 12) + 12) % 12;
  const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
  return iso(new Date(targetYear, targetMonth, Math.min(day, lastDay)));
};

export const formatFileSize = (bytes: number): string =>
  bytes > 1048576
    ? `${(bytes / 1048576).toFixed(1).replace('.', ',')} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export const fileExtension = (name: string): string => {
  const clean = String(name || '').split(/[?#]/)[0];
  const parts = clean.split('.');
  return parts.length > 1 ? (parts.pop() || '').toLowerCase() : '';
};

export type FileKind = 'img' | 'pdf' | 'vid' | 'txt' | 'other';

export const getFileKind = (name: string, mimeType?: string): FileKind => {
  const ext = fileExtension(name);
  const mime = String(mimeType || '').toLowerCase();
  if (/^(png|jpe?g|gif|webp|svg|bmp|avif)$/.test(ext) || mime.startsWith('image/')) return 'img';
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (/^(mp4|webm|mov|ogg)$/.test(ext) || mime.startsWith('video/')) return 'vid';
  if (
    /^(txt|md|csv|json|xml|sped|rem|ret|ofx|log|html?)$/.test(ext) ||
    mime.startsWith('text/') ||
    mime.includes('xml') ||
    mime.includes('json')
  ) {
    return 'txt';
  }
  return 'other';
};

export const numberToPortugueseWords = (n: number): string => {
  const U = [
    'zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove',
    'dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove',
  ];
  const D = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
  const C = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

  const block = (x: number): string => {
    if (x === 100) return 'cem';
    const s: string[] = [];
    if (x >= 100) {
      s.push(C[Math.floor(x / 100)]);
      x %= 100;
    }
    if (x > 0) {
      s.push(x < 20 ? U[x] : D[Math.floor(x / 10)] + (x % 10 ? ` e ${U[x % 10]}` : ''));
    }
    return s.join(' e ');
  };

  const whole = (i: number): string => {
    if (!i) return 'zero';
    const p: string[] = [];
    const mi = Math.floor(i / 1e6);
    const mil = Math.floor((i % 1e6) / 1e3);
    const r = i % 1e3;
    if (mi) p.push(block(mi) + (mi > 1 ? ' milhões' : ' milhão'));
    if (mil) p.push(mil === 1 ? 'mil' : `${block(mil)} mil`);
    if (r) p.push(block(r));
    const lv = r || mil || mi;
    return p.reduce(
      (s, x, k) => (k ? `${s}${k === p.length - 1 && (lv < 100 || lv % 100 === 0) ? ' e ' : ' '}${x}` : x),
      '',
    );
  };

  const centsTotal = Math.round(n * 100);
  const reais = Math.floor(centsTotal / 100);
  const centavos = centsTotal % 100;
  const rPart = reais
    ? whole(reais) + (reais === 1 ? ' real' : reais % 1e6 === 0 ? ' de reais' : ' reais')
    : '';
  const cPart = centavos ? whole(centavos) + (centavos === 1 ? ' centavo' : ' centavos') : '';
  return rPart + (reais && centavos ? ' e ' : '') + cPart || 'zero real';
};
