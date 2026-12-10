import { DriveAuthExpiredError } from './googleDrive';

const GMAIL_SEND_ENDPOINT = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';

export interface GmailSendParams {
  to: string;
  subject: string;
  textBody: string;
  htmlBody: string;
  replyTo?: string;
}

export interface GmailSendResult {
  id: string;
  threadId?: string;
}

/**
 * Encodes an arbitrary UTF-8 string into RFC 4648 base64url (no padding)
 * safely across both browser and Node.js runtimes.
 */
export const encodeBase64UrlUtf8 = (input: string): string => {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
};

/**
 * Encodes UTF-8 headers (such as Portuguese subjects with accents) using RFC 2047.
 */
export const encodeMimeHeaderUtf8 = (value: string): string => {
  const clean = String(value || '').replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  const bytes = new TextEncoder().encode(clean);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return `=?UTF-8?B?${base64}?=`;
};

const sanitizeEmailHeaderAddress = (addr: string): string =>
  String(addr || '').replace(/[\r\n]+/g, '').trim();

/**
 * Builds a standards-compliant RFC 2822 multipart/alternative MIME message
 * containing both plain text and rich HTML bodies.
 */
export const buildRawMimeEmail = (params: GmailSendParams): string => {
  const boundary = `apex_monthly_summary_${Date.now().toString(16)}`;
  const to = sanitizeEmailHeaderAddress(params.to);
  const replyTo = params.replyTo ? sanitizeEmailHeaderAddress(params.replyTo) : '';

  const headers: string[] = [
    `To: ${to}`,
    `Subject: ${encodeMimeHeaderUtf8(params.subject)}`,
    ...(replyTo ? [`Reply-To: ${replyTo}`] : []),
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];

  const body = [
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.textBody,
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
    '',
    params.htmlBody,
    `--${boundary}--`,
  ].join('\r\n');

  return `${headers.join('\r\n')}\r\n\r\n${body}`;
};

export const sendGmailMessage = async (
  accessToken: string,
  params: GmailSendParams,
): Promise<GmailSendResult> => {
  if (!accessToken?.trim()) {
    throw new DriveAuthExpiredError(
      'Conecte sua conta Google para autorizar o envio de e-mails pelo Gmail.',
    );
  }

  const rawMime = buildRawMimeEmail(params);
  const raw = encodeBase64UrlUtf8(rawMime);

  const res = await fetch(GMAIL_SEND_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  });

  if (res.status === 401) {
    throw new DriveAuthExpiredError(
      'Sua sessão do Google/Gmail expirou. Clique em "Sign in with Google" para renovar a autorização.',
    );
  }

  if (res.status === 403) {
    let detail = '';
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      detail = json?.error?.message || '';
    } catch {
      // ignore
    }
    throw new Error(
      detail
        ? `Permissão do Gmail necessária: ${detail}. Reconecte sua conta Google e aceite a permissão de envio de e-mails.`
        : 'Permissão de envio do Gmail não concedida nesta sessão. Reconecte sua conta Google.',
    );
  }

  if (!res.ok) {
    let msg = 'Não foi possível enviar o e-mail pelo Gmail.';
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json?.error?.message) msg = json.error.message;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }

  return (await res.json()) as GmailSendResult;
};
