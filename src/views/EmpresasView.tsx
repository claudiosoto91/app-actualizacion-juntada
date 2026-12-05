import React, { useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  CheckCircle2,
  ClipboardPlus,
  Download,
  ExternalLink,
  HeartHandshake,
  History,
  Link as LinkIcon,
  MessageCircle,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  COMPANY_ACTIVITY_TYPES,
  COMPANY_STATUS_OPTIONS,
  DEFAULT_COMPANY_CONFIG,
  FIDELIZACION_TIPOS,
  TUCUMAN_LOCALIDADES,
  type Company,
  type CompanyActivityRecord,
  type CompanyConfig,
  type CompanyStatus,
  type FidelizacionRecord,
  type FidelizacionTipo,
  type LoyaltyLevel,
  type PlanTask,
} from '../types';
import {
  buildWhatsAppUrl,
  calcMonthlyAmount,
  formatARS,
  sanitizeFirestoreId,
} from '../utils/calculations';
import { exportEmpresasExcel } from '../utils/planHelpers';
import { CURRENT_PLAN_WEEK } from '../data/seedData';
import { EmpresasVisitPlannerSection } from '../components/EmpresasVisitPlannerSection';
import { QuickTaskModal } from '../components/QuickTaskModal';

interface EmpresasViewProps {
  companies: Company[];
  config?: CompanyConfig;
  fidelizaciones: FidelizacionRecord[];
  companyActivities: CompanyActivityRecord[];
  onUpdateCompany: (company: Company) => void;
  onDeleteCompany: (companyId: string) => void;
  onOpenNewCompany: (defaultStatus: CompanyStatus) => void;
  onAddPlanTask: (task: PlanTask) => void;
  onAddFidelizacion: (item: FidelizacionRecord) => void;
  onDeleteFidelizacion: (id: string) => void;
  onAddCompanyActivity: (item: CompanyActivityRecord) => void;
}

type SectionTab = 'cartera' | 'fidelizacion' | 'historial';
type StatusFilter = 'Todos' | CompanyStatus;

