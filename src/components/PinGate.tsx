import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  LayoutDashboard,
  Loader2,
  Lock,
  Megaphone,
  Moon,
  Receipt,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { type CompanyConfig, type TeamMember } from '../types';
import { useTheme } from '../context/ThemeContext';
import corporateBackdrop from '../assets/images/executive_corporate_backdrop_1796049224771.jpg';

interface PinGateProps {
  config?: CompanyConfig;
  onAuthenticated: (token: string, member: TeamMember) => void;
}

interface AreaOption {
  member: TeamMember;
  title: string;
  subtitle: string;
  destination: string;
  icon: React.ComponentType<{ className?: string }>;
}

const AREA_OPTIONS: AreaOption[] = [
  {
    member: 'Ramiro',
    title: 'Panel General',
    subtitle: 'Visión global de la empresa',
    destination: 'Acceso completo a todas las áreas',
    icon: LayoutDashboard,
  },
  {
    member: 'Miguel',
    title: 'Empresas',
    subtitle: 'Cartera, propuestas y visitas',
    destination: 'Empresas · Planificación · Cloud',
    icon: Building2,
  },
  {
    member: 'Nahuel',
    title: 'Cobranzas',
    subtitle: 'Facturación, pagos y lotes',
    destination: 'Cobranzas · Planificación · Cloud',
    icon: Receipt,
  },
  {
    member: 'Marketing',
    title: 'Marketing',
    subtitle: 'Meta, campañas y bitácora',
    destination: 'Marketing · Planificación · Cloud',
    icon: Megaphone,
  },
];

