import type {
  CobranzaEvent,
  Company,
  CompanyActivityRecord,
  CompanyStatus,
  FidelizacionRecord,
  PaymentRecord,
  PlanTask,
  TeamMember,
} from './index';

export type ImportTargetId =
  | 'companies'
  | 'payments'
  | 'companyActivities'
  | 'fidelizaciones'
  | 'planTasks'
  | 'cobranzaEvents'
  | 'ignore';

export type ActiveImportTargetId = Exclude<ImportTargetId, 'ignore'>;

export type ImportMode = 'auto' | 'custom';

export type UpdatePreference = 'add_and_update' | 'only_new' | 'only_update';

export type MatchRule = 'cuit_or_name' | 'cuit_only' | 'name_only' | 'composite';

export interface FieldDefinition {
  key: string;
  label: string;
  group: string;
  required?: boolean;
  type: 'string' | 'number' | 'date' | 'period' | 'boolean' | 'enum' | 'url' | 'cuit' | 'list';
  aliases: string[];
  hint?: string;
}

export interface TargetSchemaDefinition {
  id: ActiveImportTargetId;
  label: string;
  shortLabel: string;
  description: string;
  sheetKeywords: string[];
  requiredView: 'empresas' | 'cobranzas' | 'planificacion';
  fields: FieldDefinition[];
}

export interface ParsedSheetRaw {
  sheetName: string;
  headerRowIndex: number; // 0-based index in raw sheet matrix
  headers: string[];
  rows: Array<{
    excelRowNumber: number; // 1-based row number in Excel
    data: Record<string, unknown>;
  }>;
  totalRawRows: number;
}

export interface ParsedWorkbook {
  fileName: string;
  fileSize: number;
  isCsv: boolean;
  sheets: ParsedSheetRaw[];
}

export interface SheetImportConfig {
  sheetName: string;
  enabled: boolean;
  target: ImportTargetId;
  detectedTarget: ImportTargetId;
  detectionConfidence: number; // 0..100
  defaultCompanyStatus?: CompanyStatus;
  columnMap: Record<string, string>; // fieldKey -> headerName
  enabledFields: Record<string, boolean>; // fieldKey -> true/false
  matchRule: MatchRule;
  updatePreference: UpdatePreference;
  statusEquivalences: Record<string, string>; // normalized raw value -> official value
  ignoredRowNumbers: number[];
}

export interface SavedSheetProfile {
  sheetNamePattern: string;
  target: ImportTargetId;
  defaultCompanyStatus?: CompanyStatus;
  expectedHeaders: string[];
  columnMap: Record<string, string>;
  enabledFields: Record<string, boolean>;
  matchRule: MatchRule;
  updatePreference: UpdatePreference;
  statusEquivalences: Record<string, string>;
}

export interface ImportProfile {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  createdBy: TeamMember;
  sheets: SavedSheetProfile[];
}

export interface ProfileStructuralDiff {
  sheetName: string;
  matchedProfileSheet: string;
  missingMappedHeaders: Array<{ fieldKey: string; expectedHeader: string }>;
  addedHeaders: string[];
}

export interface ProfileMatchResult {
  profile: ImportProfile;
  score: number; // 0..100
  diffs: ProfileStructuralDiff[];
  hasStructuralChanges: boolean;
}

export type RowAnalysisStatus = 'new' | 'update' | 'unchanged' | 'review' | 'error' | 'ignored';

export interface FieldDiff {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface AmbiguousCandidate {
  id: string;
  label: string;
  detail?: string;
}

export interface RowResolution {
  action?: 'skip' | 'create_new' | 'update_existing' | 'link_company';
  targetRecordId?: string;
  targetCompanyId?: string;
  resolvedStatus?: string;
}

export type ReviewIssueKind =
  | 'ambiguous_company_match'
  | 'duplicate_in_file'
  | 'unlinked_company'
  | 'unknown_status'
  | 'cuit_name_conflict'
  | 'missing_permission';

export interface AnalyzedRow {
  rowKey: string; // `${sheetName}::${excelRowNumber}`
  sheetName: string;
  excelRowNumber: number;
  target: ActiveImportTargetId;
  status: RowAnalysisStatus;
  displayTitle: string;
  displaySubtitle?: string;
  reason?: string;
  warnings: string[];
  diffs: FieldDiff[];
  matchedRecordId?: string;
  matchedRecordLabel?: string;
  linkedCompanyId?: string;
  linkedCompanyName?: string;
  issueKind?: ReviewIssueKind;
  rawStatusValue?: string;
  ambiguousCandidates?: AmbiguousCandidate[];
  isDuplicateInFile?: boolean;
  proposedEntity?:
    | Company
    | PaymentRecord
    | CompanyActivityRecord
    | FidelizacionRecord
    | PlanTask
    | CobranzaEvent;
}

export interface SheetCounts {
  total: number;
  newCount: number;
  updateCount: number;
  unchangedCount: number;
  reviewCount: number;
  errorCount: number;
  ignoredCount: number;
  duplicatesInFileCount: number;
}

export interface SheetAnalysis {
  sheetName: string;
  config: SheetImportConfig;
  headers: string[];
  mappedColumns: string[];
  unmappedColumns: string[];
  permissionAllowed: boolean;
  permissionMessage?: string;
  rows: AnalyzedRow[];
  counts: SheetCounts;
}

export interface WorkbookAnalysis {
  sheets: SheetAnalysis[];
  totals: SheetCounts;
  actionableCount: number; // newCount + updateCount
}

export interface UniversalImportCommitPayload {
  companies: { created: Company[]; updated: Company[] };
  payments: { created: PaymentRecord[]; updated: PaymentRecord[] };
  companyActivities: { created: CompanyActivityRecord[]; updated: CompanyActivityRecord[] };
  fidelizaciones: { created: FidelizacionRecord[]; updated: FidelizacionRecord[] };
  planTasks: { created: PlanTask[]; updated: PlanTask[] };
  cobranzaEvents: { created: CobranzaEvent[]; updated: CobranzaEvent[] };
}

export interface ModuleExecutionSummary {
  target: ActiveImportTargetId;
  label: string;
  created: number;
  updated: number;
  unchanged: number;
  skipped: number;
  errors: number;
}

export interface ImportExecutionReport {
  executedAt: string;
  fileName: string;
  mode: ImportMode;
  profileName?: string;
  totals: {
    created: number;
    updated: number;
    unchanged: number;
    skipped: number;
    errors: number;
  };
  modules: ModuleExecutionSummary[];
  issues: Array<{
    sheetName: string;
    excelRowNumber: number;
    title: string;
    status: 'review' | 'error' | 'ignored';
    reason: string;
  }>;
  syncedToCloud: boolean;
  cloudError?: string;
}
