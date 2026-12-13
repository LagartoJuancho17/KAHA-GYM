// src/components/PRs/SocioPRView.tsx
import React, { useState, useMemo, useId } from 'react';
import { createPortal } from 'react-dom';
import { useGym } from '../../GymContext';
import { Cliente, EjercicioPR, RepMaxKey } from '../../types';
import {
  REP_MAX_KEYS,
  COEFICIENTES_RM,
  OrdenPlanillaPR,
  ZonaTrabajoPR,
  calcularRMsDesdeMarca,
  calcularTablaPorcentajes,
  formatearFechaCortaPR,
  formatearPesoPR,
  resolverPerfilPR
} from '../../lib/prs';
import { hoyArgentina } from '../../lib/fechas';
import {
  ChevronRight,
  ChevronDown,
  Dumbbell,
  Trash2,
  X,
  Check,
  Sparkles,
  History,
  Timer,
  ArrowUpRight,
  ArrowDownRight,
  Calculator
} from 'lucide-react';
import { RutinaTiempoCard } from './RutinaTiempoCard';

interface SocioPRViewProps {
  socio: Cliente;
  compact?: boolean;
}

const ESTILOS_ZONA: Record<
  ZonaTrabajoPR,
  { card: string; pct: string; peso: string; reps: string }
> = {
  CALENTAMIENTO: {
    card: 'bg-[#f4faf6] border-[#d2e7da]',
    pct: 'text-[#165239]',
    peso: 'text-[#0d3324]',
    reps: 'text-[#165239]/75'
  },
  TECNICA: {
    card: 'bg-white border-[#e6e3d8]',
    pct: 'text-slate-500',
    peso: 'text-[#0d3324]',
    reps: 'text-slate-400'
  },
  FUERZA: {
    card: 'bg-[#fdf8ec] border-[#e8cfa0]',
    pct: 'text-[#8f6314]',
    peso: 'text-[#0d3324]',
    reps: 'text-[#8f6314]/80'
  },
  MAXIMO: {
    card: 'bg-[#fef3f3] border-[#f0c2c7]',
    pct: 'text-[#b81d2c]',
    peso: 'text-[#7c111c]',
    reps: 'text-[#b81d2c]/80'
  }
};

