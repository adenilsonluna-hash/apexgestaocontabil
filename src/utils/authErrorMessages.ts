export interface AuthJsonFetchResult<T> {
  ok: boolean;
  status: number;
  data: T;
  errorMessage?: string;
  timedOut?: boolean;
  networkError?: boolean;
}

export type AuthOperationContext =
  | 'login'
  | 'two_factor_dispatch'
  | 'two_factor_verify'
  | 'first_access_send'
  | 'first_access_verify'
  | 'recovery_dispatch'
  | 'recovery_verify'
  | 'password_save';

const DEFAULT_AUTH_TIMEOUT_MS = 15_000;

/**
 * Formats HTTP status codes and server responses into clear, user-friendly Portuguese messages
 * without leaking internal stack traces or opaque status codes.
 */
export const formatAuthHttpError = (
  status: number,
  serverError: string | undefined,
  context: AuthOperationContext,
): string => {
  const cleanServerError = typeof serverError === 'string' ? serverError.trim() : '';
  if (cleanServerError) {
    return cleanServerError;
  }

  if (status === 400) {
    if (context === 'first_access_verify' || context === 'two_factor_verify' || context === 'recovery_verify') {
      return 'Os dados informados para validação do código estão incompletos ou inválidos. Verifique e tente novamente.';
    }
    return 'Não foi possível processar a solicitação com os dados informados. Verifique os campos e tente novamente.';
  }

  if (status === 401 || status === 403) {
    if (context === 'first_access_verify' || context === 'two_factor_verify' || context === 'recovery_verify') {
      return 'Código de verificação inválido, expirado ou bloqueado. Solicite um novo código ou contate o Auditor Master.';
    }
    return 'Acesso não autorizado para esta operação. Verifique suas credenciais ou contate o Auditor Master.';
  }

  if (status === 404) {
    if (context === 'first_access_send' || context === 'first_access_verify') {
      return 'O serviço de verificação de primeiro acesso não está disponível no momento. Tente novamente em instantes ou utilize o código do Auditor Master.';
    }
    return 'Serviço de autenticação não encontrado neste ambiente. Atualize a página ou contate o suporte técnico.';
  }

  if (status === 429) {
    return 'Muitas tentativas em sequência. Aguarde alguns instantes antes de tentar novamente.';
  }

  if (status >= 500) {
    if (context === 'first_access_send') {
      return 'Serviço temporariamente indisponível ao enviar o código de verificação. Tente o outro canal ou utilize o código do Auditor Master.';
    }
    if (context === 'recovery_dispatch' || context === 'two_factor_dispatch') {
      return 'Serviço temporariamente indisponível ao enviar o código de segurança. Tente novamente em instantes ou contate o Auditor Master.';
    }
    return 'O servidor encontrou uma instabilidade temporária ao processar a autenticação. Tente novamente em alguns segundos.';
  }

  if (context === 'first_access_send') {
    return 'Não foi possível enviar o código de verificação. Tente o outro canal ou utilize o código do Auditor Master.';
  }
  if (context === 'first_access_verify' || context === 'two_factor_verify' || context === 'recovery_verify') {
    return 'Não foi possível validar o código informado. Verifique os 6 dígitos e tente novamente.';
  }
  return 'Não foi possível concluir a autenticação. Tente novamente em alguns instantes.';
};

/**
 * Formats unexpected runtime / network / crypto / timeout exceptions into clear Portuguese messages.
 */
export const formatAuthRuntimeException = (
  error: unknown,
  context: AuthOperationContext,
): string => {
  const errName =
    error && typeof error === 'object' && 'name' in error
      ? String((error as { name?: unknown }).name || '')
      : '';
  const errMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : '';

  if (errName === 'AbortError' || /timeout|timed out|abort/i.test(errMessage)) {
    if (context === 'first_access_send') {
      return 'O envio do código demorou mais que o esperado. Verifique sua conexão, tente outro canal ou utilize o código do Auditor Master.';
    }
    return 'A comunicação com o servidor excedeu o tempo limite. Verifique sua conexão com a internet e tente novamente.';
  }

  if (
    /failed to fetch|networkerror|load failed|err_network|fetch failed/i.test(errMessage) ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return 'Sem conexão com o servidor no momento. Verifique sua internet e tente novamente.';
  }

  if (/crypto|subtle|digest|hash/i.test(errMessage)) {
    return 'Não foi possível validar sua senha com segurança neste navegador. Atualize a página ou tente em um navegador atualizado.';
  }

  if (context === 'password_save') {
    return 'Ocorreu um erro interno ao salvar sua nova senha. Tente novamente ou procure o Administrador Master.';
  }

  if (context === 'login') {
    return 'Ocorreu um erro inesperado ao validar suas credenciais. Atualize a página e tente novamente.';
  }

  if (context === 'first_access_send') {
    return 'Falha de comunicação ao enviar o código de verificação. Tente o outro canal ou utilize o código do Auditor Master.';
  }

  if (context === 'first_access_verify' || context === 'two_factor_verify' || context === 'recovery_verify') {
    return 'Falha ao validar o código de verificação. Tente novamente em alguns instantes.';
  }

  return 'Ocorreu um erro inesperado durante a autenticação. Tente novamente em instantes.';
};

/**
 * Performs a JSON POST request with an AbortController timeout, resilient JSON parsing,
 * and normalized Portuguese error handling.
 */
export const fetchAuthJsonWithTimeout = async <T extends Record<string, unknown>>(
  url: string,
  payload: unknown,
  context: AuthOperationContext,
  options?: {
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  },
): Promise<AuthJsonFetchResult<T>> => {
  const timeoutMs = options?.timeoutMs ?? DEFAULT_AUTH_TIMEOUT_MS;
  const fetchFn = options?.fetchImpl ?? fetch;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timerId =
    controller && timeoutMs > 0
      ? setTimeout(() => {
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const response = await fetchFn(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'apex-ui',
      },
      body: JSON.stringify(payload),
      ...(controller ? { signal: controller.signal } : {}),
    });

    let parsedData = {} as T;
    try {
      const rawText = await response.text();
      if (rawText.trim()) {
        const json = JSON.parse(rawText);
        if (json && typeof json === 'object') {
          parsedData = json as T;
        }
      }
    } catch {
      parsedData = {} as T;
    }

    const serverErr =
      typeof (parsedData as { error?: unknown }).error === 'string'
        ? ((parsedData as { error?: string }).error || '').trim()
        : undefined;

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        data: parsedData,
        errorMessage: formatAuthHttpError(response.status, serverErr, context),
      };
    }

    return {
      ok: true,
      status: response.status,
      data: parsedData,
    };
  } catch (err) {
    const isTimeout =
      Boolean(err && typeof err === 'object' && 'name' in err && (err as { name?: unknown }).name === 'AbortError');
    return {
      ok: false,
      status: 0,
      data: {} as T,
      errorMessage: formatAuthRuntimeException(err, context),
      timedOut: isTimeout,
      networkError: !isTimeout,
    };
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
};