export const EmpresasView: React.FC<EmpresasViewProps> = ({
  companies,
  config = DEFAULT_COMPANY_CONFIG,
  fidelizaciones,
  companyActivities,
  onUpdateCompany,
  onDeleteCompany,
  onOpenNewCompany,
  onAddPlanTask,
  onAddFidelizacion,
  onDeleteFidelizacion,
  onAddCompanyActivity,
}) => {
  const [sectionTab, setSectionTab] = useState<SectionTab>('cartera');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('Activa');
  const [search, setSearch] = useState('');
  const [rubroFilter, setRubroFilter] = useState('Todos');
  const [selectedId, setSelectedId] = useState<string>(() => companies[0]?.id || '');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [taskModalOpen, setTaskModalOpen] = useState(false);

  // Historial filter state
  const [historySearch, setHistorySearch] = useState('');
  const [historyTypeFilter, setHistoryTypeFilter] = useState('Todos');

  // Fidelización form & filter state
  const [fidEmpresaId, setFidEmpresaId] = useState<string>(() => {
    const firstActive = companies.find((c) => c.estado === 'Activa');
    return firstActive?.id || companies[0]?.id || '';
  });
  const [fidFecha, setFidFecha] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [fidTipo, setFidTipo] = useState<FidelizacionTipo>('Visita');
  const [fidNotas, setFidNotas] = useState<string>('');
  const [fidSyncToPlan, setFidSyncToPlan] = useState<boolean>(true);
  const [fidSearch, setFidSearch] = useState<string>('');
  const [fidTipoFilter, setFidTipoFilter] = useState<string>('Todos');

  const rubrosList = config.rubros.length > 0 ? config.rubros : DEFAULT_COMPANY_CONFIG.rubros;

  const statusCounts = useMemo(() => {
    const map: Record<CompanyStatus, number> = {
      Activa: 0,
      Prospecto: 0,
      'Prospecto rechazada': 0,
      'Dado de baja': 0,
      Otros: 0,
    };
    for (const c of companies) {
      if (c.estado in map) {
        map[c.estado] += 1;
      } else {
        map.Otros += 1;
      }
    }
    return map;
  }, [companies]);

  const filteredCompanies = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (statusFilter !== 'Todos' && c.estado !== statusFilter) return false;
      if (rubroFilter !== 'Todos' && (c.rubro || '') !== rubroFilter) return false;
      if (!q) return true;
      return (
        c.nombre.toLowerCase().includes(q) ||
        c.localidad.toLowerCase().includes(q) ||
        (c.rubro || '').toLowerCase().includes(q) ||
        c.contactoPrincipal.toLowerCase().includes(q)
      );
    });
  }, [companies, statusFilter, rubroFilter, search]);

  const selected = useMemo(() => {
    const exact = filteredCompanies.find((c) => c.id === selectedId);
    if (exact) return exact;
    const global = companies.find((c) => c.id === selectedId);
    if (global && filteredCompanies.length === 0) return global;
    return filteredCompanies[0] || companies[0] || null;
  }, [filteredCompanies, companies, selectedId]);

  const showToast = (msg: string) => {
    setFeedbackMsg(msg);
    window.setTimeout(() => setFeedbackMsg(''), 3000);
  };

  const patchSelected = (patch: Partial<Company>) => {
    if (!selected) return;
    onUpdateCompany({ ...selected, ...patch });
  };

  const handleActivateClient = () => {
    if (!selected) return;
    const prevStatus = selected.estado;
    onUpdateCompany({ ...selected, estado: 'Activa' });
    onAddCompanyActivity({
      id: sanitizeFirestoreId('act'),
      empresaId: selected.id,
      empresaNombre: selected.nombre,
      tipo: 'Paso a Activa',
      fecha: new Date().toISOString().slice(0, 10),
      detalle: `Cliente activado y habilitado para facturación (antes: ${prevStatus}).`,
      estadoAnterior: prevStatus,
      estadoNuevo: 'Activa',
    });
    setSectionTab('cartera');
    setStatusFilter('Activa');
    setSelectedId(selected.id);
    showToast(`${selected.nombre} activado y habilitado para Cobranzas.`);
  };

  const sortedCompaniesForFid = useMemo(() => {
    return [...companies].sort((a, b) => {
      if (a.estado === 'Activa' && b.estado !== 'Activa') return -1;
      if (a.estado !== 'Activa' && b.estado === 'Activa') return 1;
      return a.nombre.localeCompare(b.nombre, 'es');
    });
  }, [companies]);

  const filteredFidelizaciones = useMemo(() => {
    const q = fidSearch.trim().toLowerCase();
    return [...fidelizaciones]
      .filter((item) => {
        if (fidTipoFilter !== 'Todos' && item.tipo !== fidTipoFilter) return false;
        if (!q) return true;
        return (
          item.empresaNombre.toLowerCase().includes(q) ||
          item.tipo.toLowerCase().includes(q) ||
          (item.notas || '').toLowerCase().includes(q) ||
          item.fecha.includes(q)
        );
      })
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
  }, [fidelizaciones, fidSearch, fidTipoFilter]);

  const fidStats = useMemo(() => {
    const currentMonth = new Date().toISOString().slice(0, 7);
    const thisMonth = fidelizaciones.filter((f) => f.fecha.startsWith(currentMonth)).length;
    const uniqueCompanies = new Set(fidelizaciones.map((f) => f.empresaId)).size;
    return {
      total: fidelizaciones.length,
      thisMonth,
      uniqueCompanies,
    };
  }, [fidelizaciones]);

  const handleCreateFidelizacion = (e: React.FormEvent) => {
    e.preventDefault();
    const targetCompany =
      companies.find((c) => c.id === fidEmpresaId) || sortedCompaniesForFid[0];
    if (!targetCompany) {
      showToast('Primero cargá al menos una empresa para registrar una fidelización.');
      return;
    }

    const cleanDate = fidFecha || new Date().toISOString().slice(0, 10);
    const cleanNotas = fidNotas.trim();
    let planTaskId: string | undefined;

    if (fidSyncToPlan) {
      planTaskId = sanitizeFirestoreId('plan');
      const taskTitle = cleanNotas
        ? `Fidelización (${fidTipo}) · ${targetCompany.nombre} — ${cleanNotas.slice(0, 90)}`
        : `Fidelización (${fidTipo}) · ${targetCompany.nombre}`;
      const newTask: PlanTask = {
        id: planTaskId,
        titulo: taskTitle,
        sector: 'Empresas',
        sectores: ['Empresas'],
        fechaObjetivo: cleanDate,
        semana: CURRENT_PLAN_WEEK,
        prioridad: 'Media',
        estado: 'Pendiente',
        empresaId: targetCompany.id,
        empresaNombre: targetCompany.nombre,
        linkDrive: '',
      };
      onAddPlanTask(newTask);
    }

    const record: FidelizacionRecord = {
      id: sanitizeFirestoreId('fid'),
      empresaId: targetCompany.id,
      empresaNombre: targetCompany.nombre,
      fecha: cleanDate,
      tipo: fidTipo,
      notas: cleanNotas || undefined,
      planTaskId,
    };

    onAddFidelizacion(record);
    setFidNotas('');
    showToast(
      fidSyncToPlan
        ? `Fidelización registrada para ${targetCompany.nombre} y enviada a Planificación semanal.`
        : `Fidelización registrada para ${targetCompany.nombre}.`
    );
  };

  const filteredActivities = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return [...companyActivities]
      .filter((item) => {
        if (historyTypeFilter !== 'Todos' && item.tipo !== historyTypeFilter) return false;
        if (!q) return true;
        return (
          item.empresaNombre.toLowerCase().includes(q) ||
          item.tipo.toLowerCase().includes(q) ||
          item.detalle.toLowerCase().includes(q) ||
          item.fecha.includes(q)
        );
      })
      .sort((a, b) => b.fecha.localeCompare(a.fecha));
  }, [companyActivities, historySearch, historyTypeFilter]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
            Ficha Maestra de Empresas · Cartera activa, propuestas y planificación territorial
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#101014] dark:text-[#F3F4F6] tracking-tight">
            Empresas
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            onClick={() => exportEmpresasExcel(companies, config.brandName || 'Bonus Ticket')}
            className="px-3.5 py-2 bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] hover:border-[#101014] dark:hover:border-neutral-400 text-[#101014] dark:text-[#F3F4F6] text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onOpenNewCompany(statusFilter === 'Todos' ? 'Prospecto' : statusFilter)
            }
            className="px-4 py-2 bg-[#E52421] hover:bg-[#C91D1A] text-white text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nueva Empresa</span>
          </button>
        </div>
      </div>

      {feedbackMsg && (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 rounded-xl px-4 py-2.5 text-xs font-semibold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Primary Toolbar: Cartera + Desplegable por estado + Fidelización + Búsqueda y Rubro */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E6EC] dark:border-[#262A36] pb-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSectionTab('cartera')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
              sectionTab === 'cartera'
                ? 'bg-[#101014] dark:bg-white text-white dark:text-[#101014]'
                : 'bg-[#F5F6F8] dark:bg-[#14161D] text-neutral-600 dark:text-neutral-300 border border-[#E2E6EC] dark:border-[#262A36] hover:border-[#101014] dark:hover:border-neutral-400'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 shrink-0" />
            <span>Cartera ({filteredCompanies.length})</span>
          </button>

          <div className="flex items-center gap-1.5">
            <label
              htmlFor="empresas-status-select"
              className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 whitespace-nowrap"
            >
              Estado:
            </label>
            <select
              id="empresas-status-select"
              aria-label="Filtrar empresas por estado"
              value={statusFilter}
              onClick={() => {
                if (sectionTab !== 'cartera') setSectionTab('cartera');
              }}
              onChange={(e) => {
                setStatusFilter(e.target.value as StatusFilter);
                setSectionTab('cartera');
              }}
              className="px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-[#1A1D26] text-[#101014] dark:text-[#F3F4F6] border border-[#D8DDE6] dark:border-[#323747] hover:border-[#101014] dark:hover:border-neutral-400 focus:outline-none focus:border-[#E52421] transition-colors cursor-pointer"
            >
              <option value="Todos">Todos los estados ({companies.length})</option>
              {COMPANY_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label} ({statusCounts[opt.value]})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setSectionTab('fidelizacion')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
              sectionTab === 'fidelizacion'
                ? 'bg-[#E52421] text-white shadow-sm'
                : 'bg-[#F5F6F8] dark:bg-[#14161D] text-neutral-600 dark:text-neutral-300 border border-[#E2E6EC] dark:border-[#262A36] hover:border-[#E52421]/60'
            }`}
          >
            <HeartHandshake className="w-3.5 h-3.5 shrink-0" />
            <span>Fidelización ({fidelizaciones.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSectionTab('historial')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 cursor-pointer ${
              sectionTab === 'historial'
                ? 'bg-[#101014] dark:bg-white text-white dark:text-[#101014]'
                : 'bg-[#F5F6F8] dark:bg-[#14161D] text-neutral-600 dark:text-neutral-300 border border-[#E2E6EC] dark:border-[#262A36] hover:border-[#101014] dark:hover:border-neutral-400'
            }`}
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            <span>Historial ({companyActivities.length})</span>
          </button>
        </div>

        {sectionTab === 'cartera' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar cliente, contacto o zona..."
                className="pl-8 pr-3 py-1.5 bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] rounded-lg text-xs text-[#101014] dark:text-[#F3F4F6] w-56 focus:outline-none focus:border-[#101014] dark:focus:border-[#E52421]"
              />
            </div>
            <select
              aria-label="Filtrar por rubro"
              value={rubroFilter}
              onChange={(e) => setRubroFilter(e.target.value)}
              className="px-3 py-1.5 bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] rounded-lg text-xs font-medium text-[#101014] dark:text-[#F3F4F6]"
            >
              <option value="Todos">Todos los rubros</option>
              {rubrosList.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {sectionTab === 'fidelizacion' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: Formulario nueva acción de fidelización */}
          <form
            onSubmit={handleCreateFidelizacion}
            className="lg:col-span-5 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-[#E6E2DC] dark:border-[#24242E]">
              <div>
                <h2 className="text-base font-bold text-[#101014] dark:text-white flex items-center gap-2">
                  <HeartHandshake className="w-4 h-4 text-[#E52421] shrink-0" />
                  <span>Registrar acción de fidelización</span>
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  Guardá visitas, llamadas, reuniones o eventos con tus clientes.
                </p>
              </div>
            </div>

            <div className="space-y-3.5">
              <div>
                <label
                  htmlFor="fid-empresa"
                  className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1"
                >
                  Empresa
                </label>
                <select
                  id="fid-empresa"
                  value={fidEmpresaId}
                  onChange={(e) => setFidEmpresaId(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs font-medium text-[#101014] dark:text-white focus:outline-none focus:border-[#101014] dark:focus:border-[#E52421]"
                >
                  {sortedCompaniesForFid.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre} {c.estado !== 'Activa' ? `(${c.estado})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="fid-fecha"
                    className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1"
                  >
                    Fecha
                  </label>
                  <input
                    id="fid-fecha"
                    type="date"
                    value={fidFecha}
                    onChange={(e) => setFidFecha(e.target.value)}
                    required
                    className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs font-mono text-[#101014] dark:text-white focus:outline-none focus:border-[#101014] dark:focus:border-[#E52421]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="fid-tipo"
                    className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1"
                  >
                    Tipo de acción
                  </label>
                  <select
                    id="fid-tipo"
                    value={fidTipo}
                    onChange={(e) => setFidTipo(e.target.value as FidelizacionTipo)}
                    className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs font-medium text-[#101014] dark:text-white focus:outline-none focus:border-[#101014] dark:focus:border-[#E52421]"
                  >
                    {FIDELIZACION_TIPOS.map((tipo) => (
                      <option key={tipo} value={tipo}>
                        {tipo}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="fid-notas"
                  className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1"
                >
                  Notas y observaciones
                </label>
                <textarea
                  id="fid-notas"
                  rows={3}
                  value={fidNotas}
                  onChange={(e) => setFidNotas(e.target.value)}
                  placeholder="Ej: Entrega de folletería, relevamiento de uso del servicio, próximos acuerdos..."
                  className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs text-[#101014] dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#101014] dark:focus:border-[#E52421] resize-none"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] cursor-pointer">
                <input
                  type="checkbox"
                  checked={fidSyncToPlan}
                  onChange={(e) => setFidSyncToPlan(e.target.checked)}
                  className="mt-0.5 accent-[#E52421] rounded cursor-pointer"
                />
                <div className="text-xs leading-snug">
                  <div className="font-semibold text-[#101014] dark:text-white">
                    Agregar también a Planificación semanal
                  </div>
                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                    Crea automáticamente una tarea en el tablero del área Empresas con esta fecha.
                  </div>
                </div>
              </label>

              <button
                type="submit"
                className="w-full py-2.5 px-4 bg-[#E52421] hover:bg-[#C91D1A] text-white text-xs font-semibold rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Guardar fidelización</span>
              </button>
            </div>
          </form>

          {/* RIGHT: Resumen y listado histórico de fidelizaciones */}
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-xl p-3.5">
                <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  Acciones totales
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-[#101014] dark:text-white mt-1">
                  {fidStats.total}
                </div>
              </div>
              <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-xl p-3.5">
                <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  Este mes
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-[#E52421] dark:text-[#FF5C58] mt-1">
                  {fidStats.thisMonth}
                </div>
              </div>
              <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-xl p-3.5">
                <div className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  Empresas alcanzadas
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-[#101014] dark:text-white mt-1">
                  {fidStats.uniqueCompanies}
                </div>
              </div>
            </div>

            <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <h3 className="text-sm font-bold text-[#101014] dark:text-white">
                  Registro de fidelizaciones ({filteredFidelizaciones.length})
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      value={fidSearch}
                      onChange={(e) => setFidSearch(e.target.value)}
                      placeholder="Buscar empresa o nota..."
                      className="pl-8 pr-3 py-1.5 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs text-[#101014] dark:text-white w-48 focus:outline-none focus:border-[#101014]"
                    />
                  </div>
                  <select
                    aria-label="Filtrar por tipo de fidelización"
                    value={fidTipoFilter}
                    onChange={(e) => setFidTipoFilter(e.target.value)}
                    className="px-2.5 py-1.5 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs font-medium text-[#101014] dark:text-white"
                  >
                    <option value="Todos">Todos los tipos</option>
                    {FIDELIZACION_TIPOS.map((tipo) => (
                      <option key={tipo} value={tipo}>
                        {tipo}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {filteredFidelizaciones.length === 0 ? (
                <div className="bg-white dark:bg-[#1B1B23] border border-dashed border-[#D8D3CC] dark:border-[#2A2A35] rounded-xl p-8 text-center">
                  <HeartHandshake className="w-6 h-6 text-neutral-400 mx-auto mb-2" />
                  <p className="text-xs font-semibold text-[#101014] dark:text-white">
                    No hay acciones de fidelización que coincidan con el filtro
                  </p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1">
                    Cargá una nueva visita, llamada o reunión desde el panel izquierdo.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                  {filteredFidelizaciones.map((item) => {
                    const companyExists = companies.find((c) => c.id === item.empresaId);
                    return (
                      <div
                        key={item.id}
                        className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl p-4 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-[#E52421]/10 dark:bg-[#E52421]/20 text-[#C91D1A] dark:text-[#FF6B67]">
                              {item.tipo}
                            </span>
                            <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 flex items-center gap-1">
                              <Calendar className="w-3 h-3" />
                              {item.fecha}
                            </span>
                            {item.planTaskId && (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60">
                                En Planificación
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <Building2 className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                            {companyExists ? (
                              <button
                                type="button"
                                onClick={() => {
                                  setSectionTab('cartera');
                                  setStatusFilter(companyExists.estado);
                                  setSelectedId(companyExists.id);
                                }}
                                className="text-sm font-bold text-[#101014] dark:text-white hover:text-[#E52421] dark:hover:text-[#FF5C58] transition-colors text-left truncate cursor-pointer"
                              >
                                {item.empresaNombre}
                              </button>
                            ) : (
                              <span className="text-sm font-bold text-[#101014] dark:text-white truncate">
                                {item.empresaNombre}
                              </span>
                            )}
                          </div>

                          {item.notas && (
                            <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                              {item.notas}
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            onDeleteFidelizacion(item.id);
                            showToast('Registro de fidelización eliminado.');
                          }}
                          aria-label={`Eliminar fidelización de ${item.empresaNombre}`}
                          className="p-1.5 text-neutral-400 hover:text-red-600 dark:hover:text-red-400 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : sectionTab === 'historial' ? (
        <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <h2 className="text-base font-bold text-[#101014] dark:text-white flex items-center gap-2">
                <History className="w-4 h-4 text-[#E52421] shrink-0" />
                <span>Historial de movimientos ({filteredActivities.length})</span>
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                Registro de altas, activaciones, cambios de estado y bajas de empresas.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Buscar empresa o detalle..."
                  className="pl-8 pr-3 py-1.5 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs text-[#101014] dark:text-white w-52 focus:outline-none focus:border-[#101014] dark:focus:border-[#E52421]"
                />
              </div>
              <select
                aria-label="Filtrar historial por tipo"
                value={historyTypeFilter}
                onChange={(e) => setHistoryTypeFilter(e.target.value)}
                className="px-2.5 py-1.5 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs font-medium text-[#101014] dark:text-white"
              >
                <option value="Todos">Todos los tipos</option>
                {COMPANY_ACTIVITY_TYPES.map((tipo) => (
                  <option key={tipo} value={tipo}>
                    {tipo}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredActivities.length === 0 ? (
            <div className="bg-white dark:bg-[#1B1B23] border border-dashed border-[#D8D3CC] dark:border-[#2A2A35] rounded-xl p-8 text-center">
              <History className="w-6 h-6 text-neutral-400 mx-auto mb-2" />
              <p className="text-xs font-semibold text-[#101014] dark:text-white">
                No hay movimientos registrados que coincidan con el filtro
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[560px] overflow-y-auto pr-1">
              {filteredActivities.map((item) => {
                const companyExists = companies.find((c) => c.id === item.empresaId);
                const typeBadgeClass =
                  item.tipo === 'Paso a Activa'
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                    : item.tipo === 'Creación'
                      ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                      : item.tipo === 'Baja' || item.tipo === 'Eliminación'
                        ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-400'
                        : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400';

                return (
                  <div
                    key={item.id}
                    className="bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-xl p-4 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${typeBadgeClass}`}>
                          {item.tipo}
                        </span>
                        <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 flex items-center gap-1">
                          <Calendar className="w-3 h-3" />
                          {item.fecha}
                        </span>
                      </div>
                      {(item.estadoAnterior || item.estadoNuevo) && (
                        <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                          {item.estadoAnterior ? `${item.estadoAnterior} → ` : ''}
                          {item.estadoNuevo || ''}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                      {companyExists ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSectionTab('cartera');
                            setStatusFilter(companyExists.estado);
                            setSelectedId(companyExists.id);
                          }}
                          className="text-sm font-bold text-[#101014] dark:text-white hover:text-[#E52421] dark:hover:text-[#FF5C58] transition-colors text-left truncate cursor-pointer"
                        >
                          {item.empresaNombre}
                        </button>
                      ) : (
                        <span className="text-sm font-bold text-[#101014] dark:text-white truncate">
                          {item.empresaNombre}
                        </span>
                      )}
                    </div>

                    {item.detalle && (
                      <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                        {item.detalle}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
      /* Master-Detail Split Layout */
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT LIST */}
        <div className="lg:col-span-4 space-y-2.5 max-h-[75vh] overflow-y-auto pr-1">
              {filteredCompanies.length === 0 ? (
                <div className="bg-[#F5F6F8] dark:bg-[#14161D] border border-dashed border-[#D8DDE6] dark:border-[#262A36] rounded-2xl p-6 text-center">
                  <p className="text-sm font-semibold text-[#101014] dark:text-[#F3F4F6]">
                    No hay empresas en este estado
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onOpenNewCompany(statusFilter === 'Todos' ? 'Prospecto' : statusFilter)
                      }
                      className="px-3.5 py-1.5 text-white text-xs font-semibold rounded-lg cursor-pointer"
                      style={{ backgroundColor: 'var(--brand-primary)' }}
                    >
                      + Cargar empresa
                    </button>
                    {statusFilter !== 'Todos' && (
                      <button
                        type="button"
                        onClick={() => setStatusFilter('Todos')}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-[#E2E6EC] dark:border-[#262A36] text-neutral-600 dark:text-neutral-300 hover:border-[#101014] dark:hover:border-neutral-400 cursor-pointer"
                      >
                        Ver todos
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                filteredCompanies.map((c) => {
                  const isSelected = selected?.id === c.id;
                  const abono = calcMonthlyAmount(c.empleados, c.precioIndividual);
                  const badgeStyle =
                    c.estado === 'Activa'
                      ? isSelected
                        ? 'bg-emerald-500/20 text-emerald-300 dark:text-emerald-700'
                        : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                      : c.estado === 'Prospecto'
                        ? isSelected
                          ? 'bg-amber-500/20 text-amber-300 dark:text-amber-700'
                          : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400'
                        : c.estado === 'Prospecto rechazada'
                          ? isSelected
                            ? 'bg-red-500/20 text-red-300 dark:text-red-700'
                            : 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-400'
                          : c.estado === 'Dado de baja'
                            ? isSelected
                              ? 'bg-neutral-500/25 text-neutral-200 dark:text-neutral-700'
                              : 'bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                            : isSelected
                              ? 'bg-sky-500/20 text-sky-300 dark:text-sky-700'
                              : 'bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300';
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setSelectedId(c.id);
                        setConfirmDeleteId(null);
                      }}
                      className={`w-full text-left p-4 rounded-xl border transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-[#101014] text-white border-[#101014] dark:bg-white dark:text-[#101014] dark:border-white shadow-sm'
                          : 'bg-[#F5F6F8] dark:bg-[#14161D] border-[#E2E6EC] dark:border-[#262A36] hover:border-[#101014] dark:hover:border-neutral-400'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-bold text-sm leading-snug">{c.nombre}</div>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md shrink-0 ${badgeStyle}`}>
                          {c.estado}
                        </span>
                      </div>

                      <div
                        className={`text-xs mt-1 ${
                          isSelected
                            ? 'text-neutral-300 dark:text-neutral-600'
                            : 'text-neutral-500 dark:text-neutral-400'
                        }`}
                      >
                        {c.rubro || 'Sin rubro'} · {c.localidad}
                      </div>

                      <div className="flex items-center justify-between mt-3 pt-2.5 border-t border-current/10 text-xs font-mono tabular-nums">
                        <span>{c.empleados} u.</span>
                        <span className="font-bold">{formatARS(abono)}/mes</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            {/* RIGHT MASTER PROFILE (2 CLEAR SECTIONS) */}
            <div className="lg:col-span-8">
              {!selected ? (
                <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-10 text-center text-sm text-neutral-500">
                  Seleccioná un cliente o prospecto para ver y editar su Ficha Maestra.
                </div>
              ) : (
                <div className="space-y-6">
                  {/* Profile Header Bar */}
                  <div className="bg-[#101014] text-white rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400 mb-1">
                        <span>{selected.rubro || 'General'}</span>
                        <span>·</span>
                        <span>{selected.localidad}</span>
                        <span>·</span>
                        <span className="font-semibold text-white">{selected.estado}</span>
                      </div>
                      <h2 className="text-xl font-bold">{selected.nombre}</h2>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {selected.estado !== 'Activa' && (
                        <button
                          type="button"
                          onClick={handleActivateClient}
                          className="px-4 py-2 text-white text-xs font-bold rounded-xl transition-opacity hover:opacity-90 flex items-center gap-1.5 cursor-pointer"
                          style={{ backgroundColor: 'var(--brand-primary)' }}
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Activar Cliente y habilitar Facturación</span>
                        </button>
                      )}

                      {confirmDeleteId === selected.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteCompany(selected.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-3 py-2 bg-[#DC2626] text-white text-xs font-semibold rounded-lg cursor-pointer"
                          >
                            Confirmar baja
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-2 text-xs text-neutral-300 hover:text-white cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(selected.id)}
                          aria-label="Eliminar cliente"
                          className="p-2 text-neutral-400 hover:text-red-400 rounded-lg hover:bg-white/10 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* ========================================================== */}
                  {/* SECCIÓN 1: INFORMACIÓN GENERAL, CONTACTO Y DIFUSIÓN        */}
                  {/* ========================================================== */}
                  <section className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl p-6 space-y-5">
                    <div className="flex items-center justify-between border-b border-[#E6E2DC] dark:border-[#24242E] pb-3">
                      <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                          Sección 1 · Comercial / Marketing
                        </div>
                        <h3 className="text-base font-bold text-[#101014] dark:text-white">
                          Información General, Contacto y Difusión
                        </h3>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                          Nombre de la empresa / cliente
                        </label>
                        <input
                          value={selected.nombre}
                          onChange={(e) => patchSelected({ nombre: e.target.value })}
                          className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm font-semibold"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                          Estado
                        </label>
                        <select
                          value={selected.estado}
                          onChange={(e) => {
                            const nextStatus = e.target.value as CompanyStatus;
                            const prevStatus = selected.estado;
                            patchSelected({ estado: nextStatus });
                            if (prevStatus !== nextStatus) {
                              onAddCompanyActivity({
                                id: sanitizeFirestoreId('act'),
                                empresaId: selected.id,
                                empresaNombre: selected.nombre,
                                tipo:
                                  nextStatus === 'Activa'
                                    ? 'Paso a Activa'
                                    : nextStatus === 'Dado de baja'
                                      ? 'Baja'
                                      : 'Cambio de estado',
                                fecha: new Date().toISOString().slice(0, 10),
                                detalle: `Estado actualizado de ${prevStatus} a ${nextStatus}.`,
                                estadoAnterior: prevStatus,
                                estadoNuevo: nextStatus,
                              });
                              if (statusFilter !== 'Todos' && statusFilter !== nextStatus) {
                                setStatusFilter(nextStatus);
                              }
                            }
                          }}
                          className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                        >
                          {COMPANY_STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                          Rubro / Segmento
                        </label>
                        <select
                          value={selected.rubro || ''}
                          onChange={(e) => patchSelected({ rubro: e.target.value })}
                          className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                        >
                          <option value="">Seleccionar rubro...</option>
                          {rubrosList.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                          Zona / Localidad
                        </label>
                        <select
                          value={selected.localidad}
                          onChange={(e) => patchSelected({ localidad: e.target.value })}
                          className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                        >
                          {TUCUMAN_LOCALIDADES.map((loc) => (
                            <option key={loc.name} value={loc.name}>
                              {loc.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                          Cantidad de usuarios / empleados o volumen
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={selected.empleados}
                          onChange={(e) =>
                            patchSelected({ empleados: Math.max(0, Number(e.target.value) || 0) })
                          }
                          className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm font-mono tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                          Contacto principal
                        </label>
                        <input
                          value={selected.contactoPrincipal}
                          onChange={(e) => patchSelected({ contactoPrincipal: e.target.value })}
                          className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                          Teléfono principal
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            value={selected.telefonoPrincipal}
                            onChange={(e) => patchSelected({ telefonoPrincipal: e.target.value })}
                            className="flex-1 px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm font-mono"
                          />
                          {selected.telefonoPrincipal && (
                            <a
                              href={buildWhatsAppUrl(
                                selected.telefonoPrincipal,
                                `Hola ${selected.contactoPrincipal || selected.nombre}, te escribimos desde ${config.brandName || 'Bonus Ticket'}.`
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Abrir WhatsApp"
                              className="px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center justify-center"
                            >
                              <MessageCircle className="w-4 h-4" />
                            </a>
                          )}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                          Contacto de difusión
                        </label>
                        <input
                          value={selected.contactoDifusion}
                          onChange={(e) => patchSelected({ contactoDifusion: e.target.value })}
                          className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                          Email de difusión
                        </label>
                        <input
                          type="email"
                          value={selected.mailDifusion}
                          onChange={(e) => patchSelected({ mailDifusion: e.target.value })}
                          className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                          Nivel de atención
                        </label>
                        <select
                          value={selected.nivelFidelizacion}
                          onChange={(e) =>
                            patchSelected({ nivelFidelizacion: e.target.value as LoyaltyLevel })
                          }
                          className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                        >
                          <option value="Fidelización Presencial">
                            Fidelización Presencial / Cuenta Clave
                          </option>
                          <option value="Difusión masiva WhatsApp/Email">
                            Difusión Masiva WhatsApp / Email
                          </option>
                        </select>
                      </div>
                    </div>

                    {/* Direct Cloud Drive Links */}
                    <div className="pt-3 border-t border-[#E6E2DC] dark:border-[#24242E] space-y-3">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-neutral-600 dark:text-neutral-300">
                        <LinkIcon className="w-3.5 h-3.5" />
                        <span>Enlaces directos a nube (Google Drive / Carpeta compartida)</span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {[
                          { label: 'Link Base de datos', field: 'linkBaseEmpleados' as const },
                          { label: 'Link Contrato', field: 'linkContrato' as const },
                          { label: 'Link Propuesta', field: 'linkPropuesta' as const },
                        ].map((item) => {
                          const val = selected[item.field] || '';
                          return (
                            <div key={item.field}>
                              <label className="block text-[11px] font-semibold text-neutral-500 mb-1">
                                {item.label}
                              </label>
                              <div className="flex gap-1">
                                <input
                                  value={val}
                                  onChange={(e) => patchSelected({ [item.field]: e.target.value })}
                                  placeholder="https://drive.google.com/..."
                                  className="flex-1 min-w-0 px-2.5 py-1.5 bg-white dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
                                />
                                {val && (
                                  <a
                                    href={val}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`Abrir ${item.label}`}
                                    className="px-2 bg-[#101014] dark:bg-white text-white dark:text-[#101014] rounded-lg flex items-center justify-center shrink-0"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </section>
                </div>
              )}
            </div>
          </div>
      )}

      {/* Mapa y planificación de visitas debajo de Empresas */}
      <EmpresasVisitPlannerSection
        companies={companies}
        onViewCompanyProfile={(companyId) => {
          const target = companies.find((c) => c.id === companyId);
          if (target) {
            setSectionTab('cartera');
            setStatusFilter(target.estado);
            setSelectedId(target.id);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }
        }}
      />

      <QuickTaskModal
        open={taskModalOpen}
        defaultSector="Empresas"
        companies={companies}
        onClose={() => setTaskModalOpen(false)}
        onCreateTask={(task) => {
          onAddPlanTask(task);
          showToast('Tarea agregada a Planificación semanal.');
        }}
      />
    </div>
  );
};
