import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Download,
  Edit3,
  FileSpreadsheet,
  FolderOpen,
  Info,
  Layers,
  Lock,
  Pencil,
  RefreshCw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  COMPANY_STATUS_OPTIONS,
  type BonusTicketState,
  type CompanyStatus,
  type TeamMember,
} from '../types';
import type {
  ActiveImportTargetId,
  AnalyzedRow,
  ImportExecutionReport,
  ImportMode,
  ImportProfile,
  ImportTargetId,
  MatchRule,
  ParsedWorkbook,
  ProfileMatchResult,
  ProfileStructuralDiff,
  RowAnalysisStatus,
  RowResolution,
  SheetImportConfig,
  UniversalImportCommitPayload,
  UpdatePreference,
} from '../types/importer';
import {
  ALL_TARGET_OPTIONS,
  IMPORT_TARGET_SCHEMAS,
  analyzeWorkbook,
  autoMapHeadersForTarget,
  buildCommitPayloadAndReport,
  detectInitialSheetConfigs,
  downloadImportReportExcel,
  downloadMultiSheetTemplate,
  isTargetAllowedForMember,
  normalizeText,
  parseSpreadsheetFile,
} from '../utils/universalImporterEngine';
import {
  applyProfileToConfigs,
  createProfileFromConfigs,
  findBestMatchingProfile,
  loadImportProfiles,
  persistImportProfiles,
} from '../utils/importProfiles';

interface UniversalImporterPanelProps {
  state: BonusTicketState;
  activeMember: TeamMember;
  brandName: string;
  cloudSyncActive: boolean;
  onCommitImport: (
    payload: UniversalImportCommitPayload
  ) => Promise<{ syncedToCloud: boolean; cloudError?: string }>;
}

type CategoryFilter = 'all' | RowAnalysisStatus;