export const PinGate: React.FC<PinGateProps> = ({ onAuthenticated }) => {
  const { isDark, toggleTheme } = useTheme();
  const [selectedArea, setSelectedArea] = useState<AreaOption | null>(null);
  const [code, setCode] = useState<string>('');
  const [showCode, setShowCode] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  const handleSelectArea = (area: AreaOption) => {
    setSelectedArea(area);
    setCode('');
    setShowCode(false);
    setError('');
  };

  const handleBackToAreas = () => {
    setSelectedArea(null);
    setCode('');
    setShowCode(false);
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedArea) return;
    setError('');

    const trimmed = code.trim();
    if (!trimmed) {
      setError('Ingresá el código de acceso para continuar.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ member: selectedArea.member, code: trimmed }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        token?: string;
        member?: TeamMember;
        error?: string;
      };

      if (!res.ok || !payload.token || !payload.member) {
        setError(payload.error || 'Código de acceso incorrecto. Verificá e intentá nuevamente.');
        return;
      }

      setCode('');
      setShowCode(false);
      onAuthenticated(payload.token, payload.member);
    } catch {
      setError('Error de conexión con el servidor. Intentá nuevamente.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#101014] text-white flex flex-col lg:flex-row">
      {/* Left Brand Panel */}
      <div className="relative overflow-hidden lg:w-[48%] bg-[#090A0E] p-8 lg:p-14 xl:p-16 flex flex-col justify-between gap-10 border-b lg:border-b-0 lg:border-r border-white/10">
        {/* Executive architectural interior backdrop + measured contrast scrims */}
        <img
          src={corporateBackdrop}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="animate-bt-backdrop absolute inset-0 w-full h-full object-cover object-center select-none pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-[#08090D]/80 via-[#0A0C11]/55 to-[#08090D]/90 pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(8,9,13,0.68)_0%,rgba(8,9,13,0.18)_65%,rgba(8,9,13,0.62)_100%)] pointer-events-none"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-[radial-gradient(circle_at_18%_48%,rgba(229,36,33,0.14),transparent_52%)] pointer-events-none"
        />
        {/* Subtle fine architectural inset frame */}
        <div
          aria-hidden="true"
          className="hidden lg:block absolute inset-6 border border-white/[0.08] rounded-sm pointer-events-none"
        />

        {/* Top Institutional Label */}
        <div className="animate-bt-chrome relative z-10 flex items-center justify-between gap-4 pb-5 border-b border-white/[0.12]">
          <span className="text-xs font-medium tracking-wide text-neutral-300/80 whitespace-nowrap">
            Tucumán · Sede Corporativa
          </span>
        </div>

        {/* Center Brand Entrance — Logo + "Bonus Ticket" with slow stately reveal */}
        <div className="relative z-10 my-auto py-12 lg:py-16">
          <div className="flex flex-col sm:flex-row sm:items-center gap-6 sm:gap-7">
            <div className="relative shrink-0 self-start sm:self-center">
              <div
                aria-hidden="true"
                className="animate-bt-halo absolute -inset-2.5 rounded-full border border-[#E52421]/75 pointer-events-none"
              />
              <div
                aria-hidden="true"
                className="animate-bt-halo-settle absolute -inset-1.5 rounded-full border border-white/15 pointer-events-none"
              />
              <div className="animate-bt-logo w-20 h-20 sm:w-[88px] sm:h-[88px] rounded-full overflow-hidden flex items-center justify-center ring-1 ring-white/25 shadow-[0_18px_48px_rgba(0,0,0,0.65),0_0_32px_rgba(229,36,33,0.22)] bg-[#0C0E14]/85 backdrop-blur-sm">
                <img
                  src="/assets/aistudio/Logo_bt_3bfe4e47.png"
                  alt="Bonus Ticket"
                  className="w-full h-full object-contain"
                />
              </div>
            </div>

            <div className="min-w-0 space-y-4">
              <h1 className="relative overflow-hidden py-1 flex flex-wrap items-baseline gap-x-3.5 text-4xl sm:text-5xl xl:text-[54px] font-bold tracking-[-0.025em] text-white leading-[1.05]">
                <span className="inline-block overflow-hidden">
                  <span className="animate-bt-word-1 inline-block">Bonus</span>
                </span>
                <span className="inline-block overflow-hidden">
                  <span className="animate-bt-word-2 inline-block text-white/95">Ticket</span>
                </span>
                <span
                  aria-hidden="true"
                  className="animate-bt-sheen pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/35 to-transparent"
                />
              </h1>

              <div
                aria-hidden="true"
                className="animate-bt-rule h-[2px] w-28 bg-gradient-to-r from-[#E52421] via-[#E52421]/70 to-transparent rounded-full"
              />
            </div>
          </div>
        </div>

        <div className="animate-bt-chrome relative z-10 pt-5 border-t border-white/[0.12] flex items-center justify-between text-xs tracking-wide text-neutral-300/75">
          <span>bonusticket.com.ar</span>
          <span className="text-neutral-400/70">Acceso Corporativo</span>
        </div>
      </div>

      {/* Right Area Selector & Per-Area Code Entry Panel */}
      <div className="relative flex-1 bg-white dark:bg-[#0B0C10] text-[#101014] dark:text-[#F3F4F6] flex items-center justify-center p-6 lg:p-14">
        <button
          type="button"
          onClick={toggleTheme}
          aria-pressed={isDark}
          aria-label={isDark ? 'Cambiar a modo día' : 'Cambiar a modo noche'}
          className="absolute top-5 right-5 lg:top-8 lg:right-8 px-3 py-1.5 rounded-lg border border-[#E2E6EC] dark:border-[#2B3040] bg-[#F5F6F8] dark:bg-[#191C26] text-[#101014] dark:text-[#F3F4F6] hover:border-[#101014] dark:hover:border-neutral-400 transition-colors flex items-center gap-1.5 text-xs font-semibold cursor-pointer"
        >
          {isDark ? (
            <Sun className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          ) : (
            <Moon className="w-3.5 h-3.5 text-[#101014] shrink-0" />
          )}
          <span>{isDark ? 'Modo día' : 'Modo noche'}</span>
        </button>

        {!selectedArea ? (
          <div className="w-full max-w-lg bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] shadow-[0_1px_2px_rgba(16,16,20,0.04)] rounded-xl p-8">
            <div className="flex items-center gap-2 text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-2">
              <Lock className="w-4 h-4 text-[#E52421] shrink-0" />
              <span>Acceso por área · bonusticket.com.ar</span>
            </div>
            <h2 className="text-2xl font-bold text-[#101014] dark:text-[#F3F4F6] mb-1.5">
              Elegí tu área para ingresar
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-6">
              Seleccioná la sección correspondiente para ingresar con tu código de acceso.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {AREA_OPTIONS.map((area) => {
                const Icon = area.icon;
                return (
                  <button
                    key={area.member}
                    type="button"
                    onClick={() => handleSelectArea(area)}
                    className="group text-left p-4 rounded-xl border border-[#E2E6EC] dark:border-[#2C3140] bg-white dark:bg-[#1B1E28] shadow-[0_1px_2px_rgba(16,16,20,0.03)] hover:border-[#101014] dark:hover:border-[#E52421] hover:bg-[#101014] dark:hover:bg-[#E52421] hover:text-white transition-all flex flex-col justify-between gap-4 min-h-[126px] cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="w-9 h-9 rounded-lg bg-[#F5F6F8] dark:bg-[#252936] group-hover:bg-[#E52421] dark:group-hover:bg-white/20 text-[#101014] dark:text-[#F3F4F6] group-hover:text-white flex items-center justify-center transition-colors shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <ArrowRight className="w-4 h-4 text-neutral-400 group-hover:text-white group-hover:translate-x-0.5 transition-all shrink-0 mt-1" />
                    </div>

                    <div className="min-w-0">
                      <div className="text-sm font-bold truncate">{area.title}</div>
                      <div className="text-xs text-neutral-500 dark:text-neutral-400 group-hover:text-neutral-300 dark:group-hover:text-white/85 mt-0.5 truncate">
                        {area.subtitle}
                      </div>
                      <div className="text-[11px] font-semibold text-[#E52421] dark:text-[#FF5C58] group-hover:text-white/95 mt-2 truncate">
                        {area.destination}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="w-full max-w-md bg-[#F5F6F8] dark:bg-[#14161D] border border-[#E2E6EC] dark:border-[#262A36] shadow-[0_1px_2px_rgba(16,16,20,0.04)] rounded-xl p-8">
            <div className="flex items-center justify-between gap-2 mb-4">
              <button
                type="button"
                onClick={handleBackToAreas}
                disabled={submitting}
                className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 hover:text-[#101014] dark:hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Volver a áreas</span>
              </button>
              <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                bonusticket.com.ar
              </span>
            </div>

            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 rounded-xl bg-[#E52421]/10 dark:bg-[#E52421]/20 text-[#E52421] dark:text-[#FF5C58] flex items-center justify-center shrink-0">
                <selectedArea.icon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2 className="text-2xl font-bold text-[#101014] dark:text-[#F3F4F6] leading-tight truncate">
                  {selectedArea.title}
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                  {selectedArea.subtitle}
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="area-access-code-input"
                  className="block text-xs font-semibold text-[#101014] dark:text-neutral-200 mb-1.5"
                >
                  Código de acceso
                </label>
                <div className="relative">
                  <input
                    id="area-access-code-input"
                    type={showCode ? 'text' : 'password'}
                    value={code}
                    onChange={(e) => {
                      setCode(e.target.value);
                      if (error) setError('');
                    }}
                    autoComplete="current-password"
                    autoFocus
                    placeholder={`Ingresá el código de ${selectedArea.title}`}
                    disabled={submitting}
                    className="w-full pl-3.5 pr-11 py-2.5 rounded-lg border border-[#D8DDE6] dark:border-[#2C3140] bg-white dark:bg-[#1B1E28] text-sm text-[#101014] dark:text-[#F3F4F6] placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#101014] dark:focus:border-[#E52421] transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowCode((prev) => !prev)}
                    aria-label={showCode ? 'Ocultar código' : 'Mostrar código'}
                    className="absolute inset-y-0 right-0 px-3 flex items-center text-neutral-400 hover:text-[#101014] dark:hover:text-white transition-colors cursor-pointer"
                  >
                    {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 p-3 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-xs leading-relaxed"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-lg bg-[#E52421] hover:bg-[#C91D1A] disabled:opacity-60 text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verificando...</span>
                  </>
                ) : (
                  <>
                    <span>Ingresar a {selectedArea.title}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>

            <div className="mt-6 pt-4 border-t border-[#E2E6EC] dark:border-[#262A36] flex items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
              <ShieldCheck className="w-3.5 h-3.5 text-[#E52421] shrink-0" />
              <span>Validación segura en el servidor · Uso exclusivo de Bonus Ticket</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