export const SocioPRView: React.FC<SocioPRViewProps> = ({ socio }) => {
  const { ejerciciosPR, registrosPR, rutinasPR, guardarPRSocio, eliminarHistorialPRItem } = useGym();
  const baseId = useId();

  const [modoVista, setModoVista] = useState<'PESOS' | 'RUTINAS'>('PESOS');
  const [ordenPlanilla, setOrdenPlanilla] = useState<OrdenPlanillaPR>('SUBIDA');

  const rutinasAsignadasSocio = useMemo(
    () =>
      rutinasPR.filter(
        r => r.activo && (r.asignado_todos || (r.clientes_ids || []).includes(socio.id))
      ),
    [rutinasPR, socio.id]
  );

  const ejerciciosActivos = useMemo(
    () => [...ejerciciosPR].filter(e => e.activo).sort((a, b) => a.orden - b.orden),
    [ejerciciosPR]
  );

  const [selectedEjercicioId, setSelectedEjercicioId] = useState<string>(
    () => ejerciciosActivos[0]?.id || 'pr-clean'
  );
  const [showInstruccion, setShowInstruccion] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  // Form states inside Edit PRs Modal (1 marca base: 1, 2, 3, 4 o 5 RM + peso -> calcula todo)
  const [formBaseReps, setFormBaseReps] = useState<RepMaxKey>(1);
  const [formBasePeso, setFormBasePeso] = useState('');
  const [formFecha, setFormFecha] = useState(() => hoyArgentina());
  const [formNota, setFormNota] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const ejercicioActual: EjercicioPR | null = useMemo(() => {
    return (
      ejerciciosActivos.find(e => e.id === selectedEjercicioId) ||
      ejerciciosActivos[0] ||
      null
    );
  }, [ejerciciosActivos, selectedEjercicioId]);

  const registroActual = useMemo(() => {
    if (!ejercicioActual) return null;
    const id = `${socio.id}__${ejercicioActual.id}`;
    return (
      registrosPR.find(
        r => r.id === id || (r.cliente_id === socio.id && r.ejercicio_id === ejercicioActual.id)
      ) || null
    );
  }, [registrosPR, socio.id, ejercicioActual]);

  const perfilActual = useMemo(() => resolverPerfilPR(registroActual), [registroActual]);

  const celdasPorcentajes = useMemo(
    () => calcularTablaPorcentajes(perfilActual.oneRm, ordenPlanilla),
    [perfilActual.oneRm, ordenPlanilla]
  );

  const parsearNumeroInput = (raw: string): number | null => {
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) && n > 0 ? n : null;
  };

  const previewCalculoModal = useMemo(() => {
    const pesoNum = parsearNumeroInput(formBasePeso);
    return calcularRMsDesdeMarca(pesoNum, formBaseReps);
  }, [formBasePeso, formBaseReps]);

  const previewPorcentajesClave = useMemo(() => {
    if (!previewCalculoModal.oneRm) return [];
    const tabla = calcularTablaPorcentajes(previewCalculoModal.oneRm, 'SUBIDA');
    return tabla.filter(c => [60, 75, 85, 95, 100, 105].includes(c.porcentaje));
  }, [previewCalculoModal.oneRm]);

  const abrirModalEdicion = (repPreseleccionada?: RepMaxKey) => {
    const repInicial: RepMaxKey = repPreseleccionada ?? perfilActual.baseReps ?? 1;
    const rmExistente = perfilActual.rms.find(r => r.reps === repInicial);
    const pesoInicial =
      repPreseleccionada != null
        ? rmExistente?.peso
        : perfilActual.basePeso ?? rmExistente?.peso;

    setFormBaseReps(repInicial);
    setFormBasePeso(pesoInicial != null && pesoInicial > 0 ? String(pesoInicial) : '');
    setFormFecha(hoyArgentina());
    setFormNota('');
    setIsEditModalOpen(true);
  };

  const handleGuardarPRs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ejercicioActual || isSaving) return;

    const pesoNum = parsearNumeroInput(formBasePeso);

    setIsSaving(true);
    try {
      await guardarPRSocio({
        cliente_id: socio.id,
        ejercicio_id: ejercicioActual.id,
        marca_base: { reps: formBaseReps, peso: pesoNum },
        fecha: formFecha || hoyArgentina(),
        nota: formNota
      });
      setIsEditModalOpen(false);
    } finally {
      setIsSaving(false);
    }
  };

  if (!ejercicioActual) {
    return (
      <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
        No hay ejercicios configurados en el catálogo de PRs.
      </div>
    );
  }

  const unidad = ejercicioActual.unidad || 'kg';

  return (
    <div className="space-y-4 font-sans select-none" id="socio-pr-view">
      {/* HEADER Y SELECTOR DE EJERCICIOS */}
      <div className="bg-white border border-[#e6e3d8] rounded-3xl p-4 sm:p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[#f1efe6]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-[#0d3324] border border-[#d4a23e]/40 flex items-center justify-center text-[#f3c65f] shrink-0">
              <Dumbbell className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-display font-black text-[#0d3324] tracking-tight">
                  Mis PRs · Marcas y WODS
                </h2>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-[#f4f1e6] text-[#8f6314] uppercase">
                  {unidad.toUpperCase()}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                {modoVista === 'PESOS'
                  ? 'Cargá tu peso en 1, 2, 3, 4 o 5 RM para calcular todos los RMs y tu planilla de subida y bajada'
                  : 'Completá en cuánto tiempo realizaste los WODS asignados por tu profe'}
              </p>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Modo de PRs del socio"
            className="flex items-center bg-[#f4f1e6] p-1 rounded-2xl border border-[#e6e3d8] self-start sm:self-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={modoVista === 'PESOS'}
              onClick={() => setModoVista('PESOS')}
              className={`relative px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border-none ${
                modoVista === 'PESOS'
                  ? 'bg-[#0d3324] text-[#f8e6b0] shadow-xs'
                  : 'bg-transparent text-slate-600 hover:text-[#0d3324]'
              }`}
            >
              <Dumbbell className={`w-3.5 h-3.5 ${modoVista === 'PESOS' ? 'text-[#f3c65f]' : 'text-[#165239]'}`} />
              <span>Pesos y % RM</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={modoVista === 'RUTINAS'}
              onClick={() => setModoVista('RUTINAS')}
              className={`relative px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer border-none ${
                modoVista === 'RUTINAS'
                  ? 'bg-[#b81d2c] text-white shadow-xs'
                  : 'bg-transparent text-slate-600 hover:text-[#b81d2c]'
              }`}
            >
              <Timer className={`w-3.5 h-3.5 ${modoVista === 'RUTINAS' ? 'text-[#f8e6b0]' : 'text-[#b81d2c]'}`} />
              <span>WODS ({rutinasAsignadasSocio.length})</span>
            </button>
          </div>
        </div>

        {/* TABS DE EJERCICIOS (SOLO EN MODO PESOS) */}
        {modoVista === 'PESOS' && (
          <div
            role="tablist"
            aria-label="Ejercicios de PR"
            className="flex items-center gap-2 overflow-x-auto pt-3 pb-1 no-scrollbar"
            style={{ scrollSnapType: 'inline proximity' }}
          >
            {ejerciciosActivos.map((ej) => {
              const isSelected = ej.id === ejercicioActual.id;
              const regEj = registrosPR.find(
                r => r.cliente_id === socio.id && r.ejercicio_id === ej.id
              );
              const perfilEj = resolverPerfilPR(regEj);

              return (
                <button
                  key={ej.id}
                  type="button"
                  role="tab"
                  id={`${baseId}-tab-ej-${ej.id}`}
                  aria-selected={isSelected}
                  onClick={(e) => {
                    setSelectedEjercicioId(ej.id);
                    setShowInstruccion(false);
                    e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                  }}
                  className={`relative flex-none px-4 py-2.5 rounded-2xl text-xs font-bold transition-all cursor-pointer border flex items-center gap-2 ${
                    isSelected
                      ? 'bg-[#0d3324] text-white border-[#0d3324] shadow-sm after:content-[""] after:absolute after:inset-x-3 after:bottom-0 after:border-b-2 after:border-[#f3c65f]'
                      : 'bg-[#fbf9f3] hover:bg-[#f4f1e6] text-[#0d3324] border-[#e6e3d8]'
                  }`}
                  style={{ scrollSnapAlign: 'start' }}
                >
                  <span>{ej.nombre}</span>
                  {perfilEj.oneRm != null && perfilEj.oneRm > 0 && (
                    <span
                      className={`text-[10px] font-mono px-1.5 py-0.2 rounded-md font-extrabold ${
                        isSelected
                          ? 'bg-[#f3c65f]/20 text-[#f3c65f]'
                          : 'bg-[#edf7f2] text-[#0d3324]'
                      }`}
                    >
                      {formatearPesoPR(perfilEj.oneRm)}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* VISTA RUTINAS POR TIEMPO (EJ: BULGER) */}
      {modoVista === 'RUTINAS' ? (
        <RutinaTiempoCard socio={socio} rutinasDisponibles={rutinasAsignadasSocio} />
      ) : (
        /* TARJETA PRINCIPAL UNIFICADA DE 1-5 RM + PLANILLA TEÓRICA ÚNICA */
        <div
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-ej-${ejercicioActual.id}`}
          className="max-w-2xl mx-auto"
        >
          <div className="bg-white border border-[#e6e3d8] rounded-3xl overflow-hidden shadow-sm relative">
            <div className="h-1 xmas-ribbon-bar" aria-hidden="true" />

            {/* CABECERA DEL EJERCICIO ACTIVO */}
            <div className="px-5 sm:px-6 pt-5 pb-3 flex items-center justify-between gap-2 border-b border-[#f1efe6]">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-widest text-[#b81d2c] font-bold">
                  {ejercicioActual.categoria || 'Levantamiento'}
                </span>
                <h3 className="text-xl font-display font-black text-[#0d3324] tracking-tight">
                  {ejercicioActual.nombre}
                </h3>
              </div>

              {perfilActual.tieneMarca && perfilActual.oneRm != null ? (
                <div className="text-right">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 block">
                    {perfilActual.oneRmEsTeorico ? '1 RM Teórico' : '1 RM Real'}
                  </span>
                  <span className="text-lg font-black text-[#0d3324] tabular-nums">
                    {formatearPesoPR(perfilActual.oneRm)}{' '}
                    <span className="text-xs font-mono text-[#8f6314]">{unidad}</span>
                  </span>
                </div>
              ) : (
                <span className="text-[11px] font-mono text-[#8f6314] font-semibold">
                  Unidad: {unidad}
                </span>
              )}
            </div>

            {/* 5 COLUMNAS DE REP MAX: 1 RM | 2 RM | 3 RM | 4 RM | 5 RM */}
            <div className="px-4 sm:px-6 pt-5 pb-5">
              <div className="flex items-center justify-between gap-2 mb-3">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-slate-500">
                  Tus marcas estimadas (1 a 5 RM)
                </span>
                <span className="text-[10px] text-slate-400">
                  Tocá cualquier RM para cargar peso
                </span>
              </div>

              <div className="grid grid-cols-5 gap-1.5 sm:gap-2.5 text-center">
                {perfilActual.rms.map((rm) => (
                  <button
                    key={rm.reps}
                    type="button"
                    onClick={() => abrirModalEdicion(rm.reps)}
                    title={`Cargar marca de ${rm.reps} RM`}
                    className={`py-2.5 px-1 sm:px-2 rounded-2xl transition-all cursor-pointer border flex flex-col items-center justify-between ${
                      rm.esBase
                        ? 'border-[#d4a23e] bg-[#fbf6ea] shadow-2xs ring-1 ring-[#d4a23e]/30'
                        : 'border-[#ece9de] bg-[#fbf9f3]/70 hover:bg-[#f4f1e6] hover:border-[#d4a23e]/50'
                    }`}
                  >
                    <span
                      className={`text-[9px] font-mono font-extrabold uppercase px-1.5 py-0.5 rounded-full leading-none ${
                        rm.esBase
                          ? 'bg-[#0d3324] text-[#f3c65f]'
                          : 'bg-white text-slate-400 border border-slate-200/70'
                      }`}
                    >
                      {rm.esBase ? 'Base' : `${rm.porcentaje1RM}%`}
                    </span>

                    <div className="text-lg sm:text-2xl font-black text-[#0d3324] tracking-tight leading-none font-sans mt-2 tabular-nums">
                      {rm.pesoFormateado}
                    </div>

                    <div className="text-[9px] sm:text-[10px] font-bold text-slate-500 uppercase tracking-wider mt-1.5">
                      {rm.reps} RM
                    </div>
                  </button>
                ))}
              </div>

              {perfilActual.tieneMarca && perfilActual.baseReps && perfilActual.basePeso != null && (
                <div className="mt-3 px-3.5 py-2 rounded-xl bg-[#f4faf6] border border-[#d6e8dd] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#0d3324]">
                  <span>
                    Calculado desde tu{' '}
                    <strong>
                      {perfilActual.baseReps} RM real ({formatearPesoPR(perfilActual.basePeso)} {unidad})
                    </strong>
                    {perfilActual.oneRmEsTeorico && perfilActual.oneRm != null && (
                      <>
                        {' '}
                        → 1 RM teórico:{' '}
                        <strong>
                          {formatearPesoPR(perfilActual.oneRm)} {unidad}
                        </strong>
                      </>
                    )}
                  </span>
                  <span className="text-[10px] font-mono text-[#165239]/80">
                    Fórmula NSCA 1-5 RM
                  </span>
                </div>
              )}

              {/* BOTÓN CARGAR MARCA Y CALCULAR TODO */}
              <div className="mt-4">
                <button
                  type="button"
                  onClick={() => abrirModalEdicion()}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#0d3324] hover:bg-[#165239] text-[#f8e6b0] border border-[#d4a23e]/40 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-xs active:scale-[0.99]"
                  id="btn-edit-prs"
                >
                  <Calculator className="w-4 h-4 text-[#f3c65f]" />
                  <span>
                    {perfilActual.tieneMarca
                      ? 'Actualizar marca (1 a 5 RM) y recalcular'
                      : 'Cargar marca (1 a 5 RM) y calcular todo'}
                  </span>
                </button>
              </div>
            </div>

            {/* SECCIÓN ÚNICA: PLANILLA TEÓRICA DE SUBIDA Y BAJADA */}
            <div className="bg-[#f4f1e6] px-5 sm:px-6 py-3 border-y border-[#e6e3d8] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div>
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#0d3324] block">
                  Planilla Teórica · Subida y Bajada
                </span>
                <span className="text-[10px] text-slate-500">
                  {perfilActual.oneRm != null
                    ? `Una sola tabla lista para trabajar sobre tu 1 RM (${formatearPesoPR(perfilActual.oneRm)} ${unidad})`
                    : 'Cargá tu marca de 1, 2, 3, 4 o 5 RM para ver los pesos de trabajo'}
                </span>
              </div>

              {/* TOGGLE SUBIDA (30% -> 105%) / BAJADA (105% -> 30%) */}
              <div
                role="group"
                aria-label="Orden de la planilla teórica"
                className="inline-flex items-center bg-white p-1 rounded-xl border border-[#e6e3d8] self-start sm:self-auto shrink-0"
              >
                <button
                  type="button"
                  onClick={() => setOrdenPlanilla('SUBIDA')}
                  aria-pressed={ordenPlanilla === 'SUBIDA'}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center gap-1 transition-all cursor-pointer border-none ${
                    ordenPlanilla === 'SUBIDA'
                      ? 'bg-[#0d3324] text-[#f3c65f] shadow-2xs'
                      : 'bg-transparent text-slate-600 hover:text-[#0d3324]'
                  }`}
                >
                  <ArrowUpRight className="w-3.5 h-3.5" />
                  <span>Subida (30%→105%)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOrdenPlanilla('BAJADA')}
                  aria-pressed={ordenPlanilla === 'BAJADA'}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center gap-1 transition-all cursor-pointer border-none ${
                    ordenPlanilla === 'BAJADA'
                      ? 'bg-[#b81d2c] text-white shadow-2xs'
                      : 'bg-transparent text-slate-600 hover:text-[#b81d2c]'
                  }`}
                >
                  <ArrowDownRight className="w-3.5 h-3.5" />
                  <span>Bajada (105%→30%)</span>
                </button>
              </div>
            </div>

            <div className="p-4 sm:p-6">
              {!perfilActual.tieneMarca && (
                <div className="mb-4 px-3.5 py-3 rounded-xl bg-[#fdf8ec] border border-[#e8cfa0] flex items-center justify-between gap-3 text-xs text-[#6b4a0d]">
                  <span>
                    Todavía no cargaste ningún RM en <strong>{ejercicioActual.nombre}</strong>. Poné
                    cuánto levantaste en 1, 2, 3, 4 o 5 RM y te armamos toda la planilla.
                  </span>
                  <button
                    type="button"
                    onClick={() => abrirModalEdicion(1)}
                    className="font-bold underline hover:text-[#0d3324] cursor-pointer bg-transparent border-none text-xs shrink-0"
                  >
                    Cargar ahora
                  </button>
                </div>
              )}

              {/* GRILLA ÚNICA DE 16 PORCENTAJES (30% a 105% en subida o bajada) */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                {celdasPorcentajes.map((celda) => {
                  const estilo = ESTILOS_ZONA[celda.zona];
                  const es100 = celda.esCienPorciento;
                  return (
                    <div
                      key={celda.porcentaje}
                      className={`py-2.5 px-2 rounded-2xl border transition-all flex flex-col items-center justify-center ${
                        es100
                          ? 'bg-[#0d3324] border-[#d4a23e] ring-2 ring-[#f3c65f]/40 shadow-xs'
                          : estilo.card
                      }`}
                    >
                      <div
                        className={`text-[11px] font-mono font-extrabold ${
                          es100 ? 'text-[#f3c65f]' : estilo.pct
                        }`}
                      >
                        {celda.porcentaje}%
                      </div>
                      <div
                        className={`text-xl font-black leading-tight mt-0.5 tabular-nums ${
                          es100 ? 'text-white' : estilo.peso
                        }`}
                      >
                        {celda.pesoFormateado}
                        {celda.peso !== null && (
                          <span
                            className={`text-[10px] font-mono font-semibold ml-0.5 ${
                              es100 ? 'text-[#f8e6b0]/80' : 'text-slate-400'
                            }`}
                          >
                            {unidad}
                          </span>
                        )}
                      </div>
                      <div
                        className={`text-[10px] font-semibold mt-0.5 ${
                          es100 ? 'text-[#f8e6b0]' : estilo.reps
                        }`}
                      >
                        {celda.repsSugeridas}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* LEYENDA DE ZONAS */}
              <div className="mt-4 pt-3 border-t border-[#f1efe6] flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-[10px] text-slate-500">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#d2e7da] border border-[#165239]/40" />
                  Calentamiento (30–55%)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-white border border-slate-300" />
                  Técnica / Volumen (60–75%)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#fdf8ec] border border-[#d4a23e]" />
                  Fuerza (80–90%)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#b81d2c]" />
                  Máximo / PR (95–105%)
                </span>
              </div>
            </div>

            {/* SECCIÓN HISTORIA */}
            <div className="bg-[#f4f1e6] px-6 py-2.5 border-y border-[#e6e3d8] flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#0d3324] flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-[#8f6314]" />
                HISTORIA DE MARCAS REALES
              </span>
              {registroActual?.historial && registroActual.historial.length > 0 && (
                <span className="text-[10px] font-mono text-slate-500">
                  {registroActual.historial.length} reg.
                </span>
              )}
            </div>

            <div className="divide-y divide-slate-100">
              {!registroActual?.historial || registroActual.historial.length === 0 ? (
                <div className="px-6 py-5 text-xs text-slate-400 flex items-center justify-between">
                  <span>Sin registros históricos en {ejercicioActual.nombre}.</span>
                  <button
                    type="button"
                    onClick={() => abrirModalEdicion(1)}
                    className="text-[#0d3324] hover:text-[#165239] font-bold cursor-pointer bg-transparent border-none text-xs"
                  >
                    + Registrar primer PR
                  </button>
                </div>
              ) : (
                registroActual.historial.map((item) => (
                  <div
                    key={item.id}
                    className="px-6 py-3.5 flex items-center justify-between gap-3 hover:bg-[#fbf9f3] transition-colors"
                  >
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span className="text-sm font-semibold text-[#0d3324]">
                        {ejercicioActual.nombre} · {item.reps} RM
                      </span>
                      <span className="text-xs text-slate-500">
                        {formatearFechaCortaPR(item.fecha)}
                      </span>
                      {item.nota && (
                        <span className="text-[11px] text-slate-400 truncate">
                          · {item.nota}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-base font-bold text-[#0d3324] font-sans tabular-nums">
                        {formatearPesoPR(item.peso)}{' '}
                        <span className="text-[11px] font-mono text-slate-400">{unidad}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => eliminarHistorialPRItem(socio.id, ejercicioActual.id, item.id)}
                        className="p-1 text-slate-300 hover:text-rose-600 rounded-lg transition-colors cursor-pointer bg-transparent border-none"
                        title="Eliminar registro histórico"
                        aria-label={`Eliminar registro de ${item.peso} ${unidad}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* SECCIÓN INSTRUCCIÓN DE MOVIMIENTO */}
            <div className="bg-[#f4f1e6] px-6 py-2.5 border-y border-[#e6e3d8]">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#0d3324]">
                INSTRUCCIÓN DE MOVIMIENTO
              </span>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowInstruccion(!showInstruccion)}
                aria-expanded={showInstruccion}
                className="w-full px-6 py-4 flex items-center justify-between text-left hover:bg-[#fbf9f3] transition-colors cursor-pointer bg-white border-none"
              >
                <span className="text-sm font-medium text-[#0d3324]">
                  {ejercicioActual.instruccion_titulo || ejercicioActual.nombre}
                </span>
                {showInstruccion ? (
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                )}
              </button>

              {showInstruccion && (
                <div className="px-6 pb-5 pt-1 text-xs text-slate-600 leading-relaxed bg-[#fbf9f3] border-t border-[#f1efe6]">
                  <div className="flex items-start gap-2 pt-3">
                    <Sparkles className="w-4 h-4 text-[#8f6314] shrink-0 mt-0.5" />
                    <p>
                      {ejercicioActual.instruccion_detalle ||
                        'Mantené una técnica controlada en todo el rango de movimiento. Consultá con el profesor de turno ante cualquier duda sobre la carga.'}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL PARA CARGAR MARCA (1 A 5 RM) Y VER CÁLCULO EN VIVO */}
      {isEditModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in font-sans"
            onClick={() => setIsEditModalOpen(false)}
          >
            <div
              className="bg-white border border-[#e6e3d8] rounded-3xl shadow-2xl w-full max-w-md overflow-hidden max-h-[92vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-6 py-4 bg-[#0d3324] text-white flex items-center justify-between border-b border-[#d4a23e]/30">
                <div>
                  <span className="text-[10px] font-mono uppercase tracking-widest text-[#f3c65f] block">
                    Calculadora de Récords (1 a 5 RM)
                  </span>
                  <h3
                    id={`${baseId}-edit-pr-title`}
                    className="text-base font-display font-black tracking-tight"
                  >
                    {ejercicioActual.nombre} ({unidad})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="p-1.5 rounded-xl text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer bg-transparent border-none"
                  aria-label="Cerrar ventana"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form
                aria-labelledby={`${baseId}-edit-pr-title`}
                onSubmit={handleGuardarPRs}
                className="p-5 sm:p-6 space-y-4"
              >
                {/* PASO 1: SELECCIONAR RM REALIZADO (1, 2, 3, 4 o 5 RM) */}
                <fieldset className="border-none p-0 m-0">
                  <legend className="text-xs font-bold text-[#0d3324] mb-2">
                    1. ¿En cuántas repeticiones hiciste la marca?
                  </legend>
                  <div className="grid grid-cols-5 gap-1.5">
                    {REP_MAX_KEYS.map((rep) => {
                      const active = formBaseReps === rep;
                      return (
                        <button
                          key={rep}
                          type="button"
                          onClick={() => setFormBaseReps(rep)}
                          aria-pressed={active}
                          className={`py-2 px-1 rounded-xl border text-center transition-all cursor-pointer ${
                            active
                              ? 'bg-[#0d3324] text-[#f3c65f] border-[#0d3324] shadow-xs'
                              : 'bg-[#fbf9f3] text-[#0d3324] border-[#e6e3d8] hover:border-[#d4a23e]'
                          }`}
                        >
                          <div className="text-xs font-black">{rep} RM</div>
                          <div
                            className={`text-[9px] font-mono mt-0.5 ${
                              active ? 'text-[#f8e6b0]/85' : 'text-slate-400'
                            }`}
                          >
                            {Math.round(COEFICIENTES_RM[rep] * 100)}%
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                {/* PASO 2: PESO LEVANTADO */}
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor={`${baseId}-input-base-peso`}
                    className="text-xs font-bold text-[#0d3324]"
                  >
                    2. Peso que levantaste en {formBaseReps} RM ({unidad})
                  </label>
                  <div className="relative">
                    <input
                      id={`${baseId}-input-base-peso`}
                      name="peso_base"
                      type="text"
                      inputMode="decimal"
                      enterKeyHint="done"
                      autoFocus
                      value={formBasePeso}
                      onChange={(e) => setFormBasePeso(e.target.value)}
                      placeholder={formBaseReps === 1 ? 'Ej: 100' : 'Ej: 85'}
                      className="w-full pl-4 pr-14 py-3 rounded-2xl border-2 border-[#e6e3d8] focus:border-[#0d3324] text-xl font-black text-[#0d3324] focus:outline-none tabular-nums"
                    />
                    <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-mono font-bold uppercase text-[#8f6314]">
                      {unidad}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    A partir de este peso calculamos automáticamente el resto de los RMs y toda tu
                    planilla teórica de subida y bajada.
                  </span>
                </div>

                {/* VISTA PREVIA EN VIVO DEL CÁLCULO */}
                {previewCalculoModal.oneRm !== null && (
                  <div className="rounded-2xl bg-[#f4faf6] border border-[#cfe5d7] p-3.5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-extrabold uppercase tracking-wider text-[#165239]">
                        Cálculo automático en vivo
                      </span>
                      <span className="text-xs font-black text-[#0d3324]">
                        1 RM {formBaseReps === 1 ? 'real' : 'teórico'}:{' '}
                        {formatearPesoPR(previewCalculoModal.oneRm)} {unidad}
                      </span>
                    </div>

                    <div className="grid grid-cols-5 gap-1.5 text-center">
                      {REP_MAX_KEYS.map((r) => {
                        const mapVals: Record<RepMaxKey, number | null> = {
                          1: previewCalculoModal.rm_1,
                          2: previewCalculoModal.rm_2,
                          3: previewCalculoModal.rm_3,
                          4: previewCalculoModal.rm_4,
                          5: previewCalculoModal.rm_5
                        };
                        const esBase = r === formBaseReps;
                        return (
                          <div
                            key={r}
                            className={`py-1.5 px-1 rounded-xl border ${
                              esBase
                                ? 'bg-[#0d3324] text-white border-[#0d3324]'
                                : 'bg-white text-[#0d3324] border-[#d6e8dd]'
                            }`}
                          >
                            <div className="text-xs font-black tabular-nums">
                              {formatearPesoPR(mapVals[r])}
                            </div>
                            <div
                              className={`text-[9px] font-mono ${
                                esBase ? 'text-[#f3c65f]' : 'text-slate-400'
                              }`}
                            >
                              {r} RM
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {previewPorcentajesClave.length > 0 && (
                      <div className="pt-2 border-t border-[#d6e8dd]">
                        <span className="text-[10px] font-mono uppercase text-slate-500 block mb-1.5">
                          Referencias rápidas de la planilla:
                        </span>
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 text-center">
                          {previewPorcentajesClave.map((c) => (
                            <div
                              key={c.porcentaje}
                              className={`py-1 px-1 rounded-lg border text-[10px] ${
                                c.esCienPorciento
                                  ? 'bg-[#0d3324] text-[#f3c65f] border-[#0d3324] font-bold'
                                  : 'bg-white text-[#0d3324] border-[#e6e3d8]'
                              }`}
                            >
                              <div className="font-mono opacity-75">{c.porcentaje}%</div>
                              <div className="font-black tabular-nums">{c.pesoFormateado}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`${baseId}-input-fecha`}
                      className="text-[11px] font-bold text-slate-600 uppercase"
                    >
                      Fecha del registro
                    </label>
                    <input
                      id={`${baseId}-input-fecha`}
                      name="fecha"
                      type="date"
                      value={formFecha}
                      onChange={(e) => setFormFecha(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-800"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`${baseId}-input-nota`}
                      className="text-[11px] font-bold text-slate-600 uppercase"
                    >
                      Nota opcional
                    </label>
                    <input
                      id={`${baseId}-input-nota`}
                      name="nota"
                      type="text"
                      enterKeyHint="done"
                      value={formNota}
                      onChange={(e) => setFormNota(e.target.value)}
                      placeholder="Ej: Con cinturón / RPE 9"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-800"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsEditModalOpen(false)}
                    className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs cursor-pointer border-none"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="px-5 py-2.5 rounded-xl bg-[#0d3324] hover:bg-[#165239] text-[#f8e6b0] font-bold text-xs flex items-center gap-1.5 cursor-pointer border border-[#d4a23e]/40 shadow-xs disabled:opacity-60"
                  >
                    <Check className="w-4 h-4 text-[#f3c65f]" />
                    <span>{isSaving ? 'Guardando...' : 'Guardar y calcular planilla'}</span>
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