export const UniversalImporterPanel: React.FC<UniversalImporterPanelProps> = ({
  state,
  activeMember,
  brandName,
  cloudSyncActive,
  onCommitImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Modality: ONLY two modes (Automatic recommended default, Custom for advanced control)
  const [mode, setMode] = useState<ImportMode>('auto');
  const [isDragging, setIsDragging] = useState(false);

  // Parsed workbook & configs
  const [workbook, setWorkbook] = useState<ParsedWorkbook | null>(null);
  const [sheetConfigs, setSheetConfigs] = useState<Record<string, SheetImportConfig>>({});
  const [resolutions, setResolutions] = useState<Record<string, RowResolution>>({});
  const [parseError, setParseError] = useState('');
  const [parsing, setParsing] = useState(false);

  // Profiles state
  const [profiles, setProfiles] = useState<ImportProfile[]>(() => loadImportProfiles());
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [suggestedProfileMatch, setSuggestedProfileMatch] = useState<ProfileMatchResult | null>(
    null
  );
  const [structuralDiffs, setStructuralDiffs] = useState<ProfileStructuralDiff[]>([]);
  const [showProfileManager, setShowProfileManager] = useState(false);
  const [showSaveProfileForm, setShowSaveProfileForm] = useState(false);
  const [profileNameDraft, setProfileNameDraft] = useState('');
  const [profileDescDraft, setProfileDescDraft] = useState('');
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [profileFeedback, setProfileFeedback] = useState('');

  // Step 2 UI drill-down state
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('all');
  const [activeCustomSheet, setActiveCustomSheet] = useState<string>('');
  const [showDetailsTable, setShowDetailsTable] = useState(false);
  const [expandedUnmappedSheet, setExpandedUnmappedSheet] = useState<string | null>(null);
  const [newEquivRaw, setNewEquivRaw] = useState('');
  const [newEquivTarget, setNewEquivTarget] = useState<CompanyStatus>('Activa');

  // Step 3 execution & report
  const [committing, setCommitting] = useState(false);
  const [executionReport, setExecutionReport] = useState<ImportExecutionReport | null>(null);

  const currentStep: 1 | 2 | 3 = executionReport ? 3 : workbook ? 2 : 1;

  // Real-time workbook analysis (re-runs safely & deterministically whenever configs or resolutions change)
  const analysis = useMemo(() => {
    if (!workbook) return null;
    return analyzeWorkbook(workbook, sheetConfigs, state, activeMember, resolutions);
  }, [workbook, sheetConfigs, state, activeMember, resolutions]);

  // All companies (existing + newly queued in this workbook) for manual link dropdowns
  const selectableCompanies = useMemo(() => {
    const list: Array<{ id: string; nombre: string; cuit?: string; isNew?: boolean }> =
      state.companies.map((c) => ({ id: c.id, nombre: c.nombre, cuit: c.cuit }));
    if (analysis) {
      for (const s of analysis.sheets) {
        if (s.config.target !== 'companies') continue;
        for (const r of s.rows) {
          if (r.status === 'new' && r.proposedEntity) {
            const co = r.proposedEntity as { id: string; nombre: string; cuit?: string };
            list.push({ id: co.id, nombre: co.nombre, cuit: co.cuit, isNew: true });
          }
        }
      }
    }
    return list.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }, [state.companies, analysis]);

  const allAnalyzedRows = useMemo(() => {
    if (!analysis) return [];
    return analysis.sheets.flatMap((s) => s.rows);
  }, [analysis]);

  const reviewRows = useMemo(
    () => allAnalyzedRows.filter((r) => r.status === 'review'),
    [allAnalyzedRows]
  );

  const filteredDetailRows = useMemo(() => {
    if (activeCategory === 'all') return allAnalyzedRows;
    return allAnalyzedRows.filter((r) => r.status === activeCategory);
  }, [allAnalyzedRows, activeCategory]);

  // File load handler
  const handleLoadFile = async (file: File | null) => {
    if (!file) return;
    setParseError('');
    setProfileFeedback('');
    setExecutionReport(null);
    setResolutions({});
    setSuggestedProfileMatch(null);
    setStructuralDiffs([]);
    setShowDetailsTable(false);
    setActiveCategory('all');
    setParsing(true);

    try {
      const parsed = await parseSpreadsheetFile(file);
      if (parsed.sheets.length === 0) {
        setParseError('El archivo no contiene hojas con encabezados y filas válidas.');
        setWorkbook(null);
        return;
      }

      const detectedConfigs = detectInitialSheetConfigs(parsed, activeMember);
      let finalConfigs = detectedConfigs;
      let diffs: ProfileStructuralDiff[] = [];

      // If user pre-selected a profile before dropping the file, apply it immediately
      if (selectedProfileId) {
        const chosen = profiles.find((p) => p.id === selectedProfileId);
        if (chosen) {
          const applied = applyProfileToConfigs(parsed, detectedConfigs, chosen);
          finalConfigs = applied.configs;
          diffs = applied.diffs;
        }
      } else {
        // Otherwise check if any saved profile matches automatically
        const autoMatch = findBestMatchingProfile(parsed, profiles);
        if (autoMatch) {
          setSuggestedProfileMatch(autoMatch);
          // Apply automatically when high confidence (>= 75) and let user see/undo or inspect diffs
          if (autoMatch.score >= 75) {
            const applied = applyProfileToConfigs(parsed, detectedConfigs, autoMatch.profile);
            finalConfigs = applied.configs;
            diffs = applied.diffs;
            setSelectedProfileId(autoMatch.profile.id);
          }
        }
      }

      setWorkbook(parsed);
      setSheetConfigs(finalConfigs);
      setStructuralDiffs(diffs);
      setActiveCustomSheet(parsed.sheets[0]?.sheetName || '');
    } catch (err: unknown) {
      setParseError(
        `No se pudo leer el archivo: ${err instanceof Error ? err.message : String(err)}`
      );
      setWorkbook(null);
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleResetImporter = () => {
    setWorkbook(null);
    setSheetConfigs({});
    setResolutions({});
    setExecutionReport(null);
    setParseError('');
    setSuggestedProfileMatch(null);
    setStructuralDiffs([]);
    setShowDetailsTable(false);
    setShowSaveProfileForm(false);
    setProfileFeedback('');
    setActiveCategory('all');
  };

  const handleApplyProfile = (profileId: string) => {
    setSelectedProfileId(profileId);
    setProfileFeedback('');
    if (!workbook) return;

    const base = detectInitialSheetConfigs(workbook, activeMember);
    if (!profileId) {
      setSheetConfigs(base);
      setStructuralDiffs([]);
      setResolutions({});
      return;
    }

    const profile = profiles.find((p) => p.id === profileId);
    if (!profile) return;

    const applied = applyProfileToConfigs(workbook, base, profile);
    setSheetConfigs(applied.configs);
    setStructuralDiffs(applied.diffs);
    setResolutions({});
    setProfileFeedback(
      applied.diffs.length > 0
        ? `Perfil "${profile.name}" aplicado con ${applied.diffs.length} diferencia(s) estructural(es) detectada(s).`
        : `Perfil "${profile.name}" aplicado correctamente.`
    );
  };

  const handleSaveCurrentProfile = () => {
    if (!workbook || !profileNameDraft.trim()) return;
    const existing = editingProfileId
      ? profiles.find((p) => p.id === editingProfileId)
      : undefined;

    const saved = createProfileFromConfigs({
      id: existing?.id,
      name: profileNameDraft,
      description: profileDescDraft,
      createdBy: activeMember,
      workbook,
      sheetConfigs,
      existingCreatedAt: existing?.createdAt,
    });

    const nextProfiles = existing
      ? profiles.map((p) => (p.id === saved.id ? saved : p))
      : [saved, ...profiles];

    setProfiles(nextProfiles);
    persistImportProfiles(nextProfiles);
    setSelectedProfileId(saved.id);
    setShowSaveProfileForm(false);
    setEditingProfileId(null);
    setProfileNameDraft('');
    setProfileDescDraft('');
    setProfileFeedback(`Perfil "${saved.name}" guardado para futuras importaciones.`);
  };

  const handleDeleteProfile = (id: string) => {
    const next = profiles.filter((p) => p.id !== id);
    setProfiles(next);
    persistImportProfiles(next);
    if (selectedProfileId === id) setSelectedProfileId('');
    if (suggestedProfileMatch?.profile.id === id) setSuggestedProfileMatch(null);
  };

  const updateSheetConfig = (
    sheetName: string,
    updater: (prev: SheetImportConfig) => SheetImportConfig
  ) => {
    setSheetConfigs((prev) => {
      const current = prev[sheetName];
      if (!current) return prev;
      return { ...prev, [sheetName]: updater(current) };
    });
  };

  const handleChangeSheetTarget = (sheetName: string, nextTarget: ImportTargetId) => {
    const sheet = workbook?.sheets.find((s) => s.sheetName === sheetName);
    if (!sheet) return;
    const { columnMap } = autoMapHeadersForTarget(sheet.headers, nextTarget);
    const enabledFields: Record<string, boolean> = {};
    if (nextTarget !== 'ignore') {
      for (const f of IMPORT_TARGET_SCHEMAS[nextTarget].fields) {
        enabledFields[f.key] = true;
      }
    }
    updateSheetConfig(sheetName, (prev) => ({
      ...prev,
      target: nextTarget,
      enabled: nextTarget !== 'ignore' && isTargetAllowedForMember(activeMember, nextTarget),
      columnMap,
      enabledFields,
      matchRule: nextTarget === 'companies' ? 'cuit_or_name' : 'composite',
    }));
  };

  const setRowResolution = (rowKey: string, res: RowResolution) => {
    setResolutions((prev) => ({ ...prev, [rowKey]: res }));
  };

  const applyStatusEquivalenceToSheet = (
    sheetName: string,
    rawLabel: string,
    officialStatus: CompanyStatus
  ) => {
    if (rawLabel === '(vacío)') {
      updateSheetConfig(sheetName, (prev) => ({
        ...prev,
        defaultCompanyStatus: officialStatus,
      }));
      return;
    }
    const norm = normalizeText(rawLabel);
    updateSheetConfig(sheetName, (prev) => ({
      ...prev,
      statusEquivalences: {
        ...prev.statusEquivalences,
        [norm]: officialStatus,
      },
    }));
  };

  const handleConfirmImport = async () => {
    if (!workbook || !analysis || analysis.actionableCount === 0 || committing) return;
    setCommitting(true);
    try {
      const activeProfileName = profiles.find((p) => p.id === selectedProfileId)?.name;
      const { payload, draftReport } = buildCommitPayloadAndReport({
        analysis,
        fileName: workbook.fileName,
        mode,
        profileName: activeProfileName,
      });

      const syncResult = await onCommitImport(payload);
      setExecutionReport({
        ...draftReport,
        syncedToCloud: syncResult.syncedToCloud,
        cloudError: syncResult.cloudError,
      });
    } catch (err: unknown) {
      setParseError(
        `No se pudo completar la importación: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setCommitting(false);
    }
  };

  const activeCustomSheetData = useMemo(() => {
    if (!workbook || !analysis) return null;
    const targetName = activeCustomSheet || workbook.sheets[0]?.sheetName;
    const rawSheet = workbook.sheets.find((s) => s.sheetName === targetName);
    const sheetAnalysis = analysis.sheets.find((s) => s.sheetName === targetName);
    const cfg = targetName ? sheetConfigs[targetName] : undefined;
    if (!rawSheet || !sheetAnalysis || !cfg) return null;
    return { rawSheet, sheetAnalysis, cfg };
  }, [workbook, analysis, activeCustomSheet, sheetConfigs]);

  const statusBadge = (status: RowAnalysisStatus) => {
    if (status === 'new') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60">
          Nuevo
        </span>
      );
    }
    if (status === 'update') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900/60">
          Actualizar
        </span>
      );
    }
    if (status === 'unchanged') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-neutral-100 dark:bg-white/10 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-white/10">
          Sin cambios
        </span>
      );
    }
    if (status === 'review') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900/60">
          Requiere revisión
        </span>
      );
    }
    if (status === 'error') {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-50 dark:bg-red-950/40 text-[#DC2626] dark:text-red-300 border border-red-200 dark:border-red-900/60">
          Error
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-neutral-100 dark:bg-white/5 text-neutral-500 border border-neutral-200 dark:border-white/10">
        Omitido
      </span>
    );
  };

  return (
    <section className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl overflow-hidden">
      {/* Header matching Bonus Ticket Datos y Cloud styling */}
      <div className="px-6 py-4 border-b border-white/10 bg-[#101014] text-white flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <FileSpreadsheet className="w-5 h-5 shrink-0" style={{ color: 'var(--brand-primary)' }} />
          <div>
            <h2 className="text-base font-bold">Importador Universal de Planillas Excel / CSV</h2>
            <p className="text-xs text-neutral-400">
              Detección automática multi-hoja, prevención de duplicados, perfiles reutilizables y
              vista previa segura antes de guardar
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowProfileManager((v) => !v)}
            className="px-3 py-1.5 bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>Perfiles ({profiles.length})</span>
          </button>
          <button
            type="button"
            onClick={() => downloadMultiSheetTemplate(brandName)}
            className="px-3 py-1.5 bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Plantilla Multi-Hoja</span>
          </button>
        </div>
      </div>

      <div className="p-6 space-y-5">
        {/* Top bar: 2 Modalities + Optional Saved Profile Selector */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-[#E6E2DC] dark:border-[#24242E]">
          {/* Only 2 Modalities */}
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
              Modalidad:
            </span>
            <div className="inline-flex p-1 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl">
              <button
                type="button"
                onClick={() => setMode('auto')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer ${
                  mode === 'auto'
                    ? 'bg-[#101014] dark:bg-white text-white dark:text-[#101014]'
                    : 'text-neutral-600 dark:text-neutral-300 hover:text-[#101014] dark:hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Importación automática</span>
                <span
                  className={`text-[10px] font-bold px-1.5 py-0.2 rounded ${
                    mode === 'auto'
                      ? 'bg-white/20 dark:bg-black/15'
                      : 'bg-[#E52421]/10 text-[#E52421]'
                  }`}
                >
                  Recomendada
                </span>
              </button>
              <button
                type="button"
                onClick={() => setMode('custom')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer ${
                  mode === 'custom'
                    ? 'bg-[#101014] dark:bg-white text-white dark:text-[#101014]'
                    : 'text-neutral-600 dark:text-neutral-300 hover:text-[#101014] dark:hover:text-white'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Importación personalizada</span>
              </button>
            </div>
          </div>

          {/* Optional Profile Selector */}
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-semibold text-neutral-600 dark:text-neutral-300 whitespace-nowrap">
              Perfil guardado:
            </label>
            <select
              value={selectedProfileId}
              onChange={(e) => handleApplyProfile(e.target.value)}
              className="px-3 py-1.5 text-xs bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg min-w-[200px]"
            >
              <option value="">Detección automática (sin perfil)</option>
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.sheets.filter((s) => s.target !== 'ignore').length} hojas)
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Saved Profiles Manager Drawer (only shown when toggled) */}
        {showProfileManager && (
          <div className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-[#101014] dark:text-white">
                  Perfiles de importación reutilizables
                </h3>
                <p className="text-[11px] text-neutral-500">
                  Guardá estructuras recurrentes (ej. Empresas — Apps Script, Cobranzas, Historiales)
                  para reconocerlas automáticamente al subir nuevos archivos.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowProfileManager(false)}
                className="p-1 text-neutral-400 hover:text-[#101014] dark:hover:text-white cursor-pointer"
                aria-label="Cerrar gestor de perfiles"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {profiles.length === 0 ? (
              <div className="text-xs text-neutral-500 py-3 border border-dashed border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-center">
                Todavía no hay perfiles guardados. Cargá un archivo y hacé clic en &ldquo;Guardar
                como perfil&rdquo; en el Paso 2.
              </div>
            ) : (
              <div className="divide-y divide-[#F0ECE6] dark:divide-[#24242E]">
                {profiles.map((prof) => (
                  <div
                    key={prof.id}
                    className="py-2.5 flex flex-wrap items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#101014] dark:text-white flex items-center gap-2">
                        <span>{prof.name}</span>
                        {selectedProfileId === prof.id && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300">
                            Activo
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-neutral-500 mt-0.5">
                        {prof.description ? `${prof.description} · ` : ''}
                        {prof.sheets
                          .filter((s) => s.target !== 'ignore')
                          .map((s) => `${s.sheetNamePattern} → ${IMPORT_TARGET_SCHEMAS[s.target as ActiveImportTargetId]?.shortLabel || s.target}`)
                          .join(' · ') || 'Sin hojas activas'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {workbook && (
                        <button
                          type="button"
                          onClick={() => handleApplyProfile(prof.id)}
                          className="px-2.5 py-1 text-[11px] font-semibold bg-[#101014] dark:bg-white text-white dark:text-[#101014] rounded-lg cursor-pointer"
                        >
                          Aplicar
                        </button>
                      )}
                      {workbook && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingProfileId(prof.id);
                            setProfileNameDraft(prof.name);
                            setProfileDescDraft(prof.description || '');
                            setShowSaveProfileForm(true);
                            setShowProfileManager(false);
                          }}
                          className="p-1.5 text-neutral-500 hover:text-[#101014] dark:hover:text-white rounded-lg border border-[#E6E2DC] dark:border-[#2A2A35] cursor-pointer"
                          title="Actualizar este perfil con la configuración actual"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteProfile(prof.id)}
                        className="p-1.5 text-neutral-400 hover:text-[#DC2626] rounded-lg border border-[#E6E2DC] dark:border-[#2A2A35] cursor-pointer"
                        title="Eliminar perfil"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 3-Step Indicator Strip */}
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { step: 1, label: '1. Cargar archivo' },
              { step: 2, label: '2. Revisar análisis' },
              { step: 3, label: '3. Confirmar importación' },
            ] as const
          ).map((item) => {
            const isCurrent = currentStep === item.step;
            const isDone = currentStep > item.step;
            return (
              <div
                key={item.step}
                className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors ${
                  isCurrent
                    ? 'bg-[#101014] dark:bg-white text-white dark:text-[#101014] border-[#101014] dark:border-white'
                    : isDone
                      ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900/50'
                      : 'bg-white dark:bg-[#1B1B23] text-neutral-400 border-[#E6E2DC] dark:border-[#2A2A35]'
                }`}
              >
                {isDone ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <span className="w-4 h-4 rounded-full border border-current flex items-center justify-center text-[10px] shrink-0">
                    {item.step}
                  </span>
                )}
                <span className="truncate">{item.label}</span>
              </div>
            );
          })}
        </div>

        {/* ================================================================ */}
        {/* STEP 1: LOAD FILE                                                */}
        {/* ================================================================ */}
        {currentStep === 1 && (
          <div className="space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const dropped = e.dataTransfer.files?.[0] ?? null;
                void handleLoadFile(dropped);
              }}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
              }}
              className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-colors bg-white dark:bg-[#1B1B23] ${
                isDragging
                  ? 'border-[#E52421] bg-red-50/40 dark:bg-red-950/20'
                  : 'border-[#D8D3CC] dark:border-[#2E2E3A] hover:border-[#101014] dark:hover:border-neutral-400'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => void handleLoadFile(e.target.files?.[0] ?? null)}
              />
              <Upload className="w-7 h-7 text-neutral-400 mx-auto mb-2.5" />
              <div className="text-sm font-bold text-[#101014] dark:text-white">
                {parsing
                  ? 'Analizando hojas, columnas y registros...'
                  : 'Arrastrá o elegí tu planilla Excel (.xlsx / .xls) o CSV'}
              </div>
              <p className="text-xs text-neutral-500 mt-1 max-w-xl mx-auto">
                Admite archivos con una o múltiples hojas (Empresas, Cobranzas, Historial comercial,
                Fidelizaciones, Tareas y Eventos). Ningún dato se guarda hasta que confirmes el
                análisis.
              </p>
            </div>

            {parseError && (
              <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900/55 text-xs font-semibold text-[#DC2626] dark:text-red-300 flex items-center gap-2">
                <XCircle className="w-4 h-4 shrink-0" />
                <span>{parseError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-4 text-[11px] text-neutral-500 px-1">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                No elimina registros existentes
              </span>
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                No sobrescribe datos válidos con celdas vacías
              </span>
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                No inventa valores faltantes
              </span>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* STEP 2: REVIEW ANALYSIS & RESOLVE CONFLICTS                      */}
        {/* ================================================================ */}
        {currentStep === 2 && workbook && analysis && (
          <div className="space-y-5">
            {/* Loaded File Header Bar */}
            <div className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[#101014] dark:bg-white/10 text-white flex items-center justify-center shrink-0">
                  <FolderOpen className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#101014] dark:text-white truncate">
                    {workbook.fileName}
                  </div>
                  <div className="text-[11px] text-neutral-500">
                    {workbook.sheets.length} hoja{workbook.sheets.length === 1 ? '' : 's'} detectada
                    {workbook.sheets.length === 1 ? '' : 's'} · {analysis.totals.total} registros
                    analizados
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const currentProf = profiles.find((p) => p.id === selectedProfileId);
                    setEditingProfileId(currentProf?.id ?? null);
                    setProfileNameDraft(currentProf?.name ?? '');
                    setProfileDescDraft(currentProf?.description ?? '');
                    setShowSaveProfileForm((v) => !v);
                  }}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#E6E2DC] dark:border-[#2A2A35] bg-[#F8F6F4] dark:bg-[#14141A] hover:border-[#101014] flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Guardar como perfil</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetImporter}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#E6E2DC] dark:border-[#2A2A35] text-neutral-600 dark:text-neutral-300 hover:text-[#101014] dark:hover:text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Cambiar archivo</span>
                </button>
              </div>
            </div>

            {/* Save Profile Inline Form */}
            {showSaveProfileForm && (
              <div className="bg-white dark:bg-[#1B1B23] border border-[#101014] dark:border-white/30 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-[#101014] dark:text-white">
                    {editingProfileId
                      ? 'Actualizar perfil de importación'
                      : 'Guardar estructura actual como perfil reutilizable'}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowSaveProfileForm(false)}
                    className="text-neutral-400 hover:text-[#101014] dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                      Nombre del perfil *
                    </label>
                    <input
                      type="text"
                      value={profileNameDraft}
                      onChange={(e) => setProfileNameDraft(e.target.value)}
                      placeholder="Ej.: Empresas — Apps Script"
                      className="w-full px-3 py-1.5 text-xs border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg bg-[#F8F6F4] dark:bg-[#14141A]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                      Descripción (opcional)
                    </label>
                    <input
                      type="text"
                      value={profileDescDraft}
                      onChange={(e) => setProfileDescDraft(e.target.value)}
                      placeholder="Ej.: Planilla mensual generada desde Google Sheets"
                      className="w-full px-3 py-1.5 text-xs border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg bg-[#F8F6F4] dark:bg-[#14141A]"
                    />
                  </div>
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSaveProfileForm(false)}
                    className="px-3 py-1.5 text-xs text-neutral-500 cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={!profileNameDraft.trim()}
                    onClick={handleSaveCurrentProfile}
                    className="px-4 py-1.5 text-xs font-bold text-white rounded-lg disabled:opacity-40 cursor-pointer"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    Guardar perfil
                  </button>
                </div>
              </div>
            )}

            {/* Profile Feedback / Auto-Suggestion Banner */}
            {suggestedProfileMatch && !selectedProfileId && (
              <div className="bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-blue-900 dark:text-blue-200 flex items-center gap-2">
                  <Bookmark className="w-4 h-4 shrink-0" />
                  <span>
                    Se detectó coincidencia ({suggestedProfileMatch.score}%) con tu perfil guardado{' '}
                    <strong>&ldquo;{suggestedProfileMatch.profile.name}&rdquo;</strong>.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleApplyProfile(suggestedProfileMatch.profile.id)}
                  className="px-3 py-1.5 bg-blue-700 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Usar este perfil
                </button>
              </div>
            )}

            {profileFeedback && (
              <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 rounded-xl px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{profileFeedback}</span>
              </div>
            )}

            {/* Structural Drift Banner (when a saved profile's columns changed) */}
            {structuralDiffs.length > 0 && (
              <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      La estructura del archivo cambió respecto al perfil guardado — revisá solo los
                      campos afectados
                    </span>
                  </div>
                  {mode === 'auto' && (
                    <button
                      type="button"
                      onClick={() => setMode('custom')}
                      className="px-2.5 py-1 text-[11px] font-semibold bg-amber-900 text-white rounded-lg cursor-pointer"
                    >
                      Ajustar campos afectados
                    </button>
                  )}
                </div>
                <div className="space-y-2">
                  {structuralDiffs.map((diff) => (
                    <div
                      key={diff.sheetName}
                      className="text-[11px] text-amber-900 dark:text-amber-100 bg-white/70 dark:bg-black/20 rounded-lg p-2.5 space-y-1.5"
                    >
                      <div className="font-bold">Hoja &ldquo;{diff.sheetName}&rdquo;:</div>
                      {diff.missingMappedHeaders.length > 0 && (
                        <div className="space-y-1">
                          <span className="font-semibold">Columnas esperadas no encontradas:</span>
                          {diff.missingMappedHeaders.map((m) => {
                            const sheetObj = workbook.sheets.find(
                              (s) => s.sheetName === diff.sheetName
                            );
                            const cfg = sheetConfigs[diff.sheetName];
                            return (
                              <div
                                key={m.fieldKey}
                                className="flex flex-wrap items-center gap-2 pl-2"
                              >
                                <span>
                                  Campo <strong>{m.fieldKey}</strong> (antes &ldquo;
                                  {m.expectedHeader}&rdquo;) →
                                </span>
                                <select
                                  value={cfg?.columnMap[m.fieldKey] || ''}
                                  onChange={(e) =>
                                    updateSheetConfig(diff.sheetName, (prev) => ({
                                      ...prev,
                                      columnMap: {
                                        ...prev.columnMap,
                                        [m.fieldKey]: e.target.value,
                                      },
                                    }))
                                  }
                                  className="px-2 py-0.5 text-[11px] bg-white dark:bg-[#1B1B23] border border-amber-300 dark:border-amber-800 rounded"
                                >
                                  <option value="">— No importar —</option>
                                  {(sheetObj?.headers || []).map((h) => (
                                    <option key={h} value={h}>
                                      {h}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {diff.addedHeaders.length > 0 && (
                        <div>
                          <span className="font-semibold">Columnas nuevas detectadas: </span>
                          <span>{diff.addedHeaders.join(', ')}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Detected Sheets & Destinations */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5" />
                  <span>Hojas y destinos detectados</span>
                </h3>
                {mode === 'auto' && (
                  <button
                    type="button"
                    onClick={() => setMode('custom')}
                    className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 hover:text-[#101014] dark:hover:text-white underline cursor-pointer"
                  >
                    ¿Necesitás cambiar hojas o columnas? Pasar a Personalizada
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {analysis.sheets.map((sa) => {
                  const isIgnored = !sa.config.enabled || sa.config.target === 'ignore';
                  const targetSchema =
                    sa.config.target !== 'ignore'
                      ? IMPORT_TARGET_SCHEMAS[sa.config.target]
                      : null;
                  const needsDefaultStatus =
                    sa.config.target === 'companies' &&
                    sa.rows.some(
                      (r) => r.issueKind === 'unknown_status' && r.rawStatusValue === '(vacío)'
                    );

                  return (
                    <div
                      key={sa.sheetName}
                      className={`bg-white dark:bg-[#1B1B23] border rounded-xl p-3.5 space-y-2 ${
                        !sa.permissionAllowed
                          ? 'border-red-200 dark:border-red-900/60'
                          : isIgnored
                            ? 'border-[#E6E2DC] dark:border-[#2A2A35] opacity-75'
                            : 'border-[#E6E2DC] dark:border-[#2A2A35]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#101014] dark:text-white truncate">
                            {sa.sheetName}
                          </div>
                          <div className="text-[11px] text-neutral-500 mt-0.5">
                            {targetSchema ? (
                              <>
                                Destino:{' '}
                                <strong className="text-[#101014] dark:text-white">
                                  {targetSchema.shortLabel}
                                </strong>{' '}
                                · {sa.mappedColumns.length}/{sa.headers.length} columnas reconocidas
                              </>
                            ) : (
                              <span>Hoja omitida (no se importará)</span>
                            )}
                          </div>
                        </div>

                        {!sa.permissionAllowed ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-red-50 dark:bg-red-950/40 text-[#DC2626] dark:text-red-300 shrink-0">
                            <Lock className="w-3 h-3" />
                            Sin permiso
                          </span>
                        ) : isIgnored ? (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-neutral-100 dark:bg-white/10 text-neutral-500 shrink-0">
                            Omitida
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 shrink-0 tabular-nums">
                            {sa.counts.newCount}N · {sa.counts.updateCount}A
                          </span>
                        )}
                      </div>

                      {!sa.permissionAllowed && sa.permissionMessage && (
                        <div className="text-[11px] text-[#DC2626] dark:text-red-400">
                          {sa.permissionMessage}
                        </div>
                      )}

                      {/* Quick 1-click default status selector when new companies lack an Estado column */}
                      {needsDefaultStatus && (
                        <div className="pt-1.5 border-t border-[#F0ECE6] dark:border-[#24242E] flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="font-semibold text-amber-800 dark:text-amber-300">
                            Estado para empresas nuevas sin columna Estado:
                          </span>
                          <select
                            value={sa.config.defaultCompanyStatus || ''}
                            onChange={(e) =>
                              updateSheetConfig(sa.sheetName, (prev) => ({
                                ...prev,
                                defaultCompanyStatus:
                                  (e.target.value as CompanyStatus) || undefined,
                              }))
                            }
                            className="px-2 py-1 text-[11px] bg-[#F8F6F4] dark:bg-[#14141A] border border-amber-300 dark:border-amber-800 rounded-md"
                          >
                            <option value="">Elegir estado...</option>
                            {COMPANY_STATUS_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {/* Unmapped columns disclosure */}
                      {!isIgnored && sa.unmappedColumns.length > 0 && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedUnmappedSheet((prev) =>
                                prev === sa.sheetName ? null : sa.sheetName
                              )
                            }
                            className="text-[11px] text-neutral-500 hover:text-[#101014] dark:hover:text-white flex items-center gap-1 cursor-pointer"
                          >
                            <Info className="w-3 h-3 shrink-0" />
                            <span>
                              {sa.unmappedColumns.length} columna
                              {sa.unmappedColumns.length === 1 ? '' : 's'} no identificada
                              {sa.unmappedColumns.length === 1 ? '' : 's'} (no se importarán)
                            </span>
                          </button>
                          {expandedUnmappedSheet === sa.sheetName && (
                            <div className="mt-1.5 text-[11px] text-neutral-600 dark:text-neutral-400 bg-[#F8F6F4] dark:bg-[#14141A] rounded-lg px-2.5 py-2">
                              {sa.unmappedColumns.join(' · ')}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Visual Summary Cards (clickable to drill down into details) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {(
                [
                  {
                    id: 'new' as const,
                    label: 'Registros nuevos',
                    value: analysis.totals.newCount,
                    tone: 'emerald',
                  },
                  {
                    id: 'update' as const,
                    label: 'A actualizar',
                    value: analysis.totals.updateCount,
                    tone: 'blue',
                  },
                  {
                    id: 'unchanged' as const,
                    label: 'Sin cambios',
                    value: analysis.totals.unchangedCount,
                    tone: 'neutral',
                  },
                  {
                    id: 'review' as const,
                    label: 'Requieren revisión',
                    value: analysis.totals.reviewCount,
                    tone: 'amber',
                  },
                  {
                    id: 'error' as const,
                    label: 'No importables',
                    value: analysis.totals.errorCount,
                    tone: 'red',
                  },
                ] as const
              ).map((card) => {
                const selected = showDetailsTable && activeCategory === card.id;
                const accent =
                  card.tone === 'emerald'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : card.tone === 'blue'
                      ? 'text-blue-700 dark:text-blue-400'
                      : card.tone === 'amber'
                        ? card.value > 0
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-neutral-500'
                        : card.tone === 'red'
                          ? card.value > 0
                            ? 'text-[#DC2626] dark:text-red-400'
                            : 'text-neutral-500'
                          : 'text-neutral-600 dark:text-neutral-300';

                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => {
                      setActiveCategory(card.id);
                      setShowDetailsTable(true);
                    }}
                    className={`text-left p-3.5 rounded-xl border transition-colors bg-white dark:bg-[#1B1B23] cursor-pointer ${
                      selected
                        ? 'border-[#101014] dark:border-white ring-1 ring-[#101014] dark:ring-white'
                        : 'border-[#E6E2DC] dark:border-[#2A2A35] hover:border-neutral-400'
                    }`}
                  >
                    <div className={`text-2xl font-bold tabular-nums ${accent}`}>{card.value}</div>
                    <div className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mt-0.5">
                      {card.label}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* ============================================================ */}
            {/* CUSTOM MODE ADVANCED CONTROLS (ONLY SHOWN IN CUSTOM MODE)    */}
            {/* ============================================================ */}
            {mode === 'custom' && activeCustomSheetData && (
              <div className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl overflow-hidden">
                <div className="px-4 py-3 bg-[#F8F6F4] dark:bg-[#14141A] border-b border-[#E6E2DC] dark:border-[#24242E] flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#101014] dark:text-white flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Configuración personalizada por hoja</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {workbook.sheets.map((s) => (
                      <button
                        key={s.sheetName}
                        type="button"
                        onClick={() => setActiveCustomSheet(s.sheetName)}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border cursor-pointer ${
                          activeCustomSheetData.rawSheet.sheetName === s.sheetName
                            ? 'bg-[#101014] dark:bg-white text-white dark:text-[#101014] border-[#101014] dark:border-white'
                            : 'bg-white dark:bg-[#1B1B23] text-neutral-600 dark:text-neutral-300 border-[#E6E2DC] dark:border-[#2A2A35]'
                        }`}
                      >
                        {s.sheetName}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="p-4 space-y-4">
                  {/* Target, Update Policy & Matching Rule */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                        Destino de esta hoja
                      </label>
                      <select
                        value={activeCustomSheetData.cfg.target}
                        onChange={(e) =>
                          handleChangeSheetTarget(
                            activeCustomSheetData.rawSheet.sheetName,
                            e.target.value as ImportTargetId
                          )
                        }
                        className="w-full px-2.5 py-1.5 text-xs bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg"
                      >
                        {ALL_TARGET_OPTIONS.map((opt) => {
                          const allowed = isTargetAllowedForMember(activeMember, opt.id);
                          return (
                            <option key={opt.id} value={opt.id} disabled={!allowed}>
                              {opt.label}
                              {!allowed ? ' (Sin permiso)' : ''}
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    {activeCustomSheetData.cfg.target !== 'ignore' && (
                      <>
                        <div>
                          <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                            Acción sobre registros
                          </label>
                          <select
                            value={activeCustomSheetData.cfg.updatePreference}
                            onChange={(e) =>
                              updateSheetConfig(activeCustomSheetData.rawSheet.sheetName, (p) => ({
                                ...p,
                                updatePreference: e.target.value as UpdatePreference,
                              }))
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg"
                          >
                            <option value="add_and_update">
                              Agregar nuevos y actualizar existentes
                            </option>
                            <option value="only_new">Solo agregar registros nuevos</option>
                            <option value="only_update">Solo actualizar existentes</option>
                          </select>
                        </div>

                        {activeCustomSheetData.cfg.target === 'companies' && (
                          <>
                            <div>
                              <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                                Regla de identificación
                              </label>
                              <select
                                value={activeCustomSheetData.cfg.matchRule}
                                onChange={(e) =>
                                  updateSheetConfig(
                                    activeCustomSheetData.rawSheet.sheetName,
                                    (p) => ({
                                      ...p,
                                      matchRule: e.target.value as MatchRule,
                                    })
                                  )
                                }
                                className="w-full px-2.5 py-1.5 text-xs bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg"
                              >
                                <option value="cuit_or_name">CUIT o Nombre (Recomendado)</option>
                                <option value="cuit_only">Solo por CUIT</option>
                                <option value="name_only">Solo por Nombre</option>
                              </select>
                            </div>

                            <div>
                              <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                                Estado por defecto (si está vacío)
                              </label>
                              <select
                                value={activeCustomSheetData.cfg.defaultCompanyStatus || ''}
                                onChange={(e) =>
                                  updateSheetConfig(
                                    activeCustomSheetData.rawSheet.sheetName,
                                    (p) => ({
                                      ...p,
                                      defaultCompanyStatus:
                                        (e.target.value as CompanyStatus) || undefined,
                                    })
                                  )
                                }
                                className="w-full px-2.5 py-1.5 text-xs bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg"
                              >
                                <option value="">Pedir revisión si falta</option>
                                {COMPANY_STATUS_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </>
                        )}
                      </>
                    )}
                  </div>

                  {/* Manual Column Mapping & Field Inclusion */}
                  {activeCustomSheetData.cfg.target !== 'ignore' && (
                    <div className="space-y-3">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                        Correspondencia de columnas y campos a importar
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[340px] overflow-y-auto pr-1">
                        {IMPORT_TARGET_SCHEMAS[activeCustomSheetData.cfg.target].fields.map(
                          (field) => {
                            const isEnabled =
                              activeCustomSheetData.cfg.enabledFields[field.key] !== false;
                            return (
                              <div
                                key={field.key}
                                className={`p-2.5 rounded-lg border text-xs space-y-1.5 ${
                                  isEnabled
                                    ? 'bg-[#F8F6F4] dark:bg-[#14141A] border-[#E6E2DC] dark:border-[#2A2A35]'
                                    : 'bg-neutral-50 dark:bg-white/5 border-dashed border-[#E6E2DC] dark:border-[#2A2A35] opacity-60'
                                }`}
                              >
                                <label className="flex items-center gap-2 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={isEnabled}
                                    disabled={field.required}
                                    onChange={(e) =>
                                      updateSheetConfig(
                                        activeCustomSheetData.rawSheet.sheetName,
                                        (p) => ({
                                          ...p,
                                          enabledFields: {
                                            ...p.enabledFields,
                                            [field.key]: e.target.checked,
                                          },
                                        })
                                      )
                                    }
                                    className="rounded"
                                  />
                                  <span className="font-semibold text-[11px] text-[#101014] dark:text-white truncate">
                                    {field.label}
                                    {field.required ? ' *' : ''}
                                  </span>
                                </label>
                                <select
                                  disabled={!isEnabled}
                                  value={activeCustomSheetData.cfg.columnMap[field.key] || ''}
                                  onChange={(e) =>
                                    updateSheetConfig(
                                      activeCustomSheetData.rawSheet.sheetName,
                                      (p) => ({
                                        ...p,
                                        columnMap: {
                                          ...p.columnMap,
                                          [field.key]: e.target.value,
                                        },
                                      })
                                    )
                                  }
                                  className="w-full px-2 py-1 text-[11px] bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded"
                                >
                                  <option value="">— No mapear —</option>
                                  {activeCustomSheetData.rawSheet.headers.map((h) => (
                                    <option key={h} value={h}>
                                      {h}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            );
                          }
                        )}
                      </div>

                      {/* Custom Status Equivalences for Companies */}
                      {activeCustomSheetData.cfg.target === 'companies' && (
                        <div className="pt-3 border-t border-[#E6E2DC] dark:border-[#24242E] space-y-2">
                          <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                            Equivalencias de estados personalizadas
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={newEquivRaw}
                              onChange={(e) => setNewEquivRaw(e.target.value)}
                              placeholder="Valor en tu Excel (ej. En pausa)"
                              className="px-2.5 py-1 text-xs bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg"
                            />
                            <span className="text-xs text-neutral-400">→</span>
                            <select
                              value={newEquivTarget}
                              onChange={(e) => setNewEquivTarget(e.target.value as CompanyStatus)}
                              className="px-2.5 py-1 text-xs bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg"
                            >
                              {COMPANY_STATUS_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={!newEquivRaw.trim()}
                              onClick={() => {
                                applyStatusEquivalenceToSheet(
                                  activeCustomSheetData.rawSheet.sheetName,
                                  newEquivRaw.trim(),
                                  newEquivTarget
                                );
                                setNewEquivRaw('');
                              }}
                              className="px-3 py-1 text-xs font-semibold bg-[#101014] dark:bg-white text-white dark:text-[#101014] rounded-lg disabled:opacity-40 cursor-pointer"
                            >
                              Agregar
                            </button>
                          </div>

                          {Object.keys(activeCustomSheetData.cfg.statusEquivalences).length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {Object.entries(activeCustomSheetData.cfg.statusEquivalences).map(
                                ([rawKey, mappedStatus]) => (
                                  <span
                                    key={rawKey}
                                    className="inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-md"
                                  >
                                    <span>
                                      &ldquo;{rawKey}&rdquo; → <strong>{mappedStatus}</strong>
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateSheetConfig(
                                          activeCustomSheetData.rawSheet.sheetName,
                                          (p) => {
                                            const copy = { ...p.statusEquivalences };
                                            delete copy[rawKey];
                                            return { ...p, statusEquivalences: copy };
                                          }
                                        )
                                      }
                                      className="text-neutral-400 hover:text-[#DC2626] cursor-pointer"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </span>
                                )
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ============================================================ */}
            {/* CONFLICTS & AMBIGUOUS CASES REQUIRING REVIEW                 */}
            {/* ============================================================ */}
            {reviewRows.length > 0 && (
              <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/60 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {reviewRows.length} registro{reviewRows.length === 1 ? '' : 's'} requiere
                      {reviewRows.length === 1 ? '' : 'n'} revisión antes de importar
                    </span>
                  </div>
                  <span className="text-[11px] text-amber-800 dark:text-amber-300">
                    Si no resolvés un caso, se omitirá de forma segura sin escribirse.
                  </span>
                </div>

                <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                  {reviewRows.map((row) => (
                    <div
                      key={row.rowKey}
                      className="bg-white dark:bg-[#1B1B23] border border-amber-200/80 dark:border-amber-900/50 rounded-lg p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-xs font-bold text-[#101014] dark:text-white flex flex-wrap items-center gap-2">
                          <span>{row.displayTitle}</span>
                          <span className="text-[10px] font-mono text-neutral-500">
                            {row.sheetName} · Fila {row.excelRowNumber}
                          </span>
                        </div>
                        <div className="text-[11px] text-amber-800 dark:text-amber-300">
                          {row.reason}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {/* Unknown status resolver */}
                        {row.issueKind === 'unknown_status' && (
                          <>
                            <select
                              defaultValue=""
                              onChange={(e) => {
                                const val = e.target.value as CompanyStatus;
                                if (!val) return;
                                setRowResolution(row.rowKey, { resolvedStatus: val });
                              }}
                              className="px-2.5 py-1 text-[11px] bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg"
                            >
                              <option value="">Elegir estado (solo esta fila)...</option>
                              {COMPANY_STATUS_OPTIONS.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                            {row.rawStatusValue && (
                              <select
                                defaultValue=""
                                onChange={(e) => {
                                  const val = e.target.value as CompanyStatus;
                                  if (!val) return;
                                  applyStatusEquivalenceToSheet(
                                    row.sheetName,
                                    row.rawStatusValue!,
                                    val
                                  );
                                }}
                                className="px-2.5 py-1 text-[11px] bg-amber-100/70 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-lg font-semibold"
                              >
                                <option value="">
                                  Aplicar a todos los &ldquo;{row.rawStatusValue}&rdquo;...
                                </option>
                                {COMPANY_STATUS_OPTIONS.map((o) => (
                                  <option key={o.value} value={o.value}>
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                            )}
                          </>
                        )}

                        {/* Ambiguous company match / CUIT-Name conflict */}
                        {(row.issueKind === 'ambiguous_company_match' ||
                          row.issueKind === 'cuit_name_conflict') &&
                          row.target === 'companies' && (
                            <>
                              <select
                                defaultValue=""
                                onChange={(e) => {
                                  if (!e.target.value) return;
                                  setRowResolution(row.rowKey, {
                                    action: 'update_existing',
                                    targetRecordId: e.target.value,
                                  });
                                }}
                                className="px-2.5 py-1 text-[11px] bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg max-w-[240px]"
                              >
                                <option value="">Actualizar empresa existente...</option>
                                {(row.ambiguousCandidates || []).map((cand) => (
                                  <option key={cand.id} value={cand.id}>
                                    {cand.label} {cand.detail ? `(${cand.detail})` : ''}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={() =>
                                  setRowResolution(row.rowKey, { action: 'create_new' })
                                }
                                className="px-2.5 py-1 text-[11px] font-semibold border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg hover:bg-neutral-100 dark:hover:bg-white/10 cursor-pointer"
                              >
                                Crear como nueva
                              </button>
                            </>
                          )}

                        {/* Unlinked or ambiguous company on child sheets */}
                        {(row.issueKind === 'unlinked_company' ||
                          (row.issueKind === 'ambiguous_company_match' &&
                            row.target !== 'companies')) && (
                          <select
                            defaultValue=""
                            onChange={(e) => {
                              if (!e.target.value) return;
                              setRowResolution(row.rowKey, {
                                action: 'link_company',
                                targetCompanyId: e.target.value,
                              });
                            }}
                            className="px-2.5 py-1 text-[11px] bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg max-w-[260px]"
                          >
                            <option value="">Vincular a empresa...</option>
                            {row.ambiguousCandidates && row.ambiguousCandidates.length > 0 && (
                              <optgroup label="Coincidencias sugeridas">
                                {row.ambiguousCandidates.map((c) => (
                                  <option key={`sug_${c.id}`} value={c.id}>
                                    {c.label} {c.detail ? `(${c.detail})` : ''}
                                  </option>
                                ))}
                              </optgroup>
                            )}
                            <optgroup label="Todas las empresas disponibles">
                              {selectableCompanies.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.nombre}
                                  {c.isNew ? ' (Nueva en archivo)' : ''}
                                </option>
                              ))}
                            </optgroup>
                          </select>
                        )}

                        {/* Always allow explicit Skip */}
                        <button
                          type="button"
                          onClick={() => setRowResolution(row.rowKey, { action: 'skip' })}
                          className="px-2.5 py-1 text-[11px] font-semibold text-neutral-500 hover:text-[#DC2626] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg cursor-pointer"
                        >
                          Omitir fila
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Collapsible Detailed Preview Table */}
            <div className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl overflow-hidden">
              <button
                type="button"
                onClick={() => setShowDetailsTable((v) => !v)}
                className="w-full px-4 py-3 flex items-center justify-between text-xs font-bold text-[#101014] dark:text-white hover:bg-[#F8F6F4] dark:hover:bg-[#14141A] transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  {showDetailsTable ? (
                    <ChevronDown className="w-4 h-4" />
                  ) : (
                    <ChevronRight className="w-4 h-4" />
                  )}
                  <span>
                    Ver detalle de registros analizados ({filteredDetailRows.length} de{' '}
                    {allAnalyzedRows.length})
                  </span>
                </span>
                <span className="text-[11px] font-normal text-neutral-500">
                  Hacé clic para revisar cambios campo por campo
                </span>
              </button>

              {showDetailsTable && (
                <div className="border-t border-[#E6E2DC] dark:border-[#24242E]">
                  {/* Filter bar */}
                  <div className="px-4 py-2.5 bg-[#F8F6F4] dark:bg-[#14141A] flex flex-wrap items-center gap-1.5 border-b border-[#E6E2DC] dark:border-[#24242E]">
                    {(
                      [
                        ['all', `Todos (${allAnalyzedRows.length})`],
                        ['new', `Nuevos (${analysis.totals.newCount})`],
                        ['update', `Actualizar (${analysis.totals.updateCount})`],
                        ['unchanged', `Sin cambios (${analysis.totals.unchangedCount})`],
                        ['review', `Revisión (${analysis.totals.reviewCount})`],
                        ['error', `Errores (${analysis.totals.errorCount})`],
                        ['ignored', `Omitidos (${analysis.totals.ignoredCount})`],
                      ] as Array<[CategoryFilter, string]>
                    ).map(([cat, label]) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setActiveCategory(cat)}
                        className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg cursor-pointer ${
                          activeCategory === cat
                            ? 'bg-[#101014] dark:bg-white text-white dark:text-[#101014]'
                            : 'bg-white dark:bg-[#1B1B23] text-neutral-600 dark:text-neutral-300 border border-[#E6E2DC] dark:border-[#2A2A35]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="overflow-x-auto max-h-[380px] overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#F8F6F4] dark:bg-[#14141A] border-b border-[#E6E2DC] dark:border-[#24242E] sticky top-0">
                        <tr>
                          <th className="py-2 px-3 font-semibold text-neutral-500">Hoja / Fila</th>
                          <th className="py-2 px-3 font-semibold text-neutral-500">Destino</th>
                          <th className="py-2 px-3 font-semibold text-neutral-500">Registro</th>
                          <th className="py-2 px-3 font-semibold text-neutral-500">Estado</th>
                          <th className="py-2 px-3 font-semibold text-neutral-500">
                            Cambios / Observaciones
                          </th>
                          <th className="py-2 px-3 font-semibold text-neutral-500 text-right">
                            Acción
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F0ECE6] dark:divide-[#24242E]">
                        {filteredDetailRows.slice(0, 200).map((row: AnalyzedRow) => (
                          <tr key={row.rowKey}>
                            <td className="py-2 px-3 whitespace-nowrap font-mono text-[11px] text-neutral-500">
                              {row.sheetName} · #{row.excelRowNumber}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap text-[11px] font-semibold">
                              {IMPORT_TARGET_SCHEMAS[row.target].shortLabel}
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-semibold text-[#101014] dark:text-white">
                                {row.displayTitle}
                              </div>
                              {row.displaySubtitle && (
                                <div className="text-[11px] text-neutral-500 truncate max-w-[240px]">
                                  {row.displaySubtitle}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3 whitespace-nowrap">
                              {statusBadge(row.status)}
                            </td>
                            <td className="py-2 px-3 text-[11px]">
                              {row.diffs.length > 0 ? (
                                <div className="space-y-0.5">
                                  {row.diffs.slice(0, 4).map((d) => (
                                    <div key={d.field}>
                                      <span className="font-semibold">{d.label}:</span>{' '}
                                      <span className="text-neutral-400 line-through">
                                        {d.before}
                                      </span>{' '}
                                      →{' '}
                                      <span className="text-blue-700 dark:text-blue-300 font-semibold">
                                        {d.after}
                                      </span>
                                    </div>
                                  ))}
                                  {row.diffs.length > 4 && (
                                    <div className="text-neutral-500">
                                      +{row.diffs.length - 4} campos más
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-neutral-500">
                                  {row.reason ||
                                    (row.status === 'new' ? 'Se creará como registro nuevo' : '—')}
                                </span>
                              )}
                              {row.warnings.length > 0 && (
                                <div className="text-amber-700 dark:text-amber-400 mt-0.5">
                                  Aviso: {row.warnings.join(' · ')}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3 text-right whitespace-nowrap">
                              {row.status === 'ignored' ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setResolutions((prev) => {
                                      const copy = { ...prev };
                                      delete copy[row.rowKey];
                                      return copy;
                                    });
                                    updateSheetConfig(row.sheetName, (p) => ({
                                      ...p,
                                      ignoredRowNumbers: p.ignoredRowNumbers.filter(
                                        (n) => n !== row.excelRowNumber
                                      ),
                                    }));
                                  }}
                                  className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  Incluir
                                </button>
                              ) : row.status === 'new' || row.status === 'update' ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRowResolution(row.rowKey, { action: 'skip' })
                                  }
                                  className="text-[11px] font-semibold text-neutral-500 hover:text-[#DC2626] cursor-pointer"
                                >
                                  Omitir
                                </button>
                              ) : null}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {filteredDetailRows.length > 200 && (
                      <div className="px-4 py-2 text-[11px] text-neutral-500 bg-[#F8F6F4] dark:bg-[#14141A] border-t border-[#E6E2DC] dark:border-[#24242E]">
                        Mostrando las primeras 200 filas de {filteredDetailRows.length}. Todos los
                        registros validados se procesarán al confirmar.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Confirmation Footer Bar */}
            <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-neutral-600 dark:text-neutral-300 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>
                  {analysis.actionableCount > 0
                    ? `Listo para aplicar: ${analysis.totals.newCount} nuevo(s) y ${analysis.totals.updateCount} actualización(es). Sin borrados ni sobrescrituras vacías.`
                    : 'No hay cambios pendientes para importar con la configuración actual.'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {mode === 'auto' && (
                  <button
                    type="button"
                    onClick={() => setMode('custom')}
                    className="px-4 py-2.5 text-xs font-semibold rounded-xl border border-[#E6E2DC] dark:border-[#2A2A35] bg-white dark:bg-[#1B1B23] hover:border-[#101014] flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Personalizar</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={analysis.actionableCount === 0 || committing}
                  onClick={() => void handleConfirmImport()}
                  className="px-5 py-2.5 text-white text-xs font-bold rounded-xl transition-opacity hover:opacity-90 disabled:opacity-45 flex items-center gap-2 cursor-pointer"
                  style={{ backgroundColor: 'var(--brand-primary)' }}
                >
                  <Check className="w-4 h-4" />
                  <span>
                    {committing
                      ? 'Guardando y sincronizando...'
                      : `Confirmar importación (${analysis.actionableCount})`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* STEP 3: FINAL EXECUTION REPORT                                   */}
        {/* ================================================================ */}
        {currentStep === 3 && executionReport && (
          <div className="space-y-4">
            <div className="bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                      Importación completada correctamente
                    </h3>
                    <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-0.5">
                      Archivo: <strong>{executionReport.fileName}</strong>
                      {executionReport.profileName
                        ? ` · Perfil: ${executionReport.profileName}`
                        : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white/80 dark:bg-black/25 text-[#101014] dark:text-white">
                  <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    {executionReport.syncedToCloud
                      ? 'Sincronizado en Firestore'
                      : cloudSyncActive && executionReport.cloudError
                        ? 'Guardado local (error en nube)'
                        : 'Guardado en modo local'}
                  </span>
                </div>
              </div>

              {executionReport.cloudError && (
                <div className="text-xs text-[#DC2626] dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-lg p-2.5">
                  Aviso Cloud: {executionReport.cloudError}. Los datos quedaron resguardados en modo
                  local.
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
                <div className="bg-white dark:bg-[#1B1B23] rounded-lg p-3 border border-emerald-200/70 dark:border-emerald-900/40">
                  <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    {executionReport.totals.created}
                  </div>
                  <div className="text-[11px] text-neutral-500 font-semibold">Creados</div>
                </div>
                <div className="bg-white dark:bg-[#1B1B23] rounded-lg p-3 border border-emerald-200/70 dark:border-emerald-900/40">
                  <div className="text-xl font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                    {executionReport.totals.updated}
                  </div>
                  <div className="text-[11px] text-neutral-500 font-semibold">Actualizados</div>
                </div>
                <div className="bg-white dark:bg-[#1B1B23] rounded-lg p-3 border border-emerald-200/70 dark:border-emerald-900/40">
                  <div className="text-xl font-bold text-neutral-600 dark:text-neutral-300 tabular-nums">
                    {executionReport.totals.unchanged}
                  </div>
                  <div className="text-[11px] text-neutral-500 font-semibold">Sin cambios</div>
                </div>
                <div className="bg-white dark:bg-[#1B1B23] rounded-lg p-3 border border-emerald-200/70 dark:border-emerald-900/40">
                  <div className="text-xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                    {executionReport.totals.skipped}
                  </div>
                  <div className="text-[11px] text-neutral-500 font-semibold">Omitidos</div>
                </div>
                <div className="bg-white dark:bg-[#1B1B23] rounded-lg p-3 border border-emerald-200/70 dark:border-emerald-900/40">
                  <div className="text-xl font-bold text-[#DC2626] dark:text-red-400 tabular-nums">
                    {executionReport.totals.errors}
                  </div>
                  <div className="text-[11px] text-neutral-500 font-semibold">Errores</div>
                </div>
              </div>
            </div>

            {/* Per-Module Breakdown */}
            {executionReport.modules.length > 0 && (
              <div className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F8F6F4] dark:bg-[#14141A] border-b border-[#E6E2DC] dark:border-[#24242E]">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold text-neutral-500">Módulo</th>
                      <th className="py-2.5 px-3 font-semibold text-neutral-500 text-right">
                        Nuevos
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-neutral-500 text-right">
                        Actualizados
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-neutral-500 text-right">
                        Sin cambios
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-neutral-500 text-right">
                        Omitidos
                      </th>
                      <th className="py-2.5 px-4 font-semibold text-neutral-500 text-right">
                        Errores
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F0ECE6] dark:divide-[#24242E]">
                    {executionReport.modules.map((m) => (
                      <tr key={m.target}>
                        <td className="py-2.5 px-4 font-semibold text-[#101014] dark:text-white">
                          {m.label}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-emerald-700 dark:text-emerald-400 font-semibold">
                          {m.created}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-blue-700 dark:text-blue-400 font-semibold">
                          {m.updated}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-neutral-500">
                          {m.unchanged}
                        </td>
                        <td className="py-2.5 px-3 text-right tabular-nums text-amber-700 dark:text-amber-400">
                          {m.skipped}
                        </td>
                        <td className="py-2.5 px-4 text-right tabular-nums text-[#DC2626] dark:text-red-400">
                          {m.errors}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Errors & Skipped Log */}
            {executionReport.issues.length > 0 && (
              <div className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl p-4 space-y-2">
                <div className="text-xs font-bold text-[#101014] dark:text-white">
                  Informe de observaciones y filas no importadas ({executionReport.issues.length})
                </div>
                <div className="max-h-[200px] overflow-y-auto divide-y divide-[#F0ECE6] dark:divide-[#24242E]">
                  {executionReport.issues.map((iss, idx) => (
                    <div key={`${iss.sheetName}_${iss.excelRowNumber}_${idx}`} className="py-2 text-xs">
                      <span className="font-mono text-[11px] text-neutral-500 mr-2">
                        [{iss.sheetName} · Fila {iss.excelRowNumber}]
                      </span>
                      <strong className="text-[#101014] dark:text-white mr-1.5">
                        {iss.title}:
                      </strong>
                      <span className="text-neutral-600 dark:text-neutral-300">{iss.reason}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => downloadImportReportExcel(executionReport, brandName)}
                className="px-4 py-2 text-xs font-semibold rounded-xl border border-[#E6E2DC] dark:border-[#2A2A35] bg-white dark:bg-[#1B1B23] hover:border-[#101014] flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Descargar informe Excel</span>
              </button>
              <button
                type="button"
                onClick={handleResetImporter}
                className="px-5 py-2 text-white text-xs font-bold rounded-xl cursor-pointer"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                Importar otro archivo
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
