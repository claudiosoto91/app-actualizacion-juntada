import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  Calendar,
  Check,
  CheckSquare,
  ClipboardPlus,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Image as ImageIcon,
  Layers,
  Loader2,
  Megaphone,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  DEFAULT_COMPANY_CONFIG,
  MARKETING_CAMPAIGN_STATUSES,
  MARKETING_CAMPAIGN_TYPES,
  MARKETING_DELIVERABLE_FORMATS,
  MARKETING_DELIVERABLE_OBJECTIVES,
  type Company,
  type CompanyConfig,
  type MarketingCampaignStatus,
  type MarketingCampaignType,
  type MarketingDeliverableFormat,
  type MarketingDeliverableObjective,
  type MarketingEspecial,
  type MarketingLog,
  type MarketingReelSorteo,
  type MetaReport,
  type PlanTask,
} from '../types';
import {
  formatNumber,
  parseMetaCsvTexts,
  sanitizeFirestoreId,
} from '../utils/calculations';
import { exportMarketingExcel } from '../utils/planHelpers';
import { QuickTaskModal } from '../components/QuickTaskModal';

interface MarketingViewProps {
  companies: Company[];
  config?: CompanyConfig;
  authToken?: string | null;
  metaReports: MetaReport[];
  marketingLogs: MarketingLog[];
  marketingEspeciales: MarketingEspecial[];
  marketingReelsSorteos: MarketingReelSorteo[];
  onAddMetaReport: (report: MetaReport) => void;
  onDeleteMetaReport: (id: string) => void;
  onSaveMarketingLog: (log: MarketingLog) => void;
  onDeleteMarketingLog?: (id: string) => void;
  onSaveMarketingEspecial: (especial: MarketingEspecial) => void;
  onDeleteMarketingEspecial: (id: string) => void;
  onAddMarketingReelSorteo: (item: MarketingReelSorteo) => void;
  onDeleteMarketingReelSorteo: (id: string) => void;
  onAddPlanTask: (task: PlanTask) => void;
}

type MarketingSubModule = 'campanas' | 'contenidos' | 'bitacora' | 'reportes';
type ReportInputMode = 'csv' | 'vision';

const SAMPLE_META_CSV = `Fecha,Alcance,Visualizaciones,Visitas al perfil,Interacciones,Clics en el enlace,Nuevos seguidores
2026-11-18,18400,36200,980,1420,310,92
2026-11-19,21100,41800,1140,1680,385,114
2026-11-20,24600,49300,1390,2040,460,138
2026-11-21,23200,46100,1260,1890,420,121`;

