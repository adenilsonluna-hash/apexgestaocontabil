import {
  DriveAuthExpiredError,
  getGoogleDriveAccessToken,
  googleDriveSignIn,
  GoogleDriveUser,
  initGoogleDriveAuth,
  logoutGoogleDrive,
} from './googleDrive';
import {
  ImportedContactCandidate,
  parseGooglePeopleConnections,
} from './crmContactsSync';

export type GoogleContactsUser = GoogleDriveUser;

const PEOPLE_CONNECTIONS_ENDPOINT = 'https://people.googleapis.com/v1/people/me/connections';

export const initGoogleContactsAuth = initGoogleDriveAuth;
export const getGoogleContactsAccessToken = getGoogleDriveAccessToken;
export const googleContactsSignIn = googleDriveSignIn;
export const logoutGoogleContacts = logoutGoogleDrive;

export interface FetchGoogleContactsResult {
  contacts: ImportedContactCandidate[];
  totalFetched: number;
}

export interface GoogleContactsFetchProgress {
  page: number;
  maxPages: number;
  fetchedConnections: number;
  hasMore: boolean;
}

/**
 * Fetches saved Google Contacts from Google People API (read-only scope)
 * using the in-memory OAuth access token obtained via Firebase Auth.
 */
export async function fetchGoogleContacts(
  accessToken: string,
  maxPages = 4,
  onProgress?: (progress: GoogleContactsFetchProgress) => void,
): Promise<FetchGoogleContactsResult> {
  if (!accessToken?.trim()) {
    throw new DriveAuthExpiredError('Conecte sua conta Google para carregar o Google Contatos.');
  }

  const allConnections: unknown[] = [];
  let pageToken = '';
  let page = 0;

  while (page < maxPages) {
    const params = new URLSearchParams({
      personFields: 'names,phoneNumbers,emailAddresses,organizations,biographies',
      pageSize: '500',
      sortOrder: 'FIRST_NAME_ASCENDING',
    });
    if (pageToken) {
      params.set('pageToken', pageToken);
    }

    const res = await fetch(`${PEOPLE_CONNECTIONS_ENDPOINT}?${params.toString()}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    });

    if (res.status === 401) {
      throw new DriveAuthExpiredError(
        'Sua sessão do Google expirou. Clique em "Conectar com Google" novamente.',
      );
    }

    if (res.status === 403) {
      let detail = '';
      try {
        const errJson = (await res.json()) as { error?: { message?: string } };
        detail = errJson?.error?.message || '';
      } catch {
        // ignore JSON parse errors
      }
      throw new Error(
        detail
          ? `Permissão do Google Contatos não concedida (${detail}). Reconecte sua conta Google aceitando o acesso aos Contatos.`
          : 'Permissão para ler o Google Contatos não foi concedida. Clique em "Conectar com Google" e aceite a permissão de Contatos.',
      );
    }

    if (!res.ok) {
      throw new Error(`Não foi possível carregar o Google Contatos (HTTP ${res.status}).`);
    }

    const data = (await res.json()) as {
      connections?: unknown[];
      nextPageToken?: string;
    };

    if (Array.isArray(data.connections)) {
      allConnections.push(...data.connections);
    }

    const hasMore = Boolean(data.nextPageToken && page + 1 < maxPages);
    onProgress?.({
      page: page + 1,
      maxPages,
      fetchedConnections: allConnections.length,
      hasMore,
    });

    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
    page += 1;
  }

  const parsed = parseGooglePeopleConnections(allConnections);
  return {
    contacts: parsed,
    totalFetched: allConnections.length,
  };
}
