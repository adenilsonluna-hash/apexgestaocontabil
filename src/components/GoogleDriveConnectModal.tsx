import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  CloudUpload,
  ExternalLink,
  Folder,
  FolderPlus,
  HardDrive,
  Link2Off,
  LogOut,
  RefreshCw,
  Search,
} from 'lucide-react';
import { AppState, Client } from '../types/apex';
import { formatFileSize, todayIso } from '../utils/format';
import {
  createDriveFolder,
  DriveAuthExpiredError,
  DriveFileItem,
  DriveFolderItem,
  getGoogleDriveAccessToken,
  GoogleDriveUser,
  listDriveFolderFiles,
  listDriveFolders,
} from '../utils/googleDrive';
import { suggestClientDriveFolderName } from '../utils/googleDriveHelpers';
import { DriveAutoRestoreSection } from './DriveAutoRestoreSection';
import { GoogleSignInButton } from './GoogleSignInButton';
import { Modal } from './Modal';

interface GoogleDriveConnectModalProps {
  open: boolean;
  client?: Client | null;
  state: AppState;
  driveUser: GoogleDriveUser | null;
  hasDriveToken: boolean;
  onClose: () => void;
  onSignIn: (loginHint?: string) => Promise<string | null>;
  onSignOut: () => Promise<void>;
  onAutoRestoreFromDrive?: (targetEmail?: string) => Promise<void>;
  onSelectClientForLinking?: (clientId: string) => void;
  onUpdateState: (updater: (prev: AppState) => AppState, auditAction?: string) => void;
  onNotify: (msg: string, isOk?: boolean) => void;
}