function calcInclusiveDays(startIso: string, endIso: string): number {
  if (!startIso || !endIso) return 1;
  const s = new Date(`${startIso}T00:00:00`);
  const e = new Date(`${endIso}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return 1;
  const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  return Math.max(1, diff);
}

function fileToBase64(file: File): Promise<{ mimeType: string; data: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const commaIdx = res.indexOf(',');
      const data = commaIdx >= 0 ? res.slice(commaIdx + 1) : res;
      resolve({ mimeType: file.type || 'image/png', data });
    };
    reader.onerror = () => reject(new Error(`No se pudo leer ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export const MarketingView: React.FC<MarketingViewProps> = ({
  companies,
  config = DEFAULT_COMPANY_CONFIG,
  authToken,
  metaReports,
  marketingLogs,
  marketingEspeciales,
  marketingReelsSorteos,
  onAddMetaReport,
  onDeleteMetaReport,
  onSaveMarketingLog,
  onDeleteMarketingLog,
  onSaveMarketingEspecial,
  onDeleteMarketingEspecial,
  onAddMarketingReelSorteo,
  onDeleteMarketingReelSorteo,
  onAddPlanTask,
}) => {
  const [activeSub, setActiveSub] = useState<MarketingSubModule>('campanas');
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const rubros = config.rubros.length > 0 ? config.rubros : DEFAULT_COMPANY_CONFIG.rubros;
  const channels =
    config.marketingChannels.length > 0
      ? config.marketingChannels
      : DEFAULT_COMPANY_CONFIG.marketingChannels;
  const checklistItems =
    config.weeklyChecklistItems.length > 0
      ? config.weeklyChecklistItems
      : DEFAULT_COMPANY_CONFIG.weeklyChecklistItems;

  // =========================================================================
  // SUB-MÓDULO 1: CAMPAÑAS Y PROMOCIONES
  // =========================================================================
  const [campMonthFilter, setCampMonthFilter] = useState('2026-11');
  const [campNombre, setCampNombre] = useState('');
  const [campTipo, setCampTipo] = useState<MarketingCampaignType>('Promoción Comercial');
  const [campEstado, setCampEstado] = useState<MarketingCampaignStatus>('Planificada');
  const [campInicio, setCampInicio] = useState('2026-11-25');
  const [campFin, setCampFin] = useState('2026-11-27');
  const [campRubros, setCampRubros] = useState<string[]>([]);
  const [campObs, setCampObs] = useState('');

  const filteredCampaigns = useMemo(() => {
    return marketingEspeciales
      .filter((c) => {
        if (!campMonthFilter || campMonthFilter === 'all') return true;
        return (
          c.fechaInicio.startsWith(campMonthFilter) || c.fechaFin.startsWith(campMonthFilter)
        );
      })
      .sort((a, b) => b.fechaInicio.localeCompare(a.fechaInicio));
  }, [marketingEspeciales, campMonthFilter]);

  const toggleCampRubro = (r: string) => {
    setCampRubros((prev) => (prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r]));
  };

  const handleCreateCampaign = (e: React.FormEvent) => {
    e.preventDefault();
    if (!campNombre.trim()) return;
    const item: MarketingEspecial = {
      id: sanitizeFirestoreId('camp'),
      nombre: campNombre.trim(),
      tipo: campTipo,
      estado: campEstado,
      fechaInicio: campInicio,
      fechaFin: campFin >= campInicio ? campFin : campInicio,
      rubros: campRubros.length > 0 ? campRubros : [rubros[0] || 'General'],
      video3DiasAntes: false,
      placa1DiaAntes: false,
      historiasDelDia: false,
      observaciones: campObs.trim() || undefined,
    };
    onSaveMarketingEspecial(item);
    setCampNombre('');
    setCampRubros([]);
    setCampObs('');
  };

  const cycleCampaignStatus = (item: MarketingEspecial) => {
    const order: MarketingCampaignStatus[] = ['Planificada', 'Activa', 'Finalizada'];
    const currentIdx = order.indexOf(item.estado || 'Planificada');
    const next = order[(currentIdx + 1) % order.length];
    onSaveMarketingEspecial({ ...item, estado: next });
  };

  // =========================================================================
  // SUB-MÓDULO 2: CONTENIDOS Y ENTREGABLES CLAVE
  // =========================================================================
  const [delivMonthFilter, setDelivMonthFilter] = useState('2026-11');
  const [delivFormatFilter, setDelivFormatFilter] = useState('Todos');
  const [delivFecha, setDelivFecha] = useState(new Date().toISOString().slice(0, 10));
  const [delivFormato, setDelivFormato] = useState<MarketingDeliverableFormat>('Video / Reel');
  const [delivObjetivo, setDelivObjetivo] = useState<MarketingDeliverableObjective>('Leads/Ventas');
  const [delivCanal, setDelivCanal] = useState(channels[0] || 'Instagram');
  const [delivTitulo, setDelivTitulo] = useState('');
  const [delivCompanyId, setDelivCompanyId] = useState('');
  const [delivEnlace, setDelivEnlace] = useState('');

  const filteredDeliverables = useMemo(() => {
    return marketingReelsSorteos
      .filter((d) => {
        if (delivMonthFilter !== 'all' && !d.fecha.startsWith(delivMonthFilter)) return false;
        if (delivFormatFilter !== 'Todos' && d.categoria !== delivFormatFilter) return false;
        return true;
      })
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
  }, [marketingReelsSorteos, delivMonthFilter, delivFormatFilter]);

  const handleCreateDeliverable = (e: React.FormEvent) => {
    e.preventDefault();
    if (!delivTitulo.trim()) return;
    const comp = companies.find((c) => c.id === delivCompanyId);
    const created: MarketingReelSorteo = {
      id: sanitizeFirestoreId('deliv'),
      fecha: delivFecha,
      categoria: delivFormato,
      objetivo: delivObjetivo,
      canal: delivCanal,
      titulo: delivTitulo.trim(),
      empresaId: comp?.id,
      empresaNombre: comp?.nombre,
      enlace: delivEnlace.trim() || undefined,
    };
    onAddMarketingReelSorteo(created);
    setDelivTitulo('');
    setDelivCompanyId('');
    setDelivEnlace('');
  };

  // =========================================================================
  // SUB-MÓDULO 3: BITÁCORA SEMANAL RÁPIDA (1 MINUTO)
  // =========================================================================
  const [logSemana, setLogSemana] = useState('Semana 4 - Nov 2026');
  const [logFecha, setLogFecha] = useState(new Date().toISOString().slice(0, 10));
  const [logChecks, setLogChecks] = useState<Record<string, boolean>>({});
  const [logNotas, setLogNotas] = useState('');

  const completedChecklistCount = checklistItems.filter((item) => Boolean(logChecks[item])).length;

  const handleSaveWeeklyClose = (e: React.FormEvent) => {
    e.preventDefault();
    if (!logSemana.trim()) return;
    const newLog: MarketingLog = {
      id: sanitizeFirestoreId('mlog'),
      semana: logSemana.trim(),
      fecha: logFecha,
      tipoEntrega: 'Checklist Semanal',
      checks: { ...logChecks },
      notas: logNotas.trim() || undefined,
    };
    onSaveMarketingLog(newLog);
    setLogNotas('');
  };

  // =========================================================================
  // SUB-MÓDULO 4: REPORTES DE RENDIMIENTO (CSV + GEMINI VISION IA)
  // =========================================================================
  const [reportMode, setReportMode] = useState<ReportInputMode>('csv');
  const [reportPeriod, setReportPeriod] = useState('Noviembre 2026 (Sem 4)');
  const [draftReport, setDraftReport] = useState<{
    origen: MetaReport['origen'];
    alcance: number;
    visualizaciones: number;
    visitasPerfil: number;
    interacciones: number;
    clicsEnlace: number;
    nuevosSeguidores: number;
    analisisEjecutivo: string;
    recomendaciones?: string[];
  } | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState('');

  const handleCsvFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setReportError('');
    try {
      const entries: Array<{ name: string; content: string }> = [];
      for (const f of Array.from(files)) {
        entries.push({ name: f.name, content: await f.text() });
      }
      const parsed = parseMetaCsvTexts(entries);
      setDraftReport({
        origen: 'CSV Meta',
        alcance: parsed.alcance,
        visualizaciones: parsed.visualizaciones,
        visitasPerfil: parsed.visitasPerfil,
        interacciones: parsed.interacciones,
        clicsEnlace: parsed.clicsEnlace,
        nuevosSeguidores: parsed.nuevosSeguidores,
        analisisEjecutivo: `Importación de ${parsed.filesProcessed} archivo(s) CSV (${parsed.detectedMetrics.join(', ') || 'métricas generales'}). Alcance total de ${formatNumber(parsed.alcance)} y ${formatNumber(parsed.clicsEnlace)} clics de conversión.`,
      });
    } catch (err: unknown) {
      setReportError(err instanceof Error ? err.message : 'No se pudieron procesar los archivos CSV.');
    }
  };

  const handleLoadSampleCsv = () => {
    setReportError('');
    const parsed = parseMetaCsvTexts([{ name: 'demo_meta.csv', content: SAMPLE_META_CSV }]);
    setDraftReport({
      origen: 'CSV Meta',
      alcance: parsed.alcance,
      visualizaciones: parsed.visualizaciones,
      visitasPerfil: parsed.visitasPerfil,
      interacciones: parsed.interacciones,
      clicsEnlace: parsed.clicsEnlace,
      nuevosSeguidores: parsed.nuevosSeguidores,
      analisisEjecutivo: `Reporte demo procesado desde CSV: ${formatNumber(parsed.alcance)} de alcance, ${formatNumber(parsed.visualizaciones)} visualizaciones y ${formatNumber(parsed.clicsEnlace)} clics al sitio web.`,
    });
  };

  const handleVisionFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setReportError('');
    setReportBusy(true);
    try {
      const selected = Array.from(files).slice(0, 6);
      const images = await Promise.all(selected.map(fileToBase64));

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }

      const res = await fetch('/api/marketing/analyze-screenshots', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          images,
          periodLabel: reportPeriod,
          brandName: config.brandName || 'Bonus Ticket',
        }),
      });

      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || 'Error analizando las capturas con Gemini Vision.');
      }

      const recs = Array.isArray(payload.recomendaciones)
        ? payload.recomendaciones.map(String)
        : [];
      const recSuffix = recs.length > 0 ? ` | Acciones sugeridas: ${recs.join(' · ')}` : '';

      setDraftReport({
        origen: 'Gemini Vision',
        alcance: Number(payload.alcance) || 0,
        visualizaciones: Number(payload.visualizaciones) || 0,
        visitasPerfil: Number(payload.visitasPerfil) || 0,
        interacciones: Number(payload.interacciones) || 0,
        clicsEnlace: Number(payload.clicsEnlace) || 0,
        nuevosSeguidores: Number(payload.nuevosSeguidores) || 0,
        analisisEjecutivo: `${payload.analisisEjecutivo || ''}${recSuffix}`.trim(),
        recomendaciones: recs,
      });
    } catch (err: unknown) {
      setReportError(
        err instanceof Error ? err.message : 'No se pudo completar el análisis con IA.'
      );
    } finally {
      setReportBusy(false);
    }
  };

  const handleCommitReport = () => {
    if (!draftReport) return;
    const saved: MetaReport = {
      id: sanitizeFirestoreId('rep'),
      periodo: reportPeriod.trim() || 'Reporte sin título',
      fechaCarga: new Date().toISOString().slice(0, 10),
      origen: draftReport.origen,
      alcance: draftReport.alcance,
      visualizaciones: draftReport.visualizaciones,
      visitasPerfil: draftReport.visitasPerfil,
      interacciones: draftReport.interacciones,
      clicsEnlace: draftReport.clicsEnlace,
      nuevosSeguidores: draftReport.nuevosSeguidores,
      analisisEjecutivo: draftReport.analisisEjecutivo,
    };
    onAddMetaReport(saved);
    setDraftReport(null);
  };

  const previewDurationDays = calcInclusiveDays(campInicio, campFin);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
            Cero burocracia diaria · Carga automática de métricas y bitácora semanal en 2 minutos
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#101014] dark:text-[#F3F4F6] tracking-tight">
            Marketing
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
          <button
            type="button"
            onClick={() => setTaskModalOpen(true)}
            className="px-3.5 py-2 bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] hover:border-[#101014] dark:hover:border-neutral-400 text-[#101014] dark:text-[#F3F4F6] text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <ClipboardPlus className="w-3.5 h-3.5" />
            <span>Nueva Tarea</span>
          </button>

          <button
            type="button"
            onClick={() =>
              exportMarketingExcel(
                metaReports,
                marketingLogs,
                marketingEspeciales,
                marketingReelsSorteos,
                config.brandName || 'Bonus Ticket'
              )
            }
            className="px-3.5 py-2 bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] hover:border-[#101014] dark:hover:border-neutral-400 text-[#101014] dark:text-[#F3F4F6] text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Reporte Excel</span>
          </button>
        </div>
      </div>

      {/* Sub-module Navigation Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {[
          {
            id: 'campanas' as const,
            title: '1. Campañas y Promos',
            count: `${marketingEspeciales.length} campañas`,
            icon: Megaphone,
          },
          {
            id: 'contenidos' as const,
            title: '2. Contenidos y Entregables',
            count: `${marketingReelsSorteos.length} piezas`,
            icon: Layers,
          },
          {
            id: 'bitacora' as const,
            title: '3. Bitácora Semanal',
            count: `${marketingLogs.length} cierres`,
            icon: CheckSquare,
          },
          {
            id: 'reportes' as const,
            title: '4. Reportes CSV + IA',
            count: `${metaReports.length} reportes`,
            icon: BarChart3,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeSub === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSub(tab.id)}
              className={`text-left p-3.5 rounded-xl border transition-all flex items-center gap-3 cursor-pointer ${
                active
                  ? 'bg-[#101014] text-white border-[#101014] dark:bg-white dark:text-[#101014] dark:border-white shadow-sm'
                  : 'bg-[#F8F6F4] dark:bg-[#14141A] border-[#E6E2DC] dark:border-[#24242E] hover:border-[#101014]'
              }`}
            >
              <div
                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                  active ? 'text-white' : 'bg-white dark:bg-[#1B1B23] text-[#101014] dark:text-white'
                }`}
                style={active ? { backgroundColor: 'var(--brand-primary)' } : undefined}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">{tab.title}</div>
                <div
                  className={`text-[11px] truncate ${
                    active ? 'text-neutral-300 dark:text-neutral-600' : 'text-neutral-500'
                  }`}
                >
                  {tab.count}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* =================================================================== */}
      {/* SUB-MÓDULO 1: CAMPAÑAS Y PROMOCIONES                                */}
      {/* =================================================================== */}
      {activeSub === 'campanas' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Quick Creation Form */}
          <form
            onSubmit={handleCreateCampaign}
            className="lg:col-span-5 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-bold text-[#101014] dark:text-white">
                Nueva Campaña / Promoción
              </h2>
              <p className="text-xs text-neutral-500">
                Duración flexible de 1 día, 2 días o campañas extendidas
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Nombre de la campaña *
              </label>
              <input
                required
                value={campNombre}
                onChange={(e) => setCampNombre(e.target.value)}
                placeholder="Ej. Lanzamiento Plan Corporativo 2027"
                className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Tipo
                </label>
                <select
                  value={campTipo}
                  onChange={(e) => setCampTipo(e.target.value as MarketingCampaignType)}
                  className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
                >
                  {MARKETING_CAMPAIGN_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Estado
                </label>
                <select
                  value={campEstado}
                  onChange={(e) => setCampEstado(e.target.value as MarketingCampaignStatus)}
                  className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
                >
                  {MARKETING_CAMPAIGN_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Fecha de inicio
                </label>
                <input
                  type="date"
                  value={campInicio}
                  onChange={(e) => setCampInicio(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Fecha de finalización
                </label>
                <input
                  type="date"
                  value={campFin}
                  onChange={(e) => setCampFin(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs font-mono"
                />
              </div>
            </div>

            <div className="text-xs font-mono font-semibold text-neutral-600 dark:text-neutral-300 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg px-3 py-2 flex items-center justify-between">
              <span>Duración calculada automáticamente:</span>
              <span style={{ color: 'var(--brand-primary)' }}>
                {previewDurationDays} {previewDurationDays === 1 ? 'día' : 'días'}
              </span>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1.5">
                Rubros / Líneas abarcadas (configurables)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {rubros.map((r) => {
                  const picked = campRubros.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => toggleCampRubro(r)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors cursor-pointer ${
                        picked
                          ? 'bg-[#101014] dark:bg-white text-white dark:text-[#101014] border-[#101014] dark:border-white'
                          : 'bg-white dark:bg-[#1B1B23] text-neutral-600 dark:text-neutral-300 border-[#E6E2DC] dark:border-[#2A2A35]'
                      }`}
                    >
                      {r}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Observaciones
              </label>
              <textarea
                rows={2}
                value={campObs}
                onChange={(e) => setCampObs(e.target.value)}
                placeholder="Objetivo, pauta o notas clave..."
                className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 text-white text-xs font-bold rounded-xl transition-opacity hover:opacity-90 flex items-center justify-center gap-1.5 cursor-pointer"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Plus className="w-4 h-4" />
              <span>Registrar Campaña</span>
            </button>
          </form>

          {/* Campaign History */}
          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-xl px-4 py-3">
              <div className="text-sm font-bold text-[#101014] dark:text-white">
                Historial de Campañas ({filteredCampaigns.length})
              </div>
              <div className="flex items-center gap-2 text-xs">
                <Calendar className="w-3.5 h-3.5 text-neutral-500" />
                <select
                  value={campMonthFilter}
                  onChange={(e) => setCampMonthFilter(e.target.value)}
                  className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg px-2.5 py-1 font-semibold text-xs"
                >
                  <option value="all">Todos los meses</option>
                  <option value="2026-10">Octubre 2026</option>
                  <option value="2026-11">Noviembre 2026</option>
                  <option value="2026-12">Diciembre 2026</option>
                  <option value="2027-01">Enero 2027</option>
                </select>
              </div>
            </div>

            {filteredCampaigns.length === 0 ? (
              <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-dashed border-[#D8D3CC] dark:border-[#2A2A35] rounded-2xl p-8 text-center text-xs text-neutral-500">
                No hay campañas registradas en este período.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredCampaigns.map((camp) => {
                  const days = calcInclusiveDays(camp.fechaInicio, camp.fechaFin);
                  const st = camp.estado || 'Activa';
                  return (
                    <article
                      key={camp.id}
                      className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-4 space-y-2.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-neutral-500">
                            <span>{camp.tipo || 'Promoción Comercial'}</span>
                            <span>·</span>
                            <span className="font-mono">
                              {camp.fechaInicio} → {camp.fechaFin} ({days}{' '}
                              {days === 1 ? 'día' : 'días'})
                            </span>
                          </div>
                          <h3 className="text-base font-bold text-[#101014] dark:text-white mt-0.5">
                            {camp.nombre}
                          </h3>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => cycleCampaignStatus(camp)}
                            title="Clic para cambiar estado"
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                              st === 'Activa'
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                                : st === 'Finalizada'
                                ? 'bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                                : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {st}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteMarketingEspecial(camp.id)}
                            aria-label="Eliminar campaña"
                            className="p-1.5 text-neutral-400 hover:text-[#DC2626] rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {camp.rubros.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {camp.rubros.map((r) => (
                            <span
                              key={r}
                              className="px-2 py-0.5 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded text-[11px] font-medium text-neutral-600 dark:text-neutral-300"
                            >
                              {r}
                            </span>
                          ))}
                        </div>
                      )}

                      {camp.observaciones && (
                        <p className="text-xs text-neutral-600 dark:text-neutral-400">
                          {camp.observaciones}
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-MÓDULO 2: CONTENIDOS Y ENTREGABLES CLAVE                        */}
      {/* =================================================================== */}
      {activeSub === 'contenidos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleCreateDeliverable}
            className="lg:col-span-5 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-5 space-y-4"
          >
            <div>
              <h2 className="text-base font-bold text-[#101014] dark:text-white">
                Registrar Entregable Clave
              </h2>
              <p className="text-xs text-neutral-500">
                Solo piezas estratégicas y kits comerciales, sin micro-tareas diarias
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Título / Pieza *
              </label>
              <input
                required
                value={delivTitulo}
                onChange={(e) => setDelivTitulo(e.target.value)}
                placeholder="Ej. Video caso de éxito · Kit WhatsApp Noviembre"
                className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Formato
                </label>
                <select
                  value={delivFormato}
                  onChange={(e) => setDelivFormato(e.target.value as MarketingDeliverableFormat)}
                  className="w-full px-2.5 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
                >
                  {MARKETING_DELIVERABLE_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Objetivo
                </label>
                <select
                  value={delivObjetivo}
                  onChange={(e) =>
                    setDelivObjetivo(e.target.value as MarketingDeliverableObjective)
                  }
                  className="w-full px-2.5 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
                >
                  {MARKETING_DELIVERABLE_OBJECTIVES.map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Canal
                </label>
                <select
                  value={delivCanal}
                  onChange={(e) => setDelivCanal(e.target.value)}
                  className="w-full px-2.5 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
                >
                  {channels.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Fecha
                </label>
                <input
                  type="date"
                  value={delivFecha}
                  onChange={(e) => setDelivFecha(e.target.value)}
                  className="w-full px-2.5 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Cliente vinculado (opcional)
              </label>
              <select
                value={delivCompanyId}
                onChange={(e) => setDelivCompanyId(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
              >
                <option value="">Institucional / Marca propia</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Enlace Drive / Publicación (opcional)
              </label>
              <input
                value={delivEnlace}
                onChange={(e) => setDelivEnlace(e.target.value)}
                placeholder="https://drive.google.com/..."
                className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 text-white text-xs font-bold rounded-xl transition-opacity hover:opacity-90 flex items-center justify-center gap-1.5 cursor-pointer"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              <Plus className="w-4 h-4" />
              <span>Guardar Entregable</span>
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-xl px-4 py-3">
              <div className="text-sm font-bold text-[#101014] dark:text-white">
                Entregables Producidos ({filteredDeliverables.length})
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={delivMonthFilter}
                  onChange={(e) => setDelivMonthFilter(e.target.value)}
                  className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg px-2.5 py-1 text-xs"
                >
                  <option value="all">Todos los meses</option>
                  <option value="2026-10">Octubre 2026</option>
                  <option value="2026-11">Noviembre 2026</option>
                  <option value="2026-12">Diciembre 2026</option>
                </select>
                <select
                  value={delivFormatFilter}
                  onChange={(e) => setDelivFormatFilter(e.target.value)}
                  className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg px-2.5 py-1 text-xs"
                >
                  <option value="Todos">Todos los formatos</option>
                  {MARKETING_DELIVERABLE_FORMATS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-2.5">
              {filteredDeliverables.map((item) => (
                <article
                  key={item.id}
                  className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-xl p-4 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-neutral-500">
                      <span className="font-mono">{item.fecha}</span>
                      <span>·</span>
                      <span style={{ color: 'var(--brand-primary)' }}>{item.categoria}</span>
                      {item.objetivo && (
                        <>
                          <span>·</span>
                          <span>Obj: {item.objetivo}</span>
                        </>
                      )}
                      {item.canal && (
                        <>
                          <span>·</span>
                          <span>{item.canal}</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-[#101014] dark:text-white mt-0.5 truncate">
                      {item.titulo}
                    </h3>
                    {item.empresaNombre && (
                      <div className="text-xs text-neutral-500 mt-0.5">
                        Cliente: {item.empresaNombre}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {item.enlace && (
                      <a
                        href={item.enlace}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-[#101014] dark:text-white hover:border-[#101014]"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onDeleteMarketingReelSorteo(item.id)}
                      aria-label="Eliminar entregable"
                      className="p-2 text-neutral-400 hover:text-[#DC2626] rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-MÓDULO 3: BITÁCORA SEMANAL RÁPIDA (1 MINUTO)                    */}
      {/* =================================================================== */}
      {activeSub === 'bitacora' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveWeeklyClose}
            className="lg:col-span-6 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-6 space-y-4"
          >
            <div>
              <h2 className="text-base font-bold text-[#101014] dark:text-white">
                Cierre Semanal Rápido (1 minuto)
              </h2>
              <p className="text-xs text-neutral-500">
                Checklist parametrizable desde Configuración para validar el cumplimiento semanal
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Semana
                </label>
                <input
                  required
                  value={logSemana}
                  onChange={(e) => setLogSemana(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Fecha de cierre
                </label>
                <input
                  type="date"
                  value={logFecha}
                  onChange={(e) => setLogFecha(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm font-mono"
                />
              </div>
            </div>

            <div className="space-y-2">
              {checklistItems.map((item) => {
                const checked = Boolean(logChecks[item]);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() =>
                      setLogChecks((prev) => ({ ...prev, [item]: !prev[item] }))
                    }
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border flex items-center gap-3 transition-colors cursor-pointer ${
                      checked
                        ? 'bg-[#101014] text-white border-[#101014] dark:bg-white dark:text-[#101014] dark:border-white'
                        : 'bg-white dark:bg-[#1B1B23] border-[#E6E2DC] dark:border-[#2A2A35] text-[#101014] dark:text-neutral-200'
                    }`}
                  >
                    <div
                      className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border ${
                        checked
                          ? 'border-transparent text-white'
                          : 'border-neutral-300 dark:border-neutral-600'
                      }`}
                      style={checked ? { backgroundColor: 'var(--brand-primary)' } : undefined}
                    >
                      {checked && <Check className="w-3.5 h-3.5" />}
                    </div>
                    <span className="text-xs font-semibold">{item}</span>
                  </button>
                );
              })}
            </div>

            <div className="text-xs text-neutral-500 font-mono">
              Cumplimiento actual: {completedChecklistCount} / {checklistItems.length} ítems
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Observaciones del cierre
              </label>
              <textarea
                rows={2}
                value={logNotas}
                onChange={(e) => setLogNotas(e.target.value)}
                placeholder="Resumen breve de hitos o bloqueos..."
                className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 text-white text-xs font-bold rounded-xl transition-opacity hover:opacity-90 cursor-pointer"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              Guardar cierre semanal
            </button>
          </form>

          <div className="lg:col-span-6 space-y-3">
            <h3 className="text-sm font-bold text-[#101014] dark:text-white">
              Historial de Cierres ({marketingLogs.length})
            </h3>
            {marketingLogs.map((log) => {
              const entries = log.checks ? Object.entries(log.checks) : [];
              const done = entries.filter(([, v]) => v).length;
              return (
                <article
                  key={log.id}
                  className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-xl p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono text-neutral-500">{log.fecha}</div>
                      <h4 className="text-sm font-bold text-[#101014] dark:text-white">
                        {log.semana}
                      </h4>
                    </div>
                    <div className="flex items-center gap-2">
                      {entries.length > 0 && (
                        <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          {done}/{entries.length} OK
                        </span>
                      )}
                      {onDeleteMarketingLog && (
                        <button
                          type="button"
                          onClick={() => onDeleteMarketingLog(log.id)}
                          className="p-1 text-neutral-400 hover:text-[#DC2626] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {log.notas && (
                    <p className="text-xs text-neutral-600 dark:text-neutral-300">{log.notas}</p>
                  )}
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-MÓDULO 4: REPORTES DE RENDIMIENTO (CSV + GEMINI VISION IA)      */}
      {/* =================================================================== */}
      {activeSub === 'reportes' && (
        <div className="space-y-6">
          <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#101014] dark:text-white">
                  Cargar Reporte de Rendimiento Digital
                </h2>
                <p className="text-xs text-neutral-500">
                  Importá archivos CSV (Meta, LinkedIn, Google Analytics) o analizá capturas de
                  pantalla con IA Vision
                </p>
              </div>

              <div className="inline-flex p-1 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl">
                <button
                  type="button"
                  onClick={() => setReportMode('csv')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                    reportMode === 'csv'
                      ? 'bg-[#101014] dark:bg-white text-white dark:text-[#101014]'
                      : 'text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Importar CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => setReportMode('vision')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                    reportMode === 'vision'
                      ? 'bg-[#101014] dark:bg-white text-white dark:text-[#101014]'
                      : 'text-neutral-600 dark:text-neutral-300'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Capturas con IA</span>
                </button>
              </div>
            </div>

            <div className="max-w-sm">
              <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                Etiqueta del período
              </label>
              <input
                value={reportPeriod}
                onChange={(e) => setReportPeriod(e.target.value)}
                placeholder="Ej. Noviembre 2026 (Sem 4)"
                className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
              />
            </div>

            {reportMode === 'csv' ? (
              <div className="space-y-3">
                <label className="block border-2 border-dashed border-[#D8D3CC] dark:border-[#2E2E3A] hover:border-[#101014] rounded-xl p-6 text-center cursor-pointer bg-white dark:bg-[#1B1B23] transition-colors">
                  <input
                    type="file"
                    accept=".csv"
                    multiple
                    className="hidden"
                    onChange={(e) => void handleCsvFiles(e.target.files)}
                  />
                  <Upload className="w-6 h-6 text-neutral-400 mx-auto mb-2" />
                  <div className="text-sm font-semibold text-[#101014] dark:text-white">
                    Arrastrá o elegí uno o varios archivos `.CSV`
                  </div>
                  <p className="text-xs text-neutral-500 mt-1">
                    Compatible con Meta Business Suite, LinkedIn Analytics y Google Analytics
                  </p>
                </label>
                <button
                  type="button"
                  onClick={handleLoadSampleCsv}
                  className="text-xs font-semibold underline text-neutral-600 dark:text-neutral-300 hover:text-[#101014] cursor-pointer"
                >
                  Cargar CSV de demostración
                </button>
              </div>
            ) : (
              <label className="block border-2 border-dashed border-[#D8D3CC] dark:border-[#2E2E3A] hover:border-[#101014] rounded-xl p-6 text-center cursor-pointer bg-white dark:bg-[#1B1B23] transition-colors">
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={reportBusy}
                  className="hidden"
                  onChange={(e) => void handleVisionFiles(e.target.files)}
                />
                {reportBusy ? (
                  <div className="flex flex-col items-center gap-2 py-2">
                    <Loader2
                      className="w-6 h-6 animate-spin"
                      style={{ color: 'var(--brand-primary)' }}
                    />
                    <span className="text-sm font-semibold">
                      Analizando capturas y extrayendo métricas con IA...
                    </span>
                  </div>
                ) : (
                  <>
                    <ImageIcon className="w-6 h-6 text-neutral-400 mx-auto mb-2" />
                    <div className="text-sm font-semibold text-[#101014] dark:text-white">
                      Subí capturas de pantalla de estadísticas (hasta 6 imágenes)
                    </div>
                    <p className="text-xs text-neutral-500 mt-1">
                      Extrae automáticamente alcance, visualizaciones, clics y genera análisis ejecutivo
                    </p>
                  </>
                )}
              </label>
            )}

            {reportError && (
              <div className="text-xs font-medium text-[#DC2626] dark:text-red-400 bg-red-50 dark:bg-red-950/35 border border-red-200 dark:border-red-900/60 rounded-lg p-3">
                {reportError}
              </div>
            )}

            {/* Editable Preview before Saving */}
            {draftReport && (
              <div className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="text-sm font-bold text-[#101014] dark:text-white">
                    Vista previa editable ({draftReport.origen})
                  </div>
                  <button
                    type="button"
                    onClick={handleCommitReport}
                    className="px-4 py-2 text-white text-xs font-bold rounded-lg cursor-pointer"
                    style={{ backgroundColor: 'var(--brand-primary)' }}
                  >
                    Guardar reporte en historial
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  {(
                    [
                      ['alcance', 'Alcance'],
                      ['visualizaciones', 'Visualizaciones'],
                      ['visitasPerfil', 'Visitas Perfil'],
                      ['interacciones', 'Interacciones'],
                      ['clicsEnlace', 'Clics a Web'],
                      ['nuevosSeguidores', 'Nuevos Seg.'],
                    ] as const
                  ).map(([field, label]) => (
                    <div key={field}>
                      <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
                        {label}
                      </label>
                      <input
                        type="number"
                        value={draftReport[field]}
                        onChange={(e) =>
                          setDraftReport((prev) =>
                            prev ? { ...prev, [field]: Number(e.target.value) || 0 } : prev
                          )
                        }
                        className="w-full px-2.5 py-1.5 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm font-mono font-bold tabular-nums"
                      />
                    </div>
                  ))}
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
                    Análisis Ejecutivo
                  </label>
                  <textarea
                    rows={3}
                    value={draftReport.analisisEjecutivo}
                    onChange={(e) =>
                      setDraftReport((prev) =>
                        prev ? { ...prev, analisisEjecutivo: e.target.value } : prev
                      )
                    }
                    className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Saved Reports History */}
          <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E6E2DC] dark:border-[#24242E] font-bold text-sm text-[#101014] dark:text-white">
              Historial de Reportes ({metaReports.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-white/60 dark:bg-[#1B1B23] text-neutral-500 border-b border-[#E6E2DC] dark:border-[#24242E]">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Período</th>
                    <th className="py-2.5 px-3 font-semibold">Origen</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Alcance</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Visualiz.</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Interacc.</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Clics</th>
                    <th className="py-2.5 px-4 font-semibold">Análisis</th>
                    <th className="py-2.5 px-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E2DC] dark:divide-[#24242E] bg-white dark:bg-[#14141A]">
                  {metaReports.map((r) => (
                    <tr key={r.id}>
                      <td className="py-3 px-4 font-semibold">
                        <div>{r.periodo}</div>
                        <div className="text-[10px] font-mono text-neutral-400">{r.fechaCarga}</div>
                      </td>
                      <td className="py-3 px-3 text-neutral-500">{r.origen}</td>
                      <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                        {formatNumber(r.alcance)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatNumber(r.visualizaciones)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatNumber(r.interacciones)}
                      </td>
                      <td
                        className="py-3 px-3 text-right font-mono font-bold tabular-nums"
                        style={{ color: 'var(--brand-primary)' }}
                      >
                        {formatNumber(r.clicsEnlace)}
                      </td>
                      <td className="py-3 px-4 text-neutral-600 dark:text-neutral-300 max-w-xs">
                        <p className="line-clamp-2">{r.analisisEjecutivo}</p>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteMetaReport(r.id)}
                          aria-label="Eliminar reporte"
                          className="p-1 text-neutral-400 hover:text-[#DC2626] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <QuickTaskModal
        open={taskModalOpen}
        defaultSector="Marketing"
        companies={companies}
        onClose={() => setTaskModalOpen(false)}
        onCreateTask={(task) => {
          onAddPlanTask(task);
        }}
      />
    </div>
  );
};
