// src/components/SocioPanel/SocioReservas.tsx
import React, { useState, useMemo } from 'react';
import { useGym } from '../../GymContext';
import { Cliente } from '../../types';
import { CalendarDays, Plus, Calendar, X, Clock, CalendarClock, Info, Phone, ExternalLink, Check, User, RefreshCw } from 'lucide-react';
import { balanceDelMes } from '../../lib/cuposMensuales';
import { hoyArgentina } from '../../lib/fechas';
import { esFeriado, estadoTurnoFeriado, contarClasesFijasCerradasPorFeriado, reservaCerradaPorFeriado, recuperoCerradoPorFeriado, textoEntradaLibre } from '../../lib/feriados';

interface SocioReservasProps {
  socio: Cliente;
  setActiveTabSection: (tab: 'HOME' | 'PERFIL' | 'RESERVAS' | 'PAGOS' | 'NOVEDADES') => void;
  setSuccessMessage: (msg: string | null) => void;
  setErrorMessage: (msg: string | null) => void;
}

export const SocioReservas: React.FC<SocioReservasProps> = ({
  socio,
  setActiveTabSection,
  setSuccessMessage,
  setErrorMessage
}) => {
  const { 
    turnos, clientes, planes, recuperos, waitlistReservas, feriados,
    suspenderClaseFija, revertirSuspensionClaseFija, cancelarReservaIndividual, removerListaEsperaReserva,
    removerAsignacionFija, programarRecuperoPendiente
  } = useGym();

  // --- RECOVERY PORTAL STATES ---
  const [canjeRecuperoId, setCanjeRecuperoId] = useState<string | null>(null);
  const [canjeTurnoId, setCanjeTurnoId] = useState<string>('');
  const [canjeFecha, setCanjeFecha] = useState<string>('');
  const [canjeSuccess, setCanjeSuccess] = useState<string | null>(null);
  const [canjeError, setCanjeError] = useState<string | null>(null);

  const planSocio = useMemo(() => {
    return planes.find(p => p.id === socio.plan_id) || null;
  }, [planes, socio]);

  const currentCalendarMonth = useMemo(() => new Date().toISOString().slice(0, 7), []);
  const [calYear, calMonth] = currentCalendarMonth.split('-').map(Number);
  const nextMonthDate = new Date(calYear, calMonth, 1);
  const nextCalendarMonth = `${nextMonthDate.getFullYear()}-${String(nextMonthDate.getMonth() + 1).padStart(2, '0')}`;
  const mesActualNombre = new Date(calYear, calMonth - 1, 1).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });

  const isDateInCurrentMonth = (dateStr: string) => {
    return dateStr.startsWith(currentCalendarMonth);
  };

  const getDatesOfWeekdayInMonth = (dayName: string, monthStr: string): string[] => {
    const daysMap = { 'DOMINGO': 0, 'LUNES': 1, 'MARTES': 2, 'MIERCOLES': 3, 'JUEVES': 4, 'VIERNES': 5, 'SABADO': 6 };
    const targetDay = daysMap[dayName as keyof typeof daysMap] ?? 1;
    const [year, month] = monthStr.split('-').map(Number);
    
    const dates: string[] = [];
    const date = new Date(year, month - 1, 1);
    while (date.getMonth() === month - 1) {
      if (date.getDay() === targetDay) {
        const yyyy = date.getFullYear();
        const mm = String(date.getMonth() + 1).padStart(2, '0');
        const dd = String(date.getDate()).padStart(2, '0');
        dates.push(`${yyyy}-${mm}-${dd}`);
      }
      date.setDate(date.getDate() + 1);
    }
    return dates;
  };

  const getAvailableDatesForTurn = (dayName: string) => {
    const daysMap = { 'DOMINGO': 0, 'LUNES': 1, 'MARTES': 2, 'MIERCOLES': 3, 'JUEVES': 4, 'VIERNES': 5, 'SABADO': 6 };
    const targetDay = daysMap[dayName as keyof typeof daysMap] ?? 1;
    const [year, month] = currentCalendarMonth.split('-').map(Number);
    const startOfMonth = new Date(year, month - 1, 1);
    const endOfMonth = new Date(year, month, 0);
    const minDate = new Date(startOfMonth);
    minDate.setDate(minDate.getDate() - 15);
    const maxDate = new Date(endOfMonth);
    maxDate.setDate(maxDate.getDate() + 45);
    const dates: string[] = [];
    const current = new Date(minDate);
    while (current <= maxDate) {
      if (current.getDay() === targetDay) {
        const yyyy = current.getFullYear();
        const mm = String(current.getMonth() + 1).padStart(2, '0');
        const dd = String(current.getDate()).padStart(2, '0');
        dates.push(`${yyyy}-${mm}-${dd}`);
      }
      current.setDate(current.getDate() + 1);
    }
    return dates;
  };

  // Días por semana del plan (o los personalizados si el socio tiene un arreglo aparte).
  const diasPorSemanaSocio = useMemo(() => {
    return socio.dias_personalizados ?? (planSocio ? planSocio.dias_por_semana : 3);
  }, [socio.dias_personalizados, planSocio]);

  const fixedDaysCount = useMemo(() => {
    return socio.turnos_fijos.length;
  }, [socio]);

  const totalFixedSlotsForMonth = useMemo(() => {
    return fixedDaysCount * 4;
  }, [fixedDaysCount]);

  // Las reservas sueltas en turnos que no se dictan por feriado (ej: 24 y 31 de diciembre,
  // entrada libre sin turnos) no consumen cupo: el cupo vuelve al socio.
  const activeIndividualReservations = useMemo(() => {
    return (socio.reservas_individuales || []).filter(r => isDateInCurrentMonth(r.fecha) && !reservaCerradaPorFeriado(r, feriados));
  }, [socio, currentCalendarMonth, feriados]);

  const suspendedClassesThisMonth = useMemo(() => {
    return (socio.clases_suspendidas || []).filter(s => isDateInCurrentMonth(s.fecha));
  }, [socio, currentCalendarMonth]);

  const reintegratedSuspensionsCount = useMemo(() => {
    return suspendedClassesThisMonth.filter(s => s.reintegrado && socio.turnos_fijos.includes(s.turno_id)).length;
  }, [suspendedClassesThisMonth, socio.turnos_fijos]);

  const feriadosCerradosCount = useMemo(() => {
    return contarClasesFijasCerradasPorFeriado({
      turnosFijos: socio.turnos_fijos || [],
      mes: currentCalendarMonth,
      feriados,
      clasesSuspendidas: socio.clases_suspendidas || []
    });
  }, [socio.turnos_fijos, socio.clases_suspendidas, currentCalendarMonth, feriados]);

  // Balance real del mes. Antes esto hacía `dias_por_semana * 4` y `turnos_fijos * 4`,
  // pero los meses no tienen 4 semanas exactas: septiembre de 2026 tiene 5 miércoles.
  // Por eso a Yanina Radici (lunes, miércoles y jueves fijos) le mostraba 12 clases
  // cuando en realidad le tocaban 13, y el panel decía "13 / 12".
  // El tope es INFORMATIVO: pasarse NO bloquea reservar.
  const balance = useMemo(() => balanceDelMes({
    turnosFijos: socio.turnos_fijos || [],
    diasPorSemana: diasPorSemanaSocio,
    mes: currentCalendarMonth,
    suspendidasConCredito: reintegratedSuspensionsCount + feriadosCerradosCount,
    individuales: activeIndividualReservations.length
  }), [socio.turnos_fijos, diasPorSemanaSocio, currentCalendarMonth, reintegratedSuspensionsCount, feriadosCerradosCount, activeIndividualReservations]);

  const totalMonthlySlots = Math.max(balance.tope, balance.fijas);
  const usedSlots = balance.usados;
  const availableSlots = Math.max(0, totalMonthlySlots - usedSlots);

  // Unified sessions list (excluding past dates, including next month)
  const sesionesDelMes = useMemo(() => {
    interface SesionInfo {
      id: string;
      tipo: 'FIJO' | 'INDIVIDUAL';
      turnoId: string;
      diaNombre: string;
      hora: string;
      fecha: string;
      profesor?: string;
      isSuspended: boolean;
      isNextMonth: boolean;
      suspendedInfo?: any;
      originalReserva?: any;
    }

    let list: SesionInfo[] = [];
    // hoyArgentina, no toISOString(): esa siempre da la fecha en UTC, y entre las
    // 21:00 y las 23:59 hora Argentina ya da la de mañana. Con eso, la clase de
    // HOY (mas tarde) se trataba como "pasada" y desaparecia de esta lista antes
    // de que el socio llegara a ir.
    const hoyStr = hoyArgentina();

    const processMonthFixed = (monthStr: string) => {
      socio.turnos_fijos.forEach(tfId => {
        const turn = turnos.find(t => t.id === tfId);
        if (!turn) return;

        const dates = getDatesOfWeekdayInMonth(turn.dia, monthStr);
        dates.forEach(date => {
          if (date < hoyStr) return; // Exclude past dates

          const susp = (socio.clases_suspendidas || []).find(s => s.turno_id === tfId && s.fecha === date);
          // isNextMonth = true only if the date belongs to the NEXT real calendar month (or later)
          const isNextMonth = date >= nextCalendarMonth;
          list.push({
            id: `fixed-${tfId}-${date}`,
            tipo: 'FIJO',
            turnoId: tfId,
            diaNombre: turn.dia,
            hora: turn.hora,
            fecha: date,
            profesor: turn.profesor || '',
            isSuspended: !!susp,
            isNextMonth,
            suspendedInfo: susp
          });
        });
      });
    };

    // 1. Fixed days for current calendar month (>= hoyStr)
    processMonthFixed(currentCalendarMonth);

    // 2. Fixed days for next month relative to calendar (>= hoyStr)
    processMonthFixed(nextCalendarMonth);

    // 3. Individual bookings (>= hoyStr)
    (socio.reservas_individuales || []).forEach(r => {
      if (r.fecha < hoyStr) return; // Exclude past dates

      const turn = turnos.find(t => t.id === r.turno_id);
      if (!turn) return;

      // isNextMonth = true only if date is in next calendar month or later
      const isNextMonth = r.fecha >= nextCalendarMonth;

      list.push({
        id: `indiv-${r.id}`,
        tipo: 'INDIVIDUAL',
        turnoId: r.turno_id,
        diaNombre: turn.dia,
        hora: turn.hora,
        fecha: r.fecha,
        profesor: turn.profesor || '',
        isSuspended: false,
        isNextMonth,
        originalReserva: r
      });
    });

    // Deduplicate by ID
    const uniqueMap = new Map<string, SesionInfo>();
    list.forEach(item => uniqueMap.set(item.id, item));
    const result = Array.from(uniqueMap.values());

    result.sort((a, b) => {
      const dateDiff = a.fecha.localeCompare(b.fecha);
      if (dateDiff !== 0) return dateDiff;
      return a.hora.localeCompare(b.hora);
    });

    return result;
  }, [socio, turnos, currentCalendarMonth, nextCalendarMonth]);

  const misWaitlists = useMemo(() => {
    return (waitlistReservas || []).filter(w => w.cliente_id === socio.id);
  }, [waitlistReservas, socio]);

  const misWaitlistsFijas = useMemo(() => {
    return (turnos || []).filter(t => (t.lista_espera_ids || []).includes(socio.id));
  }, [turnos, socio.id]);

  const pendingRecuperos = useMemo(() => {
    // También vuelven a la lista los recuperos que estaban agendados en un turno
    // que después quedó cerrado por feriado, para que el socio los reprograme.
    return (recuperos || []).filter(
      r => r.cliente_id === socio.id &&
           r.estado === 'PENDIENTE' &&
           (r.turno_recupero_id === 'PENDIENTE_DEFINICION' || recuperoCerradoPorFeriado(r, feriados))
    );
  }, [recuperos, socio, feriados]);

  const handleConfirmCanje = (recuperoId: string) => {
    if (!canjeTurnoId || !canjeFecha) {
      setCanjeError('Debes seleccionar un turno y una fecha.');
      return;
    }
    const result = programarRecuperoPendiente(recuperoId, canjeTurnoId, canjeFecha);
    if (result.success) {
      setCanjeSuccess(result.message);
      setCanjeError(null);
      setTimeout(() => {
        setCanjeRecuperoId(null);
        setCanjeTurnoId('');
        setCanjeFecha('');
        setCanjeSuccess(null);
      }, 2000);
    } else {
      setCanjeError(result.message);
      setCanjeSuccess(null);
    }
  };

  const handleCancelCanje = () => {
    setCanjeRecuperoId(null);
    setCanjeTurnoId('');
    setCanjeFecha('');
    setCanjeError(null);
    setCanjeSuccess(null);
  };

  const whatsappUrl = () => {
    const phone = "5491123456789"; 
    const textMessage = `Hola KAHA GYM, soy el socio ${socio.nombre} ${socio.apellido}. Me contacto desde mi portal de cliente para resolver una duda administrativa.`;
    return `https://wa.me/${phone}?text=${encodeURIComponent(textMessage)}`;
  };

  return (
    <div className="space-y-6" id="socio-agenda-block">
      {/* 1. CONTROL DE CUPOS Y TURNOS */}
      <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <span className="text-[10px] text-emerald-600 bg-emerald-50 border border-emerald-100 px-2.5 py-0.5 rounded-md font-mono font-bold uppercase tracking-wider">
              Balance de Reservas
            </span>
            <h3 className="text-base font-black text-slate-800 tracking-tight mt-1.5 flex items-center gap-2">
              <CalendarDays className="w-5.5 h-5.5 text-emerald-600" />
              <span>CONTROL DE CUPOS Y TURNOS</span>
            </h3>
          </div>
          <button 
            onClick={() => setActiveTabSection('RESERVAS')}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-2 px-4 rounded-xl text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-xs border-none"
            id="home-go-to-reservations-shortcut"
          >
            <span>Reservar nuevo cupo</span>
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Metrics Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-slate-50/50 p-4.5 rounded-2xl border border-slate-100 text-xs">
          <div className="space-y-1">
            <p className="text-[9px] text-slate-400 font-mono uppercase tracking-wider">Cupos Mensuales Plan</p>
            <p className="text-lg font-black text-slate-800">{totalMonthlySlots} <span className="text-xs text-slate-400 font-medium">clases</span></p>
          </div>
          <div className="space-y-1">
            <p className="text-[9px] text-slate-400 font-mono uppercase tracking-wider">Cupos Asignados / Usados</p>
            <p className="text-lg font-black text-emerald-700">{usedSlots} / {totalMonthlySlots}</p>
          </div>
          <div className="space-y-1">
            <p className="text-[9px] text-slate-400 font-mono uppercase tracking-wider">
              Cupos Libres por Asignar
            </p>
            <div className="flex items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${
                availableSlots > 0 ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'
              }`}></span>
              <p className="text-lg font-black text-slate-800">
                {availableSlots}
              </p>
            </div>
          </div>
        </div>

        {/* Progress bar */}
        <div className="space-y-1.5">
          <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden border border-slate-200">
            <div 
              className="bg-emerald-600 h-full rounded-full transition-all" 
              style={{ width: `${Math.min((usedSlots / totalMonthlySlots) * 100, 100)}%` }}
            ></div>
          </div>
        </div>

        {/* Sessions list */}
        <div className="space-y-3.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-black text-slate-400 uppercase tracking-widest font-mono capitalize">Mis Sesiones Programadas ({mesActualNombre})</h4>
            {sesionesDelMes.length > 0 && (
              <span className="text-[9px] font-bold text-slate-400 font-mono">{sesionesDelMes.length} sesión{sesionesDelMes.length !== 1 ? 'es' : ''}</span>
            )}
          </div>

          {sesionesDelMes.length === 0 ? (
            <div className="text-center py-8 bg-slate-50 border border-dashed border-slate-200 rounded-2xl">
              <Calendar className="w-9 h-9 text-slate-300 mx-auto mb-2" />
              <p className="font-bold text-xs text-slate-700">No tienes sesiones programadas para este mes</p>
              <p className="text-[10px] text-slate-500 mt-1 max-w-sm mx-auto">
                Tus días fijos y reservas aparecerán aquí. Presiona "Reservar nuevo cupo" para agendar clases.
              </p>
            </div>
          ) : (
            /* Horizontal scroll-snap carousel — shows 2 cards on mobile, 4 on desktop */
            <div
              className="flex gap-3 overflow-x-auto pb-2"
              style={{
                scrollSnapType: 'x mandatory',
                WebkitOverflowScrolling: 'touch',
                scrollbarWidth: 'none',
              }}
            >
              {sesionesDelMes.map(sesion => {
                const statusFeriado = estadoTurnoFeriado(sesion.fecha, sesion.hora, feriados);
                const cerradaPorFeriado = statusFeriado.cerrado;
                const dateFormatted = new Date(sesion.fecha + 'T00:00:00').toLocaleDateString('es-AR', {
                  weekday: 'long',
                  day: 'numeric',
                  month: 'long'
                });
                return (
                  <div
                    key={sesion.id}
                    className={`flex-none flex flex-col justify-between gap-2.5 p-3 sm:p-4 rounded-2xl border transition-all relative overflow-hidden ${
                      sesion.isSuspended || cerradaPorFeriado
                        ? 'bg-rose-50/90 border-rose-300 shadow-2xs'
                        : sesion.isNextMonth
                          ? 'bg-slate-100/90 border-slate-300 shadow-2xs'
                          : statusFeriado.esFeriado
                            ? 'bg-amber-50/90 border-amber-300 shadow-2xs'
                            : 'bg-emerald-50/90 border-emerald-300 shadow-2xs'
                    }`}
                    style={{
                      /* 2 visible on mobile, 4 on desktop (accounting for gap) */
                      width: 'calc(50% - 6px)',
                      minWidth: '145px',
                      maxWidth: '220px',
                      scrollSnapAlign: 'start',
                    }}
                  >
                    <div className="flex flex-col gap-1.5">
                      <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 border ${
                        sesion.isSuspended || cerradaPorFeriado
                          ? 'bg-rose-100 text-rose-700 border-rose-200'
                          : sesion.isNextMonth
                            ? 'bg-slate-200 text-slate-600 border-slate-300'
                            : statusFeriado.esFeriado
                              ? 'bg-amber-100 text-amber-800 border-amber-200'
                              : 'bg-emerald-100 text-emerald-800 border-emerald-200'
                      }`}>
                        <Calendar className="w-3.5 h-3.5" />
                      </div>
                      <div>
                        <p className={`text-[11px] font-black leading-tight capitalize ${
                          sesion.isSuspended || cerradaPorFeriado
                            ? 'line-through text-rose-950'
                            : sesion.isNextMonth
                              ? 'text-slate-800'
                              : 'text-emerald-950'
                        }`}>
                          {dateFormatted}
                        </p>
                        <p className={`text-[9px] font-mono mt-0.5 ${
                          sesion.isSuspended || cerradaPorFeriado
                            ? 'line-through text-rose-600'
                            : sesion.isNextMonth
                              ? 'text-slate-600'
                              : 'text-emerald-700'
                        }`}>
                          {sesion.hora.slice(0, 5)} hs
                        </p>
                        <p className={`text-[9px] font-sans mt-1 font-semibold flex items-center gap-1 ${
                          sesion.isSuspended || cerradaPorFeriado ? 'text-rose-700' : sesion.isNextMonth ? 'text-slate-600' : 'text-emerald-800'
                        }`}>
                          <User className="w-2.5 h-2.5 opacity-60 shrink-0" />
                          <span>Profe: <strong>{sesion.profesor || 'Por asignar'}</strong></span>
                        </p>
                      </div>
                      {statusFeriado.esFeriado && (
                        <span 
                          className={`text-[7.5px] font-bold px-1.5 py-0.5 rounded border self-start truncate max-w-full ${
                            statusFeriado.cerrado 
                              ? 'bg-rose-100 text-rose-900 border-rose-300' 
                              : 'bg-amber-100 text-amber-900 border-amber-300'
                          }`}
                          title={`Feriado: ${statusFeriado.feriado?.nombre} - ${statusFeriado.cerrado ? 'Turno cerrado' : 'Turno habilitado'}`}
                        >
                          {statusFeriado.entradaLibre
                            ? `🚪 ${statusFeriado.feriado?.nombre}: ${textoEntradaLibre(statusFeriado.feriado)}`
                            : statusFeriado.cerrado 
                            ? `🛑 Feriado: ${statusFeriado.feriado?.nombre} (No se dicta)` 
                            : `⚡ Feriado: ${statusFeriado.feriado?.nombre} (Horario Especial)`}
                        </span>
                      )}
                      <span className={`text-[7px] font-extrabold tracking-wider px-1.5 py-0.5 rounded font-mono border self-start ${
                        sesion.isSuspended || cerradaPorFeriado
                          ? 'bg-rose-100 text-rose-900 border-rose-300'
                          : sesion.isNextMonth
                            ? 'bg-slate-200 text-slate-800 border-slate-300'
                            : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                      }`}>
                        {statusFeriado.entradaLibre
                          ? 'SIN TURNOS · ENTRADA LIBRE'
                          : cerradaPorFeriado
                          ? 'CERRADO FERIADO'
                          : sesion.isSuspended
                            ? 'SUSPENDIDA'
                            : sesion.isNextMonth
                              ? 'AÚN PENDIENTE DE PAGO'
                              : `VIGENTE (${sesion.tipo})`}
                      </span>
                    </div>

                    {cerradaPorFeriado && sesion.tipo !== 'FIJO' ? (
                      <div className="pt-2 border-t border-rose-200/80 text-center">
                        <span className="text-[8.5px] font-bold text-rose-700 block leading-tight">
                          No se dicta · cupo devuelto
                        </span>
                      </div>
                    ) : cerradaPorFeriado && sesion.tipo === 'FIJO' ? (
                      <div className="pt-2 border-t border-rose-200/80 text-center">
                        <span className="text-[8.5px] font-bold text-rose-700 block leading-tight">
                          No se dicta · cupo liberado
                        </span>
                      </div>
                    ) : sesion.isSuspended ? (
                      <div className="pt-2 border-t border-rose-200/80">
                        <button
                          onClick={() => {
                            const res = revertirSuspensionClaseFija(socio.id, sesion.turnoId, sesion.fecha);
                            if (res.success) {
                              setSuccessMessage(res.message);
                              setTimeout(() => setSuccessMessage(null), 4000);
                            } else {
                              setErrorMessage(res.message);
                              setTimeout(() => setErrorMessage(null), 4000);
                            }
                          }}
                          className="text-[9px] font-bold text-emerald-800 bg-emerald-100/90 hover:bg-emerald-200 border border-emerald-300 px-2 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1 w-full justify-center shadow-xs"
                          title="Volver a inscribirte en este turno si hay cupos disponibles"
                        >
                          <RefreshCw className="w-3 h-3 text-emerald-700" /> Retomar
                        </button>
                      </div>
                    ) : (
                      <div className="pt-2 border-t border-slate-100/80">
                        {sesion.tipo === 'FIJO' ? (
                          <button
                            onClick={() => {
                              if (window.confirm(`¿Confirmas suspender la clase fija del ${dateFormatted} a las ${sesion.hora} hs?`)) {
                                const res = suspenderClaseFija(socio.id, sesion.turnoId, sesion.fecha);
                                if (res.success) { setSuccessMessage(res.message); setTimeout(() => setSuccessMessage(null), 4000); }
                                else { setErrorMessage(res.message); setTimeout(() => setErrorMessage(null), 4000); }
                              }
                            }}
                            className="text-[9px] font-bold text-slate-400 hover:text-rose-600 hover:bg-rose-50 px-2 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1 w-full justify-center border border-transparent hover:border-rose-200"
                          >
                            <X className="w-3 h-3" /> Suspender
                          </button>
                        ) : (
                          <button
                            onClick={() => {
                              if (window.confirm(`¿Confirmas cancelar la reserva del ${dateFormatted} a las ${sesion.hora} hs?`)) {
                                const res = cancelarReservaIndividual(socio.id, sesion.originalReserva.id);
                                if (res.success) { setSuccessMessage(res.message); setTimeout(() => setSuccessMessage(null), 4000); }
                                else { setErrorMessage(res.message); setTimeout(() => setErrorMessage(null), 4000); }
                              }
                            }}
                            className="text-[9px] font-bold text-slate-400 hover:text-rose-600 hover:bg-rose-50 px-2 py-1 rounded-lg transition-all cursor-pointer flex items-center gap-1 w-full justify-center border border-transparent hover:border-rose-200"
                          >
                            <X className="w-3 h-3" /> Cancelar
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* 2. MIS LISTAS DE ESPERA ACTIVAS */}
      {(misWaitlists.length > 0 || misWaitlistsFijas.length > 0) && (
        <div className="bg-teal-50/50 border border-teal-200 p-5 rounded-2xl space-y-4">
          <div className="flex items-center gap-2">
            <Clock className="w-5.5 h-5.5 text-teal-600 animate-pulse" />
            <h3 className="text-xs font-black uppercase text-teal-800 tracking-wider font-mono">
              Mis Reservas en Lista de Espera
            </h3>
          </div>
          <p className="text-[11px] text-teal-700 font-sans leading-relaxed">
            Estás anotado en la lista de espera para los siguientes turnos. Si se libera un cupo por cancelación o suspensión de clase, serás promovido automáticamente y recibirás una notificación.
          </p>

          {misWaitlistsFijas.length > 0 && (
            <div className="space-y-2">
              <span className="text-[10px] font-bold text-indigo-900 uppercase tracking-wider block">
                ★ En Espera de Matriz Fija (Prioridad Máxima Semanal)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {misWaitlistsFijas.map(turn => (
                  <div key={turn.id} className="bg-indigo-50/80 border border-indigo-200 rounded-xl p-3 shadow-3xs flex justify-between items-center gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-indigo-950 capitalize truncate">
                        {turn.dia} - {turn.hora.slice(0, 5)} hs
                      </p>
                      <p className="text-[10px] text-indigo-700 font-medium mt-0.5">
                        Prioridad semanal activa en turnera
                      </p>
                    </div>
                    <button
                      onClick={() => {
                        if (window.confirm(`¿Confirmas salir de la lista de espera fija de ${turn.dia} ${turn.hora.slice(0, 5)} hs?`)) {
                          removerAsignacionFija(socio.id, turn.id);
                          setSuccessMessage('Has salido de la lista de espera fija.');
                          setTimeout(() => setSuccessMessage(null), 3500);
                        }
                      }}
                      className="bg-rose-50 hover:bg-rose-100 text-rose-600 hover:text-rose-700 font-bold px-2 py-1 rounded-lg text-[9px] transition-all cursor-pointer border border-rose-100 shrink-0"
                    >
                      Salir
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {misWaitlists.length > 0 && (
            <div className="space-y-2">
              {misWaitlistsFijas.length > 0 && (
                <span className="text-[10px] font-bold text-teal-900 uppercase tracking-wider block">
                  En Espera de Turnos Específicos
                </span>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                {misWaitlists.map(w => {
                  const turn = turnos.find(t => t.id === w.turno_id);
                  const dateFormatted = new Date(w.fecha + 'T00:00:00').toLocaleDateString('es-AR', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'short'
                  });
                  return (
                    <div key={w.id} className="bg-white border border-teal-100 rounded-xl p-2.5 sm:p-3.5 shadow-3xs flex justify-between items-center gap-1.5 min-w-0">
                      <div className="min-w-0">
                        <p className="text-[10px] sm:text-xs font-bold text-slate-800 capitalize truncate">
                          {dateFormatted}
                        </p>
                        <p className="text-[9px] sm:text-[10px] text-slate-500 font-mono mt-0.5 truncate">
                          {turn ? `${turn.hora.slice(0, 5)} hs` : 'Turno'}
                        </p>
                      </div>
                      <button
                        onClick={() => {
                          const res = removerListaEsperaReserva(socio.id, w.turno_id, w.fecha);
                          if (res.success) {
                            setSuccessMessage(res.message);
                            setTimeout(() => setSuccessMessage(null), 3500);
                          } else {
                            setErrorMessage(res.message);
                            setTimeout(() => setErrorMessage(null), 3500);
                          }
                        }}
                        className="bg-rose-50 hover:bg-rose-100 text-rose-600 hover:text-rose-700 font-bold px-2 py-1 rounded-lg text-[9px] transition-all cursor-pointer border border-rose-100 shrink-0"
                      >
                        Salir
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. RECUPEROS PENDIENTES */}
      {pendingRecuperos.length > 0 && (
        <div className="p-5 bg-amber-50/50 border border-amber-200 rounded-2xl">
          <div className="flex items-center gap-2 mb-3">
            <CalendarClock className="w-5.5 h-5.5 text-amber-600 animate-pulse" />
            <h3 className="text-xs font-black uppercase text-amber-800 tracking-wider font-mono">
              Mis Recuperos Pendientes de Reprogramación
            </h3>
          </div>
          <p className="text-[11px] text-amber-700 font-sans mb-4 leading-relaxed">
            Tienes inasistencias registradas (por aviso de falta o vacaciones) que aún no has reprogramado. Cada ticket de recupero es válido por 1 mes (30 días) a partir de la inasistencia. ¡Canjéalos antes de que expiren!
          </p>

          <div className="space-y-3">
            {pendingRecuperos.map(rec => {
              const originalTurn = turnos.find(t => t.id === rec.turno_original_id);
              const dateFormatted = new Date(rec.fecha_inasistencia + 'T00:00:00').toLocaleDateString('es-AR', {
                day: 'numeric',
                month: 'short',
                year: 'numeric'
              });
              const limitDateFormatted = new Date(rec.fecha_limite + 'T00:00:00').toLocaleDateString('es-AR', {
                day: 'numeric',
                month: 'short',
                year: 'numeric'
              });

              return (
                <div key={rec.id} className="bg-white border border-amber-200 rounded-xl p-4 shadow-3xs flex flex-col gap-3">
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 pb-2.5 border-b border-slate-100 text-xs">
                    <div>
                      <span className="font-bold text-slate-800">Inasistencia registrada: {dateFormatted}</span>
                      <span className="text-[10px] text-slate-400 block font-mono mt-0.5">
                        Turno original: {originalTurn ? `${originalTurn.hora.slice(0, 5)} hs (${originalTurn.dia})` : rec.turno_original_id}
                      </span>
                    </div>
                    <span className="text-[9px] bg-amber-100 text-amber-800 border border-amber-200 px-2 py-0.5 rounded font-mono font-bold shrink-0 self-start sm:self-auto">
                      Vence el {limitDateFormatted}
                    </span>
                  </div>

                  {canjeRecuperoId !== rec.id ? (
                    <button
                      onClick={() => {
                        setCanjeRecuperoId(rec.id);
                        setCanjeTurnoId('');
                        setCanjeFecha('');
                        setCanjeError(null);
                        setCanjeSuccess(null);
                      }}
                      className="w-full bg-amber-500 hover:bg-amber-600 text-white font-bold py-2 px-4 rounded-xl text-xs transition-colors cursor-pointer border-none"
                    >
                      Reprogramar esta sesión ahora
                    </button>
                  ) : (
                    <div className="bg-slate-50/50 border border-slate-200 rounded-xl p-3.5 space-y-3.5 animate-fade-in text-xs">
                      {canjeError && <p className="text-[10px] text-rose-600 font-bold bg-rose-50 p-2 rounded-lg border border-rose-100">{canjeError}</p>}
                      {canjeSuccess && <p className="text-[10px] text-emerald-700 font-bold bg-emerald-50 p-2 rounded-lg border border-emerald-200">{canjeSuccess}</p>}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wide block">Escoge Horario de Grilla:</label>
                          <select
                            value={canjeTurnoId}
                            onChange={(e) => {
                              setCanjeTurnoId(e.target.value);
                              setCanjeFecha('');
                            }}
                            className="w-full text-xs p-2 border border-slate-200 rounded-xl bg-white outline-hidden cursor-pointer"
                          >
                            <option value="">-- Seleccionar Turno --</option>
                            {turnos.map(t => (
                              <option key={t.id} value={t.id}>
                                {t.dia} a las {t.hora.slice(0, 5)} hs
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[9px] font-bold text-slate-500 uppercase tracking-wide block">Escoge Fecha Destino:</label>
                          {canjeTurnoId ? (
                            <select
                              value={canjeFecha}
                              onChange={(e) => setCanjeFecha(e.target.value)}
                              className="w-full text-xs p-2 border border-slate-200 rounded-xl bg-white outline-hidden cursor-pointer"
                            >
                              <option value="">-- Seleccionar Fecha --</option>
                              {(() => {
                                const turnoElegido = turnos.find(t => t.id === canjeTurnoId);
                                if (!turnoElegido) return null;
                                return getAvailableDatesForTurn(turnoElegido.dia)
                                  .filter(d => {
                                    const dObj = new Date(d + 'T00:00:00');
                                    const limitObj = new Date(rec.fecha_limite + 'T23:59:59');
                                    if (dObj > limitObj || dObj < new Date(new Date().setHours(0, 0, 0, 0))) return false;
                                    // Excluir fechas en que este turno cierra por feriado
                                    return !estadoTurnoFeriado(d, turnoElegido.hora, feriados).cerrado;
                                  })
                                  .map(d => {
                                    const stFer = estadoTurnoFeriado(d, turnoElegido.hora, feriados);
                                    const formattedDate = new Date(d + 'T00:00:00').toLocaleDateString('es-AR', {
                                      day: '2-digit',
                                      month: '2-digit',
                                      year: 'numeric',
                                      weekday: 'short'
                                    });
                                    return (
                                      <option key={d} value={d}>
                                        {formattedDate}{stFer.esFeriado ? ` (⚡ ${stFer.feriado?.nombre || 'Horario Especial'})` : ''}
                                      </option>
                                    );
                                  });
                              })()}
                            </select>
                          ) : (
                            <input
                              type="text"
                              disabled
                              placeholder="Selecciona primero un turno"
                              className="w-full text-xs px-3 py-2 rounded-xl border border-slate-200 bg-slate-100/50 text-slate-400 font-mono cursor-not-allowed"
                            />
                          )}
                        </div>
                      </div>

                      <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={handleCancelCanje}
                          className="px-3.5 py-2 text-xs font-bold text-slate-500 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer border-none bg-transparent"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleConfirmCanje(rec.id)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors border-none"
                        >
                          <Check className="w-4 h-4" />
                          Confirmar Agendamiento
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

    </div>
  );
};
