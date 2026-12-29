// src/components/Turnos/TurnosGrid.tsx
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useGym } from '../../GymContext';
import { Cliente } from '../../types';
import { 
  Users, AlertCircle, Plus, Trash2, Calendar, Check, Clock, 
  ArrowRight, ShieldCheck, ListOrdered, Sparkles, RefreshCw, AlertTriangle, X,
  ChevronLeft, ChevronRight
} from 'lucide-react';

import { TurnoDetailsModal } from './TurnoDetailsModal';
import { TurnoRealtimeModal } from './TurnoRealtimeModal';
import { TurnosHistorialModal } from './TurnosHistorialModal';
import { SociosPrioritariosModal } from './SociosPrioritariosModal';
import { TurnoExportModal } from './TurnoExportModal';
import { FeriadosConfigModal } from './FeriadosConfigModal';
import { ControlPresentesModal } from './ControlPresentesModal';
import { PresentesHistoricoView } from './PresentesHistoricoView';
import { SearchableSelect } from '../Common/SearchableSelect';
import { History, Crown, Download, CalendarOff, UserCheck } from 'lucide-react';
import { hoyArgentina, semanaOffsetInicial, etiquetaSemanaRelativa } from '../../lib/fechas';
import { esperaDelTurno } from '../../lib/listaEspera';
import { estaSuspendido } from '../../lib/ocupacion';
import { esFeriado, estaCerradoPorFeriado, estadoTurnoFeriado, esEntradaLibre, textoEntradaLibre } from '../../lib/feriados';

