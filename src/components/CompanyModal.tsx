import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  COMPANY_STATUS_OPTIONS,
  DEFAULT_COMPANY_CONFIG,
  TUCUMAN_LOCALIDADES,
  type Company,
  type CompanyStatus,
  type FormulaAumento,
  type LoyaltyLevel,
} from '../types';
import { calcMonthlyAmount, formatARS, sanitizeFirestoreId } from '../utils/calculations';

interface CompanyModalProps {
  open: boolean;
  defaultStatus?: CompanyStatus;
  rubros?: string[];
  onClose: () => void;
  onSave: (company: Company) => void;
}

export const CompanyModal: React.FC<CompanyModalProps> = ({
  open,
  defaultStatus = 'Prospecto',
  rubros = DEFAULT_COMPANY_CONFIG.rubros,
  onClose,
  onSave,
}) => {
  const [nombre, setNombre] = useState('');
  const [rubro, setRubro] = useState(rubros[0] || '');
  const [estado, setEstado] = useState<CompanyStatus>(defaultStatus);
  const [localidad, setLocalidad] = useState(TUCUMAN_LOCALIDADES[0].name);
  const [direccion, setDireccion] = useState('');
  const [empleados, setEmpleados] = useState('50');
  const [nivelFidelizacion, setNivelFidelizacion] = useState<LoyaltyLevel>('Fidelización Presencial');
  const [contactoPrincipal, setContactoPrincipal] = useState('');
  const [telefonoPrincipal, setTelefonoPrincipal] = useState('');
  const [contactoDifusion, setContactoDifusion] = useState('');
  const [telefonoDifusion, setTelefonoDifusion] = useState('');
  const [mailDifusion, setMailDifusion] = useState('');
  const [linkBaseEmpleados, setLinkBaseEmpleados] = useState('');
  const [fechaBaseEmpleados, setFechaBaseEmpleados] = useState('');
  const [linkContrato, setLinkContrato] = useState('');
  const [linkPropuesta, setLinkPropuesta] = useState('');
  // Billing
  const [contactoCobranza, setContactoCobranza] = useState('');
  const [telefonoCobro, setTelefonoCobro] = useState('');
  const [mailCobro, setMailCobro] = useState('');
  const [diaVencimiento, setDiaVencimiento] = useState('15');
  const [precioIndividual, setPrecioIndividual] = useState('2400');
  const [fechaProximoAumento, setFechaProximoAumento] = useState('2027-01-01');
  const [formulaAumento, setFormulaAumento] = useState<FormulaAumento>('porcentaje');
  const [valorAumento, setValorAumento] = useState('12');

  useEffect(() => {
    if (open) {
      setEstado(defaultStatus);
      if (!rubro && rubros.length > 0) setRubro(rubros[0]);
    }
  }, [open, defaultStatus, rubros, rubro]);

  if (!open) return null;

  const empNum = Math.max(0, Number(empleados) || 0);
  const priceNum = Math.max(0, Number(precioIndividual) || 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombre.trim()) return;

    const locData =
      TUCUMAN_LOCALIDADES.find((l) => l.name === localidad) || TUCUMAN_LOCALIDADES[0];
    const jitterLat = (Math.random() - 0.5) * 0.012;
    const jitterLng = (Math.random() - 0.5) * 0.012;

    const newCompany: Company = {
      id: sanitizeFirestoreId(estado === 'Activa' ? 'emp' : 'pros'),
      nombre: nombre.trim(),
      rubro: rubro || rubros[0] || 'Servicios Profesionales',
      estado,
      localidad,
      direccion: direccion.trim() || `${localidad}`,
      lat: Number((locData.lat + jitterLat).toFixed(5)),
      lng: Number((locData.lng + jitterLng).toFixed(5)),
      empleados: empNum,
      contactoPrincipal: contactoPrincipal.trim(),
      telefonoPrincipal: telefonoPrincipal.trim(),
      contactoDifusion: contactoDifusion.trim(),
      telefonoDifusion: telefonoDifusion.trim(),
      mailDifusion: mailDifusion.trim(),
      linkBaseEmpleados: linkBaseEmpleados.trim(),
      fechaBaseEmpleados: fechaBaseEmpleados.trim(),
      linkContrato: linkContrato.trim(),
      linkPropuesta: linkPropuesta.trim(),
      nivelFidelizacion,
      contactoCobranza: contactoCobranza.trim(),
      telefonoCobro: telefonoCobro.trim(),
      mailCobro: mailCobro.trim(),
      diaVencimiento: diaVencimiento.trim() || '15',
      precioIndividual: priceNum,
      fechaProximoAumento,
      formulaAumento,
      valorAumento: Math.max(0, Number(valorAumento) || 0),
    };

    onSave(newCompany);
    setNombre('');
    setDireccion('');
    setContactoPrincipal('');
    setTelefonoPrincipal('');
    setContactoDifusion('');
    setTelefonoDifusion('');
    setMailDifusion('');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-[#14141A] border border-[#E6E2DC] dark:border-[#24242E] rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-[#101014] text-white">
          <div>
            <h2 className="text-lg font-bold">Nuevo Cliente / Prospecto</h2>
            <p className="text-xs text-neutral-400">
              Queda disponible al instante en la Ficha Maestra para Comercial, Cobranzas y Marketing
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="p-2 text-neutral-400 hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-6">
          {/* Section 1 */}
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500 mb-3">
              01. Información General, Contacto y Difusión (Comercial / Marketing)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Nombre del cliente / empresa *
                </label>
                <input
                  required
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Ej. Grupo Industrial del Sur S.A."
                  className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm focus:outline-none focus:border-[#101014] dark:focus:border-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Estado
                </label>
                <select
                  value={estado}
                  onChange={(e) => setEstado(e.target.value as CompanyStatus)}
                  className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                >
                  {COMPANY_STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Rubro / Segmento
                </label>
                <select
                  value={rubro}
                  onChange={(e) => setRubro(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                >
                  {rubros.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Zona / Localidad
                </label>
                <select
                  value={localidad}
                  onChange={(e) => setLocalidad(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                >
                  {TUCUMAN_LOCALIDADES.map((loc) => (
                    <option key={loc.name} value={loc.name}>
                      {loc.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Dirección
                </label>
                <input
                  value={direccion}
                  onChange={(e) => setDireccion(e.target.value)}
                  placeholder="Ej. Av. Aconquija 1200"
                  className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Cantidad de usuarios / volumen
                </label>
                <input
                  type="number"
                  min={0}
                  value={empleados}
                  onChange={(e) => setEmpleados(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm font-mono tabular-nums"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Nivel de atención
                </label>
                <select
                  value={nivelFidelizacion}
                  onChange={(e) => setNivelFidelizacion(e.target.value as LoyaltyLevel)}
                  className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                >
                  <option value="Fidelización Presencial">
                    Fidelización Presencial / Cuenta Clave
                  </option>
                  <option value="Difusión masiva WhatsApp/Email">
                    Difusión Masiva WhatsApp / Email
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Contacto principal
                </label>
                <input
                  value={contactoPrincipal}
                  onChange={(e) => setContactoPrincipal(e.target.value)}
                  placeholder="Nombre y cargo"
                  className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Teléfono
                </label>
                <input
                  value={telefonoPrincipal}
                  onChange={(e) => setTelefonoPrincipal(e.target.value)}
                  placeholder="381..."
                  className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Contacto de difusión
                </label>
                <input
                  value={contactoDifusion}
                  onChange={(e) => setContactoDifusion(e.target.value)}
                  placeholder="RRHH / Comunicación"
                  className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                  Email de difusión
                </label>
                <input
                  type="email"
                  value={mailDifusion}
                  onChange={(e) => setMailDifusion(e.target.value)}
                  placeholder="comunicacion@cliente.com.ar"
                  className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                />
              </div>

              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                    Link Base de datos (Drive)
                  </label>
                  <input
                    value={linkBaseEmpleados}
                    onChange={(e) => setLinkBaseEmpleados(e.target.value)}
                    placeholder="https://drive.google.com/..."
                    className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                    Link Contrato (Drive)
                  </label>
                  <input
                    value={linkContrato}
                    onChange={(e) => setLinkContrato(e.target.value)}
                    placeholder="https://drive.google.com/..."
                    className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                    Link Propuesta (Drive)
                  </label>
                  <input
                    value={linkPropuesta}
                    onChange={(e) => setLinkPropuesta(e.target.value)}
                    placeholder="https://drive.google.com/..."
                    className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Section 2 */}
          {estado === 'Activa' && (
            <div className="pt-5 border-t border-[#E6E2DC] dark:border-[#24242E]">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-neutral-500">
                  02. Información para Facturar (Administración / Cobranzas)
                </h3>
                <span className="text-xs font-mono font-bold text-[#101014] dark:text-white tabular-nums">
                  Abono: {formatARS(calcMonthlyAmount(empNum, priceNum))} / mes
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                    Responsable de cobranza
                  </label>
                  <input
                    value={contactoCobranza}
                    onChange={(e) => setContactoCobranza(e.target.value)}
                    placeholder="Tesorería / CPN"
                    className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                    Teléfono de cobro
                  </label>
                  <input
                    value={telefonoCobro}
                    onChange={(e) => setTelefonoCobro(e.target.value)}
                    placeholder="381..."
                    className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                    Email de cobro
                  </label>
                  <input
                    type="email"
                    value={mailCobro}
                    onChange={(e) => setMailCobro(e.target.value)}
                    placeholder="pagos@cliente.com.ar"
                    className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                    Día de vencimiento
                  </label>
                  <input
                    value={diaVencimiento}
                    onChange={(e) => setDiaVencimiento(e.target.value)}
                    placeholder="Ej. 15"
                    className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                    Precio individual ($)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={precioIndividual}
                    onChange={(e) => setPrecioIndividual(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                    Fecha próximo aumento
                  </label>
                  <input
                    type="date"
                    value={fechaProximoAumento}
                    onChange={(e) => setFechaProximoAumento(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-sm font-mono"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-200 mb-1">
                    Fórmula de aumento
                  </label>
                  <div className="flex gap-2">
                    <select
                      value={formulaAumento}
                      onChange={(e) => setFormulaAumento(e.target.value as FormulaAumento)}
                      className="flex-1 px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs"
                    >
                      <option value="porcentaje">Porcentaje % de aumento</option>
                      <option value="ipc">Índice inflación / IPC %</option>
                      <option value="nuevo_valor">Nuevo valor unitario ($)</option>
                      <option value="monto_fijo">Suma fija por unidad ($)</option>
                    </select>
                    <input
                      type="number"
                      min={0}
                      value={valorAumento}
                      onChange={(e) => setValorAumento(e.target.value)}
                      className="w-28 px-3 py-2 bg-[#F8F6F4] dark:bg-[#1B1B23] border border-[#E6E2DC] dark:border-[#2A2A35] rounded-lg text-xs font-mono tabular-nums"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E6E2DC] dark:border-[#24242E]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-neutral-600 dark:text-neutral-300 hover:text-[#101014] dark:hover:text-white rounded-lg cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-white text-sm font-semibold rounded-lg transition-opacity hover:opacity-90 cursor-pointer"
              style={{ backgroundColor: 'var(--brand-primary)' }}
            >
              Guardar cliente
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