export function GoogleDriveConnectModal({
  open,
  client,
  state,
  driveUser,
  hasDriveToken,
  onClose,
  onSignIn,
  onSignOut,
  onAutoRestoreFromDrive,
  onSelectClientForLinking,
  onUpdateState,
  onNotify,
}: GoogleDriveConnectModalProps) {
  const [folders, setFolders] = useState<DriveFolderItem[]>([]);
  const [folderFiles, setFolderFiles] = useState<DriveFileItem[]>([]);
  const [searchQ, setSearchQ] = useState('');
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [signingIn, setSigningIn] = useState(false);

  // Explicit confirmation states before mutating Google Drive or unlinking
  const [newFolderName, setNewFolderName] = useState('');
  const [confirmCreateOpen, setConfirmCreateOpen] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [confirmUnlinkOpen, setConfirmUnlinkOpen] = useState(false);

  useEffect(() => {
    if (open && client) {
      setNewFolderName(suggestClientDriveFolderName(client));
    }
  }, [open, client]);

  const fetchFolders = useCallback(
    async (explicitToken?: string | null) => {
      const token = explicitToken ?? getGoogleDriveAccessToken();
      if (!token) return;
      setLoadingFolders(true);
      try {
        const list = await listDriveFolders(token, { search: searchQ });
        setFolders(list);
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          onNotify(err.message);
        } else {
          onNotify(err instanceof Error ? err.message : 'Erro ao listar pastas do Google Drive.');
        }
      } finally {
        setLoadingFolders(false);
      }
    },
    [onNotify, searchQ],
  );

  const fetchLinkedFiles = useCallback(
    async (folderId: string, explicitToken?: string | null) => {
      const token = explicitToken ?? getGoogleDriveAccessToken();
      if (!token || !folderId) return;
      setLoadingFiles(true);
      try {
        const files = await listDriveFolderFiles(token, folderId);
        setFolderFiles(files);
      } catch (err) {
        if (err instanceof DriveAuthExpiredError) {
          onNotify(err.message);
        }
      } finally {
        setLoadingFiles(false);
      }
    },
    [onNotify],
  );

  useEffect(() => {
    if (!open || !hasDriveToken) return;
    void fetchFolders();
  }, [open, hasDriveToken, fetchFolders]);

  useEffect(() => {
    if (!open || !hasDriveToken || !client?.driveFolder?.folderId) {
      setFolderFiles([]);
      return;
    }
    void fetchLinkedFiles(client.driveFolder.folderId);
  }, [open, hasDriveToken, client?.driveFolder?.folderId, fetchLinkedFiles]);

  const handleConnectGoogle = async () => {
    setSigningIn(true);
    try {
      const token = await onSignIn();
      if (token) {
        await fetchFolders(token);
        if (client?.driveFolder?.folderId) {
          await fetchLinkedFiles(client.driveFolder.folderId, token);
        }
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleLinkFolder = (folder: DriveFolderItem) => {
    if (!client) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        c: prev.c.map((c) =>
          c.id === client.id
            ? {
                ...c,
                driveFolder: {
                  folderId: folder.id,
                  folderName: folder.name,
                  folderUrl: folder.webViewLink,
                  autoSync: c.driveFolder?.autoSync !== false,
                  linkedAt: todayIso(),
                },
              }
            : c,
        ),
      }),
      `Vinculou pasta Google Drive "${folder.name}" ao cliente ${client.nome}`,
    );
    onNotify(`Pasta "${folder.name}" vinculada a ${client.nome}.`, true);
    void fetchLinkedFiles(folder.id);
  };

  const handleToggleAutoSync = (enabled: boolean) => {
    if (!client?.driveFolder) return;
    onUpdateState(
      (prev) => ({
        ...prev,
        c: prev.c.map((c) =>
          c.id === client.id && c.driveFolder
            ? {
                ...c,
                driveFolder: { ...c.driveFolder, autoSync: enabled },
              }
            : c,
        ),
      }),
      `${enabled ? 'Ativou' : 'Pausou'} envio automático para o Google Drive (${client.nome})`,
    );
    onNotify(
      enabled
        ? 'Envio automático para o Google Drive ativado.'
        : 'Envio automático pausado para este cliente.',
      true,
    );
  };

  const handleConfirmedCreateFolder = async () => {
    const token = getGoogleDriveAccessToken();
    const trimmed = newFolderName.trim();
    if (!token || !trimmed) return;
    setCreatingFolder(true);
    try {
      const created = await createDriveFolder(token, trimmed);
      setConfirmCreateOpen(false);
      setFolders((prev) => [created, ...prev]);
      if (client) {
        handleLinkFolder(created);
      } else {
        onNotify(`Pasta "${created.name}" criada no Google Drive.`, true);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Não foi possível criar a pasta no Google Drive.');
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleConfirmedUnlink = () => {
    if (!client) return;
    const oldName = client.driveFolder?.folderName || '';
    onUpdateState(
      (prev) => ({
        ...prev,
        c: prev.c.map((c) => {
          if (c.id !== client.id) return c;
          const rest = { ...c };
          delete rest.driveFolder;
          return rest;
        }),
      }),
      `Desvinculou pasta Google Drive "${oldName}" de ${client.nome}`,
    );
    setConfirmUnlinkOpen(false);
    setFolderFiles([]);
    onNotify(`Pasta desvinculada de ${client.nome}.`, true);
  };

  const linkedClients = state.c.filter((c) => Boolean(c.driveFolder?.folderId));

  return (
    <Modal
      open={open}
      title={
        client
          ? `Google Drive — ${client.nome}`
          : 'Integração Google Drive & Pastas dos Clientes'
      }
      onClose={() => {
        setConfirmCreateOpen(false);
        setConfirmUnlinkOpen(false);
        onClose();
      }}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        {/* 1. Google Account Authentication Card */}
        <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-white dark:bg-[#111F36] border border-[#E0E4EC] dark:border-[#22314D] flex items-center justify-center shrink-0">
              <HardDrive className="h-4 w-4 text-[#0E7A4F] dark:text-[#4CC38A]" />
            </div>
            <div className="min-w-0">
              {driveUser && hasDriveToken ? (
                <>
                  <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8] flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#0E7A4F] dark:text-[#4CC38A] shrink-0" />
                    <span className="truncate">{driveUser.displayName}</span>
                  </div>
                  <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] truncate">
                    {driveUser.email} · Autorizado para envio automático de arquivos
                  </div>
                </>
              ) : driveUser && !hasDriveToken ? (
                <>
                  <div className="text-xs font-extrabold text-[#B86E00] dark:text-[#D4A437]">
                    Sessão Drive aguardando reconexão ({driveUser.email})
                  </div>
                  <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                    Por segurança, o token de acesso do Google expira ao recarregar. Clique ao lado para autorizar esta sessão.
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                    Conectar conta do Google Drive
                  </div>
                  <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                    Autentique-se para vincular pastas e enviar arquivos automaticamente ao salvar.
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {driveUser && hasDriveToken ? (
              <button
                type="button"
                onClick={() => void onSignOut()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-3 py-1.5 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] hover:bg-[#FEF2F2] dark:hover:bg-[#2A1B22] cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Desconectar
              </button>
            ) : (
              <GoogleSignInButton
                label={signingIn ? 'Conectando...' : 'Sign in with Google'}
                disabled={signingIn}
                onClick={handleConnectGoogle}
              />
            )}
          </div>
        </section>

        {/* 1.5 Automatic Drive Restore for Registered Email */}
        {!client && (
          <DriveAutoRestoreSection
            compact
            state={state}
            driveUser={driveUser}
            hasDriveToken={hasDriveToken}
            onUpdateState={onUpdateState}
            onAutoRestoreFromDrive={onAutoRestoreFromDrive}
            onDriveSignIn={onSignIn}
            onNotify={onNotify}
          />
        )}

        {/* 2. Client Switcher when opened globally */}
        {!client && onSelectClientForLinking && state.c.length > 0 && (
          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Pastas vinculadas por empresa ({linkedClients.length} de {state.c.length})
              </div>
            </div>
            <div className="divide-y divide-[#E0E4EC] dark:divide-[#22314D] max-h-60 overflow-y-auto">
              {state.c.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-[#0B1F40] dark:text-[#F1F3F8] truncate">
                      {c.nome}
                    </div>
                    <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                      {c.driveFolder ? (
                        <span className="text-[#0E7A4F] dark:text-[#4CC38A] font-semibold">
                          Pasta: {c.driveFolder.folderName}{' '}
                          {c.driveFolder.autoSync === false ? '(Envio pausado)' : '(Envio automático ativo)'}
                        </span>
                      ) : (
                        'Nenhuma pasta vinculada'
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelectClientForLinking(c.id)}
                    className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-[#F8FAFD] dark:bg-[#0D192D] px-2.5 py-1 font-bold hover:border-[#8C6A12] dark:hover:border-[#D4A437] cursor-pointer"
                  >
                    {c.driveFolder ? 'Gerenciar pasta' : 'Vincular pasta'}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 3. Currently Linked Folder Status for selected Client */}
        {client && client.driveFolder && (
          <section className="rounded-xl border border-[#0E7A4F]/40 bg-[#0E7A4F]/5 p-3.5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0E7A4F] dark:text-[#4CC38A]">
                  <CloudUpload className="h-4 w-4" />
                  Pasta vinculada: {client.driveFolder.folderName}
                </div>
                <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3] mt-0.5">
                  Novos documentos, guias, contratos, recibos e folhas salvos para este cliente serão enviados automaticamente para esta pasta.
                </div>
              </div>
              <div className="flex items-center gap-2">
                {client.driveFolder.folderUrl && (
                  <a
                    href={client.driveFolder.folderUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] px-2.5 py-1 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8]"
                  >
                    Abrir no Drive
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
                {!confirmUnlinkOpen ? (
                  <button
                    type="button"
                    onClick={() => setConfirmUnlinkOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#B03A2E]/35 px-2.5 py-1 text-xs font-bold text-[#B03A2E] dark:text-[#F07B6E] cursor-pointer"
                  >
                    <Link2Off className="h-3 w-3" />
                    Desvincular
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5 rounded-lg border border-[#B03A2E]/50 bg-white dark:bg-[#111F36] px-2 py-1 text-xs">
                    <span className="font-bold text-[#B03A2E]">Confirmar?</span>
                    <button
                      type="button"
                      onClick={handleConfirmedUnlink}
                      className="rounded bg-[#B03A2E] text-white px-2 py-0.5 font-bold cursor-pointer"
                    >
                      Sim
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmUnlinkOpen(false)}
                      className="rounded border border-[#E0E4EC] px-2 py-0.5 font-bold cursor-pointer"
                    >
                      Não
                    </button>
                  </div>
                )}
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-bold text-[#0B1F40] dark:text-[#F1F3F8] cursor-pointer">
              <input
                type="checkbox"
                checked={client.driveFolder.autoSync !== false}
                onChange={(e) => handleToggleAutoSync(e.target.checked)}
                className="h-4 w-4 accent-[#0E7A4F]"
              />
              <span>Enviar automaticamente ao salvar novos arquivos na Área do Cliente ou sistema</span>
            </label>

            {hasDriveToken && (
              <div className="pt-2 border-t border-[#0E7A4F]/20 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-[#4B5A73] dark:text-[#B3BFD3]">
                  <span>Arquivos recentes nesta pasta ({folderFiles.length})</span>
                  <button
                    type="button"
                    onClick={() => void fetchLinkedFiles(client.driveFolder!.folderId)}
                    className="inline-flex items-center gap-1 text-[#8C6A12] dark:text-[#D4A437] hover:underline cursor-pointer"
                  >
                    <RefreshCw className={`h-3 w-3 ${loadingFiles ? 'animate-spin' : ''}`} />
                    Atualizar
                  </button>
                </div>
                {folderFiles.length > 0 ? (
                  <div className="max-h-28 overflow-y-auto divide-y divide-[#E0E4EC] dark:divide-[#22314D] rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36]">
                    {folderFiles.slice(0, 8).map((f) => (
                      <div key={f.id} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
                        <span className="truncate font-semibold">{f.name}</span>
                        <div className="flex items-center gap-2 shrink-0 text-[#4B5A73] dark:text-[#B3BFD3] font-mono-num">
                          {f.size && <span>{formatFileSize(Number(f.size))}</span>}
                          {f.webViewLink && (
                            <a
                              href={f.webViewLink}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#8C6A12] dark:text-[#D4A437] font-bold hover:underline"
                            >
                              Ver
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                    {loadingFiles ? 'Carregando arquivos da pasta...' : 'Nenhum arquivo listado ainda nesta pasta.'}
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* 4. Folder Picker & New Folder Creation (requires active token) */}
        {client && hasDriveToken && (
          <section className="rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#111F36] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold text-[#0B1F40] dark:text-[#F1F3F8]">
                Selecionar pasta do Google Drive para {client.nome}
              </div>
              <button
                type="button"
                onClick={() => void fetchFolders()}
                disabled={loadingFolders}
                className="inline-flex items-center gap-1 rounded-lg border border-[#E0E4EC] dark:border-[#22314D] px-2.5 py-1 text-xs font-bold cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${loadingFolders ? 'animate-spin' : ''}`} />
                Atualizar pastas
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#7D8B9F]" />
                <input
                  type="search"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Buscar pasta no Google Drive..."
                  className="w-full rounded-xl border border-[#E0E4EC] dark:border-[#22314D] bg-[#F4F6FA] dark:bg-[#0A1424] pl-8 pr-3 py-1.5 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={() => setConfirmCreateOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B1F40] dark:bg-[#D4A437] text-white dark:text-[#1A1305] px-3 py-1.5 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                Nova pasta no Drive
              </button>
            </div>

            {/* Explicit confirmation panel before creating a folder in Google Drive */}
            {confirmCreateOpen && (
              <div className="rounded-xl border border-[#C9A23A]/60 bg-[#FDF8EC] dark:bg-[#1D1B14] p-3 space-y-2.5">
                <div className="text-xs font-extrabold text-[#8C6A12] dark:text-[#D4A437]">
                  Confirmação para criar nova pasta no Google Drive
                </div>
                <p className="text-[11px] text-[#4B5A73] dark:text-[#B3BFD3]">
                  Esta ação criará uma nova pasta na sua conta Google Drive conectada ({driveUser?.email}) e a vinculará automaticamente a <strong>{client.nome}</strong>.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={newFolderName}
                    onChange={(e) => setNewFolderName(e.target.value)}
                    placeholder="Nome da pasta no Drive"
                    className="flex-1 min-w-[180px] rounded-lg border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#0A1424] px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    disabled={creatingFolder || !newFolderName.trim()}
                    onClick={handleConfirmedCreateFolder}
                    className="rounded-lg bg-[#0E7A4F] text-white px-3 py-1.5 text-xs font-bold cursor-pointer disabled:opacity-60"
                  >
                    {creatingFolder ? 'Criando...' : 'Confirmar criação'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmCreateOpen(false)}
                    className="rounded-lg border border-[#E0E4EC] dark:border-[#22314D] px-3 py-1.5 text-xs font-bold cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            <div className="max-h-56 overflow-y-auto divide-y divide-[#E0E4EC] dark:divide-[#22314D] rounded-xl border border-[#E0E4EC] dark:border-[#22314D]">
              {loadingFolders ? (
                <div className="p-4 text-center text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  Buscando pastas no Google Drive...
                </div>
              ) : folders.length > 0 ? (
                folders.map((folder) => {
                  const isLinked = client.driveFolder?.folderId === folder.id;
                  return (
                    <div
                      key={folder.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2 text-xs ${
                        isLinked ? 'bg-[#0E7A4F]/5' : 'hover:bg-[#F1F3F9]/60 dark:hover:bg-[#17263F]/60'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Folder className="h-4 w-4 text-[#C9A23A] shrink-0" />
                        <span className="font-bold truncate">{folder.name}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleLinkFolder(folder)}
                        className={`rounded-lg px-2.5 py-1 font-bold shrink-0 cursor-pointer ${
                          isLinked
                            ? 'bg-[#0E7A4F] text-white'
                            : 'border border-[#E0E4EC] dark:border-[#22314D] bg-white dark:bg-[#17263F] hover:border-[#8C6A12]'
                        }`}
                      >
                        {isLinked ? 'Vinculada' : 'Vincular pasta'}
                      </button>
                    </div>
                  );
                })
              ) : (
                <div className="p-4 text-center text-xs text-[#4B5A73] dark:text-[#B3BFD3]">
                  Nenhuma pasta encontrada no Google Drive com este filtro.
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </Modal>
  );
}