export const TurnosGrid: React.FC = () => {
  const { 
    turnos, clientes, recuperos, waitlistReservas, sociosPrioritarios, feriados,
    agregarRecupero, actualizarEstadoRecupero, checkInFlexible, 
    crearReservaIndividual, registrarVacaciones,
    suspenderClaseFija, programarRecuperoPendiente,
    profesores, novedadesProfesores,
    procesarPromocionLote
  } = useGym();

  const [showPrioritariosModal, setShowPrioritariosModal] = useState(false);
  const [showFeriadosModal, setShowFeriadosModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showPresentesModal, setShowPresentesModal] = useState(false);
  const [asistenciaModalSlot, setAsistenciaModalSlot] = useState<{ turnoId?: string; fecha?: string } | null>(null);
  const [exportInitialMode, setExportInitialMode] = useState<'SEMANAL' | 'FIJA'>('SEMANAL');
  const [subTab, setSubTab] = useState<'GRILLA' | 'TIEMPO_REAL' | 'ASISTENCIAS'>('TIEMPO_REAL');
  const [realtimeWeekOffset, setRealtimeWeekOffset] = useState<number>(() => semanaOffsetInicial());

  // Feriado próximo: sólo se visualiza y habilita el botón si faltan 10 días o menos
  const proximoFeriadoInfo = useMemo(() => {
    const hoyStr = hoyArgentina();
    const hoyDate = new Date(hoyStr + 'T00:00:00');
    const futuros = (feriados || [])
      .filter(f => f.activo && f.fecha >= hoyStr)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));

    if (futuros.length === 0) return null;
    const prox = futuros[0];
    const proxDate = new Date(prox.fecha + 'T00:00:00');
    const diffDias = Math.round((proxDate.getTime() - hoyDate.getTime()) / (1000 * 60 * 60 * 24));
    return {
      feriado: prox,
      diasFaltantes: diffDias,
      mostrar: diffDias >= 0 && diffDias <= 10
    };
  }, [feriados]);
  
  // Real-time week helper notifications
  const [realtimeError, setRealtimeError] = useState<string | null>(null);
  const [realtimeSuccess, setRealtimeSuccess] = useState<string | null>(null);

  // Cell selection state
  const [selectedTurnoId, setSelectedTurnoId] = useState<string | null>(null);
  const [showHistorialModal, setShowHistorialModal] = useState<boolean>(false);

  // Real-time week states
  const [selectedRealtimeSlot, setSelectedRealtimeSlot] = useState<{ id: string; date: string } | null>(null);

  // Form recuperos state
  const [recuperoForm, setRecuperoForm] = useState({
    cliente_id: '',
    turno_original_id: '',
    fecha_inasistencia: '',
    turno_recupero_id: '',
    fecha_recupero: ''
  });

  // Form vacaciones state
  const [vacacionesForm, setVacacionesForm] = useState({
    cliente_id: '',
    fecha_inicio: '',
    fecha_fin: ''
  });
  const [vacacionesSuccess, setVacacionesSuccess] = useState('');
  const [vacacionesError, setVacacionesError] = useState('');

  // Selected pending ticket for rescheduling
  const [selectedPendingRecuperoId, setSelectedPendingRecuperoId] = useState<string | null>(null);
  // Reprogram form fields
  const [reprogramForm, setReprogramForm] = useState({
    turno_recupero_id: '',
    fecha_recupero: ''
  });
  const [reprogramSuccess, setReprogramSuccess] = useState('');
  const [reprogramError, setReprogramError] = useState('');

  // Helper to calculate the current/selected week's dates
  const weekDates = useMemo(() => {
    const [y, m, d] = hoyArgentina().split('-').map(Number);
    const today = new Date(y, m - 1, d);
    const currentDay = today.getDay();
    const datesMap: Record<string, string> = {};
    const DAYS = ['DOMINGO', 'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO'];

    const mondayDiff = currentDay === 0 ? -6 : 1 - currentDay;
    const mondayDate = new Date(today);
    mondayDate.setDate(today.getDate() + mondayDiff + (realtimeWeekOffset * 7));

    for (let i = 1; i <= 5; i++) {
      const date = new Date(mondayDate);
      date.setDate(mondayDate.getDate() + (i - 1));
      const yyyy = date.getFullYear();
      const mm = String(date.getMonth() + 1).padStart(2, '0');
      const dd = String(date.getDate()).padStart(2, '0');
      datesMap[DAYS[i]] = `${yyyy}-${mm}-${dd}`;
    }
    return datesMap;
  }, [realtimeWeekOffset]);

  // List of Weekdays
  const DIAS = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES'] as const;

  // Predefined hours rows
  const HORAS = [
    '07:30', '08:30', '09:30', '10:30', '11:30', '12:00', 
    '15:00', 
    '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'
  ];

  const clientesActivos = useMemo(() => clientes.filter(c => c.activo), [clientes]);

  const optionsSocios = useMemo(() => {
    return clientesActivos.map(cl => ({
      value: cl.id,
      label: `${cl.apellido}, ${cl.nombre}`,
      searchString: `${cl.nombre} ${cl.apellido}`
    }));
  }, [clientesActivos]);

  // Reprogram pending recovery ticket
  const handleReprogramRecupero = (e: React.FormEvent) => {
    e.preventDefault();
    setReprogramError('');
    setReprogramSuccess('');

    if (!selectedPendingRecuperoId) {
      setReprogramError('Seleccione un cupo de recupero libre de la lista.');
      return;
    }

    const { turno_recupero_id, fecha_recupero } = reprogramForm;
    if (!turno_recupero_id || !fecha_recupero) {
      setReprogramError('Complete todos los campos de la reprogramación.');
      return;
    }

    const res = programarRecuperoPendiente(selectedPendingRecuperoId, turno_recupero_id, fecha_recupero);
    if (res.success) {
      setReprogramSuccess('Turno de recupero asignado con éxito.');
      setReprogramForm({ turno_recupero_id: '', fecha_recupero: '' });
      setSelectedPendingRecuperoId(null);
      setTimeout(() => setReprogramSuccess(''), 3000);
    } else {
      setReprogramError(res.message);
    }
  };

  // Save Vacaciones
  const handleSaveVacaciones = (e: React.FormEvent) => {
    e.preventDefault();
    setVacacionesSuccess('');
    setVacacionesError('');

    const { cliente_id, fecha_inicio, fecha_fin } = vacacionesForm;
    if (!cliente_id || !fecha_inicio || !fecha_fin) {
      setVacacionesError('Por favor complete todos los campos.');
      return;
    }

    const res = registrarVacaciones(cliente_id, fecha_inicio, fecha_fin);
    if (res.success) {
      setVacacionesSuccess(res.message);
      setVacacionesForm({
        cliente_id: '',
        fecha_inicio: '',
        fecha_fin: ''
      });
      setTimeout(() => setVacacionesSuccess(''), 4000);
    } else {
      setVacacionesError(res.message);
    }
  };

  const getCellRealtimeData = (turnoId: string, fecha: string) => {
    const turno = turnos.find(t => t.id === turnoId);
    if (!turno) return { fijos: [], fijosActivos: [], suspendidos: [], variables: [], recuperos: [], waitlist: [], total: 0, cupo: 0, profesor: '' };

    const fijos = (turno.asignados_ids || []).map(id => clientes.find(c => c.id === id)).filter(Boolean) as Cliente[];
    const suspendidos = fijos.filter(c => estaSuspendido(c, turno.id, fecha));
    const fijosActivos = fijos.filter(c => !suspendidos.some(s => s.id === c.id));
    const fijoIds = new Set(turno.asignados_ids || []);
    const vars = clientes.filter(c => c.activo && !fijoIds.has(c.id) && (c.reservas_individuales || []).some(r => r.turno_id === turno.id && r.fecha === fecha));
    const recs = recuperos.filter(r => (r.estado === 'PENDIENTE' || r.estado === 'COMPLETADO') && r.turno_recupero_id === turno.id && r.fecha_recupero === fecha);
    const waitlist = esperaDelTurno(waitlistReservas, turno.id, fecha, sociosPrioritarios, { clientes, turnos });

    const novedad = (novedadesProfesores || []).find(
      n => n.turno_id === turno.id && n.fecha === fecha && n.tipo === 'REEMPLAZO'
    );
    const suplenteObj = novedad ? profesores.find(p => p.id === novedad.reemplazo_profesor_id) : null;

    return {
      turno,
      fijos,
      suspendidos,
      fijosActivos,
      variables: vars,
      recuperos: recs,
      waitlist,
      total: fijosActivos.length + vars.length + recs.length,
      cupo: turno.cupo_maximo,
      profesor: turno.profesor || '',
      suplente: suplenteObj?.nombre || null
    };
  };

  // Barrido automático ATÓMICO de lista de espera en la grilla semanal:
  // Recolecta todos los turnos visibles con cupo libre y alumnos esperando y los
  // resuelve en UNA SOLA llamada por lote (sin pisar estado entre turnos).
  const autoPromoteGridRef = useRef<Set<string>>(new Set());
  const procesarPromocionLoteRef = useRef(procesarPromocionLote);
  procesarPromocionLoteRef.current = procesarPromocionLote;

  useEffect(() => {
    if (subTab !== 'TIEMPO_REAL') return;

    const slotsConVacante: Array<{ turnoId: string; fecha: string }> = [];

    for (const dia of DIAS) {
      const fechaStr = weekDates[dia];
      if (!fechaStr) continue;

      for (const hora of HORAS) {
        const noSeDicta =
          (hora === '15:00' && dia !== 'MARTES' && dia !== 'JUEVES' && dia !== 'VIERNES') ||
          (hora === '11:30' && dia !== 'LUNES' && dia !== 'MIERCOLES' && dia !== 'VIERNES') ||
          (hora === '12:00' && dia === 'MIERCOLES');
        if (noSeDicta) continue;

        const statusFeriado = estadoTurnoFeriado(fechaStr, hora, feriados);
        if (statusFeriado.esFeriado && statusFeriado.cerrado) continue;

        const idTurno = `${dia}-${hora}`;
        const rt = getCellRealtimeData(idTurno, fechaStr);
        if (rt.turno && rt.cupo > 0 && rt.total < rt.cupo && rt.waitlist.length > 0) {
          const candidateIds = rt.waitlist.map(w => w.cliente_id).join(',');
          const signature = `${idTurno}_${fechaStr}_${candidateIds}_${rt.total}_${rt.cupo}`;
          if (!autoPromoteGridRef.current.has(signature)) {
            autoPromoteGridRef.current.add(signature);
            slotsConVacante.push({ turnoId: idTurno, fecha: fechaStr });
          }
        }
      }
    }

    if (slotsConVacante.length > 0) {
      procesarPromocionLoteRef.current(slotsConVacante);
    }
  }, [subTab, weekDates, turnos, clientes, recuperos, waitlistReservas, sociosPrioritarios, feriados]);

  return (
    <div className="space-y-6 p-3 sm:p-6 max-w-7xl mx-auto overflow-x-hidden" id="turnos-schedulers-tab-panel">
      {/* SECCIÓN CABECERA */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-2xl font-sans font-bold tracking-tight text-zinc-950">Sistema de Horarios</h2>
          <p className="text-zinc-500 font-sans text-sm">Organiza turnos de asistencia, lista de espera dinámica y recuperos de inasistencias</p>
        </div>

        {/* ACCIONES Y SUB TOOGLE */}
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
          <button
            onClick={() => {
              setAsistenciaModalSlot(null);
              setShowPresentesModal(true);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] sm:text-xs transition-all shadow-xs cursor-pointer border-none shrink-0"
            id="btn-control-presentes-turnos"
            title="Tomar presentes y controlar asistencia de la clase actual"
          >
            <UserCheck className="w-3.5 h-3.5 text-lime-300" />
            <span>Tomar Presentes</span>
          </button>

          <button
            onClick={() => setShowHistorialModal(true)}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-black text-white font-semibold text-[11px] sm:text-xs transition-all shadow-xs cursor-pointer border-none shrink-0"
            id="btn-ver-historial-turnos"
            title="Ver auditoría e historial de altas, bajas, recuperos y lista de espera"
          >
            <History className="w-3.5 h-3.5 text-lime-400" />
            <span>Historial de Movimientos</span>
          </button>

          <button
            onClick={() => setShowPrioritariosModal(true)}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-violet-700 hover:bg-violet-800 text-white font-semibold text-[11px] sm:text-xs transition-all shadow-xs cursor-pointer border-none shrink-0"
            id="btn-socios-prioritarios"
            title="Socios que entran primero en la lista de espera de un turno"
          >
            <Crown className="w-3.5 h-3.5 text-violet-200" />
            <span>Socios con Prioridad</span>
          </button>

          <button
            onClick={() => setShowFeriadosModal(true)}
            className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white font-semibold text-[11px] sm:text-xs transition-all shadow-xs cursor-pointer border-none shrink-0 ${
              proximoFeriadoInfo?.mostrar ? 'animate-pulse' : ''
            }`}
            id="btn-configurar-feriados"
            title={
              proximoFeriadoInfo?.mostrar
                ? `Faltan ${proximoFeriadoInfo.diasFaltantes} días para el feriado: ${proximoFeriadoInfo.feriado.nombre}`
                : 'Configurar feriados nacionales o días con horario especial'
            }
          >
            <CalendarOff className="w-3.5 h-3.5 text-indigo-200" />
            <span>
              {proximoFeriadoInfo?.mostrar
                ? `Feriado (${proximoFeriadoInfo.diasFaltantes === 0 ? '¡Hoy!' : `en ${proximoFeriadoInfo.diasFaltantes}d`})`
                : 'Feriados'}
            </span>
          </button>

          <button
            onClick={() => {
              setExportInitialMode(subTab === 'GRILLA' ? 'FIJA' : 'SEMANAL');
              setShowExportModal(true);
            }}
            className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] sm:text-xs transition-all shadow-xs cursor-pointer border-none shrink-0"
            id="btn-descargar-imagen-turnera"
            title="Descargar imagen completa de la turnera (Semanal o Fija) con todos los horarios"
          >
            <Download className="w-3.5 h-3.5 text-emerald-100" />
            <span>Descargar Imagen</span>
          </button>

          <div className="flex bg-zinc-100 p-1 rounded-lg border border-zinc-200 gap-1 w-full sm:w-auto">
            <button
              onClick={() => setSubTab('TIEMPO_REAL')}
              className={`flex-1 sm:flex-initial px-2 sm:px-3 py-1.5 rounded-md transition-all font-medium text-[11px] sm:text-xs cursor-pointer border-none bg-transparent text-center whitespace-nowrap ${
                subTab === 'TIEMPO_REAL'
                  ? 'bg-white text-zinc-900 shadow-sm font-bold'
                  : 'text-zinc-500 hover:text-zinc-950'
              }`}
              id="subtab-tiemporeal-trigger"
            >
              <span className="sm:hidden">Tiempo Real</span>
              <span className="hidden sm:inline">Turnera Tiempo Real</span>
            </button>
            <button
              onClick={() => setSubTab('GRILLA')}
              className={`flex-1 sm:flex-initial px-2 sm:px-3 py-1.5 rounded-md transition-all font-medium text-[11px] sm:text-xs cursor-pointer border-none bg-transparent text-center whitespace-nowrap ${
                subTab === 'GRILLA'
                  ? 'bg-white text-zinc-950 shadow-sm font-semibold'
                  : 'text-zinc-500 hover:text-zinc-950'
              }`}
              id="subtab-grilla-trigger"
            >
              <span className="sm:hidden">Matriz Fija</span>
              <span className="hidden sm:inline">Matriz Semanal</span>
            </button>
            <button
              onClick={() => setSubTab('ASISTENCIAS')}
              className={`flex-1 sm:flex-initial px-2 sm:px-3 py-1.5 rounded-md transition-all font-medium text-[11px] sm:text-xs cursor-pointer border-none bg-transparent text-center flex items-center justify-center gap-1 whitespace-nowrap ${
                subTab === 'ASISTENCIAS'
                  ? 'bg-white text-emerald-900 shadow-sm font-bold'
                  : 'text-zinc-500 hover:text-zinc-950'
              }`}
              id="subtab-asistencias-trigger"
            >
              <UserCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span className="sm:hidden">Presentes</span>
              <span className="hidden sm:inline">Registro de Presentes</span>
            </button>
          </div>
        </div>
      </div>

      {subTab === 'GRILLA' && (
        <div className="grid grid-cols-1 xl:grid-cols-4 gap-6 items-start text-xs">
          {/* MATRIX GRILLA DE TURNOS */}
          <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-xs xl:col-span-3 space-y-4">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-zinc-50 p-3 rounded-lg border border-zinc-200 text-xs text-zinc-600 font-sans gap-3">
              <span className="font-semibold text-zinc-800">Haz clic en cualquier celda para administrar el turno semanal: fijos, flexibles, lista de espera o cupo máximo.</span>
              
              <div className="flex items-center gap-4 shrink-0 flex-wrap">
                {/* LEYENDAS COLORES */}
                <div className="hidden sm:flex items-center gap-4 font-bold text-[9px] uppercase tracking-wider">
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span>
                    <span>Libre (&lt;70%)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span>
                    <span>Saturación (70-90%)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-500"></span>
                    <span>Lleno (&gt;=90%)</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setExportInitialMode('FIJA');
                    setShowExportModal(true);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-zinc-900 hover:bg-black text-white font-bold text-xs cursor-pointer border-none shadow-xs transition-all"
                  title="Descargar imagen de la Matriz Fija Semanal con todos los horarios"
                  id="btn-export-fija-png"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Descargar Matriz (PNG)</span>
                </button>
              </div>
            </div>

            <div className="overflow-auto max-h-[70vh] min-h-[400px] select-none rounded-lg border border-zinc-200 relative">
              <table className="w-full text-center border-separate border-spacing-0 text-xs table-fixed min-w-[700px]">
                <thead className="sticky top-0 z-20 bg-zinc-900">
                  <tr className="sticky top-0 z-20 bg-zinc-900 text-white font-sans font-bold uppercase tracking-wider text-[10px]">
                    <th className="p-3 border-r border-b border-zinc-800 w-16 sticky left-0 z-30 bg-zinc-900" style={{boxShadow: '2px 2px 5px rgba(0,0,0,0.2)'}}>Hora</th>
                    {DIAS.map(d => (
                      <th key={d} className="p-3 border-r border-b border-zinc-800 bg-zinc-900" style={{boxShadow: '0 2px 5px rgba(0,0,0,0.2)'}}>{d}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {HORAS.map(hora => (
                    <tr key={hora} className="hover:bg-zinc-50/50 transition-colors font-sans">
                      <td className="p-3 bg-zinc-50 font-bold border-r border-b border-zinc-200 text-zinc-700 font-mono text-center sticky left-0 z-10" style={{boxShadow: '2px 0 4px -1px rgba(0,0,0,0.08)'}}>
                        {hora}
                      </td>

                      {DIAS.map(dia => {
                        const idTurno = `${dia}-${hora}`;
                        const slotTurno = turnos.find(t => t.id === idTurno);

                        // Horarios que no se dictan ese día: 15:00 solo Ma/Ju/Vi, 11:30 solo L/M/V, 12:00 no Miércoles
                        const noSeDicta =
                          (hora === '15:00' && dia !== 'MARTES' && dia !== 'JUEVES' && dia !== 'VIERNES') ||
                          (hora === '11:30' && dia !== 'LUNES' && dia !== 'MIERCOLES' && dia !== 'VIERNES') ||
                          (hora === '12:00' && dia === 'MIERCOLES');
                        if (noSeDicta) {
                          return (
                            <td key={dia} className="p-2 border-r border-zinc-200 bg-zinc-50/20 text-zinc-400 italic font-medium text-[10px] text-center">
                              —
                            </td>
                          );
                        }

                        if (!slotTurno) {
                          return <td key={dia} className="p-2 border-r border-zinc-200 text-zinc-300">-</td>;
                        }

                        const fijosCount = slotTurno.asignados_ids.length;
                        const ratio = slotTurno.cupo_maximo > 0 ? (fijosCount / slotTurno.cupo_maximo) * 100 : 0;

                        let blockColorClass = 'bg-emerald-50 hover:bg-emerald-100/50 text-emerald-800 border-emerald-100 hover:border-emerald-300';
                        if (ratio >= 70 && ratio < 90) {
                          blockColorClass = 'bg-amber-50 hover:bg-amber-100/50 text-amber-800 border-amber-100 hover:border-amber-300';
                        } else if (ratio >= 90) {
                          blockColorClass = 'bg-red-50 hover:bg-red-100/50 text-red-800 border-red-100 hover:border-red-300';
                        }

                        const isSelected = selectedTurnoId === idTurno;

                        return (
                          <td 
                            key={dia} 
                            onClick={() => setSelectedTurnoId(idTurno)}
                            className={`p-2.5 border-r border-zinc-200 cursor-pointer transition-all border-2 ${blockColorClass} ${
                              isSelected ? 'ring-2 ring-black border-transparent relative z-10 shadow-lg' : ''
                            }`}
                            title={`Hacer clic para gestionar el turno ${idTurno}`}
                          >
                            <div className="flex flex-col items-center justify-center gap-1">
                              <span className="font-bold text-xs font-mono">{fijosCount} / {slotTurno.cupo_maximo}</span>
                              <div className="text-[9px] font-sans opacity-75 font-semibold">Vacantes: {slotTurno.cupo_maximo - fijosCount}</div>
                              {slotTurno.lista_espera_ids.length > 0 && (
                                <div className="mt-1 bg-zinc-900 text-lime-400 font-bold px-1 rounded-sm text-[8px] font-sans">
                                  W: {slotTurno.lista_espera_ids.length}
                                </div>
                              )}
                              {slotTurno.profesor && (
                                <div className="mt-1 text-[8.5px] font-sans font-bold text-zinc-500 truncate max-w-full" title={`Profesor: ${slotTurno.profesor}`}>
                                  👤 {slotTurno.profesor}
                                </div>
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* TURN DETAILS MODAL */}
          {selectedTurnoId && (
            <TurnoDetailsModal 
              turnoId={selectedTurnoId} 
              onClose={() => setSelectedTurnoId(null)} 
            />
          )}
        </div>
      )}

      {subTab === 'TIEMPO_REAL' && (
        <div className="space-y-6 animate-fade-in font-sans text-xs">
          <div className="bg-slate-900 text-white rounded-2xl p-4 sm:p-6 shadow-md border border-slate-800">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
              <div>
                <span className="text-emerald-400 text-[10px] font-bold uppercase tracking-widest font-mono">Consola de Control</span>
                <h3 className="text-base sm:text-lg font-bold tracking-tight text-white mt-1">Turnera de Tiempo Real Semanal</h3>
                <p className="text-slate-400 text-xs mt-1">
                  Muestra la ocupación real calculada para cada día de la semana actual. Haz clic en un casillero para gestionar asistencias variables, avisos de faltas y recuperos de ese día específico.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
                {/* LEYENDAS */}
                <div className="flex flex-wrap items-center gap-2.5 text-[10px] text-slate-400 font-mono bg-slate-950/80 px-2.5 py-1.5 rounded-lg border border-slate-800/80">
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 bg-emerald-500 rounded-full inline-block"></span> Libre (&lt;70%)
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 bg-amber-500 rounded-full inline-block"></span> Sat. (70-90%)
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 bg-red-500 rounded-full inline-block"></span> Lleno (&gt;=90%)
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setExportInitialMode('SEMANAL');
                    setShowExportModal(true);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white font-bold text-[11px] sm:text-xs transition-all flex items-center gap-1.5 cursor-pointer border-none shadow-sm shrink-0"
                  title="Descargar imagen completa de la turnera semanal con todos los horarios"
                  id="btn-export-semanal-png"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-100" />
                  <span>Descargar Turnera (PNG)</span>
                </button>
              </div>
            </div>

            {/* NAVEGACIÓN SEMANAL ADMIN/PROFESORES */}
            <div className="flex justify-between items-center bg-slate-950/90 p-2 sm:p-3 rounded-xl border border-slate-800 mt-4 max-w-xl mx-auto gap-1.5 sm:gap-3">
              <button
                onClick={() => setRealtimeWeekOffset(prev => prev - 1)}
                className="px-2 sm:px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold text-[11px] sm:text-xs transition-all flex items-center gap-1 cursor-pointer border border-slate-700 shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Semana </span>Anterior
              </button>
              <div className="text-center min-w-0 flex-1 px-1">
                <div className="flex items-center justify-center gap-1 flex-wrap">
                  <span className="text-[8.5px] sm:text-[9px] font-bold text-emerald-400 uppercase tracking-widest font-mono">Semana Visualizada</span>
                  <span className="text-[8.5px] sm:text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 truncate">
                    {etiquetaSemanaRelativa(realtimeWeekOffset)}
                  </span>
                </div>
                <span className="text-[11px] sm:text-xs font-bold text-white mt-0.5 block truncate">
                  {(() => {
                    const lunes = weekDates['LUNES'];
                    const viernes = weekDates['VIERNES'];
                    if (!lunes || !viernes) return '';
                    const [yL, mL, dL] = lunes.split('-').map(Number);
                    const [yV, mV, dV] = viernes.split('-').map(Number);
                    const dateL = new Date(yL, mL - 1, dL);
                    const dateV = new Date(yV, mV - 1, dV);
                    const opt: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short' };
                    return `${dateL.toLocaleDateString('es-AR', opt)} al ${dateV.toLocaleDateString('es-AR', opt)}`;
                  })()}
                </span>
                {realtimeWeekOffset !== semanaOffsetInicial() && (
                  <button
                    onClick={() => setRealtimeWeekOffset(semanaOffsetInicial())}
                    className="text-[9.5px] sm:text-[10px] text-emerald-400/80 hover:text-emerald-300 underline mt-0.5 cursor-pointer block mx-auto transition-colors truncate max-w-full"
                  >
                    Volver a {semanaOffsetInicial() === 1 ? 'semana por arrancar' : 'semana en curso'}
                  </button>
                )}
              </div>
              <button
                onClick={() => setRealtimeWeekOffset(prev => prev + 1)}
                className="px-2 sm:px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-semibold text-[11px] sm:text-xs transition-all flex items-center gap-1 cursor-pointer border border-slate-700 shrink-0"
              >
                Siguiente<span className="hidden sm:inline"> Semana</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {realtimeError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-xl font-semibold text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600" />
              <span>{realtimeError}</span>
            </div>
          )}

          {realtimeSuccess && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-xl font-semibold text-xs flex items-center gap-2">
              <span className="w-4 h-4 text-emerald-600">✓</span>
              <span>{realtimeSuccess}</span>
            </div>
          )}

          {/* Real-time week matrix */}
          <div className="bg-white border border-zinc-200 rounded-xl p-5 shadow-xs space-y-4">
            <div className="overflow-auto max-h-[70vh] min-h-[400px] select-none rounded-lg border border-zinc-200 relative">
              <table className="w-full text-center border-separate border-spacing-0 text-xs table-fixed min-w-[700px]">
                <thead className="sticky top-0 z-20 bg-slate-900">
                  <tr className="sticky top-0 z-20 bg-slate-900 text-white font-sans font-bold uppercase tracking-wider text-[10px]">
                    <th className="p-3 border-r border-b border-slate-800 w-16 sticky left-0 z-30 bg-slate-900" style={{boxShadow: '2px 2px 5px rgba(0,0,0,0.2)'}}>Hora</th>
                    {DIAS.map(d => {
                      const dateStr = weekDates[d];
                      const displayDate = dateStr ? `${dateStr.split('-')[2]}/${dateStr.split('-')[1]}/${dateStr.split('-')[0]}` : '';
                      const feriadoDia = esFeriado(dateStr, feriados);
                      return (
                        <th key={d} className="p-3 border-r border-b border-slate-800 bg-slate-900" style={{boxShadow: '0 2px 5px rgba(0,0,0,0.2)'}}>
                          <div className="flex flex-col items-center gap-1">
                            <div>{d === 'MIERCOLES' ? 'MIÉRCOLES' : d}</div>
                            {feriadoDia && (
                              <span 
                                className={`px-1.5 py-0.5 rounded-full text-[8px] font-bold border truncate max-w-[130px] inline-block ${
                                  feriadoDia.cerrado 
                                    ? 'bg-rose-500/20 text-rose-300 border-rose-500/40' 
                                    : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                                }`}
                                title={`Feriado: ${feriadoDia.nombre}${esEntradaLibre(feriadoDia) ? ` (${textoEntradaLibre(feriadoDia)})` : feriadoDia.cerrado ? ' (Gimnasio Cerrado)' : ` (Horario Especial: ${feriadoDia.horario_especial})`}`}
                              >
                                🎉 {feriadoDia.nombre}{esEntradaLibre(feriadoDia) ? ' · Entrada libre' : ''}
                              </span>
                            )}
                          </div>
                          <div className="text-[9px] text-slate-400 font-mono font-normal mt-0.5">{displayDate}</div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200">
                  {HORAS.map(hora => (
                    <tr key={hora} className="hover:bg-zinc-50/50 transition-colors font-sans">
                      <td className="p-3 bg-zinc-50 font-bold border-r border-zinc-200 text-zinc-700 font-mono text-center sticky left-0 z-10" style={{boxShadow: '2px 0 4px -1px rgba(0,0,0,0.08)'}}>
                        {hora}
                      </td>

                      {DIAS.map(dia => {
                        const idTurno = `${dia}-${hora}`;
                        const fechaStr = weekDates[dia];

                        // Horarios que no se dictan ese día: 15:00 solo Ma/Ju/Vi, 11:30 solo L/M/V, 12:00 no Miércoles
                        const noSeDicta =
                          (hora === '15:00' && dia !== 'MARTES' && dia !== 'JUEVES' && dia !== 'VIERNES') ||
                          (hora === '11:30' && dia !== 'LUNES' && dia !== 'MIERCOLES' && dia !== 'VIERNES') ||
                          (hora === '12:00' && dia === 'MIERCOLES');
                        if (noSeDicta) {
                          return (
                            <td key={dia} className="p-2 border-r border-zinc-200 bg-zinc-50/20 text-zinc-400 italic font-medium text-[10px] text-center">
                              —
                            </td>
                          );
                        }

                        const rtData = getCellRealtimeData(idTurno, fechaStr);
                        if (!rtData.turno) {
                          return <td key={dia} className="p-2 border-r border-zinc-200 text-zinc-300">-</td>;
                        }

                        const feriadoDia = esFeriado(fechaStr, feriados);
                        const statusFeriado = estadoTurnoFeriado(fechaStr, hora, feriados);
                        const ratio = rtData.cupo > 0 ? (rtData.total / rtData.cupo) * 100 : 0;

                        if (statusFeriado.esFeriado && statusFeriado.cerrado) {
                          if (statusFeriado.entradaLibre) {
                            const isSelectedLibre = selectedRealtimeSlot?.id === idTurno && selectedRealtimeSlot?.date === fechaStr;
                            const franjaTexto = statusFeriado.feriado ? textoEntradaLibre(statusFeriado.feriado) : 'Entrada libre, sin turnos';
                            return (
                              <td
                                key={dia}
                                onClick={() => {
                                  setSelectedRealtimeSlot({ id: idTurno, date: fechaStr });
                                  setRealtimeError(null);
                                  setRealtimeSuccess(null);
                                }}
                                className={`p-2 border-r border-zinc-200 bg-amber-50/70 hover:bg-amber-100/80 text-amber-900 text-center cursor-pointer transition-all select-none ${
                                  isSelectedLibre ? 'ring-2 ring-black relative z-10 shadow-md' : ''
                                }`}
                                title={`${statusFeriado.feriado?.nombre}: ${franjaTexto}. Clic para ver detalle o anotados previos.`}
                              >
                                <div className="flex flex-col items-center justify-center py-1.5 gap-0.5">
                                  <span className="text-[9px] font-extrabold text-amber-900 uppercase tracking-wider">🚪 Entrada libre</span>
                                  <span className="text-[8px] text-amber-700 font-semibold truncate max-w-[95px]">
                                    {statusFeriado.feriado?.hora_desde && statusFeriado.feriado?.hora_hasta
                                      ? `${statusFeriado.feriado.hora_desde} a ${statusFeriado.feriado.hora_hasta} hs`
                                      : 'Sin reserva'}
                                  </span>
                                  {rtData.variables.length > 0 && (
                                    <span className="text-[7.5px] px-1.5 py-0.2 bg-violet-100 text-violet-800 rounded-sm font-bold mt-0.5">
                                      Anotados previos: {rtData.variables.length}
                                    </span>
                                  )}
                                </div>
                              </td>
                            );
                          }

                          return (
                            <td 
                              key={dia} 
                              className="p-2 border-r border-zinc-200 bg-zinc-100/80 text-zinc-400 text-center select-none"
                              title={`Cerrado por Feriado: ${statusFeriado.feriado?.nombre}`}
                            >
                              <div className="flex flex-col items-center justify-center py-2">
                                <span className="text-[9px] font-bold text-zinc-500 uppercase tracking-widest">⛔ Cerrado</span>
                                <span className="text-[8px] text-zinc-400 truncate max-w-[85px] mt-0.5">{statusFeriado.feriado?.nombre}</span>
                              </div>
                            </td>
                          );
                        }

                        let blockColorClass = 'bg-emerald-50 hover:bg-emerald-100/50 text-emerald-800 border-emerald-100 hover:border-emerald-300';
                        if (statusFeriado.esFeriado && !statusFeriado.cerrado) {
                          blockColorClass = 'bg-amber-50/80 hover:bg-amber-100/70 text-amber-950 border-amber-300 hover:border-amber-400 ring-1 ring-amber-400/20';
                        } else if (ratio >= 70 && ratio < 90) {
                          blockColorClass = 'bg-amber-50 hover:bg-amber-100/50 text-amber-800 border-amber-100 hover:border-amber-300';
                        } else if (ratio >= 90) {
                          blockColorClass = 'bg-red-50 hover:bg-red-100/50 text-red-800 border-red-100 hover:border-red-300';
                        }

                        const isSelected = selectedRealtimeSlot?.id === idTurno && selectedRealtimeSlot?.date === fechaStr;

                        return (
                          <td 
                            key={dia} 
                            onClick={() => {
                              setSelectedRealtimeSlot({ id: idTurno, date: fechaStr });
                              setRealtimeError(null);
                              setRealtimeSuccess(null);
                            }}
                            className={`p-2.5 border-r border-zinc-200 cursor-pointer transition-all border-2 ${blockColorClass} ${
                              isSelected ? 'ring-2 ring-black border-transparent relative z-10 shadow-lg' : ''
                            }`}
                            title={`Hacer clic para gestionar tiempo real: ${idTurno} (${fechaStr})${statusFeriado.esFeriado ? ` [Feriado: ${statusFeriado.feriado?.nombre}${statusFeriado.cerrado ? ' - Turno Cerrado' : ' - Turno Habilitado'}]` : ''}${rtData.waitlist.length > 0 ? ` - ${rtData.waitlist.length} en lista de espera` : ''}`}
                          >
                            <div className="flex flex-col items-center justify-center gap-0.5">
                              {statusFeriado.esFeriado && statusFeriado.cerrado && (
                                <span className="text-[7.5px] font-extrabold px-1.5 py-0.2 rounded bg-rose-200/80 text-rose-900 uppercase tracking-wider mb-0.5">
                                  {statusFeriado.entradaLibre ? 'Sin turnos · Libre' : feriadoDia?.cerrado ? 'Cerrado Feriado' : 'No Abre Hoy'}
                                </span>
                              )}
                              {statusFeriado.esFeriado && !statusFeriado.cerrado && (
                                <span className="text-[7.5px] font-extrabold px-1.5 py-0.2 rounded bg-amber-200 text-amber-950 uppercase tracking-wider mb-0.5">
                                  ⚡ H. Especial
                                </span>
                              )}
                              <span className="font-bold text-xs font-mono">{rtData.total} ocupados</span>
                              
                              <div className="flex flex-wrap gap-0.5 justify-center mt-1">
                                {rtData.fijosActivos.length > 0 && (
                                  <span className="text-[7.5px] px-1 bg-sky-100 text-sky-800 rounded-sm font-bold" title={`${rtData.fijosActivos.length} fijos activos`}>F:{rtData.fijosActivos.length}</span>
                                )}
                                {rtData.variables.length > 0 && (
                                  <span className="text-[7.5px] px-1 bg-violet-100 text-violet-800 rounded-sm font-bold" title={`${rtData.variables.length} variables`}>V:{rtData.variables.length}</span>
                                )}
                                {rtData.recuperos.length > 0 && (
                                  <span className="text-[7.5px] px-1 bg-amber-100 text-amber-800 rounded-sm font-bold" title={`${rtData.recuperos.length} recuperos`}>R:{rtData.recuperos.length}</span>
                                )}
                                {rtData.waitlist.length > 0 && (
                                  <span className="text-[7.5px] px-1 bg-zinc-900 text-lime-400 rounded-sm font-bold font-sans" title={`${rtData.waitlist.length} en lista de espera`}>
                                    W: {rtData.waitlist.length}
                                  </span>
                                )}
                              </div>

                              {rtData.suplente ? (
                                <div className="mt-1 text-[8.5px] font-sans font-bold text-amber-500 truncate max-w-full flex items-center gap-0.5" title={`Suplente: ${rtData.suplente} (Titular: ${rtData.profesor})`}>
                                  <span>🔄 {rtData.suplente}</span>
                                </div>
                              ) : rtData.profesor ? (
                                <div className="mt-1 text-[8.5px] font-sans font-bold text-zinc-500 truncate max-w-full" title={`Profesor: ${rtData.profesor}`}>
                                  👤 {rtData.profesor}
                                </div>
                              ) : null}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* REALTIME SHIFT DETAILED MODAL */}
          {selectedRealtimeSlot && (
            <TurnoRealtimeModal 
              selectedSlot={selectedRealtimeSlot}
              onClose={() => setSelectedRealtimeSlot(null)}
            />
          )}

          {/* Fusión de Recuperos dentro de Tiempo Real */}
          <div className="border-t border-zinc-200 pt-8 mt-8 space-y-6">
            <div className="bg-slate-900 text-white rounded-2xl p-6 shadow-md border border-slate-800">
              <span className="text-amber-400 text-[10px] font-bold uppercase tracking-widest font-mono">Consola de Recuperos</span>
              <h3 className="text-lg font-bold tracking-tight text-white mt-1">Gestión y Control de Recuperos</h3>
              <p className="text-slate-400 text-xs mt-1">
                Registra inasistencias en lote liberando cupos de forma instantánea, y reprograma cupones de recupero pendientes.
              </p>
            </div>

            {/* MESES helper array inside render */}
            {(() => {
              const MESES = [
                'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
                'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
              ];

              return (
                <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start text-xs font-sans">
                  {/* TABLA HISTORIAL DE RECUPEROS */}
                  <div className="bg-white border border-zinc-200 p-5 rounded-xl xl:col-span-2 space-y-4 shadow-xs">
                    <h3 className="font-sans font-bold text-sm text-zinc-900 uppercase tracking-wide border-b border-zinc-100 pb-2">Planilla de Ausencias y Recuperos Programados</h3>

                    <div className="overflow-x-auto border border-zinc-200 rounded-lg">
                      <table className="w-full text-left font-sans text-xs">
                        <thead className="bg-[#fcfcfc] text-zinc-500 font-semibold uppercase tracking-wider text-[9px] border-b border-zinc-200">
                          <tr>
                            <th className="p-3">Socio</th>
                            <th className="p-3">Fecha Falto</th>
                            <th className="p-3">Turno Ausente</th>
                            <th className="p-3">Fecha Recupero</th>
                            <th className="p-3">Turno Recupero</th>
                            <th className="p-3">Fecha Límite</th>
                            <th className="p-3 text-center">Estado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-zinc-100 text-zinc-700 font-medium">
                          {recuperos.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="p-6 text-center text-zinc-400 italic font-sans font-normal">
                                No se han agendado recuperos de clases o gimnasia para los miembros.
                              </td>
                            </tr>
                          ) : (
                            recuperos.map(rec => {
                              let tagClass = 'bg-amber-50 text-amber-700 border-amber-100';
                              if (rec.estado === 'COMPLETADO') {
                                tagClass = 'bg-emerald-50 text-emerald-700 border-emerald-100';
                              } else if (rec.estado === 'EXPIRADO') {
                                tagClass = 'bg-zinc-100 text-zinc-500 border-zinc-200';
                              }

                              return (
                                <tr key={rec.id} className="hover:bg-zinc-50">
                                  <td className="p-3 font-semibold text-zinc-950">{rec.cliente_nombre}</td>
                                  <td className="p-3 font-mono">{rec.fecha_inasistencia}</td>
                                  <td className="p-3 font-semibold text-zinc-600">{rec.turno_original_id}</td>
                                  <td className="p-3 font-mono">{rec.fecha_recupero || 'Pendiente'}</td>
                                  <td className="p-3 font-semibold text-zinc-900">{rec.turno_recupero_id === 'PENDIENTE_DEFINICION' ? 'Pendiente' : rec.turno_recupero_id}</td>
                                  <td className="p-3 font-mono text-zinc-600">{rec.fecha_limite}</td>
                                  <td className="p-3 text-center">
                                    <div className="flex flex-col items-center gap-1">
                                      <span className={`px-2 py-0.5 rounded-sm font-bold border ${tagClass}`}>
                                        {rec.estado}
                                      </span>
                                      {rec.estado === 'PENDIENTE' && (
                                        <div className="flex gap-1 mt-1">
                                          <button
                                            onClick={() => actualizarEstadoRecupero(rec.id, 'COMPLETADO')}
                                            className="p-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded border border-emerald-200 text-[9px] font-sans font-bold border-none"
                                          >
                                            Listo
                                          </button>
                                          <button
                                            onClick={() => actualizarEstadoRecupero(rec.id, 'EXPIRADO')}
                                            className="p-1 bg-zinc-100 hover:bg-zinc-200 text-zinc-600 rounded border border-zinc-300 text-[9px] font-sans font-semibold border-none"
                                          >
                                            Venció
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* PANEL DERECHO CON FORMULARIOS */}
                  <div className="space-y-6">
                    {/* ASIGNACIÓN DE RECUPEROS PENDIENTES */}
                    <div className="bg-zinc-950 text-white p-5 rounded-xl border border-zinc-800 shadow-xl space-y-4">
                      <div className="flex items-center gap-2 border-b border-zinc-800 pb-3">
                        <Sparkles className="w-5 h-5 text-emerald-500" />
                        <h3 className="font-sans font-bold text-sm tracking-tight">Asignar Recuperos Pendientes</h3>
                      </div>

                      <div className="space-y-1">
                        <label className="text-[10px] text-zinc-400 uppercase tracking-widest font-bold">Seleccionar Socio</label>
                        <SearchableSelect
                          theme="dark"
                          options={optionsSocios}
                          value={recuperoForm.cliente_id}
                          onChange={(id) => {
                            setRecuperoForm({ 
                              cliente_id: id,
                              turno_original_id: '',
                              fecha_inasistencia: '',
                              fecha_recupero: '',
                              turno_recupero_id: ''
                            });
                            setSelectedPendingRecuperoId(null);
                          }}
                          placeholder="-- Buscar socio para asignar recupero --"
                          noOptionsText="No se encontraron socios"
                        />
                      </div>

                      {recuperoForm.cliente_id && (() => {
                        const clientPendingRecs = recuperos.filter(
                          r => r.cliente_id === recuperoForm.cliente_id && 
                               r.turno_recupero_id === 'PENDIENTE_DEFINICION' && 
                               r.estado === 'PENDIENTE'
                        );
                        if (clientPendingRecs.length === 0) {
                          return (
                            <p className="text-zinc-500 text-xs italic">
                              Este socio no posee cupones de recupero pendientes de reprogramar.
                            </p>
                          );
                        }

                        const selectedRec = clientPendingRecs.find(r => r.id === selectedPendingRecuperoId);

                        return (
                          <div className="space-y-4 animate-fade-in pt-1">
                            {reprogramError && (
                              <div className="bg-red-500/15 text-red-400 p-2.5 rounded-lg font-semibold border border-red-500/10 text-[11px]">
                                {reprogramError}
                              </div>
                            )}

                            {reprogramSuccess && (
                              <div className="bg-emerald-500/15 text-emerald-400 p-2.5 rounded-lg font-semibold border border-emerald-500/10 text-[11px]">
                                {reprogramSuccess}
                              </div>
                            )}

                            <div className="space-y-2">
                              <label className="text-[10px] text-zinc-400 uppercase tracking-widest font-bold block">1. Elige un cupo libre a reprogramar</label>
                              <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                                {clientPendingRecs.map(rec => {
                                  const isSelected = rec.id === selectedPendingRecuperoId;
                                  return (
                                    <button
                                      key={rec.id}
                                      type="button"
                                      onClick={() => {
                                        setSelectedPendingRecuperoId(rec.id);
                                        setReprogramForm({ turno_recupero_id: '', fecha_recupero: '' });
                                        setReprogramError('');
                                      }}
                                      className={`w-full text-left p-2 rounded-lg text-xs font-semibold transition-all border ${
                                        isSelected
                                          ? 'bg-emerald-500/20 border-emerald-500 text-white'
                                          : 'bg-zinc-900 border-zinc-850 hover:bg-zinc-850 text-zinc-300'
                                      }`}
                                    >
                                      Inasistencia del {rec.fecha_inasistencia} ({rec.turno_original_id})
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {selectedPendingRecuperoId && selectedRec && (
                              <form onSubmit={handleReprogramRecupero} className="space-y-4 animate-scale-up">
                                <div className="space-y-1.5">
                                  <label className="text-[10px] text-zinc-400 uppercase tracking-widest font-bold">2. Turno Destino</label>
                                  <select
                                    required
                                    value={reprogramForm.turno_recupero_id}
                                    onChange={(e) => setReprogramForm(prev => ({ ...prev, turno_recupero_id: e.target.value }))}
                                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-white text-xs outline-hidden focus:border-zinc-500 font-medium"
                                  >
                                    <option value="">-- Escoge slot destino --</option>
                                    {turnos
                                      .filter(t => t.id !== selectedRec.turno_original_id)
                                      .map(t => (
                                        <option key={t.id} value={t.id}>
                                          {t.dia} — {t.hora}hs (Ocupación: {t.asignados_ids.length}/{t.cupo_maximo})
                                        </option>
                                      ))}
                                  </select>
                                </div>

                                <div className="space-y-1.5">
                                  <label className="text-[10px] text-zinc-400 uppercase tracking-widest font-bold">3. Fecha Destino</label>
                                  <input
                                    type="date"
                                    required
                                    value={reprogramForm.fecha_recupero}
                                    onChange={(e) => setReprogramForm(prev => ({ ...prev, fecha_recupero: e.target.value }))}
                                    className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-white text-xs outline-hidden font-mono focus:border-zinc-500"
                                  />
                                </div>

                                <button
                                  type="submit"
                                  className="w-full bg-emerald-500 text-black hover:bg-emerald-400 font-bold text-xs py-2.5 rounded-lg flex items-center justify-center gap-1.5 transition-all shadow-sm shadow-emerald-500/10 cursor-pointer border-none"
                                >
                                  Asignar Turno de Recupero
                                </button>
                              </form>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    {/* FORMULARIO REGISTRAR VACACIONES */}
                    <div className="bg-zinc-950 text-white p-5 rounded-xl border border-zinc-800 shadow-xl space-y-4">
                      <div className="flex items-center gap-2 border-b border-zinc-800 pb-3">
                        <Calendar className="w-5 h-5 text-sky-400" />
                        <h3 className="font-sans font-bold text-sm tracking-tight">Registrar Vacaciones o Viaje</h3>
                      </div>

                      {vacacionesError && (
                        <div className="bg-red-500/15 text-red-400 p-2.5 rounded-lg font-semibold border border-red-500/10 text-[11px]">
                          {vacacionesError}
                        </div>
                      )}

                      {vacacionesSuccess && (
                        <div className="bg-sky-500/15 text-sky-400 p-2.5 rounded-lg font-semibold border border-sky-500/10 text-[11px]">
                          {vacacionesSuccess}
                        </div>
                      )}

                      <p className="text-[10.5px] text-zinc-400 leading-normal">
                        Permite suspender en lote todas las clases fijas del socio dentro del rango de fechas ingresado y generarles cupones de recupero con 30 días de validez.
                      </p>

                      <form onSubmit={handleSaveVacaciones} className="space-y-4">
                        <div className="space-y-1">
                          <label className="text-[10px] text-zinc-400 uppercase tracking-widest font-bold">Seleccionar Socio</label>
                          <SearchableSelect
                            theme="dark"
                            options={optionsSocios}
                            value={vacacionesForm.cliente_id}
                            onChange={(id) => setVacacionesForm(prev => ({ ...prev, cliente_id: id }))}
                            placeholder="-- Buscar y seleccionar socio --"
                            noOptionsText="No se encontraron socios"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-zinc-400 uppercase tracking-widest font-bold">Fecha de Inicio</label>
                          <input
                            type="date"
                            required
                            value={vacacionesForm.fecha_inicio}
                            onChange={(e) => setVacacionesForm(prev => ({ ...prev, fecha_inicio: e.target.value }))}
                            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-white text-xs outline-hidden font-mono focus:border-zinc-500"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="text-[10px] text-zinc-400 uppercase tracking-widest font-bold">Fecha de Fin</label>
                          <input
                            type="date"
                            required
                            value={vacacionesForm.fecha_fin}
                            onChange={(e) => setVacacionesForm(prev => ({ ...prev, fecha_fin: e.target.value }))}
                            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg p-2 text-white text-xs outline-hidden font-mono focus:border-zinc-500"
                          />
                        </div>

                        <button
                          type="submit"
                          className="w-full bg-sky-500 text-black hover:bg-sky-400 font-bold text-xs py-2.5 rounded-lg flex items-center justify-center gap-1.5 transition-all shadow-sm shadow-sky-500/10 cursor-pointer border-none"
                        >
                          Registrar Ausencia Prolongada
                        </button>
                      </form>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* CONTABILIZACIÓN Y REGISTRO DE PRESENTES */}
      {subTab === 'ASISTENCIAS' && (
        <PresentesHistoricoView
          onAbrirTomarPresentes={(turnoId, fecha) => {
            setAsistenciaModalSlot(turnoId && fecha ? { turnoId, fecha } : null);
            setShowPresentesModal(true);
          }}
        />
      )}

      {/* MODAL HISTORIAL DE MOVIMIENTOS */}
      <TurnosHistorialModal
        isOpen={showHistorialModal}
        onClose={() => setShowHistorialModal(false)}
      />

      <SociosPrioritariosModal
        isOpen={showPrioritariosModal}
        onClose={() => setShowPrioritariosModal(false)}
      />

      <TurnoExportModal
        isOpen={showExportModal}
        onClose={() => setShowExportModal(false)}
        initialMode={exportInitialMode}
      />

      <FeriadosConfigModal
        isOpen={showFeriadosModal}
        onClose={() => setShowFeriadosModal(false)}
      />

      <ControlPresentesModal
        isOpen={showPresentesModal}
        onClose={() => {
          setShowPresentesModal(false);
          setAsistenciaModalSlot(null);
        }}
        turnoIdInicial={asistenciaModalSlot?.turnoId}
        fechaInicial={asistenciaModalSlot?.fecha}
      />
    </div>
  );
};
