import React, { createContext, useContext } from 'react';
import { Client } from '../types/apex';
import { SigningUserProfile } from '../utils/userManualSignature';

export interface SigningUserContextValue {
  currentUser: SigningUserProfile | null;
  isInternalOfficeUser: boolean;
  isRealMaster: boolean;
  onSaveOwnManualSignature?: (params: {
    imageUrl: string | null;
    signerName?: string;
    company?: Pick<Client, 'id' | 'nome' | 'isSelfOffice' | 'pt'> | null;
  }) => { ok: boolean; error?: string };
  onRecordDocumentSigningAudit?: (params: {
    documentLabel: string;
    signatureSource: 'user' | 'company' | 'office';
    signerName?: string;
    companyId?: string;
    companyName?: string;
  }) => void;
}

const DEFAULT_SIGNING_CONTEXT: SigningUserContextValue = {
  currentUser: null,
  isInternalOfficeUser: false,
  isRealMaster: false,
};

const SigningUserContext = createContext<SigningUserContextValue>(DEFAULT_SIGNING_CONTEXT);

export const SigningUserProvider: React.FC<{
  value: SigningUserContextValue;
  children: React.ReactNode;
}> = ({ value, children }) => (
  <SigningUserContext.Provider value={value}>{children}</SigningUserContext.Provider>
);

export const useSigningUser = (): SigningUserContextValue => useContext(SigningUserContext);
