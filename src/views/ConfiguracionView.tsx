import React, { useState } from 'react';
import {
  Check,
  CheckSquare,
  KeyRound,
  Megaphone,
  Palette,
  Plus,
  RotateCcw,
  Sliders,
  Tag,
  Trash2,
} from 'lucide-react';
import { DEFAULT_COMPANY_CONFIG, type CompanyConfig } from '../types';

interface ConfiguracionViewProps {
  config: CompanyConfig;
  onUpdateConfig: (next: CompanyConfig) => void;
}

const COLOR_PRESETS: Array<{ name: string; hex: string }> = [
  { name: 'Rojo Coral (Syncro)', hex: '#E52421' },
  { name: 'Azul Ejecutivo', hex: '#2563EB' },
  { name: 'Verde Esmeralda', hex: '#008053' },
  { name: 'Violeta Corporativo', hex: '#7C3AED' },
  { name: 'Ámbar Industrial', hex: '#D97706' },
  { name: 'Petróleo Moderno', hex: '#0F766E' },
];

export const ConfiguracionView: React.FC<ConfiguracionViewProps> = ({
  config,
  onUpdateConfig,
}) => {
  const [newRubro, setNewRubro] = useState('');
  const [newChannel, setNewChannel] = useState('');
  const [newChecklistItem, setNewChecklistItem] = useState('');
  const [savedNotice, setSavedNotice] = useState('');

  const flash = (msg: string) => {
    setSavedNotice(msg);
    window.setTimeout(() => setSavedNotice((prev) => (prev === msg ? '' : prev)), 2600);
  };

  const patchConfig = (patch: Partial<CompanyConfig>, notice?: string) => {
    onUpdateConfig({ ...config, ...patch });
    if (notice) flash(notice);
  };

  const handleAddRubro = (e: React.FormEvent) => {
    e.preventDefault();
    const val = newRubro.trim();
    if (!val || config.rubros.includes(val)) return;
    patchConfig({ rubros: [...config.rubros, val] }, `Rubro "${val}" agregado.`);
    setNewRubro('');
  };

  const handleRemoveRubro = (item: string) => {
    patchConfig(
      { rubros: config.rubros.filter((r) => r !== item) },
      `Rubro "${item}" eliminado.`
    );
  };

  const handleAddChannel = (e: React.FormEvent) => {
    e.preventDefault();
    const val = newChannel.trim();
    if (!val || config.marketingChannels.includes(val)) return;
    patchConfig(
      { marketingChannels: [...config.marketingChannels, val] },
      `Canal "${val}" agregado.`
    );
    setNewChannel('');
  };

  const handleRemoveChannel = (item: string) => {
    patchConfig(
      { marketingChannels: config.marketingChannels.filter((c) => c !== item) },
      `Canal "${item}" eliminado.`
    );
  };

  const handleAddChecklist = (e: React.FormEvent) => {
    e.preventDefault();
    const val = newChecklistItem.trim();
    if (!val || config.weeklyChecklistItems.includes(val)) return;
    patchConfig(
      { weeklyChecklistItems: [...config.weeklyChecklistItems, val] },
      'Ítem agregado al checklist semanal.'
    );
    setNewChecklistItem('');
  };

  const handleRemoveChecklist = (item: string) => {
    patchConfig(
      { weeklyChecklistItems: config.weeklyChecklistItems.filter((i) => i !== item) },
      'Ítem quitado del checklist semanal.'
    );
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-1">
            Parametrización integral para adaptar la plataforma a cualquier empresa o PyME
          </p>
          <h1 className="text-2xl font-bold text-[#101014] dark:text-[#F3F4F6] tracking-tight">
            Configuración de Empresa
          </h1>
        </div>

        <button
          type="button"
          onClick={() => {
            onUpdateConfig({ ...DEFAULT_COMPANY_CONFIG });
            flash('Configuración restaurada a los valores por defecto de Syncro.');
          }}
          className="px-3.5 py-2 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E5E0DA] dark:border-white/10 hover:border-[#101014] dark:hover:border-white/30 text-[#101014] dark:text-[#F3F4F6] text-xs font-semibold rounded-lg transition-colors flex items-center gap-1.5 self-start md:self-auto"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Restaurar valores por defecto</span>
        </button>
      </div>

      {savedNotice && (
        <div className="px-4 py-2.5 bg-[#101014] dark:bg-[#1F1F28] text-white text-xs font-medium rounded-lg flex items-center gap-2">
          <Check className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* 1. IDENTIDAD DE MARCA, COLOR PRIMARIO Y PIN */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E5E0DA] dark:border-white/10 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2.5 border-b border-[#E5E0DA] dark:border-white/10 pb-3.5">
            <div className="w-8 h-8 rounded-lg bg-[#101014] text-white flex items-center justify-center shrink-0">
              <Sliders className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#101014] dark:text-[#F3F4F6]">
                Identidad de Marca y Acceso
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Editá el nombre comercial que aparece en toda la plataforma y en los reportes PDF/Excel
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="cfg-brand-name"
                className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1"
              >
                Nombre de la empresa / marca
              </label>
              <input
                id="cfg-brand-name"
                value={config.brandName}
                onChange={(e) => patchConfig({ brandName: e.target.value })}
                placeholder="Ej. Syncro, Tu Empresa S.A."
                className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#DFD9D2] dark:border-white/15 rounded-lg text-sm font-semibold text-[#101014] dark:text-white focus:outline-none focus:border-[#101014] dark:focus:border-white/40"
              />
            </div>

            <div>
              <label
                htmlFor="cfg-brand-subtitle"
                className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1"
              >
                Subtítulo / Leyenda operativa
              </label>
              <input
                id="cfg-brand-subtitle"
                value={config.brandSubtitle}
                onChange={(e) => patchConfig({ brandSubtitle: e.target.value })}
                placeholder="Ej. Gestión Operativa B2B 360°"
                className="w-full px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#DFD9D2] dark:border-white/15 rounded-lg text-sm text-[#101014] dark:text-white focus:outline-none focus:border-[#101014] dark:focus:border-white/40"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-[#E5E0DA] dark:border-white/10">
            <div className="flex items-center gap-2 mb-2">
              <KeyRound className="w-4 h-4 text-[var(--brand-primary)]" />
              <label
                htmlFor="cfg-team-pin"
                className="text-xs font-semibold text-neutral-700 dark:text-neutral-200"
              >
                PIN de ingreso del equipo (4 a 8 dígitos)
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input
                id="cfg-team-pin"
                value={config.teamPin}
                maxLength={8}
                onChange={(e) =>
                  patchConfig({ teamPin: e.target.value.replace(/[^a-zA-Z0-9]/g, '') })
                }
                placeholder="2026"
                className="w-40 px-3 py-2 bg-white dark:bg-[#1B1B23] border border-[#DFD9D2] dark:border-white/15 rounded-lg text-sm font-mono font-bold tracking-widest text-[#101014] dark:text-white focus:outline-none focus:border-[#101014]"
              />
              <span className="text-xs text-neutral-500 dark:text-neutral-400">
                Se solicita en la pantalla de inicio (por defecto <strong className="font-mono">2026</strong>).
              </span>
            </div>
          </div>
        </div>

        {/* Color Primario Dinámico */}
        <div className="lg:col-span-5 bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E5E0DA] dark:border-white/10 rounded-xl p-6 space-y-5">
          <div className="flex items-center gap-2.5 border-b border-[#E5E0DA] dark:border-white/10 pb-3.5">
            <div
              className="w-8 h-8 rounded-lg text-white flex items-center justify-center shrink-0"
              style={{ backgroundColor: config.primaryColor }}
            >
              <Palette className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#101014] dark:text-[#F3F4F6]">
                Color Primario de Marca
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Se aplica en tiempo real a botones, acentos y navegación activa
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {COLOR_PRESETS.map((preset) => {
              const active = config.primaryColor.toLowerCase() === preset.hex.toLowerCase();
              return (
                <button
                  key={preset.hex}
                  type="button"
                  onClick={() =>
                    patchConfig({ primaryColor: preset.hex }, `Color cambiado a ${preset.name}.`)
                  }
                  className={`flex items-center gap-2.5 p-2.5 rounded-lg border text-left transition-colors ${
                    active
                      ? 'bg-[#101014] text-white border-[#101014] dark:border-white/40'
                      : 'bg-white dark:bg-[#1B1B23] text-[#101014] dark:text-neutral-200 border-[#DFD9D2] dark:border-white/10 hover:border-[#101014]'
                  }`}
                >
                  <span
                    className="w-5 h-5 rounded-md shrink-0 border border-black/15"
                    style={{ backgroundColor: preset.hex }}
                  />
                  <span className="text-xs font-semibold truncate">{preset.name}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-3 pt-2 border-t border-[#E5E0DA] dark:border-white/10">
            <label
              htmlFor="cfg-custom-color"
              className="text-xs font-semibold text-neutral-700 dark:text-neutral-200 shrink-0"
            >
              Color personalizado:
            </label>
            <input
              id="cfg-custom-color"
              type="color"
              value={/^#[0-9a-fA-F]{6}$/.test(config.primaryColor) ? config.primaryColor : '#E52421'}
              onChange={(e) => patchConfig({ primaryColor: e.target.value.toUpperCase() })}
              className="w-10 h-9 rounded border border-[#DFD9D2] dark:border-white/15 bg-transparent cursor-pointer"
            />
            <input
              value={config.primaryColor}
              onChange={(e) => {
                const v = e.target.value;
                if (/^#[0-9a-fA-F]{0,6}$/.test(v)) {
                  patchConfig({ primaryColor: v.toUpperCase() });
                }
              }}
              className="w-28 px-2.5 py-1.5 bg-white dark:bg-[#1B1B23] border border-[#DFD9D2] dark:border-white/15 rounded-lg font-mono text-xs uppercase text-[#101014] dark:text-white"
            />
          </div>
        </div>
      </section>

      {/* 2. LISTAS PARAMETRIZABLES (RUBROS, CANALES, CHECKLIST SEMANAL) */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Rubros / Líneas de Producto */}
        <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E5E0DA] dark:border-white/10 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center gap-2 border-b border-[#E5E0DA] dark:border-white/10 pb-3">
              <Tag className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-[#101014] dark:text-white">
                  Rubros / Líneas de Producto ({config.rubros.length})
                </h3>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Usados en Clientes y Campañas de Marketing
                </p>
              </div>
            </div>

            <form onSubmit={handleAddRubro} className="flex gap-2">
              <input
                value={newRubro}
                onChange={(e) => setNewRubro(e.target.value)}
                placeholder="Nuevo rubro o línea..."
                className="flex-1 min-w-0 px-3 py-1.5 bg-white dark:bg-[#1B1B23] border border-[#DFD9D2] dark:border-white/15 rounded-lg text-xs text-[#101014] dark:text-white focus:outline-none focus:border-[#101014]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white rounded-lg text-xs font-semibold flex items-center gap-1 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Agregar</span>
              </button>
            </form>

            <ul className="divide-y divide-[#EAE5DF] dark:divide-white/10 max-h-64 overflow-y-auto">
              {config.rubros.map((item) => (
                <li
                  key={item}
                  className="py-2 flex items-center justify-between gap-2 text-xs text-[#101014] dark:text-neutral-200"
                >
                  <span className="truncate font-medium">{item}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveRubro(item)}
                    aria-label={`Eliminar rubro ${item}`}
                    className="p-1 text-neutral-400 hover:text-[#DC2626] rounded shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Canales de Marketing */}
        <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E5E0DA] dark:border-white/10 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center gap-2 border-b border-[#E5E0DA] dark:border-white/10 pb-3">
              <Megaphone className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-[#101014] dark:text-white">
                  Canales de Marketing ({config.marketingChannels.length})
                </h3>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Disponibles al cargar contenidos y entregables
                </p>
              </div>
            </div>

            <form onSubmit={handleAddChannel} className="flex gap-2">
              <input
                value={newChannel}
                onChange={(e) => setNewChannel(e.target.value)}
                placeholder="Ej. TikTok, YouTube, Feria..."
                className="flex-1 min-w-0 px-3 py-1.5 bg-white dark:bg-[#1B1B23] border border-[#DFD9D2] dark:border-white/15 rounded-lg text-xs text-[#101014] dark:text-white focus:outline-none focus:border-[#101014]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white rounded-lg text-xs font-semibold flex items-center gap-1 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Agregar</span>
              </button>
            </form>

            <ul className="divide-y divide-[#EAE5DF] dark:divide-white/10 max-h-64 overflow-y-auto">
              {config.marketingChannels.map((item) => (
                <li
                  key={item}
                  className="py-2 flex items-center justify-between gap-2 text-xs text-[#101014] dark:text-neutral-200"
                >
                  <span className="truncate font-medium">{item}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveChannel(item)}
                    aria-label={`Eliminar canal ${item}`}
                    className="p-1 text-neutral-400 hover:text-[#DC2626] rounded shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Checklist Semanal de Marketing */}
        <div className="bg-[#F8F6F4] dark:bg-[#14141A] border border-[#E5E0DA] dark:border-white/10 rounded-xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            <div className="flex items-center gap-2 border-b border-[#E5E0DA] dark:border-white/10 pb-3">
              <CheckSquare className="w-4 h-4 text-[var(--brand-primary)] shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-[#101014] dark:text-white">
                  Checklist Semanal ({config.weeklyChecklistItems.length})
                </h3>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Rutina rápida de cierre semanal (1 minuto)
                </p>
              </div>
            </div>

            <form onSubmit={handleAddChecklist} className="flex gap-2">
              <input
                value={newChecklistItem}
                onChange={(e) => setNewChecklistItem(e.target.value)}
                placeholder="Nuevo punto de control..."
                className="flex-1 min-w-0 px-3 py-1.5 bg-white dark:bg-[#1B1B23] border border-[#DFD9D2] dark:border-white/15 rounded-lg text-xs text-[#101014] dark:text-white focus:outline-none focus:border-[#101014]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white rounded-lg text-xs font-semibold flex items-center gap-1 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Agregar</span>
              </button>
            </form>

            <ul className="divide-y divide-[#EAE5DF] dark:divide-white/10 max-h-64 overflow-y-auto">
              {config.weeklyChecklistItems.map((item) => (
                <li
                  key={item}
                  className="py-2 flex items-center justify-between gap-2 text-xs text-[#101014] dark:text-neutral-200"
                >
                  <span className="font-medium leading-snug">{item}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveChecklist(item)}
                    aria-label={`Eliminar ítem ${item}`}
                    className="p-1 text-neutral-400 hover:text-[#DC2626] rounded shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
};
