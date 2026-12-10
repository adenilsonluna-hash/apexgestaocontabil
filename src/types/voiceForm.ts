export type VoiceFieldType =
  | 'text'
  | 'textarea'
  | 'number'
  | 'currency'
  | 'date'
  | 'month'
  | 'time'
  | 'cpf_cnpj'
  | 'phone'
  | 'email'
  | 'select'
  | 'entity_ref'
  | 'boolean';

export interface VoiceFieldOption {
  value: string;
  label: string;
  aliases?: string[];
}

export interface VoiceEntityRecord {
  id: string;
  label: string;
  doc?: string;
  phone?: string;
  email?: string;
  address?: string;
  extra?: Record<string, string | number | undefined>;
}

export interface VoiceFieldSchema {
  key: string;
  label: string;
  type: VoiceFieldType;
  required?: boolean;
  description?: string;
  options?: VoiceFieldOption[];
  entityGroup?: string;
  allowClear?: boolean;
  formatHint?: string;
}

export interface VoiceFormContext {
  moduleId: string;
  moduleTitle: string;
  operationLabel: string;
  purpose: string;
  todayIso: string;
  fields: VoiceFieldSchema[];
  currentValues: Record<string, unknown>;
  entities?: Record<string, VoiceEntityRecord[]>;
  rules?: string[];
}

export interface VoiceTurnMemory {
  role: 'user' | 'assistant';
  text: string;
  updatedFields?: string[];
  timestampIso: string;
}

export interface VoiceFieldPatch {
  key: string;
  action: 'set' | 'append' | 'clear';
  value?: string | number | boolean | null;
  matchedEntityId?: string;
  confidence?: 'high' | 'medium' | 'low';
}

export interface VoiceMissingField {
  key: string;
  label: string;
  reason: string;
}

export interface VoiceInterpretApiResponse {
  ok: boolean;
  transcript: string;
  summary: string;
  patches: VoiceFieldPatch[];
  missingRequired: VoiceMissingField[];
  clarifications: string[];
  unrecognizedNotes: string[];
  readyToReview: boolean;
  finalizeRequested?: boolean;
  error?: string;
}

export interface VoiceAppliedResult {
  nextValues: Record<string, unknown>;
  appliedKeys: string[];
  appliedLabels: string[];
  matchedEntities: Record<string, VoiceEntityRecord>;
  rejectedNotes: string[];
  missingRequired: VoiceMissingField[];
}
