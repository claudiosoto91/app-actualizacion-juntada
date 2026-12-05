import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Download,
  FileSpreadsheet,
  HardDriveDownload,
  Lock,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import type { BonusTicketState, TeamMember } from '../types';
import {
  downloadFullJsonBackup,
  exportFullSystemExcelBackup,
  formatBackupDateTime,
  getBackupCounts,
  getLastBackupTimestamp,
  parseAndValidateBackupJson,
  type BackupSystemSettings,
  type ParsedBackupResult,
} from '../utils/backupHelpers';

interface BackupMigrationModalProps {
  open: boolean;
  state: BonusTicketState;
  activeMember: TeamMember;
  activePeriod: string;
  brandName: string;
  cloudSyncActive: boolean;
  onRestoreBackup: (
    nextState: BonusTicketState,
    options: {
      syncToCloud: boolean;
      exactMirror: boolean;
      systemSettings: BackupSystemSettings | null;
    }
  ) => Promise<void>;
  onClose: () => void;
}

export const BackupMigrationModal: React.FC<BackupMigrationModalProps> = ({
  open,
  state,
  activeMember,
  activePeriod,
  brandName,
  cloudSyncActive,
  onRestoreBackup,
  onClose,
}) => {
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => getLastBackupTimestamp());
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [pendingRestore, setPendingRestore] = useState<{
    filename: string;
    parsed: ParsedBackupResult;
  } | null>(null);
  const [syncToCloud, setSyncToCloud] = useState(true);
  const [exactMirror, setExactMirror] = useState(true);
  const [downloadingJson, setDownloadingJson] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const currentCounts = useMemo(() => getBackupCounts(state), [state]);

  if (!open) return null;

  const moduleAuditRows = [
    { label: 'Empresas (Activas, Prospectos, Bajas, Otros)', value: currentCounts.companies },
    { label: 'Cobranzas mensuales (todos los períodos)', value: currentCounts.payments },
    { label: 'Eventos de Cobranza (pagos, lotes, compromisos)', value: currentCounts.cobranzaEvents },
    {
      label: 'Reseteos de Cobranza (+ detalle por empresa)',
      value: `${currentCounts.cobranzaResets} (${currentCounts.cobranzaResetItems} ítems)`,
    },
    { label: 'Planificación Semanal (Kanban completo)', value: currentCounts.planTasks },
    { label: 'Tareas y acuerdos de reuniones semanales', value: currentCounts.tasks },
    { label: 'Alertas mensuales recurrentes colaborativas', value: currentCounts.recurringAlerts },
    { label: 'Marketing · Reportes Meta Business Suite', value: currentCounts.metaReports },
    { label: 'Marketing · Campañas y Especiales', value: currentCounts.marketingEspeciales },
    { label: 'Marketing · Entregables, Reels y Sorteos', value: currentCounts.marketingReelsSorteos },
    { label: 'Marketing · Bitácora semanal', value: currentCounts.marketingLogs },
    { label: 'Fidelizaciones comerciales', value: currentCounts.fidelizaciones },
    { label: 'Historial de actividad de empresas', value: currentCounts.companyActivities },
    { label: 'Vínculos de tareas con Google Calendar', value: currentCounts.calendarLinks },
    {
      label: 'Configuración general, rubros y Calendar',
      value: currentCounts.hasConfig ? 'Incluida (100%)' : 'Por defecto',
    },
    {
      label: 'Ajustes del sistema (período, tema, auto-reset)',
      value: 'Incluidos (100%)',
    },
  ];

  const handleDownloadJson = async () => {
    setDownloadingJson(true);
    setFeedback(null);
    try {
      const result = await downloadFullJsonBackup(state, activeMember, brandName, {
        activePeriod,
        cloudSyncActive,
      });
      setLastBackupAt(result.exportedAt);
      const shortHash = result.checksumSha256 ? ` · SHA-256: ${result.checksumSha256.slice(0, 10)}…` : '';
      setFeedback({
        type: 'ok',
        text: `Backup completo descargado (${result.filename}, ${result.sizeKb} KB · ${result.counts.totalRecords} registros${shortHash}).`,
      });
    } catch {
      setFeedback({
        type: 'error',
        text: 'No se pudo generar el archivo de backup JSON.',
      });
    } finally {
      setDownloadingJson(false);
    }
  };

  const handleDownloadFullExcel = () => {
    const result = exportFullSystemExcelBackup(state, activePeriod, brandName);
    setFeedback({
      type: 'ok',
      text: `Backup Excel detallado descargado (${result.filename} · ${result.sheetCount} hojas completas).`,
    });
  };

  const handleFileChange = async (file: File | null) => {
    if (!file) return;
    setFeedback(null);
    const text = await file.text();
    const result = await parseAndValidateBackupJson(text, state);
    if (!result.ok) {
      setPendingRestore(null);
      setFeedback({ type: 'error', text: result.error });
      return;
    }
    setPendingRestore({ filename: file.name, parsed: result });
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setRestoring(true);
    setFeedback(null);
    try {
      await onRestoreBackup(pendingRestore.parsed.state, {
        syncToCloud: cloudSyncActive && syncToCloud,
        exactMirror: cloudSyncActive && syncToCloud && exactMirror,
        systemSettings: pendingRestore.parsed.systemSettings,
      });
      setFeedback({
        type: 'ok',
        text:
          cloudSyncActive && syncToCloud
            ? `Sistema levantado y restaurado por completo (${pendingRestore.parsed.counts.totalRecords} registros + configuración) y sincronizado con Firebase Firestore.`
            : `Sistema restaurado por completo (${pendingRestore.parsed.counts.totalRecords} registros + configuración).`,
      });
      setPendingRestore(null);
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text:
          err instanceof Error
            ? `Se restauró localmente, pero falló la sincronización en Firestore: ${err.message}`
            : 'Ocurrió un error al completar la restauración.',
      });
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-migration-title"
    >
      <div className="bg-white dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 bg-[#101014] text-white border-b border-white/10 flex items-start justify-between gap-4 shrink-0">
          <div className="flex items-start gap-3.5">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                Resguardo Total y Recuperación ante Caídas · {brandName}
              </div>
              <h2
                id="backup-migration-title"
                className="text-lg sm:text-xl font-bold text-white tracking-tight mt-0.5"
              >
                Backup Completo del Sistema y Migración
              </h2>
              <p className="text-xs text-neutral-400 mt-0.5">
                Último backup descargado: {formatBackupDateTime(lastBackupAt)} · Estado nube:{' '}
                <strong className={cloudSyncActive ? 'text-emerald-400' : 'text-neutral-300'}>
                  {cloudSyncActive ? 'Firebase Firestore sincronizado' : 'Modo local'}
                </strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-1.5 text-neutral-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5 bg-[#F8F6F4] dark:bg-[#0E0E13]">
          {/* Section 1: Export / Download Full System Backup */}
          <div className="bg-white dark:bg-[#16161D] border border-[#E6E2DC] dark:border-[#24242E] rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[#101014] dark:text-white">
                  1. Generar Backup Maestro Completo (sin omitir ningún dato)
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  El archivo <strong>.json</strong> guarda las 16 tablas, historiales, vínculos,
                  alertas y ajustes con firma de integridad <strong>SHA-256</strong> para levantar
                  todo el sistema exactamente igual en caso de caída o migración.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={downloadingJson}
                onClick={() => void handleDownloadJson()}
                className="px-4 py-2.5 text-white text-xs font-bold rounded-xl transition-opacity hover:opacity-90 disabled:opacity-50 flex items-center gap-2 cursor-pointer"
                style={{ backgroundColor: 'var(--brand-primary)' }}
              >
                <HardDriveDownload className="w-4 h-4" />
                <span>
                  {downloadingJson
                    ? 'Generando backup verificado...'
                    : 'Descargar Backup Maestro Completo (.json)'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleDownloadFullExcel}
                className="px-4 py-2.5 bg-[#F8F6F4] dark:bg-[#1C1C24] border border-[#E6E2DC] dark:border-[#2A2A35] hover:border-[#101014] dark:hover:border-neutral-400 text-[#101014] dark:text-white text-xs font-semibold rounded-xl transition-colors flex items-center gap-2 cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Descargar Excel Detallado (16 hojas .xlsx)</span>
              </button>
            </div>

            {/* Exhaustive 16-module audit table */}
            <div className="pt-2 border-t border-[#F0ECE6] dark:border-[#24242E] space-y-2.5">
              <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                <span>Detalle exacto de módulos incluidos (100% del sistema)</span>
                <span className="text-[#101014] dark:text-white tabular-nums">
                  {currentCounts.totalRecords} registros totales
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                {moduleAuditRows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 bg-[#F8F6F4] dark:bg-[#1B1B23] rounded-lg"
                  >
                    <span className="text-neutral-600 dark:text-neutral-300 truncate">
                      {row.label}
                    </span>
                    <span className="font-bold text-[#101014] dark:text-white tabular-nums shrink-0">
                      {row.value}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Section 2: Disaster Recovery / Restore */}
          <div className="bg-white dark:bg-[#16161D] border border-[#E6E2DC] dark:border-[#24242E] rounded-xl p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#101014] dark:text-white">
                2. Levantar o migrar el sistema desde un Backup (.json)
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                Restaura la totalidad de empresas, cobranzas, reseteos, planificación, alertas,
                marketing, historial y configuraciones. Verificamos el archivo antes de aplicar.
              </p>
            </div>

            {!pendingRestore ? (
              <label className="block border-2 border-dashed border-[#D8D3CC] dark:border-[#2E2E3A] hover:border-[#101014] dark:hover:border-neutral-400 rounded-xl p-5 text-center cursor-pointer transition-colors bg-[#F8F6F4] dark:bg-[#1B1B23]">
                <input
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(e) => {
                    void handleFileChange(e.target.files?.[0] ?? null);
                    e.target.value = '';
                  }}
                />
                <Upload className="w-5 h-5 text-neutral-400 mx-auto mb-1.5" />
                <div className="text-xs font-bold text-[#101014] dark:text-white">
                  Elegir archivo de Backup Maestro (.json) para restaurar
                </div>
                <div className="text-[11px] text-neutral-500 mt-0.5">
                  Verifica integridad SHA-256 y admite backups v3, v2 y respaldos anteriores
                </div>
              </label>
            ) : (
              <div className="p-4 bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800/60 rounded-xl space-y-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-xs space-y-1 min-w-0">
                      <div className="font-bold text-[#101014] dark:text-white truncate">
                        Archivo listo: {pendingRestore.filename}
                      </div>
                      <div className="text-neutral-600 dark:text-neutral-300">
                        {pendingRestore.parsed.exportedAt
                          ? `Generado el ${formatBackupDateTime(pendingRestore.parsed.exportedAt)}`
                          : 'Respaldo JSON compatible'}
                        {pendingRestore.parsed.exportedBy
                          ? ` por ${pendingRestore.parsed.exportedBy}`
                          : ''}
                        {' · '}
                        <strong>{pendingRestore.parsed.counts.totalRecords} registros</strong>
                      </div>
                    </div>
                  </div>

                  {pendingRestore.parsed.integrityStatus === 'verified' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                      <Lock className="w-3.5 h-3.5" />
                      <span>SHA-256 verificado</span>
                    </span>
                  )}
                  {pendingRestore.parsed.integrityStatus === 'mismatch' && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#DC2626] dark:text-red-400 shrink-0">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>Archivo alterado</span>
                    </span>
                  )}
                </div>

                {/* Detailed counts preview of the backup file */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="px-2.5 py-1.5 bg-white dark:bg-[#16161D] rounded-lg border border-amber-200/70 dark:border-amber-800/40">
                    <span className="text-neutral-500">Empresas: </span>
                    <strong className="text-[#101014] dark:text-white tabular-nums">
                      {pendingRestore.parsed.counts.companies}
                    </strong>
                  </div>
                  <div className="px-2.5 py-1.5 bg-white dark:bg-[#16161D] rounded-lg border border-amber-200/70 dark:border-amber-800/40">
                    <span className="text-neutral-500">Cobranzas: </span>
                    <strong className="text-[#101014] dark:text-white tabular-nums">
                      {pendingRestore.parsed.counts.payments}
                    </strong>
                  </div>
                  <div className="px-2.5 py-1.5 bg-white dark:bg-[#16161D] rounded-lg border border-amber-200/70 dark:border-amber-800/40">
                    <span className="text-neutral-500">Eventos/Resets: </span>
                    <strong className="text-[#101014] dark:text-white tabular-nums">
                      {pendingRestore.parsed.counts.cobranzaEvents +
                        pendingRestore.parsed.counts.cobranzaResets}
                    </strong>
                  </div>
                  <div className="px-2.5 py-1.5 bg-white dark:bg-[#16161D] rounded-lg border border-amber-200/70 dark:border-amber-800/40">
                    <span className="text-neutral-500">Planificación: </span>
                    <strong className="text-[#101014] dark:text-white tabular-nums">
                      {pendingRestore.parsed.counts.planTasks + pendingRestore.parsed.counts.tasks}
                    </strong>
                  </div>
                  <div className="px-2.5 py-1.5 bg-white dark:bg-[#16161D] rounded-lg border border-amber-200/70 dark:border-amber-800/40">
                    <span className="text-neutral-500">Alertas: </span>
                    <strong className="text-[#101014] dark:text-white tabular-nums">
                      {pendingRestore.parsed.counts.recurringAlerts}
                    </strong>
                  </div>
                  <div className="px-2.5 py-1.5 bg-white dark:bg-[#16161D] rounded-lg border border-amber-200/70 dark:border-amber-800/40">
                    <span className="text-neutral-500">Marketing: </span>
                    <strong className="text-[#101014] dark:text-white tabular-nums">
                      {pendingRestore.parsed.counts.metaReports +
                        pendingRestore.parsed.counts.marketingEspeciales +
                        pendingRestore.parsed.counts.marketingReelsSorteos +
                        pendingRestore.parsed.counts.marketingLogs}
                    </strong>
                  </div>
                  <div className="px-2.5 py-1.5 bg-white dark:bg-[#16161D] rounded-lg border border-amber-200/70 dark:border-amber-800/40">
                    <span className="text-neutral-500">Fidel./Activ.: </span>
                    <strong className="text-[#101014] dark:text-white tabular-nums">
                      {pendingRestore.parsed.counts.fidelizaciones +
                        pendingRestore.parsed.counts.companyActivities}
                    </strong>
                  </div>
                  <div className="px-2.5 py-1.5 bg-white dark:bg-[#16161D] rounded-lg border border-amber-200/70 dark:border-amber-800/40">
                    <span className="text-neutral-500">Calendar Links: </span>
                    <strong className="text-[#101014] dark:text-white tabular-nums">
                      {pendingRestore.parsed.counts.calendarLinks}
                    </strong>
                  </div>
                </div>

                {cloudSyncActive && (
                  <div className="space-y-2 pt-1">
                    <label className="flex items-center gap-2 text-xs font-semibold text-[#101014] dark:text-neutral-200 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={syncToCloud}
                        onChange={(e) => setSyncToCloud(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#101014]"
                      />
                      <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                      <span>Subir y restaurar también en Firebase Firestore</span>
                    </label>

                    {syncToCloud && (
                      <label className="flex items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300 pl-6 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={exactMirror}
                          onChange={(e) => setExactMirror(e.target.checked)}
                          className="w-3.5 h-3.5 rounded accent-[#101014]"
                        />
                        <span>
                          Espejo exacto 1:1 en la nube (elimina registros viejos que no estén en el
                          backup)
                        </span>
                      </label>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => void handleConfirmRestore()}
                    className="px-4 py-2 bg-[#101014] dark:bg-white text-white dark:text-[#101014] disabled:opacity-50 text-xs font-bold rounded-lg flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {restoring ? 'Levantando sistema...' : 'Confirmar restauración completa'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={restoring || downloadingJson}
                    onClick={() => void handleDownloadJson()}
                    className="px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] text-xs font-semibold text-[#101014] dark:text-white rounded-lg cursor-pointer"
                  >
                    Guardar copia preventiva primero
                  </button>

                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => setPendingRestore(null)}
                    className="px-3 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-[#101014] dark:hover:text-white cursor-pointer"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}
          </div>

          {feedback && (
            <div
              className={`rounded-xl px-4 py-3 text-xs font-semibold flex items-center gap-2 border ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-950/35 border-red-200 dark:border-red-900/60 text-[#DC2626] dark:text-red-300'
              }`}
            >
              {feedback.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-white dark:bg-[#14141A] border-t border-[#E6E2DC] dark:border-[#24242E] flex items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
            Nota: por seguridad, las sesiones de Google se reconectan al iniciar en un entorno nuevo.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-[#101014] dark:bg-white text-white dark:text-[#101014] text-xs font-bold rounded-lg hover:opacity-90 cursor-pointer shrink-0"
          >
            Cerrar
          </button>
        </div>
      </div>
    </div>
  );
};
