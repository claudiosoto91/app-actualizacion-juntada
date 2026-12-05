import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CheckCircle2,
  Download,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BonusTicketState, TeamMember } from '../types';
import type { UniversalImportCommitPayload } from '../types/importer';
import { CURRENT_PERIOD } from '../data/seedData';
import { exportDashboardConsolidatedExcel } from '../utils/planHelpers';
import { GoogleCalendarConfigSection } from '../components/GoogleCalendarConfigSection';
import { UniversalImporterPanel } from '../components/UniversalImporterPanel';
import type { GoogleCalendarConfig } from '../types/calendar';
import {
  applyRestoredSystemSettings,
  downloadFullJsonBackup,
  parseAndValidateBackupJson,
} from '../utils/backupHelpers';

interface DatosCloudViewProps {
  state: BonusTicketState;
  activeMember: TeamMember;
  authToken: string;
  calendarConfig: GoogleCalendarConfig;
  onUpdateCalendarConfig: (next: GoogleCalendarConfig) => void;
  firebaseUser: User | null;
  cloudSyncActive: boolean;
  cloudBusy: boolean;
  cloudError: string;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  onPushLocalToCloud: () => Promise<void>;
  onCommitUniversalImport: (
    payload: UniversalImportCommitPayload
  ) => Promise<{ syncedToCloud: boolean; cloudError?: string }>;
  onRestoreState: (nextState: BonusTicketState) => void;
  onResetSeedData: () => void;
  onClearAllData: () => void;
}

export const DatosCloudView: React.FC<DatosCloudViewProps> = ({
  state,
  activeMember,
  authToken,
  calendarConfig,
  onUpdateCalendarConfig,
  cloudSyncActive,
  onCommitUniversalImport,
  onRestoreState,
  onClearAllData,
}) => {
  const brandName =
    state.config?.brandName && state.config.brandName !== 'Syncro'
      ? state.config.brandName
      : 'Bonus Ticket';

  const [confirmClear, setConfirmClear] = useState(false);
  const [backupMessage, setBackupMessage] = useState('');

  const handleExportJsonBackup = async () => {
    const result = await downloadFullJsonBackup(state, activeMember, brandName, {
      activePeriod: CURRENT_PERIOD,
      cloudSyncActive,
    });
    setBackupMessage(
      `Backup maestro descargado (${result.filename}) con ${result.counts.totalRecords} registros.`
    );
  };

  const handleImportJsonBackup = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    const parsed = await parseAndValidateBackupJson(text, state);
    if (!parsed.ok) {
      setBackupMessage(parsed.error);
      return;
    }
    applyRestoredSystemSettings(parsed.systemSettings);
    onRestoreState(parsed.state);
    setBackupMessage(
      `Respaldo restaurado: ${parsed.counts.companies} empresas y ${parsed.counts.totalRecords} registros totales cargados.`
    );
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
            Migración sin re-tipear + Base de Datos en la Nube
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#101014] dark:text-[#F3F4F6] tracking-tight">
            Datos y Cloud
          </h1>
        </div>
        <button
          type="button"
          onClick={() => exportDashboardConsolidatedExcel(state, CURRENT_PERIOD, brandName)}
          className="px-3.5 py-2 bg-[#F8F6F4] dark:bg-[#16161D] border border-[#E6E2DC] dark:border-[#24242E] hover:border-[#101014] text-[#101014] dark:text-white text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap self-start md:self-auto cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Exportar Consolidado Excel</span>
        </button>
      </div>

      {/* PANEL 1: Universal Excel / CSV Importer */}
      <UniversalImporterPanel
        state={state}
        activeMember={activeMember}
        brandName={brandName}
        cloudSyncActive={cloudSyncActive}
        onCommitImport={onCommitUniversalImport}
      />

      {/* PANEL 2B: Google Calendar Connection & Institutional Setup (Disponible para todas las áreas) */}
      <GoogleCalendarConfigSection
        authToken={authToken}
        activeMember={activeMember}
        calendarConfig={calendarConfig}
        onUpdateCalendarConfig={onUpdateCalendarConfig}
        cloudSyncActive={cloudSyncActive}
      />

      {/* PANEL 3: Respaldo JSON y Limpieza de Base */}
      <section className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-6 space-y-4">
        <div>
          <h2 className="text-base font-bold text-[#101014] dark:text-white">
            Respaldo JSON y Limpieza de Datos
          </h2>
          <p className="text-xs text-neutral-500">
            Exportá una copia completa en JSON, restaurá desde archivo o limpiá la base de datos de{' '}
            {brandName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleExportJsonBackup()}
            className="px-4 py-2 bg-[#101014] dark:bg-white text-white dark:text-[#101014] text-xs font-bold rounded-lg flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Descargar Respaldo JSON</span>
          </button>

          <label className="px-4 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] text-xs font-semibold rounded-lg flex items-center gap-2 cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>Restaurar desde JSON</span>
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => void handleImportJsonBackup(e.target.files?.[0] ?? null)}
            />
          </label>

          {confirmClear ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onClearAllData();
                  setConfirmClear(false);
                  setBackupMessage(
                    cloudSyncActive
                      ? 'Base local y nube limpiadas por completo (se conservó tu configuración).'
                      : 'Base local limpiada por completo (se conservó tu configuración).'
                  );
                }}
                className="px-4 py-2 bg-[#DC2626] text-white text-xs font-bold rounded-lg cursor-pointer"
              >
                Confirmar limpieza total
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="px-3 py-2 text-xs text-neutral-500 cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="px-4 py-2 bg-white dark:bg-[#1B1B23] border border-red-200 dark:border-red-900/55 text-[#DC2626] dark:text-red-400 text-xs font-semibold rounded-lg flex items-center gap-2 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Limpiar datos</span>
            </button>
          )}
        </div>

        {backupMessage && (
          <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4" />
            <span>{backupMessage}</span>
          </div>
        )}
      </section>
    </div>
  );
};
