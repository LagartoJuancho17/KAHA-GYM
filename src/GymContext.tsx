import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import {
  Cliente, Plan, HistorialPrecioPlan, Turno, Pago, PagoEnRevision,
  RecuperoTurno, AuditLog, RolUsuario, TipoCliente, EstadoCliente, MedioPago, Novedad,
  ReservaIndividual, ClaseSuspendida, AlertaNotificacion, Gasto, OrigenGasto, Profesor, NovedadProfesor, WaitlistReserva,
  ToastMessage, PagadorExterno, Feriado, TipoFeriado, EjercicioPR, SocioEjercicioPR, RepMaxKey,
  RutinaTiempoPR, RegistroTiempoRutinaPR, MovimientoRutinaPR
} from './types';
import {
  INITIAL_PLANES, INITIAL_HISTORIAL_PRECIOS, generarTurnosIniciales,
  INITIAL_CLIENTES, INITIAL_PAGOS, INITIAL_AUDIT_LOGS, INITIAL_RECUPEROS, INITIAL_NOVEDADES, INITIAL_GASTOS,
  INITIAL_PAGADORES_EXTERNOS
} from './initialMockData';
import { supabase } from './supabaseClient';
import { mergeLogs, logsFaltantesEnDb, parsearLogsGuardados, normalizarIdsLegacy, nuevoLogId, MAX_LOGS } from './lib/auditLogs';
import { calcularOcupacion, conflictosAlAgregarFijo, reservasPropiasDuplicadas } from './lib/ocupacion';
import { clavePrioridad, esperaDelTurno, proximoEnEntrar, ordenarEsperaSemanal } from './lib/listaEspera';
import { hoyArgentina, fechasFuturasDelTurno } from './lib/fechas';
import { iniciarReposo } from './lib/reposo';
import { calcularDeudaYEstadoCliente, calcularDiferenciaPlan, precioPlanSocio } from './lib/calculoDeuda';
import { generarNotaPausa, removerNotaPausa, estaPausadoEnFecha } from './lib/pausa';
import { construirSlotsConEsperaActiva, promoverLoteListaEspera, SlotPromocion } from './lib/autoPromocion';
import {
  estadoTurnoFeriado,
  generarFeriadosNacionales,
  generarNovedadDeFeriado,
  normalizarHorasHabilitadas,
  reconstruirFeriadosDesdeAuditLogs
} from './lib/feriados';
import {
  DEFAULT_EJERCICIOS_PR,
  DEFAULT_RUTINAS_PR,
  aplicarActualizacionPR,
  parsearTiempoASegundos,
  formatearSegundosATiempo,
  reconstruirPRsDesdeAuditLogs
} from './lib/prs';
import {
  leerTodasLasAsistencias,
  reemplazarTodasLasAsistencias,
  sincronizarAsistenciasDesdeAuditLogs
} from './lib/controlAsistencia';
import {
  DEFAULT_PROFESORES,
  buscarProfesorActivoPorEmail,
  validarPasswordProfesor,
  reconstruirProfesoresDesdeAuditLogs
} from './lib/profesores';

interface GymContextType {
  clientes: Cliente[];
  planes: Plan[];
  historialPrecios: HistorialPrecioPlan[];
  turnos: Turno[];
  pagos: Pago[];
  recuperos: RecuperoTurno[];
  auditLogs: AuditLog[];
  novedades: Novedad[];
  notificaciones: AlertaNotificacion[];
  gastos: Gasto[];
  profesores: Profesor[];
  novedadesProfesores: NovedadProfesor[];
  rolActivo: RolUsuario;
  setRolActivo: (rol: RolUsuario) => void;
  selectedSocioId: string | null;
  setSelectedSocioId: (id: string | null) => void;
  addNotificacion: (tipo: 'PAGO_REALIZADO' | 'SISTEMA' | 'DEUDA_VENCIDA', titulo: string, mensaje: string) => void;
  marcarNotificacionesLeidas: () => void;
  eliminarNotificacion: (id: string) => void;

  // Gastos, Profesores and Novedades
  registrarGasto: (gasto: Omit<Gasto, 'id' | 'creado_at'>) => { success: boolean; message: string };
  actualizarGasto: (id: string, updates: Partial<Omit<Gasto, 'id' | 'creado_at'>>) => { success: boolean; message: string };
  eliminarGasto: (id: string) => void;
  registrarProfesor: (profesor: Omit<Profesor, 'id' | 'activo'>) => { success: boolean; message: string };
  updateProfesor: (id: string, updates: Partial<Profesor>) => { success: boolean; message: string };
  eliminarProfesor: (id: string) => void;
  registrarNovedadProfesor: (novedad: Omit<NovedadProfesor, 'id' | 'creado_at'>) => { success: boolean; message: string };
  eliminarNovedadProfesor: (id: string) => void;

  // Google Authentication simulation states
  googleUser: { email: string; name: string; picture?: string; role: RolUsuario } | null;
  signInWithGoogle: (email: string, nameName: string, picture?: string) => Promise<void>;
  signInWithEmailAndPassword: (email: string, pass: string) => Promise<void>;
  signOutGoogle: () => void;
  pendingRegistrationUser: { email: string; name: string; picture?: string } | null;
  completeSocioRegistration: (nombre: string, apellido: string, telefono: string) => Promise<void>;

  // Waitlist Reservas
  waitlistReservas: WaitlistReserva[];
  // Claves `clienteId::turnoId` de socios con prioridad maxima en la espera de ese turno.
  sociosPrioritarios: Set<string>;
  marcarSocioPrioritario: (clienteId: string, turnoId: string, nota?: string) => Promise<{ success: boolean; message: string }>;
  quitarSocioPrioritario: (clienteId: string, turnoId: string) => Promise<{ success: boolean; message: string }>;
  agregarListaEsperaReserva: (clienteId: string, turnoId: string, fecha: string) => { success: boolean; message: string };
  removerListaEsperaReserva: (clienteId: string, turnoId: string, fecha: string) => { success: boolean; message: string };
  reordenarEsperaTurno: (turnoId: string, fecha: string, nuevoOrdenClienteIds: string[]) => void;
  procesarPromocionListaEspera: (turnoId: string, fecha: string, currentClientes?: Cliente[], excludeClienteId?: string, currentWaitlist?: WaitlistReserva[]) => Cliente[];
  procesarPromocionLote: (slots: SlotPromocion[], opciones?: { currentClientes?: Cliente[]; currentTurnos?: Turno[]; currentRecuperos?: RecuperoTurno[]; currentWaitlist?: WaitlistReserva[]; skipClientesStateUpdate?: boolean }) => Cliente[];
  sincronizarEsperaTurno: (turnoId: string, fecha: string) => Promise<void>;
  promoverDeListaEspera: (clienteId: string, turnoId: string, fecha: string) => Promise<{ success: boolean; message: string }>;

  // Clientes Methods
  addCliente: (cliente: Omit<Cliente, 'id' | 'creado_at' | 'deuda_acumulada' | 'ultimo_mes_pagado' | 'estado' | 'turnos_fijos' | 'activo'> & { tipo?: TipoCliente; turnos_fijos?: string[]; deuda_acumulada?: number; allowDuplicate?: boolean; initialReservaIndividual?: { turno_id: string; fecha: string }; initialWaitlistReserva?: { turno_id: string; fecha: string } }) => { success: boolean; message: string; duplicate?: boolean; id?: string };
  updateCliente: (id: string, updates: Partial<Cliente>, extraLog?: string) => { success: boolean; message: string };
  autorizarCliente: (id: string, planId?: string, tipo?: TipoCliente) => { success: boolean; message: string };
  bajaLogicaCliente: (id: string) => void;
  ponerEnReposo: (id: string, motivo?: string) => void;
  sacarDeReposo: (id: string) => void;
  altaCliente: (id: string) => void;
  eliminarCliente: (id: string) => void;
  perdonarDeudaSocio: (clienteId: string, userEmail?: string) => { success: boolean; message: string };
  revertirPerdonDeuda: (clienteId: string, userEmail?: string) => { success: boolean; message: string };
  prorrogarDeudaSocio: (clienteId: string, userEmail?: string) => { success: boolean; message: string };
  pausarSocio: (clienteId: string, userEmail?: string, mesPausa?: string) => { success: boolean; message: string };
  retomarSocioPausado: (clienteId: string, userEmail?: string) => { success: boolean; message: string };
  postergarPausaSocio: (clienteId: string, userEmail?: string, nuevoMes?: string) => { success: boolean; message: string };
  bajaClasesSocio: (clienteId: string, clases: { turno_id: string; fecha: string }[], opciones?: { esBajaTemporal?: boolean; exencionCobro?: 'SUSPENDIDO' | 'POSTERGADO' | 'NINGUNA' }) => { success: boolean; message: string };
  importarClientesCSV: (clientesImportados: Array<{ nombre: string; apellido: string; email: string; telefono: string; tipo: TipoCliente; plan_nombre: string }>) => { procesados: number; insertados: number; errores: string[] };

  // Planes Methods
  updatePrecioPlan: (planId: string, nuevoPrecio: number, userEmail: string) => void;

  asignarClienteFijo: (clienteId: string, turnoId: string, opciones?: { forzar?: boolean; reemplazarTurnoId?: string; nuevoPlanId?: string; imputarDiferenciaDeuda?: boolean }) => { success: boolean; message: string; putInWaitlist?: boolean; requiereConfirmacion?: boolean; conflictos?: Array<{ fecha: string; ocupacionActual: number; ocupacionConElFijo: number; cupo: number }>; yaEnEspera?: boolean; puestoEnEspera?: number; totalEnEspera?: number; excedePlan?: boolean; turnosFijosActuales?: string[]; maxDias?: number; clienteNombre?: string; planActualId?: string; diasRequeridos?: number; diferenciaDeuda?: number };
  removerAsignacionFija: (clienteId: string, turnoId: string) => void;
  darDeBajaTurnosFijosSocio: (clienteId: string, motivo?: string, userEmail?: string) => { success: boolean; message: string };
  darDeBajaTurnosFijosMultiple: (clienteIds: string[], motivo?: string, userEmail?: string) => { success: boolean; procesados: number };
  notificarBajaClase: (clienteId: string, turnoId: string, fecha?: string) => boolean;
  notificarAltaWaitlist: (clienteId: string, turnoId: string, fecha?: string) => boolean;
  asignarTurnoVariable: (clienteId: string, turnoId: string | null) => { success: boolean; message: string };
  checkInFlexible: (clienteId: string, turnoId: string) => { success: boolean; message: string };
  agregarRecupero: (recupero: Omit<RecuperoTurno, 'id' | 'estado' | 'fecha_limite'> & { fecha_limite?: string }) => { success: boolean; message: string };
  actualizarEstadoRecupero: (id: string, estado: 'PENDIENTE' | 'COMPLETADO' | 'EXPIRADO') => void;
  programarRecuperoPendiente: (recuperoId: string, turnoRecuperoId: string, fechaRecupero: string) => { success: boolean; message: string };
  modificarPrecioOCupoTurno: (turnoId: string, nuevoCupo: number) => void;
  asignarProfesorTurno: (turnoId: string, profesor: string) => void;
  registrarVacaciones: (clienteId: string, fechaInicio: string, fechaFin: string) => { success: boolean; message: string };
  // Async: el cupo lo valida la base con bloqueo (kaha_crear_reserva), no el navegador.
  crearReservaIndividual: (clienteId: string, turnoId: string, fecha: string) => Promise<{ success: boolean; message: string; putInWaitlist?: boolean }>;
  cancelarReservaIndividual: (clienteId: string, reservaId: string) => { success: boolean; message: string };
  suspenderClaseFija: (clienteId: string, turnoId: string, fecha: string) => { success: boolean; message: string };
  revertirSuspensionClaseFija: (clienteId: string, turnoId: string, fecha: string) => { success: boolean; message: string };

  // Pagos Methods
  registrarPago: (pago: Omit<Pago, 'id' | 'creado_at' | 'fecha_pago'>, userEmail: string) => { success: boolean; message: string };
  registrarPagosMultiples: (
    pagosList: Array<{
      cliente_id: string;
      monto: number;
      medio_pago: MedioPago;
      mes_correspondiente: string;
      hash_transaccion?: string;
      destino_transferencia?: 'JUANCHI' | 'RULO' | 'EFECTIVO';
      registrado_por?: string;
      fecha_pago?: string;
      es_externo?: boolean;
      concepto?: string;
      cliente_nombre_completo?: string;
    }>,
    userEmail: string
  ) => { success: boolean; message: string; generatedPagos: Pago[] };
  actualizarPago: (pagoId: string, updates: Partial<Pick<Pago, 'cliente_id' | 'monto' | 'medio_pago' | 'mes_correspondiente' | 'hash_transaccion' | 'destino_transferencia' | 'fecha_pago' | 'concepto' | 'cliente_nombre_completo' | 'es_externo'>>, userEmail?: string) => { success: boolean; message: string };
  actualizarDestinoPago: (pagoId: string, destino: 'JUANCHI' | 'RULO' | 'EFECTIVO') => void;
  eliminarPago: (pagoId: string) => void;
  importarPagosCSV: (pagosImportados: Array<{ cliente_email: string; monto: number; fecha_pago: string; medio_pago: MedioPago; mes: string; hash: string }>, userEmail: string) => { procesados: number; insertados: number; duplicados: number; errores: string[] };

  // Pagadores Externos (no socios: alquiler de espacio, masajistas, convenios)
  pagadoresExternos: PagadorExterno[];
  registrarPagadorExterno: (pagador: Omit<PagadorExterno, 'id' | 'creado_at'>) => PagadorExterno;
  eliminarPagadorExterno: (id: string) => void;

  // Transferencias en Revision
  pagosEnRevision: PagoEnRevision[];
  solicitarPagoTransferencia: (clienteId: string, monto?: number, mes?: string) => { success: boolean; message: string };
  aprobarPagoTransferencia: (revisionId: string, adminEmail: string, destinoTransferencia?: 'JUANCHI' | 'RULO' | string, montoOverride?: number) => { success: boolean; message: string };
  rechazarPagoTransferencia: (revisionId: string) => { success: boolean; message: string };

  // Novedades Methods
  addNovedad: (novedad: Omit<Novedad, 'id' | 'fecha'>) => { success: boolean; message: string; id?: string };
  updateNovedad: (id: string, updates: Partial<Novedad>) => { success: boolean; message: string };
  deleteNovedad: (id: string, silent?: boolean) => void;

  // Morosidad Simulation
  ejecutarCronMorosidad: (simularFecha: string) => { procesados: number; nuevosMorosos: number; deudaTotal: number; suspendidosSemanaCount: number; dadosBajaCount: number; logLineas: string[] };
  borrarHistorial: () => void;
  addAuditLog: (accion: string, detalles: any, userEmail?: string) => void;

  // Feriados
  feriados: Feriado[];
  agregarFeriado: (feriado: Omit<Feriado, 'id' | 'creado_at'>) => Promise<{ success: boolean; message: string; feriado?: Feriado }>;
  editarFeriado: (id: string, updates: Partial<Feriado>) => Promise<{ success: boolean; message: string }>;
  eliminarFeriado: (id: string) => Promise<{ success: boolean; message: string }>;
  toggleFeriadoActivo: (id: string) => Promise<{ success: boolean; message: string }>;
  cargarFeriadosNacionales: (anio?: number) => Promise<{ success: boolean; message: string; agregados: number }>;
  publicarFeriadoComoNovedad: (feriadoId: string) => Promise<{ success: boolean; message: string }>;

  // PRs (Personal Records)
  ejerciciosPR: EjercicioPR[];
  registrosPR: SocioEjercicioPR[];
  agregarEjercicioPR: (data: Omit<EjercicioPR, 'id' | 'creado_at' | 'orden'>) => Promise<{ success: boolean; message: string; ejercicio?: EjercicioPR }>;
  editarEjercicioPR: (id: string, updates: Partial<EjercicioPR>) => Promise<{ success: boolean; message: string }>;
  eliminarEjercicioPR: (id: string) => Promise<{ success: boolean; message: string }>;
  guardarPRSocio: (params: {
    cliente_id: string;
    ejercicio_id: string;
    marca_base?: { reps: RepMaxKey; peso: number | null } | null;
    rm_1?: number | null;
    rm_2?: number | null;
    rm_3?: number | null;
    rm_4?: number | null;
    rm_5?: number | null;
    fecha?: string;
    nota?: string;
  }) => Promise<{ success: boolean; message: string; registro?: SocioEjercicioPR }>;
  eliminarHistorialPRItem: (cliente_id: string, ejercicio_id: string, itemId: string) => Promise<{ success: boolean; message: string }>;

  // Rutinas por Tiempo (WODs / Benchmarks con PR de tiempo)
  rutinasPR: RutinaTiempoPR[];
  registrosRutinaPR: RegistroTiempoRutinaPR[];
  agregarRutinaPR: (data: Omit<RutinaTiempoPR, 'id' | 'creado_at'>) => Promise<{ success: boolean; message: string; rutina?: RutinaTiempoPR }>;
  editarRutinaPR: (id: string, updates: Partial<RutinaTiempoPR>) => Promise<{ success: boolean; message: string }>;
  eliminarRutinaPR: (id: string) => Promise<{ success: boolean; message: string }>;
  registrarTiempoRutinaPR: (params: {
    rutina_id: string;
    cliente_id: string;
    tiempo_texto: string;
    fecha?: string;
    nota?: string;
  }) => Promise<{ success: boolean; message: string; registro?: RegistroTiempoRutinaPR }>;
  eliminarTiempoRutinaPR: (id: string) => Promise<{ success: boolean; message: string }>;

  // Toasts / Feedback Methods
  toasts: ToastMessage[];
  addToast: (type: 'add' | 'delete' | 'success' | 'error', message: string) => void;
  removeToast: (id: string) => void;
  loading: boolean;
}

const GymContext = createContext<GymContextType | undefined>(undefined);

// Helper to synthesize a premium sound effect using the Web Audio API (no assets needed, works offline)
const playAudioTone = (type: 'add' | 'delete' | 'success' | 'error') => {
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    const now = ctx.currentTime;

    if (type === 'add' || type === 'success') {
      // Ascending C5 -> E5 -> G5 chord (gentle and premium chime)
      const playNote = (freq: number, startTime: number, duration: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, startTime);

        gain.gain.setValueAtTime(0, startTime);
        gain.gain.linearRampToValueAtTime(0.12, startTime + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startTime);
        osc.stop(startTime + duration);
      };

      playNote(523.25, now, 0.25); // C5
      playNote(659.25, now + 0.07, 0.25); // E5
      playNote(783.99, now + 0.14, 0.35); // G5
    } else if (type === 'delete') {
      // Descending double beep / drop (G4 -> C4)
      const playNote = (freq: number, startTime: number, duration: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, startTime);

        gain.gain.setValueAtTime(0, startTime);
        gain.gain.linearRampToValueAtTime(0.18, startTime + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(startTime);
        osc.stop(startTime + duration);
      };

      playNote(392.00, now, 0.12); // G4
      playNote(261.63, now + 0.08, 0.22); // C4
    } else if (type === 'error') {
      // Short buzzer
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(130, now);

      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.15, now + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.25);
    }
  } catch (e) {
    console.warn("Failed to play audio notification", e);
  }
};

// Helper to trigger haptic vibration feedback using the device haptics API
const triggerVibration = (type: 'add' | 'delete' | 'success' | 'error') => {
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    if (type === 'add' || type === 'success') {
      navigator.vibrate(60); // Single quick pulse
    } else if (type === 'delete') {
      navigator.vibrate([100, 50, 100]); // Quick double pulse
    } else if (type === 'error') {
      navigator.vibrate([120, 60, 120]); // Triple buzzer pattern
    }
  }
};

// Helper global para validación estricta de UUID en toda la aplicación
const isUuid = (str: string | null | undefined): boolean =>
  Boolean(str && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str));

export const GymProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [planes, setPlanes] = useState<Plan[]>([]);
  const [historialPrecios, setHistorialPrecios] = useState<HistorialPrecioPlan[]>([]);
  const [turnos, setTurnos] = useState<Turno[]>([]);
  const [pagos, setPagos] = useState<Pago[]>([]);
  const [pagosEnRevision, setPagosEnRevision] = useState<PagoEnRevision[]>(() => {
    try {
      const stored = localStorage.getItem('gym_pagos_revision');
      return stored ? JSON.parse(stored) : [];
    } catch { return []; }
  });
  const [pagadoresExternos, setPagadoresExternos] = useState<PagadorExterno[]>(() => {
    try {
      const stored = localStorage.getItem('gym_pagadores_externos');
      return stored ? JSON.parse(stored) : INITIAL_PAGADORES_EXTERNOS;
    } catch { return INITIAL_PAGADORES_EXTERNOS; }
  });

  const registrarPagadorExterno = (data: Omit<PagadorExterno, 'id' | 'creado_at'>): PagadorExterno => {
    const id = `ext-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const nuevo: PagadorExterno = {
      ...data,
      id,
      creado_at: new Date().toISOString()
    };
    const updated = [nuevo, ...pagadoresExternos];
    setPagadoresExternos(updated);
    localStorage.setItem('gym_pagadores_externos', JSON.stringify(updated));

    if (supabase) {
      supabase.from('pagadores_externos').insert({
        id: nuevo.id,
        nombre: nuevo.nombre,
        concepto: nuevo.concepto || null,
        telefono: nuevo.telefono || null,
        email: nuevo.email || null,
        creado_at: nuevo.creado_at
      }).then(({ error }) => {
        if (error) console.warn('[Supabase] pagadores_externos insert info:', error.message);
      });
    }

    addToast('add', `Pagador "${nuevo.nombre}" guardado.`);
    return nuevo;
  };

  const eliminarPagadorExterno = (id: string) => {
    const target = pagadoresExternos.find(p => p.id === id);
    const updated = pagadoresExternos.filter(p => p.id !== id);
    setPagadoresExternos(updated);
    localStorage.setItem('gym_pagadores_externos', JSON.stringify(updated));

    if (supabase) {
      supabase.from('pagadores_externos').delete().eq('id', id).then(({ error }) => {
        if (error) console.warn('[Supabase] pagadores_externos delete info:', error.message);
      });
    }

    if (target) {
      addToast('delete', `Pagador "${target.nombre}" eliminado.`);
    }
  };
  const [recuperos, setRecuperos] = useState<RecuperoTurno[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [novedades, setNovedades] = useState<Novedad[]>([]);
  const [feriados, setFeriados] = useState<Feriado[]>(() => {
    try {
      const stored = localStorage.getItem('gym_feriados');
      if (stored) {
        const parsed: Feriado[] = JSON.parse(stored);
        const migrated = parsed.map(f =>
          f.fecha === '2026-11-20'
            ? { ...f, fecha: '2026-11-23', nombre: 'Día de la Soberanía Nacional (Trasladado)' }
            : f
        );
        if (migrated.some((f, idx) => f.fecha !== parsed[idx].fecha)) {
          localStorage.setItem('gym_feriados', JSON.stringify(migrated));
        }
        return migrated;
      }
    } catch (e) { }
    const anioActual = new Date().getFullYear();
    const seed = generarFeriadosNacionales(anioActual).map((f, i) => ({
      ...f,
      id: `feriado-${anioActual}-${i + 1}`,
      creado_at: new Date().toISOString()
    }));
    try {
      localStorage.setItem('gym_feriados', JSON.stringify(seed));
    } catch (e) { }
    return seed;
  });
  const [notificaciones, setNotificaciones] = useState<AlertaNotificacion[]>([]);
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [profesores, setProfesores] = useState<Profesor[]>(() => {
    try {
      const stored = localStorage.getItem('gym_profesores');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return reconstruirProfesoresDesdeAuditLogs({
            logs: [],
            profesoresLocales: parsed
          }).profesores;
        }
      }
    } catch (e) {}
    try {
      localStorage.setItem('gym_profesores', JSON.stringify(DEFAULT_PROFESORES));
    } catch (e) {}
    return DEFAULT_PROFESORES;
  });
  const [novedadesProfesores, setNovedadesProfesores] = useState<NovedadProfesor[]>(() => {
    try {
      const stored = localStorage.getItem('gym_novedades_profesores');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) {}
    return [];
  });
  const [ejerciciosPR, setEjerciciosPR] = useState<EjercicioPR[]>(() => {
    try {
      const stored = localStorage.getItem('gym_ejercicios_pr');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) { }
    try {
      localStorage.setItem('gym_ejercicios_pr', JSON.stringify(DEFAULT_EJERCICIOS_PR));
    } catch (e) { }
    return DEFAULT_EJERCICIOS_PR;
  });
  const [registrosPR, setRegistrosPR] = useState<SocioEjercicioPR[]>(() => {
    try {
      const stored = localStorage.getItem('gym_registros_pr');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) { }
    return [];
  });
  const [rutinasPR, setRutinasPR] = useState<RutinaTiempoPR[]>(() => {
    try {
      const stored = localStorage.getItem('gym_rutinas_pr');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) { }
    try {
      localStorage.setItem('gym_rutinas_pr', JSON.stringify(DEFAULT_RUTINAS_PR));
    } catch (e) { }
    return DEFAULT_RUTINAS_PR;
  });
  const [registrosRutinaPR, setRegistrosRutinaPR] = useState<RegistroTiempoRutinaPR[]>(() => {
    try {
      const stored = localStorage.getItem('gym_registros_rutina_pr');
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (e) { }
    return [];
  });
  const [sociosPrioritarios, setSociosPrioritarios] = useState<Set<string>>(() => {
    try {
      const stored = localStorage.getItem('gym_socios_prioritarios');
      return stored ? new Set(JSON.parse(stored)) : new Set();
    } catch (e) {
      return new Set();
    }
  });
  const [waitlistReservas, setWaitlistReservas] = useState<WaitlistReserva[]>(() => {
    try {
      const stored = localStorage.getItem('gym_waitlist_reservas');
      return stored ? JSON.parse(stored) : [];
    } catch (e) {
      return [];
    }
  });
  const latestStateRef = useRef({
    clientes,
    turnos,
    recuperos,
    waitlistReservas,
    sociosPrioritarios,
    feriados
  });
  latestStateRef.current = {
    clientes,
    turnos,
    recuperos,
    waitlistReservas,
    sociosPrioritarios,
    feriados
  };
  // Epoch incremental de mutaciones locales de lista de espera: evita que una
  // respuesta atrasada de sincronizarEsperaTurno pise una promoción o baja reciente.
  const waitlistMutationEpochRef = useRef<number>(0);
  const [googleUser, setGoogleUser] = useState<{ email: string; name: string; picture?: string; role: RolUsuario } | null>(() => {
    const local = localStorage.getItem('gym_google_user');
    return local ? JSON.parse(local) : null;
  });
  const [loading, setLoading] = useState(!!supabase);
  const [pendingRegistrationUser, setPendingRegistrationUser] = useState<{ email: string; name: string; picture?: string } | null>(null);
  const [rolActivo, setRolActivo] = useState<RolUsuario>(() => {
    const localUser = localStorage.getItem('gym_google_user');
    if (localUser) {
      try {
        return JSON.parse(localUser).role;
      } catch (e) { }
    }
    const localRol = localStorage.getItem('gym_rol_activo');
    return (localRol as RolUsuario) || 'ADMIN';
  });
  const [selectedSocioId, setSelectedSocioId] = useState<string | null>(() => {
    const localUser = localStorage.getItem('gym_google_user');
    if (localUser) {
      try {
        const u = JSON.parse(localUser);
        if (u.role === 'SOCIO') {
          // If logged in via Google as a socio, map them automatically
          const localClientes = localStorage.getItem('gym_clientes');
          const list: Cliente[] = localClientes ? JSON.parse(localClientes) : [];
          const matched = list.find(c => c.activo && c.email.toLowerCase().trim() === u.email.toLowerCase().trim());
          if (matched) return matched.id;
        }
      } catch (e) { }
    }
    return null;
  });

  // Auto-seleccionar primer socio activo si no hay ninguno seleccionado
  useEffect(() => {
    if (!selectedSocioId && clientes.length > 0) {
      const primerActivo = clientes.find(c => c.activo);
      if (primerActivo) {
        setSelectedSocioId(primerActivo.id);
      }
    }
  }, [clientes, selectedSocioId]);

  const loadSupabaseData = async () => {
    if (!supabase) return;
    setLoading(true);
    try {
      // 1. Fetch Planes
      const { data: planesDb, error: planesErr } = await supabase.from('planes').select('*');
      if (planesErr) throw planesErr;

      // Seed default plan "Aún no sabe" if missing in DB
      let planesList = planesDb || [];
      const hasNonePlan = planesList.some(p => p.nombre === 'Aún no sabe');
      if (!hasNonePlan) {
        const { data: newPlan, error: insertErr } = await supabase.from('planes').insert({
          id: '00000000-0000-0000-0000-000000000000',
          nombre: 'Aún no sabe',
          dias_por_semana: 5,
          precio: 0
        }).select();
        if (!insertErr && newPlan) {
          planesList = [...planesList, ...newPlan];
        }
      }

      // 2. Fetch Clientes
      const { data: clientesDb, error: clientesErr } = await supabase
        .from('clientes')
        .select('*')
        .order('creado_at', { ascending: false });
      if (clientesErr) throw clientesErr;

      // 3. Fetch Turnos
      const { data: turnosDb, error: turnosErr } = await supabase.from('turnos').select('*');
      if (turnosErr) throw turnosErr;

      // Seed turnos if empty in Supabase (automatic setup!)
      let dbTurnos = turnosDb || [];
      if (dbTurnos.length === 0) {
        const seedTurnos = generarTurnosIniciales().map(t => {
          return {
            dia: t.dia,
            hora: `${t.hora}:00`,
            cupo_maximo: t.cupo_maximo
          };
        });
        const { data: newTurnos, error: turnosSeedErr } = await supabase.from('turnos').insert(seedTurnos).select();
        if (!turnosSeedErr && newTurnos) {
          dbTurnos = newTurnos;
        }
      }

      // 4. Fetch assignments and waitlist
      const { data: asignacionesDb, error: asigErr } = await supabase.from('asignaciones_turnos').select('*');
      if (asigErr) throw asigErr;

      // order() explícito: sin esto Postgres no garantiza ningún orden en el
      // select, así que "orden de llegada" (el desempate de ordenarEsperaSemanal
      // para los no-VIP) quedaba a la suerte del plan de ejecución y podía
      // cambiar entre una carga y la siguiente.
      const { data: waitlistDb, error: waitErr } = await supabase
        .from('lista_espera_turnos')
        .select('*')
        .order('creado_at', { ascending: true });
      if (waitErr) throw waitErr;

      // Lista de espera POR FECHA (dia puntual). Antes vivia solo en localStorage,
      // por eso los socios reportaban que no les quedaba guardada.
      const { data: esperaFechaDb, error: esperaFechaErr } = await supabase
        .from('lista_espera_reservas')
        .select('*')
        .order('creado_at', { ascending: true });
      if (esperaFechaErr) console.warn('No se pudo leer la lista de espera por fecha:', esperaFechaErr);

      // Socios con prioridad maxima en la espera de un turno puntual (VIP).
      const { data: prioritariosDb, error: prioritariosErr } = await supabase
        .from('socios_prioritarios')
        .select('*');
      if (prioritariosErr) console.warn('No se pudieron leer los socios prioritarios:', prioritariosErr);

      // 5. Fetch Pagos
      const { data: pagosDb, error: pagosErr } = await supabase
        .from('pagos')
        .select('*')
        .order('creado_at', { ascending: false });
      if (pagosErr) throw pagosErr;

      // 5.b Fetch Pagadores Externos (alquileres, masajistas, etc.)
      let pagadoresExternosDb: any[] = [];
      try {
        const { data: peDb } = await supabase.from('pagadores_externos').select('*');
        if (peDb && peDb.length > 0) {
          pagadoresExternosDb = peDb;
          setPagadoresExternos(peDb);
          localStorage.setItem('gym_pagadores_externos', JSON.stringify(peDb));
        }
      } catch (err) {
        // Ignorar si la tabla aún no se ha creado
      }

      // 6. Fetch Recuperos
      const { data: recuperosDb, error: recsErr } = await supabase.from('recupero_turnos').select('*');
      if (recsErr) throw recsErr;

      // 7. Fetch Audit Logs desde la base de datos Supabase
      const { data: logsDb, error: logsErr } = await supabase
        .from('logs_auditoria')
        .select('*')
        .order('creado_at', { ascending: false })
        .limit(500);
      if (logsErr) {
        console.warn('Nota sobre logs de auditoría en Supabase:', logsErr);
      }

      // 7.b Fetch y sincronización multi-dispositivo de Feriados (tabla `feriados` + `logs_auditoria`)
      let feriadosCargados: Feriado[] = feriados;
      try {
        let feriadosLocales: Feriado[] = feriados;
        try {
          const rawLocal = localStorage.getItem('gym_feriados');
          if (rawLocal) {
            const parsed = JSON.parse(rawLocal);
            if (Array.isArray(parsed)) feriadosLocales = parsed;
          }
        } catch { /* ignore */ }

        const [{ data: feriadosDb, error: feriadosErr }, { data: feriadosLogsDb }] = await Promise.all([
          supabase.from('feriados').select('*').order('fecha', { ascending: true }),
          supabase
            .from('logs_auditoria')
            .select('*')
            .in('accion', ['ALTA_FERIADO', 'FERIADO_EDITADO', 'BAJA_FERIADO', 'CARGA_FERIADOS_NACIONALES'])
            .order('creado_at', { ascending: true })
            .limit(500)
        ]);

        if (!feriadosErr && Array.isArray(feriadosDb) && feriadosDb.length > 0) {
          const viejoSoberania = feriadosDb.filter((f: Feriado) => f.fecha === '2026-11-20');
          if (viejoSoberania.length > 0) {
            await supabase
              .from('feriados')
              .update({ fecha: '2026-11-23', nombre: 'Día de la Soberanía Nacional (Trasladado)' })
              .eq('fecha', '2026-11-20');
          }
        }

        const anioActual = new Date().getFullYear();
        const resFeriados = reconstruirFeriadosDesdeAuditLogs({
          logs: Array.isArray(feriadosLogsDb) ? feriadosLogsDb : [],
          feriadosDb: !feriadosErr && Array.isArray(feriadosDb) ? (feriadosDb as Feriado[]) : [],
          feriadosLocales,
          anioBase: anioActual
        });

        feriadosCargados = resFeriados.feriados;
        setFeriados(feriadosCargados);
        localStorage.setItem('gym_feriados', JSON.stringify(feriadosCargados));

        if (!feriadosErr && Array.isArray(feriadosDb) && feriadosDb.length === 0 && feriadosCargados.length > 0) {
          supabase.from('feriados').upsert(feriadosCargados).then(() => {});
        }

        if (resFeriados.feriadosParaBackfill.length > 0) {
          const logsBackfill = resFeriados.feriadosParaBackfill.map(f => ({
            id: nuevoLogId(),
            usuario_email: 'admin@gimnasio.com.ar',
            accion: 'FERIADO_EDITADO',
            detalles: {
              id: f.id,
              fecha: f.fecha,
              nombre: f.nombre,
              cerrado: f.cerrado,
              horario_especial: f.horario_especial || '',
              horas_habilitadas: f.horas_habilitadas || [],
              feriado: f
            },
            creado_at: new Date().toISOString()
          }));
          supabase.from('logs_auditoria').insert(logsBackfill).then(({ error }) => {
            if (!error) {
              console.log(`✅ Feriados: ${logsBackfill.length} feriado(s) sincronizados a Supabase`);
            }
          });
        }
      } catch (err) {
        console.warn('[Supabase] Nota sincronizando feriados:', err);
      }

      // Migración: los turnos de 11:00 ya no existen en ningún día (Lunes, Martes, Miércoles, Jueves, Viernes).
      // generarTurnosIniciales dejó de crearlos, pero pueden quedar filas viejas
      // en la tabla `turnos` de Supabase. Las filtramos al cargar y las limpiamos de la base.
      const TURNOS_OBSOLETOS = ['LUNES-11:00', 'MIERCOLES-11:00', 'VIERNES-11:00', 'JUEVES-11:00', 'MARTES-11:00'];
      const localIdDeTurno = (t: any) => `${t.dia}-${t.hora.substring(0, 5)}`;
      const turnosObsoletos = dbTurnos.filter(t => TURNOS_OBSOLETOS.includes(localIdDeTurno(t)));
      if (turnosObsoletos.length > 0) {
        const uuidsObsoletos = turnosObsoletos.map(t => t.id);
        // Limpieza best-effort en Supabase (hijos primero por FK). Si falla por
        // permisos, el filtro en memoria igual los oculta de inmediato.
        supabase.from('asignaciones_turnos').delete().in('turno_id', uuidsObsoletos).then(({ error }) => {
          if (error) console.error('Error al limpiar asignaciones de turnos obsoletos (11hs):', error);
        });
        supabase.from('lista_espera_turnos').delete().in('turno_id', uuidsObsoletos).then(({ error }) => {
          if (error) console.error('Error al limpiar lista de espera de turnos obsoletos (11hs):', error);
        });
        supabase.from('turnos').delete().in('id', uuidsObsoletos).then(({ error }) => {
          if (error) console.error('Error al eliminar turnos obsoletos (11hs) en Supabase:', error);
        });
        // Filtrado en memoria: no aparecen aunque la limpieza en la base falle.
        dbTurnos = dbTurnos.filter(t => !TURNOS_OBSOLETOS.includes(localIdDeTurno(t)));
      }

      // Mapping helpers
      const getTurnoIdFromUuid = (uuid: string): string => {
        const matched = dbTurnos.find(t => t.id === uuid);
        if (!matched) return '';
        const cleanHora = matched.hora.substring(0, 5); // "07:30:00" -> "07:30"
        return `${matched.dia}-${cleanHora}`;
      };

      const hoyArg = hoyArgentina();
      const mesActual = hoyArg.slice(0, 7);
      const diaHoy = Number(hoyArg.slice(8, 10));

      // Map relation data to local Client structure — Supabase is the source of truth
      const clientList: Cliente[] = (clientesDb || []).map(c => {
        const fixedShifts = (asignacionesDb || [])
          .filter(a => a.cliente_id === c.id)
          .map(a => getTurnoIdFromUuid(a.turno_id))
          .filter(id => id !== '');

        const rawCliente: Cliente = {
          id: c.id,
          nombre: c.nombre,
          apellido: c.apellido,
          email: c.email,
          telefono: c.telefono || '',
          recibos_whatsapp_consentimiento: c.recibos_whatsapp_consentimiento === true,
          tipo: c.tipo as TipoCliente,
          estado: c.estado as EstadoCliente,
          plan_id: c.plan_id || 'p-none',
          activo: c.activo,
          deuda_acumulada: Number(c.deuda_acumulada),
          ultimo_mes_pagado: c.ultimo_mes_pagado || '',
          turnos_fijos: fixedShifts,
          exencion_cobro: (c.exencion_cobro || 'NINGUNA') as any,
          deuda_perdonada: c.deuda_perdonada != null ? Number(c.deuda_perdonada) : undefined,
          autorizado: c.autorizado ?? true,
          reservas_individuales: c.reservas_individuales || [],
          clases_suspendidas: c.clases_suspendidas || [],
          creado_at: c.creado_at,
          precio_personalizado: c.precio_personalizado != null ? Number(c.precio_personalizado) : undefined,
          dias_personalizados: c.dias_personalizados != null ? Number(c.dias_personalizados) : undefined,
          nota_plan_personalizado: c.nota_plan_personalizado || undefined,
          reposo: c.reposo || null
        };

        const calculo = calcularDeudaYEstadoCliente(rawCliente, planesList, mesActual, diaHoy);
        const ultimoMes = (calculo.esBecado || rawCliente.exencion_cobro === 'BECADO' || rawCliente.exencion_cobro === 'PERDONADO') &&
          (!rawCliente.ultimo_mes_pagado || rawCliente.ultimo_mes_pagado < mesActual)
          ? mesActual
          : rawCliente.ultimo_mes_pagado;
        return {
          ...rawCliente,
          deuda_acumulada: calculo.deuda_acumulada,
          estado: calculo.estado,
          deuda_perdonada: calculo.deuda_perdonada ?? rawCliente.deuda_perdonada,
          ultimo_mes_pagado: ultimoMes
        };
      });

      // Map relation data to local Turno structure
      const shiftList: Turno[] = dbTurnos.map(t => {
        const localId = `${t.dia}-${t.hora.substring(0, 5)}`;
        const assigned = (asignacionesDb || [])
          .filter(a => a.turno_id === t.id)
          .map(a => a.cliente_id);
        const waiting = (waitlistDb || [])
          .filter(w => w.turno_id === t.id)
          .map(w => w.cliente_id);

        return {
          id: localId,
          dia: t.dia as any,
          hora: t.hora.substring(0, 5),
          cupo_maximo: t.cupo_maximo,
          profesor: t.profesor || undefined,
          asignados_ids: assigned,
          lista_espera_ids: waiting,
          db_uuid: t.id
        };
      });

      // Sort turnos by day and time
      const orderDias = { 'LUNES': 1, 'MARTES': 2, 'MIERCOLES': 3, 'JUEVES': 4, 'VIERNES': 5 };
      shiftList.sort((a, b) => {
        const dDiff = (orderDias[a.dia] || 0) - (orderDias[b.dia] || 0);
        if (dDiff !== 0) return dDiff;
        return a.hora.localeCompare(b.hora);
      });

      const mappedPlanes: Plan[] = planesList.map(p => ({
        id: p.id,
        nombre: p.nombre,
        dias_por_semana: p.dias_por_semana,
        precio: Number(p.precio),
        creado_at: p.creado_at
      }));

      const mappedPagos: Pago[] = (pagosDb || []).map(p => {
        const c = clientList.find(cl => cl.id === p.cliente_id);
        const pagadorExt = (pagadoresExternosDb.length > 0 ? pagadoresExternosDb : pagadoresExternos).find((pe: any) => pe.id === p.cliente_id);
        const isExt = p.es_externo || (p.cliente_id ? p.cliente_id.startsWith('ext-') : true) || !c;
        const nombreCompleto = c
          ? `${c.nombre} ${c.apellido}`
          : (p.cliente_nombre_completo || pagadorExt?.nombre || 'Pagador Externo');

        return {
          id: p.id,
          cliente_id: p.cliente_id || (pagadorExt ? pagadorExt.id : 'ext-general'),
          cliente_nombre_completo: nombreCompleto,
          monto: Number(p.monto),
          medio_pago: p.medio_pago as MedioPago,
          mes_correspondiente: p.mes_correspondiente,
          hash_transaccion: p.hash_transaccion,
          destino_transferencia: p.destino_transferencia || undefined,
          registrado_por: p.registrado_por || 'admin@gimnasio.com.ar',
          fecha_pago: p.fecha_pago,
          creado_at: p.creado_at,
          es_externo: isExt,
          concepto: p.concepto || pagadorExt?.concepto || undefined
        };
      });

      const mappedRecs: RecuperoTurno[] = (recuperosDb || []).map(r => {
        const c = clientList.find(cl => cl.id === r.cliente_id);
        return {
          id: r.id,
          cliente_id: r.cliente_id,
          cliente_nombre: c ? `${c.nombre} ${c.apellido}` : 'Socio Desconocido',
          turno_original_id: getTurnoIdFromUuid(r.turno_original_id),
          fecha_inasistencia: r.fecha_inasistencia,
          turno_recupero_id: r.turno_recupero_id ? getTurnoIdFromUuid(r.turno_recupero_id) : 'PENDIENTE_DEFINICION',
          fecha_recupero: r.fecha_recupero || '',
          estado: r.estado as any,
          fecha_limite: r.fecha_limite
        };
      });

      const mappedLogs: AuditLog[] = (logsDb || []).map(l => ({
        id: l.id,
        usuario_id: l.usuario_id || '',
        usuario_email: l.usuario_email || '',
        accion: l.accion,
        detalles: l.detalles,
        creado_at: l.creado_at
      }));

      setPlanes(mappedPlanes);
      setClientes(clientList);
      setTurnos(shiftList);

      // Rescate y sincronización de pagos locales que no llegaron a subir a Supabase (ej: fallos de red o de runtime)
      const localP = localStorage.getItem('gym_pagos');
      let mergedPagos = mappedPagos;
      if (localP) {
        try {
          const localPagosList: Pago[] = JSON.parse(localP);
          const dbIds = new Set(mappedPagos.map(p => p.id));
          const pagosFaltantes = localPagosList.filter(lp => !dbIds.has(lp.id));
          if (pagosFaltantes.length > 0) {
            console.log(`[Supabase] Detectados ${pagosFaltantes.length} pagos locales no sincronizados, subiendo a Supabase...`);
            const payloadsToInsert = pagosFaltantes.map(np => {
              const item: any = {
                id: np.id,
                cliente_id: (np.es_externo || !isUuid(np.cliente_id)) ? null : np.cliente_id,
                monto: np.monto,
                medio_pago: np.medio_pago,
                mes_correspondiente: np.mes_correspondiente,
                hash_transaccion: np.hash_transaccion,
                destino_transferencia: np.destino_transferencia || null,
                fecha_pago: np.fecha_pago,
                creado_at: np.creado_at
              };
              if (np.es_externo) item.es_externo = true;
              if (np.concepto) item.concepto = np.concepto;
              if (np.cliente_nombre_completo) item.cliente_nombre_completo = np.cliente_nombre_completo;
              return item;
            });
            supabase.from('pagos').insert(payloadsToInsert).then(({ error }) => {
              if (error) console.error('[Supabase] Error al sincronizar pagos faltantes:', error.message);
              else console.log(`✅ Pagos: ${payloadsToInsert.length} pago(s) rescatado(s) y sincronizado(s) a Supabase`);
            });
            mergedPagos = [...pagosFaltantes, ...mappedPagos];
          }
        } catch (e) {
          console.warn('Error al verificar pagos locales:', e);
        }
      }

      setPagos(mergedPagos);
      localStorage.setItem('gym_pagos', JSON.stringify(mergedPagos));
      setRecuperos(mappedRecs);

      // Lista de espera por fecha: la base manda. Se mapea el uuid del turno al id
      // local ("MARTES-21:00") que usa todo el front.
      const uuidToLocal = new Map<string, string>();
      dbTurnos.forEach(t => uuidToLocal.set(t.id, `${t.dia}-${t.hora.substring(0, 5)}`));
      // Prioritarios: se guarda la clave `clienteId::turnoLocal` para consulta O(1).
      const prioritarios = new Set<string>();
      (prioritariosDb || []).forEach((p: any) => {
        const localId = uuidToLocal.get(p.turno_id);
        if (localId) prioritarios.add(clavePrioridad(p.cliente_id, localId));
      });
      setSociosPrioritarios(prioritarios);
      try {
        localStorage.setItem('gym_socios_prioritarios', JSON.stringify(Array.from(prioritarios)));
      } catch (e) { }

      const esperaFecha: WaitlistReserva[] = (esperaFechaDb || [])
        .map((w: any) => {
          const localId = uuidToLocal.get(w.turno_id);
          if (!localId) return null;
          return {
            id: w.id,
            cliente_id: w.cliente_id,
            turno_id: localId,
            fecha: typeof w.fecha === 'string' ? w.fecha.slice(0, 10) : w.fecha,
            creado_at: w.creado_at
          } as WaitlistReserva;
        })
        .filter(Boolean) as WaitlistReserva[];

      // Auto-sincronización multi-semanal: para cada socio prioritario activo,
      // asegurar que figure en la lista de espera de todas las semanas futuras de su turno
      const hoyStr = hoyArgentina();
      const filasPrioritariasFaltantes: Array<{ cliente_id: string; turno_uuid: string; turno_local: string; fecha: string }> = [];

      (prioritariosDb || []).forEach((p: any) => {
        const localId = uuidToLocal.get(p.turno_id);
        if (!localId) return;
        const cl = clientList.find(c => c.id === p.cliente_id && c.activo);
        if (!cl || cl.reposo != null) return;
        if (cl.turnos_fijos.includes(localId)) return; // Ya es fijo asignado

        const fechasFuturas = fechasFuturasDelTurno(localId, hoyStr, 6);
        fechasFuturas.forEach(f => {
          if (estaPausadoEnFecha(cl, f)) return;
          const yaTieneEspera = esperaFecha.some(w => w.cliente_id === p.cliente_id && w.turno_id === localId && w.fecha === f);
          const yaTieneReserva = (cl.reservas_individuales || []).some(r => r.turno_id === localId && r.fecha === f);
          const tieneSuspension = (cl.clases_suspendidas || []).some(s => s.turno_id === localId && s.fecha === f);
          if (!yaTieneEspera && !yaTieneReserva && !tieneSuspension) {
            const nuevaFila: WaitlistReserva = {
              id: `wl-vip-${p.cliente_id.slice(0, 8)}-${f}-${Date.now()}`,
              cliente_id: p.cliente_id,
              turno_id: localId,
              fecha: f,
              creado_at: p.creado_at || new Date().toISOString()
            };
            esperaFecha.push(nuevaFila);
            filasPrioritariasFaltantes.push({
              cliente_id: p.cliente_id,
              turno_uuid: p.turno_id,
              turno_local: localId,
              fecha: f
            });
          }
        });
      });

      // Barrido atómico de auto-promoción al cargar datos frescos desde Supabase:
      // Si algún turno de las próximas 4 semanas tiene vacante (por pausa, baja,
      // cambio de mes o semana nueva) y hay socios esperando, se promueven en una
      // sola pasada acumulativa sin depender de que alguien abra ese día o semana.
      const slotsInicio = construirSlotsConEsperaActiva({
        turnos: shiftList,
        waitlistReservas: esperaFecha,
        sociosPrioritarios: prioritarios,
        desdeStr: hoyStr,
        semanas: 4
      });
      const resPromoInicio = promoverLoteListaEspera({
        slots: slotsInicio,
        clientes: clientList,
        turnos: shiftList,
        recuperos: mappedRecs,
        waitlistReservas: esperaFecha,
        sociosPrioritarios: prioritarios,
        feriados: feriadosCargados
      });

      const clientesFinalInicio = resPromoInicio.promovidos.length > 0 ? resPromoInicio.clientes : clientList;
      const esperaFinalInicio = (resPromoInicio.promovidos.length > 0 || resPromoInicio.entradasAEliminar.length > 0)
        ? resPromoInicio.waitlistReservas
        : esperaFecha;

      const promovidosKeysInicio = new Set(
        resPromoInicio.promovidos.map(p => `${p.clienteId}__${p.turnoId}__${p.fecha}`)
      );

      const filasPrioritariasSinPromover = filasPrioritariasFaltantes.filter(
        f => !promovidosKeysInicio.has(`${f.cliente_id}__${f.turno_local}__${f.fecha}`)
      );

      if (filasPrioritariasSinPromover.length > 0 && supabase) {
        const aInsertar = filasPrioritariasSinPromover.map(f => ({
          cliente_id: f.cliente_id,
          turno_id: f.turno_uuid,
          fecha: f.fecha
        }));
        supabase.from('lista_espera_reservas')
          .upsert(aInsertar, { onConflict: 'turno_id,cliente_id,fecha' })
          .then(({ error }) => {
            if (error) console.error('Error al sincronizar espera multi-semanal de socios prioritarios en Supabase:', error);
            else console.log(`✅ Socios con prioridad: ${aInsertar.length} fila(s) multi-semanales aseguradas en Supabase`);
          });
      }

      if (resPromoInicio.promovidos.length > 0) {
        setClientes(clientesFinalInicio);
        localStorage.setItem('gym_clientes', JSON.stringify(clientesFinalInicio));

        if (supabase) {
          for (const cid of resPromoInicio.clientesModificadosIds) {
            const promovido = clientesFinalInicio.find(c => c.id === cid);
            if (promovido) {
              supabase.from('clientes')
                .update({ reservas_individuales: promovido.reservas_individuales || [] })
                .eq('id', cid)
                .then(({ error }) => {
                  if (error) console.error('Error al persistir auto-promoción inicial:', error);
                });
            }
          }
          const aBorrarEspera = [
            ...resPromoInicio.promovidos.map(p => p.waitlistEntry),
            ...resPromoInicio.entradasAEliminar
          ].filter(e => !e.id.startsWith('matriz-auto-') && !e.id.startsWith('vip-auto-'));
          for (const entry of aBorrarEspera) {
            const tObj = shiftList.find(t => t.id === entry.turno_id);
            if (tObj?.db_uuid) {
              supabase.from('lista_espera_reservas')
                .delete()
                .eq('cliente_id', entry.cliente_id)
                .eq('turno_id', tObj.db_uuid)
                .eq('fecha', entry.fecha)
                .then(({ error }) => {
                  if (error) console.error('Error al limpiar espera promovida en inicio:', error);
                });
            }
          }
          for (const promo of resPromoInicio.promovidos) {
            supabase.from('logs_auditoria').insert({
              id: nuevoLogId(),
              usuario_email: 'sistema@kaha.com.ar',
              accion: 'LISTA_ESPERA_PROMOCION_AUTO',
              detalles: {
                cliente: promo.clienteNombre,
                turno_id: promo.turnoId,
                fecha: promo.fecha,
                origen: 'barrido_inicio'
              },
              creado_at: new Date().toISOString()
            }).then(() => {});
          }
        }
        console.log(`✅ Auto-promoción inicial: ${resPromoInicio.promovidos.length} socio(s) promovido(s) automáticamente.`);
      }

      latestStateRef.current = {
        clientes: clientesFinalInicio,
        turnos: shiftList,
        recuperos: mappedRecs,
        waitlistReservas: esperaFinalInicio,
        sociosPrioritarios: prioritarios,
        feriados: feriadosCargados
      };

      setWaitlistReservas(esperaFinalInicio);
      localStorage.setItem('gym_waitlist_reservas', JSON.stringify(esperaFinalInicio));
      // Historial: unir base + local, nunca reemplazar.
      // Antes, si la base traía aunque sea 1 fila, se pisaba localStorage entero y
      // todo lo que no había llegado a subir se perdía en el refresh. Ese era el bug.
      // normalizarIdsLegacy: los logs de versiones viejas tenían id "log-<ts>-<rnd>",
      // que la columna uuid rechaza y haría fallar el backfill entero.
      const logsLocales = normalizarIdsLegacy(parsearLogsGuardados(localStorage.getItem('gym_audit_logs')));
      const logsUnidos = mergeLogs(mappedLogs, logsLocales);
      setAuditLogs(logsUnidos);
      localStorage.setItem('gym_audit_logs', JSON.stringify(logsUnidos));

      // Backfill: subir lo que está local y todavía no en la base. Corre SIEMPRE
      // (antes solo corría con la base vacía), así los inserts que fallaron se
      // reintentan solos y el historial converge entre dispositivos.
      const faltantes = logsFaltantesEnDb(logsLocales, mappedLogs);
      if (faltantes.length > 0) {
        const aSubir = faltantes.slice(0, MAX_LOGS).map(l => ({
          id: l.id,
          usuario_email: l.usuario_email || 'admin@gimnasio.com.ar',
          accion: l.accion,
          detalles: l.detalles || {},
          creado_at: l.creado_at
        }));
        // upsert por id: si alguno ya estaba, no rompe con duplicate key.
        supabase.from('logs_auditoria').upsert(aSubir, { onConflict: 'id' }).then(({ error }) => {
          if (error) console.error('Backfill de logs de auditoría falló:', error);
          else console.log(`✅ Historial: ${aSubir.length} log(s) locales subidos a Supabase`);
        });
      }

      // --- NOVEDADES: cargar de Supabase (con fallback a localStorage si la tabla no existe aún) ---
      try {
        const { data: novedadesDb, error: novedadesErr } = await supabase
          .from('novedades')
          .select('*')
          .order('creado_at', { ascending: false });

        if (novedadesErr) {
          // Tabla no existe todavía: cargar desde localStorage como fallback
          console.warn('[KAHA] Tabla novedades no encontrada en Supabase, usando localStorage:', novedadesErr.message);
          const localNov = localStorage.getItem('gym_novedades');
          const localParsed: Novedad[] = localNov ? JSON.parse(localNov) : INITIAL_NOVEDADES;
          // Limpiar de local cualquier mensaje de gracias huérfano sin socio_id
          const localNovedades = localParsed.filter(n => !(n.titulo?.includes('Gracias por tu pago') && !n.socio_id));
          setNovedades(localNovedades);
          localStorage.setItem('gym_novedades', JSON.stringify(localNovedades));
        } else {
          // Eliminar de Supabase cualquier mensaje de agradecimiento corrupto que haya quedado sin socio_id
          const corruptasIds = (novedadesDb || [])
            .filter(n => n.titulo?.includes('Gracias por tu pago') && !n.socio_id)
            .map(n => n.id);

          if (corruptasIds.length > 0) {
            supabase.from('novedades').delete().in('id', corruptasIds).then(({ error }) => {
              if (!error) console.log(`🧹 Limpiadas ${corruptasIds.length} novedades de pago huérfanas en Supabase`);
            });
          }

          const mappedNovedades: Novedad[] = (novedadesDb || [])
            .filter(n => !(n.titulo?.includes('Gracias por tu pago') && !n.socio_id))
            .map(n => ({
              id: n.id,
              titulo: n.titulo,
              contenido: n.contenido,
              fecha: n.fecha,
              categoria: n.categoria as Novedad['categoria'],
              creado_por: n.creado_por,
              destacado: n.destacado,
              socio_id: n.socio_id || undefined
            }));

          // Supabase es la fuente de verdad única para novedades: no resucitar novedades eliminadas desde localStorage
          setNovedades(mappedNovedades);
          localStorage.setItem('gym_novedades', JSON.stringify(mappedNovedades));
        }
      } catch (novErr) {
        // Error inesperado: usar localStorage
        console.warn('[KAHA] Error al cargar novedades de Supabase:', novErr);
        const localNov = localStorage.getItem('gym_novedades');
        const localParsed: Novedad[] = localNov ? JSON.parse(localNov) : INITIAL_NOVEDADES;
        const fallback: Novedad[] = localParsed.filter(n => !(n.titulo?.includes('Gracias por tu pago') && !n.socio_id));
        setNovedades(fallback);
      }

      // --- GASTOS: cargar de Supabase (con fallback a localStorage y sincronización) ---
      try {
        const { data: gastosDb, error: gastosErr } = await supabase
          .from('gastos')
          .select('*')
          .order('fecha', { ascending: false });

        if (gastosErr) {
          console.warn('[KAHA] Tabla gastos no encontrada en Supabase, usando localStorage:', gastosErr.message);
          const localG = localStorage.getItem('gym_gastos');
          const fallbackG: Gasto[] = localG ? JSON.parse(localG) : INITIAL_GASTOS;
          setGastos(fallbackG);
          localStorage.setItem('gym_gastos', JSON.stringify(fallbackG));
        } else {
          const mappedGastos: Gasto[] = (gastosDb || []).map(g => ({
            id: g.id,
            concepto: g.concepto,
            monto: Number(g.monto),
            categoria: g.categoria as Gasto['categoria'],
            efectuado_por: (g.efectuado_por as OrigenGasto) || 'EFECTIVO_CAJA',
            fecha: typeof g.fecha === 'string' ? g.fecha.slice(0, 10) : g.fecha,
            registrado_por: g.registrado_por || 'admin@gimnasio.com.ar',
            creado_at: g.creado_at
          }));

          // Deduplicación defensiva en memoria / carga:
          // Si por reintentos o ejecuciones simultáneas existen gastos con mismo concepto, monto y mes,
          // nos quedamos con uno solo y purgamos el duplicado obsoleto.
          const cleanGastos: Gasto[] = [];
          const vistosKey = new Set<string>();
          for (const g of mappedGastos) {
            const mes = (g.fecha || '').slice(0, 7);
            const conc = (g.concepto || '').trim().toLowerCase();
            const dupKey = (g.categoria === 'ALQUILER' || g.categoria === 'PROFESORES')
              ? `${g.categoria}__${conc}__${g.monto}__${mes}`
              : null;

            if (dupKey) {
              if (vistosKey.has(dupKey)) {
                console.warn(`[KAHA] Gasto duplicado omitido en carga: ${g.concepto} ($${g.monto}) id: ${g.id}`);
                if (supabase) {
                  supabase.from('gastos').delete().eq('id', g.id).then();
                }
                continue;
              }
              vistosKey.add(dupKey);
            }
            cleanGastos.push(g);
          }

          // Supabase es la fuente de verdad única para gastos: no resucitar gastos eliminados desde localStorage
          setGastos(cleanGastos);
          localStorage.setItem('gym_gastos', JSON.stringify(cleanGastos));
        }
      } catch (gErr) {
        console.warn('[KAHA] Error al cargar gastos de Supabase:', gErr);
        const localG = localStorage.getItem('gym_gastos');
        const fallback: Gasto[] = localG ? JSON.parse(localG) : INITIAL_GASTOS;
        setGastos(fallback);
        localStorage.setItem('gym_gastos', JSON.stringify(fallback));
      }

      const localGoogleUser = localStorage.getItem('gym_google_user');
      if (localGoogleUser) {
        try {
          const parsed = JSON.parse(localGoogleUser);
          if (parsed.role === 'SOCIO') {
            const matched = clientList.find(c => c.activo && c.email.toLowerCase().trim() === parsed.email.toLowerCase().trim());
            if (matched) {
              setSelectedSocioId(matched.id);
            }
          }
        } catch (e) { }
      }

      // --- PRs, WODs, Presentes y Profesores: sincronizar desde tablas dedicadas y/o logs_auditoria en Supabase ---
      try {
        const { data: syncLogsDb } = await supabase
          .from('logs_auditoria')
          .select('*')
          .or('accion.like.PR_%,accion.eq.CONTROL_ASISTENCIA_REGISTRADA,accion.eq.CONTROL_ASISTENCIA_ELIMINADA,accion.like.PROFESOR_%,accion.like.NOVEDAD_PROFESOR_%')
          .order('creado_at', { ascending: true })
          .limit(2000);

        const logsMap = new Map<string, AuditLog>();
        for (const l of logsUnidos) {
          if (l && l.id) logsMap.set(l.id, l);
        }
        for (const l of syncLogsDb || []) {
          if (l && l.id) {
            logsMap.set(l.id, {
              id: l.id,
              usuario_id: l.usuario_id || '',
              usuario_email: l.usuario_email || '',
              accion: l.accion,
              detalles: l.detalles,
              creado_at: l.creado_at
            });
          }
        }
        const todosLogsSync = Array.from(logsMap.values());

        // 0. Sincronizar Profesores y Novedades de Profesores
        const localProfsRaw = localStorage.getItem('gym_profesores');
        const localNovsProfRaw = localStorage.getItem('gym_novedades_profesores');
        const resProfesores = reconstruirProfesoresDesdeAuditLogs({
          logs: todosLogsSync,
          profesoresLocales: localProfsRaw ? JSON.parse(localProfsRaw) : DEFAULT_PROFESORES,
          novedadesLocales: localNovsProfRaw ? JSON.parse(localNovsProfRaw) : []
        });
        setProfesores(resProfesores.profesores);
        localStorage.setItem('gym_profesores', JSON.stringify(resProfesores.profesores));
        setNovedadesProfesores(resProfesores.novedadesProfesores);
        localStorage.setItem('gym_novedades_profesores', JSON.stringify(resProfesores.novedadesProfesores));

        // Si el usuario logueado actual coincide con un profesor activo (y no es ADMIN), asegurar rol PROFESOR
        if (localGoogleUser) {
          try {
            const parsedUser = JSON.parse(localGoogleUser);
            const profActivo = buscarProfesorActivoPorEmail(parsedUser?.email, resProfesores.profesores);
            if (profActivo && parsedUser.role === 'SOCIO') {
              const updatedUser = { ...parsedUser, name: profActivo.nombre || parsedUser.name, role: 'PROFESOR' as RolUsuario };
              setGoogleUser(updatedUser);
              setRolActivo('PROFESOR');
              localStorage.setItem('gym_google_user', JSON.stringify(updatedUser));
              localStorage.setItem('gym_rol_activo', 'PROFESOR');
            }
          } catch (e) {}
        }

        // 1. Sincronizar Planillas de Presentes / Asistencias (celular <-> compu)
        const localesAsistencias = leerTodasLasAsistencias();
        const resAsistencias = sincronizarAsistenciasDesdeAuditLogs({
          logs: todosLogsSync,
          locales: localesAsistencias,
          contexto: {
            turnos: shiftList,
            clientes: clientList,
            recuperos: mappedRecs,
            planes: mappedPlanes,
            mesActual
          }
        });
        reemplazarTodasLasAsistencias(resAsistencias.asistencias);

        if (resAsistencias.registrosParaBackfill.length > 0) {
          const logsAsistenciaBackfill = resAsistencias.registrosParaBackfill.map(reg => ({
            id: nuevoLogId(),
            usuario_email: reg.guardadoPor || 'admin@gimnasio.com.ar',
            accion: 'CONTROL_ASISTENCIA_REGISTRADA',
            detalles: {
              id: reg.id,
              fecha: reg.fecha,
              turno_id: reg.turnoId,
              dia: reg.dia,
              hora: reg.hora,
              profesor: reg.profesor,
              presentes: (reg.presentesIds || []).length,
              ausentes: (reg.ausentesIds || []).length,
              inscriptos: (reg.presentesIds || []).length + (reg.ausentesIds || []).length,
              presentesIds: reg.presentesIds || [],
              ausentesIds: reg.ausentesIds || [],
              walkins: reg.walkins || [],
              notas: reg.notas || undefined,
              actualizadoAt: reg.actualizadoAt,
              guardadoPor: reg.guardadoPor
            },
            creado_at: reg.actualizadoAt || new Date().toISOString()
          }));
          supabase.from('logs_auditoria').upsert(logsAsistenciaBackfill, { onConflict: 'id' }).then(({ error }) => {
            if (!error) {
              console.log(`✅ Presentes: ${logsAsistenciaBackfill.length} planilla(s) sincronizadas a Supabase`);
            }
          });
        }

        // 2. Sincronizar PRs (ejercicios y marcas RM) y WODs (rutinas y tiempos)
        const parseLocalList = <T,>(key: string, fallback: T[]): T[] => {
          try {
            const raw = localStorage.getItem(key);
            if (!raw) return fallback;
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed : fallback;
          } catch {
            return fallback;
          }
        };

        let baseEjercicios = parseLocalList<EjercicioPR>('gym_ejercicios_pr', DEFAULT_EJERCICIOS_PR);
        let baseRegistros = parseLocalList<SocioEjercicioPR>('gym_registros_pr', []);
        const baseRutinas = parseLocalList<RutinaTiempoPR>('gym_rutinas_pr', DEFAULT_RUTINAS_PR);
        const baseRegistrosRutina = parseLocalList<RegistroTiempoRutinaPR>('gym_registros_rutina_pr', []);

        // Intentar leer también las tablas dedicadas si existen en Supabase
        const [{ data: ejDb, error: ejErr }, { data: regDb, error: regErr }] = await Promise.all([
          supabase.from('ejercicios_pr').select('*').order('orden', { ascending: true }),
          supabase.from('registros_pr').select('*')
        ]);

        if (!ejErr && Array.isArray(ejDb) && ejDb.length > 0) {
          baseEjercicios = ejDb.map((e: any, idx: number) => ({
            id: e.id,
            nombre: e.nombre,
            categoria: e.categoria || 'Fuerza',
            instruccion_titulo: e.instruccion_titulo || e.nombre,
            instruccion_detalle: e.instruccion_detalle || '',
            unidad: (e.unidad as 'kg' | 'lb') || 'kg',
            orden: Number(e.orden ?? idx + 1),
            activo: e.activo !== false,
            creado_at: e.creado_at || new Date().toISOString()
          }));
        }

        if (!regErr && Array.isArray(regDb) && regDb.length > 0) {
          const mappedRegs: SocioEjercicioPR[] = regDb.map((r: any) => ({
            id: r.id,
            cliente_id: r.cliente_id,
            ejercicio_id: r.ejercicio_id,
            rm_1: r.rm_1 != null ? Number(r.rm_1) : null,
            rm_2: r.rm_2 != null ? Number(r.rm_2) : null,
            rm_3: r.rm_3 != null ? Number(r.rm_3) : null,
            rm_4: r.rm_4 != null ? Number(r.rm_4) : null,
            rm_5: r.rm_5 != null ? Number(r.rm_5) : null,
            rm_base_reps: r.rm_base_reps != null ? Number(r.rm_base_reps) as RepMaxKey : null,
            rm_base_peso: r.rm_base_peso != null ? Number(r.rm_base_peso) : null,
            historial: Array.isArray(r.historial) ? r.historial : [],
            actualizado_at: r.actualizado_at || new Date().toISOString()
          }));
          const mapComb = new Map<string, SocioEjercicioPR>();
          baseRegistros.forEach(r => mapComb.set(r.id, r));
          mappedRegs.forEach(r => mapComb.set(r.id, r));
          baseRegistros = Array.from(mapComb.values());
        }

        const resPRs = reconstruirPRsDesdeAuditLogs({
          logs: todosLogsSync,
          ejerciciosLocales: baseEjercicios,
          registrosLocales: baseRegistros,
          rutinasLocales: baseRutinas,
          registrosRutinaLocales: baseRegistrosRutina
        });

        setEjerciciosPR(resPRs.ejercicios);
        localStorage.setItem('gym_ejercicios_pr', JSON.stringify(resPRs.ejercicios));

        setRegistrosPR(resPRs.registros);
        localStorage.setItem('gym_registros_pr', JSON.stringify(resPRs.registros));

        setRutinasPR(resPRs.rutinas);
        localStorage.setItem('gym_rutinas_pr', JSON.stringify(resPRs.rutinas));

        setRegistrosRutinaPR(resPRs.registrosRutina);
        localStorage.setItem('gym_registros_rutina_pr', JSON.stringify(resPRs.registrosRutina));

        if (resPRs.registrosParaBackfill.length > 0) {
          const ejLookup = new Map<string, EjercicioPR>(resPRs.ejercicios.map(e => [e.id, e]));
          const cliLookup = new Map<string, Cliente>(clientList.map(c => [c.id, c]));
          const logsPRBackfill = resPRs.registrosParaBackfill.map(reg => {
            const ej = ejLookup.get(reg.ejercicio_id);
            const cli = cliLookup.get(reg.cliente_id);
            return {
              id: nuevoLogId(),
              usuario_email: 'admin@gimnasio.com.ar',
              accion: 'PR_SOCIO_ACTUALIZADO',
              detalles: {
                cliente_id: reg.cliente_id,
                ejercicio_id: reg.ejercicio_id,
                socio: cli ? `${cli.nombre} ${cli.apellido}` : reg.cliente_id,
                ejercicio: ej?.nombre || reg.ejercicio_id,
                rm_1: reg.rm_1,
                rm_2: reg.rm_2,
                rm_3: reg.rm_3,
                rm_4: reg.rm_4 ?? null,
                rm_5: reg.rm_5,
                rm_base_reps: reg.rm_base_reps ?? null,
                rm_base_peso: reg.rm_base_peso ?? null,
                registro: reg
              },
              creado_at: reg.actualizado_at || new Date().toISOString()
            };
          });
          supabase.from('logs_auditoria').upsert(logsPRBackfill, { onConflict: 'id' }).then(({ error }) => {
            if (!error) {
              console.log(`✅ PRs: ${logsPRBackfill.length} registro(s) locales sincronizados a Supabase`);
            }
          });
        }
      } catch (prErr) {
        console.warn('[KAHA] Error al sincronizar PRs y Presentes desde Supabase:', prErr);
      }

          console.log('✅ Sincronización exitosa desde Supabase completada');
        } catch (err) {
          console.error('❌ Error al inicializar/sincronizar Supabase:', err);
        } finally {
          setLoading(false);
        }
      };

      // Carga inicial
      useEffect(() => {
        if (supabase) {
          loadSupabaseData();
        } else {
          const localClientes = localStorage.getItem('gym_clientes');
          const localPlanes = localStorage.getItem('gym_planes');
          const localHistorial = localStorage.getItem('gym_historial_precios');
          const localTurnos = localStorage.getItem('gym_turnos');
          const localPagos = localStorage.getItem('gym_pagos');
          const localRecuperos = localStorage.getItem('gym_recuperos');
          const localLogs = localStorage.getItem('gym_audit_logs');
          const localNovedades = localStorage.getItem('gym_novedades');
          const localNotificaciones = localStorage.getItem('gym_notificaciones');
          const localGastos = localStorage.getItem('gym_gastos');
          const localProfesores = localStorage.getItem('gym_profesores');
          const localNovedadesProfesores = localStorage.getItem('gym_novedades_profesores');
          const localPagadores = localStorage.getItem('gym_pagadores_externos');

          if (localPagadores) {
            try {
              setPagadoresExternos(JSON.parse(localPagadores));
            } catch {
              setPagadoresExternos(INITIAL_PAGADORES_EXTERNOS);
            }
          } else {
            setPagadoresExternos(INITIAL_PAGADORES_EXTERNOS);
            localStorage.setItem('gym_pagadores_externos', JSON.stringify(INITIAL_PAGADORES_EXTERNOS));
          }

          let planesActivos = INITIAL_PLANES;
          if (localPlanes) {
            const parsedPlanes = JSON.parse(localPlanes);
            if (!parsedPlanes.some((p: any) => p.id === 'p-none')) {
              planesActivos = [{ id: 'p-none', nombre: 'Aún no sabe', dias_por_semana: 5, precio: 0.00, creado_at: '2026-01-10T10:00:00Z' }, ...parsedPlanes];
              setPlanes(planesActivos);
              localStorage.setItem('gym_planes', JSON.stringify(planesActivos));
            } else {
              planesActivos = parsedPlanes;
              setPlanes(planesActivos);
            }
          } else {
            setPlanes(INITIAL_PLANES);
            localStorage.setItem('gym_planes', JSON.stringify(INITIAL_PLANES));
          }

          const rawLoadedClientes: Cliente[] = localClientes ? JSON.parse(localClientes) : INITIAL_CLIENTES;
          const hoyArg = hoyArgentina();
          const mesActual = hoyArg.slice(0, 7);
          const diaHoy = Number(hoyArg.slice(8, 10));

          const turnosObsoletosGlobal = ['LUNES-11:00', 'MIERCOLES-11:00', 'VIERNES-11:00', 'JUEVES-11:00', 'MARTES-11:00'];
          let huboLimpiezaEnClientes = false;
          const clientesSincronizados = rawLoadedClientes.map(c => {
            const res = calcularDeudaYEstadoCliente(c, planesActivos, mesActual, diaHoy);
            const ultimoMes = (res.esBecado || c.exencion_cobro === 'BECADO' || c.exencion_cobro === 'PERDONADO') &&
              (!c.ultimo_mes_pagado || c.ultimo_mes_pagado < mesActual)
              ? mesActual
              : c.ultimo_mes_pagado;
            const turnosFijosLimpios = (c.turnos_fijos || []).filter(tId => !turnosObsoletosGlobal.includes(tId));
            if (turnosFijosLimpios.length !== (c.turnos_fijos || []).length) {
              huboLimpiezaEnClientes = true;
            }
            return {
              ...c,
              deuda_acumulada: res.deuda_acumulada,
              estado: res.estado,
              deuda_perdonada: res.deuda_perdonada ?? c.deuda_perdonada,
              ultimo_mes_pagado: ultimoMes,
              turnos_fijos: turnosFijosLimpios
            };
          });

          setClientes(clientesSincronizados);
          if (!localClientes || huboLimpiezaEnClientes) {
            localStorage.setItem('gym_clientes', JSON.stringify(clientesSincronizados));
          }

          if (localHistorial) setHistorialPrecios(JSON.parse(localHistorial));
          else {
            setHistorialPrecios(INITIAL_HISTORIAL_PRECIOS);
            localStorage.setItem('gym_historial_precios', JSON.stringify(INITIAL_HISTORIAL_PRECIOS));
          }

          if (localTurnos) {
            let parsedTurnos: Turno[] = JSON.parse(localTurnos);
            // Migración: eliminar turno 11:00 de todos los días (Lunes, Miércoles, Viernes, Jueves y Martes)
            const turnosA_Eliminar = ['LUNES-11:00', 'MIERCOLES-11:00', 'VIERNES-11:00', 'JUEVES-11:00', 'MARTES-11:00'];
            const turnosFiltrados = parsedTurnos.filter(t => !turnosA_Eliminar.includes(t.id));
            if (turnosFiltrados.length !== parsedTurnos.length) {
              localStorage.setItem('gym_turnos', JSON.stringify(turnosFiltrados));
              parsedTurnos = turnosFiltrados;
            }
            setTurnos(parsedTurnos);
          } else {
            const baseTurnos = generarTurnosIniciales();
            INITIAL_CLIENTES.forEach(c => {
              if (c.activo && c.tipo === 'FIJO' && c.turnos_fijos) {
                c.turnos_fijos.forEach(tId => {
                  const index = baseTurnos.findIndex(t => t.id === tId);
                  if (index !== -1) {
                    baseTurnos[index].asignados_ids.push(c.id);
                  }
                });
              }
            });
            setTurnos(baseTurnos);
            localStorage.setItem('gym_turnos', JSON.stringify(baseTurnos));
          }

          if (localPagos) {
            const parsed = JSON.parse(localPagos);
            const hasJulData = parsed.some((p: any) => p.mes_correspondiente === '2026-07');
            if (hasJulData) {
              setPagos(parsed);
            } else {
              setPagos(INITIAL_PAGOS);
              localStorage.setItem('gym_pagos', JSON.stringify(INITIAL_PAGOS));
            }
          } else {
            setPagos(INITIAL_PAGOS);
            localStorage.setItem('gym_pagos', JSON.stringify(INITIAL_PAGOS));
          }

          if (localRecuperos) setRecuperos(JSON.parse(localRecuperos));
          else {
            setRecuperos(INITIAL_RECUPEROS);
            localStorage.setItem('gym_recuperos', JSON.stringify(INITIAL_RECUPEROS));
          }

          // Parseo defensivo: un JSON.parse crudo acá tiraba y cortaba toda la carga
          // de la app si el storage quedaba a medio escribir.
          const logsGuardados = parsearLogsGuardados(localLogs);
          if (logsGuardados.length > 0) {
            setAuditLogs(mergeLogs(logsGuardados));
          } else {
            setAuditLogs(INITIAL_AUDIT_LOGS);
            localStorage.setItem('gym_audit_logs', JSON.stringify(INITIAL_AUDIT_LOGS));
          }

          if (localNovedades) {
            try {
              const parsedNov = JSON.parse(localNovedades);
              const cleanedNov = parsedNov.filter((n: any) => !(n.titulo?.includes('Gracias por tu pago') && !n.socio_id));
              setNovedades(cleanedNov);
              localStorage.setItem('gym_novedades', JSON.stringify(cleanedNov));
            } catch {
              setNovedades(INITIAL_NOVEDADES);
              localStorage.setItem('gym_novedades', JSON.stringify(INITIAL_NOVEDADES));
            }
          } else {
            setNovedades(INITIAL_NOVEDADES);
            localStorage.setItem('gym_novedades', JSON.stringify(INITIAL_NOVEDADES));
          }

          if (localNotificaciones) setNotificaciones(JSON.parse(localNotificaciones));
          else {
            setNotificaciones([]);
            localStorage.setItem('gym_notificaciones', JSON.stringify([]));
          }

          if (localGastos) {
            try {
              const parsedG = JSON.parse(localGastos);
              setGastos(parsedG);
            } catch {
              setGastos(INITIAL_GASTOS as Gasto[]);
              localStorage.setItem('gym_gastos', JSON.stringify(INITIAL_GASTOS));
            }
          } else {
            setGastos(INITIAL_GASTOS as Gasto[]);
            localStorage.setItem('gym_gastos', JSON.stringify(INITIAL_GASTOS));
          }

          if (localProfesores) setProfesores(JSON.parse(localProfesores));
          else {
            const initProfesores = [
              { id: 'prof-1', nombre: 'Juanchi', email: 'juanchi@gimnasio.com.ar', telefono: '11-3803-2652', valor_hora: 2500, activo: true },
              { id: 'prof-2', nombre: 'Rulo', email: 'rulo@gimnasio.com.ar', telefono: '11-4455-6677', valor_hora: 2500, activo: true },
              { id: 'prof-3', nombre: 'Lucas', email: 'lucas@gimnasio.com.ar', telefono: '11-8899-0011', valor_hora: 2200, activo: true },
              { id: 'prof-4', nombre: 'Denise', email: 'denise@gimnasio.com.ar', telefono: '11-7788-9900', valor_hora: 2200, activo: true }
            ];
            setProfesores(initProfesores as Profesor[]);
            localStorage.setItem('gym_profesores', JSON.stringify(initProfesores));
          }

          if (localNovedadesProfesores) setNovedadesProfesores(JSON.parse(localNovedadesProfesores));
          else {
            const hoy = new Date().toISOString().slice(0, 10);
            const initNovedadesP = [
              { id: 'nov-p-1', profesor_id: 'prof-2', fecha: hoy, turno_id: 'LUNES-08:30', tipo: 'AUSENCIA', creado_at: new Date().toISOString() }
            ];
            setNovedadesProfesores(initNovedadesP as NovedadProfesor[]);
            localStorage.setItem('gym_novedades_profesores', JSON.stringify(initNovedadesP));
          }
        }

        const localClientes = localStorage.getItem('gym_clientes');
        const localGoogleUser = localStorage.getItem('gym_google_user');
        const localRol = localStorage.getItem('gym_rol_activo');

        if (localGoogleUser) {
          try {
            const parsed = JSON.parse(localGoogleUser);
            setGoogleUser(parsed);
            setRolActivo(parsed.role);

            if (parsed.role === 'SOCIO') {
              const list = localClientes ? JSON.parse(localClientes) : INITIAL_CLIENTES;
              const matched = list.find((c: any) => c.activo && c.email.toLowerCase().trim() === parsed.email.toLowerCase().trim());
              if (matched) {
                setSelectedSocioId(matched.id);
              }
            }
          } catch (e) { }
        } else if (localRol) {
          setRolActivo(localRol as RolUsuario);
        }
      }, []);

      // Listen for storage events from other tabs to keep state synchronized in real-time
      useEffect(() => {
        const handleStorageChange = (e: StorageEvent) => {
          if (!e.newValue || !e.key || !e.key.startsWith('gym_')) return;
          try {
            const val = JSON.parse(e.newValue);
            switch (e.key) {
              case 'gym_clientes':
                setClientes(val);
                break;
              case 'gym_planes':
                setPlanes(val);
                break;
              case 'gym_historial_precios':
                setHistorialPrecios(val);
                break;
              case 'gym_turnos':
                setTurnos(val);
                break;
              case 'gym_pagos':
                setPagos(val);
                break;
              case 'gym_recuperos':
                setRecuperos(val);
                break;
              case 'gym_audit_logs':
                // Otra pestaña escribió logs: unir, no reemplazar. Si esta pestaña
                // tiene un log que la otra no vio todavía, no se pierde.
                setAuditLogs(prev => mergeLogs(Array.isArray(val) ? val : [], prev));
                break;
              case 'gym_novedades':
                setNovedades(val);
                break;
              case 'gym_notificaciones':
                setNotificaciones(val);
                break;
              case 'gym_gastos':
                setGastos(val);
                break;
              case 'gym_profesores':
                setProfesores(val);
                break;
              case 'gym_novedades_profesores':
                setNovedadesProfesores(val);
                break;
              case 'gym_google_user':
                setGoogleUser(val);
                break;
              case 'gym_rol_activo':
                setRolActivo(val);
                break;
              case 'gym_waitlist_reservas':
                setWaitlistReservas(val);
                break;
              case 'gym_feriados':
                setFeriados(val);
                break;
            }
          } catch (err) {
            console.error("Error parsing storage sync key:", e.key, err);
          }
        };

        window.addEventListener('storage', handleStorageChange);
        return () => window.removeEventListener('storage', handleStorageChange);
      }, []);

      // Sync helpers
      const saveState = (
        updatedClientes: Cliente[],
        updatedPlanes?: Plan[],
        updatedHistorial?: HistorialPrecioPlan[],
        updatedTurnos?: Turno[],
        updatedPagos?: Pago[],
        updatedRecuperos?: RecuperoTurno[],
        updatedLogs?: AuditLog[],
        updatedNovedades?: Novedad[]
      ) => {
        if (updatedClientes) {
          latestStateRef.current = { ...latestStateRef.current, clientes: updatedClientes };
          setClientes(updatedClientes);
          localStorage.setItem('gym_clientes', JSON.stringify(updatedClientes));
        }
        if (updatedPlanes) {
          setPlanes(updatedPlanes);
          localStorage.setItem('gym_planes', JSON.stringify(updatedPlanes));
        }
        if (updatedHistorial) {
          setHistorialPrecios(updatedHistorial);
          localStorage.setItem('gym_historial_precios', JSON.stringify(updatedHistorial));
        }
        if (updatedTurnos) {
          latestStateRef.current = { ...latestStateRef.current, turnos: updatedTurnos };
          setTurnos(updatedTurnos);
          localStorage.setItem('gym_turnos', JSON.stringify(updatedTurnos));
        }
        if (updatedPagos) {
          setPagos(updatedPagos);
          localStorage.setItem('gym_pagos', JSON.stringify(updatedPagos));
        }
        if (updatedRecuperos) {
          latestStateRef.current = { ...latestStateRef.current, recuperos: updatedRecuperos };
          setRecuperos(updatedRecuperos);
          localStorage.setItem('gym_recuperos', JSON.stringify(updatedRecuperos));
        }
        // OJO: `updatedLogs` se ignora a propósito. Los 31 call sites de saveState le
        // pasan el `auditLogs` del closure del render, que es una foto VIEJA: si en el
        // mismo handler ya corrió addAuditLog, escribir esa foto borraba el log recién
        // creado del state y de localStorage. addAuditLog es el único dueño del
        // historial (state + localStorage + Supabase); saveState no lo toca.
        void updatedLogs;
        if (updatedNovedades) {
          setNovedades(updatedNovedades);
          localStorage.setItem('gym_novedades', JSON.stringify(updatedNovedades));
        }
      };

      /**
       * Inserts new RecuperoTurno entries to Supabase.
       * newRecs: only the newly created recuperos (not the full list).
       * currentTurnos: the turnos array to resolve local IDs to db_uuids.
       */
      const syncRecuperosToSupabase = (newRecs: RecuperoTurno[], currentTurnos?: Turno[]) => {
        if (!supabase || !newRecs.length) return;
        const turnosList = currentTurnos || turnos;

        const getDbUuid = (localId: string): string | null => {
          if (!localId || localId === 'PENDIENTE_DEFINICION') return null;
          const t = turnosList.find(t => t.id === localId);
          return t?.db_uuid || null;
        };

        const rows = newRecs.map(r => ({
          id: r.id,
          cliente_id: r.cliente_id,
          turno_original_id: getDbUuid(r.turno_original_id),
          fecha_inasistencia: r.fecha_inasistencia,
          turno_recupero_id: getDbUuid(r.turno_recupero_id),
          fecha_recupero: r.fecha_recupero || null,
          estado: r.estado,
          fecha_limite: r.fecha_limite
        })).filter(r => r.turno_original_id !== null); // skip if we can't resolve the turno UUID

        if (rows.length === 0) return;

        supabase.from('recupero_turnos').upsert(rows, { onConflict: 'id' }).then(({ error }) => {
          if (error) console.error('Error al sincronizar recuperos en Supabase:', error);
        });
      };

      const addAuditLog = (accion: string, detalles: any, userEmail?: string) => {
        const emailToUse = userEmail || googleUser?.email || (rolActivo === 'ADMIN' ? 'admin@gimnasio.com.ar' : 'operador@gimnasio.com.ar');
        // El id se genera acá y es el MISMO en state, localStorage y Supabase.
        // Antes el id local era temporal ("log-...") y el de la base otro distinto,
        // así que al refrescar el mismo evento se veía duplicado o se perdía.
        const newLog: AuditLog = {
          id: nuevoLogId(),
          // googleUser no tiene `id` (es { email, name, picture?, role }), así que esto
          // siempre fue '' en runtime. La identidad del usuario va en usuario_email.
          usuario_id: '',
          usuario_email: emailToUse,
          accion,
          detalles: detalles || {},
          creado_at: new Date().toISOString()
        };

        // Fuente de verdad en memoria: siempre funcional, nunca desde un closure viejo.
        setAuditLogs(prev => mergeLogs([newLog], prev));

        // localStorage: se relee y se une, así no pisa lo que haya escrito otra pestaña.
        try {
          const guardados = parsearLogsGuardados(localStorage.getItem('gym_audit_logs'));
          localStorage.setItem('gym_audit_logs', JSON.stringify(mergeLogs([newLog], guardados)));
        } catch (e) { /* cuota llena o modo privado: el log igual vive en memoria y en la base */ }

        // Supabase: se manda el id y la fecha explícitos para que coincidan con lo local.
        // Si falla (sin red, error puntual), el log queda en localStorage y el próximo
        // arranque lo sube solo vía backfill. No se pierde.
        if (supabase) {
          supabase
            .from('logs_auditoria')
            .insert({
              id: newLog.id,
              usuario_email: emailToUse,
              accion,
              detalles: detalles || {},
              creado_at: newLog.creado_at
            })
            .then(({ error }) => {
              if (error) console.error('Log de auditoría no subió (se reintenta al recargar):', error);
            });
        }
      };

      const handleSetRolActivo = (rol: RolUsuario) => {
        setRolActivo(rol);
        localStorage.setItem('gym_rol_activo', rol);
        addAuditLog('SESION_ROL_CAMBIADO', { rol_anterior: rolActivo, rol_nuevo: rol });
      };

      // Fuzzy matching simple
      const isDuplicateFuzzy = (nombre: string, apellido: string, email: string, lista: Cliente[]) => {
        const cleanN = nombre.toLowerCase().trim();
        const cleanA = apellido.toLowerCase().trim();
        const cleanE = email.toLowerCase().trim();

        return lista.some(elem => {
          if (!elem.activo) return false;
          if (elem.email.toLowerCase().trim() === cleanE) return true;

          // Fuzzy simple por similitud de letras
          const nomSimil = elem.nombre.toLowerCase().trim() === cleanN && elem.apellido.toLowerCase().trim() === cleanA;
          return nomSimil;
        });
      };

      const getUuidFromTurnoId = (tId: string): string => {
        const matched = turnos.find(t => t.id === tId);
        return matched?.db_uuid || '';
      };

      const resolveTurnoUuid = async (tId: string): Promise<string | null> => {
        const matched = turnos.find(t => t.id === tId);
        if (matched?.db_uuid) return matched.db_uuid;

        if (supabase) {
          const parts = tId.split('-');
          const dia = parts[0];
          const hora = parts[1];
          if (dia && hora) {
            const horaFull = hora.length === 5 ? `${hora}:00` : hora;
            const { data } = await supabase
              .from('turnos')
              .select('id')
              .eq('dia', dia)
              .eq('hora', horaFull)
              .maybeSingle();
            if (data?.id) return data.id;
          }
        }
        return null;
      };

      // CLIENTS CRUD
      const addCliente = (clientData: Omit<Cliente, 'id' | 'creado_at' | 'deuda_acumulada' | 'ultimo_mes_pagado' | 'estado' | 'turnos_fijos' | 'activo'> & {
        tipo?: TipoCliente;
        turnos_fijos?: string[];
        deuda_acumulada?: number;
        allowDuplicate?: boolean;
        initialReservaIndividual?: { turno_id: string; fecha: string };
        // Igual que initialReservaIndividual, pero para la lista de espera cuando el
        // turno esta lleno. Va aca adentro porque agregarListaEsperaReserva busca el
        // socio en el state `clientes`, y el recien creado todavia no esta ahi.
        initialWaitlistReserva?: { turno_id: string; fecha: string };
      }) => {
        // Validar duplicados (email o nombre+apellido idénticos) salvo que allowDuplicate sea true
        if (!clientData.allowDuplicate && isDuplicateFuzzy(clientData.nombre, clientData.apellido, clientData.email, clientes)) {
          return {
            success: false,
            message: 'Ya existe un cliente activo registrado con el mismo email o mismo nombre completo (Fuzzy Matching)',
            duplicate: true
          };
        }

        const plan = planes.find(p => p.id === clientData.plan_id);
        const planPrecio = plan ? plan.precio : 0;

        const nextSeq = String(clientes.length + 1).padStart(3, '0');
        const customCode = clientData.codigo_socio?.trim() || `SOC-${nextSeq}`;

        const newClientId = crypto.randomUUID();
        const initialTurnosFijos = clientData.turnos_fijos || [];
        const initialDeuda = clientData.deuda_acumulada || 0;

        // Actualizar grilla de turnos para cada turno fijo asignado inicialmente
        let updatedTurnos = [...turnos];
        const actuallyAssignedTurnosFijos: string[] = [];
        const waitlistTurnosFijos: string[] = [];

        if (initialTurnosFijos.length > 0) {
          updatedTurnos = turnos.map(t => {
            if (initialTurnosFijos.includes(t.id)) {
              if (t.asignados_ids.length < t.cupo_maximo) {
                actuallyAssignedTurnosFijos.push(t.id);
                return { ...t, asignados_ids: [...t.asignados_ids.filter(id => id !== newClientId), newClientId] };
              } else {
                waitlistTurnosFijos.push(t.id);
                return { ...t, lista_espera_ids: [...t.lista_espera_ids.filter(id => id !== newClientId), newClientId] };
              }
            }
            return t;
          });
        }

        const initialReservas: ReservaIndividual[] = clientData.initialReservaIndividual ? [{
          id: `res-${Date.now()}`,
          turno_id: clientData.initialReservaIndividual.turno_id,
          fecha: clientData.initialReservaIndividual.fecha,
          creado_at: new Date().toISOString()
        }] : [];

        const newClient: Cliente = {
          ...clientData,
          codigo_socio: customCode,
          tipo: clientData.tipo || 'FIJO',
          exencion_cobro: clientData.exencion_cobro || 'NINGUNA',
          id: newClientId,
          estado: initialDeuda > 0 ? 'CON_DEUDA' : 'ACTIVO',
          deuda_acumulada: initialDeuda,
          ultimo_mes_pagado: new Date().toISOString().slice(0, 7), // Al día del mes de registro
          turnos_fijos: actuallyAssignedTurnosFijos,
          reservas_individuales: initialReservas,
          clases_suspendidas: [],
          activo: true,
          creado_at: new Date().toISOString(),
          autorizado: true
        };

        const updatedClientes = [newClient, ...clientes];
        saveState(updatedClientes, undefined, undefined, updatedTurnos);

        // Promesa del alta en la base. La lista de espera por fecha la espera antes de
        // insertarse, porque tiene FK a clientes.
        let esperarAltaDelSocio: Promise<unknown> = Promise.resolve();

        if (supabase) {
          const planUuid = newClient.plan_id === 'p-none' ? '00000000-0000-0000-0000-000000000000' : newClient.plan_id;
          // Persistencia ORDENADA: primero se inserta (y espera) el cliente, y solo
          // cuando su fila existe se insertan las asignaciones/lista de espera, que
          // referencian al cliente por FK. Hacerlo en paralelo (fire-and-forget)
          // provocaba que la asignación llegara antes que el cliente y la FK la
          // rechazara silenciosamente: el socio quedaba "perdido" en los turnos.
          esperarAltaDelSocio = (async () => {
            const { error: clienteError } = await supabase.from('clientes').insert({
              id: newClient.id,
              nombre: newClient.nombre,
              apellido: newClient.apellido,
              email: newClient.email,
              telefono: newClient.telefono,
              recibos_whatsapp_consentimiento: newClient.recibos_whatsapp_consentimiento === true,
              tipo: newClient.tipo,
              estado: newClient.estado,
              plan_id: planUuid,
              activo: newClient.activo,
              deuda_acumulada: newClient.deuda_acumulada,
              ultimo_mes_pagado: newClient.ultimo_mes_pagado,
              exencion_cobro: newClient.exencion_cobro,
              autorizado: newClient.autorizado,
              creado_at: newClient.creado_at,
              precio_personalizado: newClient.precio_personalizado ?? null,
              dias_personalizados: newClient.dias_personalizados ?? null,
              nota_plan_personalizado: newClient.nota_plan_personalizado ?? null,
              reservas_individuales: newClient.reservas_individuales || []
            });

            if (clienteError) {
              console.error("Error al insertar cliente en Supabase:", clienteError);
              addToast('error', 'El socio no se guardó en la base de datos. Revisá la conexión y volvé a registrarlo.');
              return; // sin cliente en la base, sus asignaciones violarían la FK
            }

            let syncFallo = false;

            // Asignaciones fijas exitosas (el cliente ya existe → sin race de FK)
            for (const tId of actuallyAssignedTurnosFijos) {
              const turnoUuid = await resolveTurnoUuid(tId);
              if (!turnoUuid) {
                syncFallo = true;
                console.warn(`No se pudo resolver el UUID del turno ${tId}; asignación no persistida en Supabase.`);
                continue;
              }
              const { error } = await supabase.from('asignaciones_turnos').insert({
                cliente_id: newClientId,
                turno_id: turnoUuid
              });
              if (error) {
                syncFallo = true;
                console.error("Error al insertar asignacion en Supabase:", error);
              }
            }

            // Turnos en lista de espera
            for (const tId of waitlistTurnosFijos) {
              const turnoUuid = await resolveTurnoUuid(tId);
              if (!turnoUuid) {
                syncFallo = true;
                console.warn(`No se pudo resolver el UUID del turno ${tId}; lista de espera no persistida en Supabase.`);
                continue;
              }
              const { error } = await supabase.from('lista_espera_turnos').insert({
                cliente_id: newClientId,
                turno_id: turnoUuid
              });
              if (error) {
                syncFallo = true;
                console.error("Error al insertar en lista de espera en Supabase:", error);
              }
            }

            if (syncFallo) {
              addToast('error', 'El socio se guardó, pero no se pudieron sincronizar todos sus turnos. Revisá y reasignalos desde "Gestionar Turnos".');
            }
          })().catch((err) => {
            console.error("Error inesperado al sincronizar el alta del socio con Supabase:", err);
            addToast('error', 'Ocurrió un error al guardar el socio en la base. Verificá que se haya registrado correctamente.');
          });
        }

        // Lista de espera para una fecha puntual (turno lleno). Se hace acá y no
        // llamando a agregarListaEsperaReserva desde afuera, porque esa función busca
        // al socio en el state `clientes` y el recién creado todavía no está: React no
        // actualizó el state dentro del mismo handler. Acá tenemos newClient a mano.
        if (clientData.initialWaitlistReserva) {
          const { turno_id, fecha } = clientData.initialWaitlistReserva;
          const nuevoEnEspera: WaitlistReserva = {
            id: `wl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            cliente_id: newClient.id,
            turno_id,
            fecha,
            creado_at: new Date().toISOString()
          };
          setWaitlistReservas(prev => {
            const yaEsta = prev.some(w => w.cliente_id === newClient.id && w.turno_id === turno_id && w.fecha === fecha);
            const next = yaEsta ? prev : [...prev, nuevoEnEspera];
            localStorage.setItem('gym_waitlist_reservas', JSON.stringify(next));
            return next;
          });
          // Se persiste DESPUES de que el socio exista en la base: lista_espera_reservas
          // tiene foreign key a clientes, y el alta del socio es asincrona. Sin esta
          // espera el insert fallaba por FK y la anotacion no quedaba guardada.
          esperarAltaDelSocio.then(() => {
            persistirEsperaEnSupabase('alta', newClient.id, turno_id, fecha);
          });
          addAuditLog('LISTA_ESPERA_RESERVA_AGREGADO', {
            cliente: `${newClient.nombre} ${newClient.apellido}`,
            turno_id,
            fecha
          });
        }

        addAuditLog('CLIENTE_CREADO', { id: newClient.id, nombre: `${newClient.nombre} ${newClient.apellido}`, tipo: newClient.tipo, turnos: actuallyAssignedTurnosFijos, lista_espera: waitlistTurnosFijos });
        // Un log propio por cada turno en espera semanal. Antes esto sólo quedaba
        // adentro de los `detalles` de CLIENTE_CREADO: el único emisor de
        // TURNO_LISTA_ESPERA_AGREGADO en todo el código era asignarClienteFijo, así
        // que un socio que entraba lleno YA en el alta no dejaba ese rastro y el
        // historial de turnos (que filtra por acción, no por texto libre) no mostraba
        // nada — parecía que nunca había pasado nada con ese turno.
        waitlistTurnosFijos.forEach(tId => {
          addAuditLog('TURNO_LISTA_ESPERA_AGREGADO', { cliente: `${newClient.nombre} ${newClient.apellido}`, turno: tId });
        });
        if (waitlistTurnosFijos.length > 0) {
          addToast('add', `Socio registrado. Quedó en lista de espera en: ${waitlistTurnosFijos.join(', ')}.`);
        } else {
          addToast('add', 'Socio registrado exitosamente.');
        }
        return { success: true, message: 'Cliente registrado exitosamente.', id: newClient.id };
      };

      const updateCliente = (id: string, updates: Partial<Cliente>, extraLogParam?: string) => {
        // Validar email único si se cambia
        if (updates.email) {
          const otroDuplicado = clientes.some(c => c.id !== id && c.activo && c.email.toLowerCase().trim() === updates.email?.toLowerCase().trim());
          if (otroDuplicado) {
            return { success: false, message: 'El correo electrónico ya se encuentra registrado por otro miembro.' };
          }
        }

        // Gestionar si cambia de plan
        let extraLog = extraLogParam || '';
        const clientePrev = clientes.find(c => c.id === id);
        if (updates.plan_id && clientePrev && clientePrev.plan_id !== updates.plan_id) {
          const pAnterior = planes.find(p => p.id === clientePrev.plan_id);
          const pNuevo = planes.find(p => p.id === updates.plan_id);
          const nombreAnt = pAnterior?.nombre || 'Sin Plan';
          const nombreNue = pNuevo?.nombre || 'Sin Plan';

          // Calcular diferencia de costo entre planes y aplicar a la deuda si no se especificó deuda explícitamente
          const diffPlan = calcularDiferenciaPlan(
            clientePrev,
            updates.plan_id,
            planes,
            updates.precio_personalizado !== undefined ? (updates.precio_personalizado ? Number(updates.precio_personalizado) : null) : undefined
          );

          if (updates.deuda_acumulada === undefined && diffPlan.diferencia > 0) {
            const baseDeuda = Number(clientePrev.deuda_acumulada || 0);
            updates.deuda_acumulada = Math.round(baseDeuda + diffPlan.diferencia);
            if (updates.deuda_acumulada > 0 && (!updates.estado || updates.estado === 'ACTIVO')) {
              updates.estado = 'CON_DEUDA';
            }
          }

          extraLog = `Cambió plan de [${nombreAnt}] a [${nombreNue}]${diffPlan.diferencia > 0 ? ` (Diferencia +$${diffPlan.diferencia.toLocaleString('es-AR')} imputada a deuda)` : ''}`;

          // Si cambia de plan y tenía turnos asignados fijos, comprobar límite de turnos si excede días por semana
          const planNuevo = planes.find(p => p.id === updates.plan_id);
          const maxDias = updates.dias_personalizados ?? clientePrev.dias_personalizados ?? (planNuevo ? planNuevo.dias_por_semana : 5);
          if (clientePrev.turnos_fijos.length > maxDias) {
            // Recortamos turnos excedentes
            updates.turnos_fijos = clientePrev.turnos_fijos.slice(0, maxDias);
            // Desasignar en los turnos
            const turnosAQuitar = clientePrev.turnos_fijos.slice(maxDias);
            const updatedTurnos = turnos.map(t => {
              if (turnosAQuitar.includes(t.id)) {
                return { ...t, asignados_ids: t.asignados_ids.filter(cid => cid !== id) };
              }
              return t;
            });
            saveState(clientes, planes, historialPrecios, updatedTurnos, pagos, recuperos, auditLogs);
          }
        }

        const updated = clientes.map(c => {
          if (c.id === id) {
            return { ...c, ...updates };
          }
          return c;
        });

        saveState(updated);

        if (supabase) {
          const allowedColumns = [
            'nombre', 'apellido', 'email', 'telefono', 'recibos_whatsapp_consentimiento', 'tipo', 'estado',
            'plan_id', 'activo', 'deuda_acumulada', 'ultimo_mes_pagado',
            'exencion_cobro', 'autorizado',
            'precio_personalizado', 'dias_personalizados', 'nota_plan_personalizado'
          ];
          const payload: any = {};
          Object.keys(updates).forEach(key => {
            if (allowedColumns.includes(key)) {
              const val = (updates as any)[key];
              payload[key] = val === undefined ? null : val;
            }
          });
          if (payload.plan_id) {
            payload.plan_id = payload.plan_id === 'p-none' ? '00000000-0000-0000-0000-000000000000' : payload.plan_id;
          }
          if (Object.keys(payload).length > 0) {
            supabase.from('clientes').update(payload).eq('id', id).then(({ error }) => {
              if (error) {
                console.error("Error al actualizar cliente en Supabase:", error);
                // Si falta la columna en Supabase (error 42703 o PGRST204), reintentar sin las columnas no existentes para guardar el resto
                if (error.code === '42703' || error.code === 'PGRST204' || error.message?.includes('precio_personalizado') || error.message?.includes('dias_personalizados') || error.message?.includes('deuda_perdonada') || error.message?.includes('recibos_whatsapp_consentimiento')) {
                  console.warn("Reintentando actualización de cliente sin campos extendidos...");
                  const safePayload = { ...payload };
                  delete safePayload.precio_personalizado;
                  delete safePayload.dias_personalizados;
                  delete safePayload.nota_plan_personalizado;
                  delete safePayload.deuda_perdonada;
                  delete safePayload.recibos_whatsapp_consentimiento;
                  if (Object.keys(safePayload).length > 0) {
                    supabase.from('clientes').update(safePayload).eq('id', id).then(({ error: retryErr }) => {
                      if (retryErr) console.error("Error en reintento de cliente en Supabase:", retryErr);
                    });
                  }
                }
              }
            });
          }
        }

        addAuditLog('CLIENTE_MODIFICADO', { id, cambiados: Object.keys(updates), nota: extraLog });
        return { success: true, message: 'Cliente actualizado exitosamente.' };
      };

      const bajaLogicaCliente = (id: string) => {
        let updatedClientes = clientes.map(c => {
          if (c.id === id) {
            // Cambiar estado a INACTIVO y poner activo = false
            return { ...c, activo: false, estado: 'INACTIVO' as EstadoCliente };
          }
          return c;
        });

        const promovidosInfo: Array<{ clienteId: string; turnoId: string; clienteNombre: string }> = [];

        // Remover al cliente de todas sus asignaciones fijas de turno y auto-promover si hay lista de espera
        const updatedTurnos = turnos.map(t => {
          const estabaEnAsignados = t.asignados_ids.includes(id);
          const filtradoAsignados = t.asignados_ids.filter(cid => cid !== id);
          let nuevaWaitlist = t.lista_espera_ids.filter(cid => cid !== id);
          let nuevosAsignados = [...filtradoAsignados];

          // Auto-promover si se liberó lugar de un asignado fijo y hay cupo libre
          if (estabaEnAsignados && nuevaWaitlist.length > 0 && nuevosAsignados.length < t.cupo_maximo) {
            const ordenada = ordenarEsperaSemanal(nuevaWaitlist, t.id, sociosPrioritarios);
            const promovidoId = ordenada[0];
            nuevosAsignados.push(promovidoId);
            nuevaWaitlist = nuevaWaitlist.filter(cid => cid !== promovidoId);

            const promCli = updatedClientes.find(c => c.id === promovidoId);
            promovidosInfo.push({
              clienteId: promovidoId,
              turnoId: t.id,
              clienteNombre: promCli ? `${promCli.nombre} ${promCli.apellido}` : 'Socio'
            });
          }

          return {
            ...t,
            asignados_ids: nuevosAsignados,
            lista_espera_ids: nuevaWaitlist,
          };
        });

        if (promovidosInfo.length > 0) {
          updatedClientes = updatedClientes.map(c => {
            const promos = promovidosInfo.filter(p => p.clienteId === c.id);
            if (promos.length > 0) {
              const newTurnosFijos = [...c.turnos_fijos];
              promos.forEach(p => {
                if (!newTurnosFijos.includes(p.turnoId)) {
                  newTurnosFijos.push(p.turnoId);
                }
              });
              return {
                ...c,
                tipo: 'FIJO' as TipoCliente,
                turnos_fijos: newTurnosFijos
              };
            }
            return c;
          });
        }

        // Espera por fecha y prioridad VIP: se limpian también, sino quedan filas
        // huérfanas apuntando a un socio inactivo. La de espera por fecha además
        // podía disparar la recursión de procesarPromocionListaEspera si alguien
        // quedaba de baja mientras esperaba un cupo puntual.
        const updatedWaitlistReservas = waitlistReservas.filter(w => w.cliente_id !== id);
        const clavePrefijo = `${id}::`;
        const updatedSociosPrioritarios = new Set(
          Array.from(sociosPrioritarios).filter(clave => !clave.startsWith(clavePrefijo))
        );

        saveState(updatedClientes, planes, historialPrecios, updatedTurnos, pagos, recuperos, auditLogs);
        setWaitlistReservas(updatedWaitlistReservas);
        localStorage.setItem('gym_waitlist_reservas', JSON.stringify(updatedWaitlistReservas));
        setSociosPrioritarios(updatedSociosPrioritarios);

        if (supabase) {
          supabase.from('clientes').update({ activo: false, estado: 'INACTIVO' }).eq('id', id).then(({ error }) => {
            if (error) console.error("Error al dar de baja lógica en Supabase:", error);
          });
          supabase.from('asignaciones_turnos').delete().eq('cliente_id', id).then(({ error }) => {
            if (error) console.error("Error al remover asignaciones fijas en Supabase:", error);
          });
          supabase.from('lista_espera_turnos').delete().eq('cliente_id', id).then(({ error }) => {
            if (error) console.error("Error al remover lista de espera en Supabase:", error);
          });
          supabase.from('lista_espera_reservas').delete().eq('cliente_id', id).then(({ error }) => {
            if (error) console.error("Error al remover espera por fecha en Supabase:", error);
          });
          supabase.from('socios_prioritarios').delete().eq('cliente_id', id).then(({ error }) => {
            if (error) console.error("Error al remover prioridad VIP en Supabase:", error);
          });

          if (promovidosInfo.length > 0) {
            promovidosInfo.forEach(({ clienteId: promId, turnoId: tId, clienteNombre }) => {
              resolveTurnoUuid(tId).then((turnoUuid) => {
                if (!turnoUuid) return;
                supabase.from('lista_espera_turnos').delete()
                  .eq('cliente_id', promId).eq('turno_id', turnoUuid)
                  .then(({ error }) => { if (error) console.error('Error al remover de lista espera en Supabase:', error); });
                supabase.from('asignaciones_turnos').insert({ cliente_id: promId, turno_id: turnoUuid })
                  .then(({ error }) => { if (error) console.error('Error al promover a asignados en Supabase:', error); });
              });
              notificarAltaWaitlist(promId, tId);
              addAuditLog('LISTA_ESPERA_PROMOCION_AUTO', {
                cliente_id: promId,
                cliente_nombre: clienteNombre,
                turno_id: tId,
                motivo: 'Cupo liberado por baja de socio'
              });
              addToast('success', `¡Cupo liberado! Se promovió automáticamente a ${clienteNombre}.`);
            });
          }
        }

        const c = clientes.find(cl => cl.id === id);
        addAuditLog('CLIENTE_BAJA', { id, nombre: c ? `${c.nombre} ${c.apellido}` : '' });
        addToast('delete', 'Socio dado de baja exitosamente.');
      };

      /**
       * Poner en reposo: congelar la cuenta en vez de borrarla.
       *
       * Hace lo que hoy el admin hace a mano (sacarlo de los turnos, sacarlo de la
       * lista de deudores) pero sin borrar la ficha: queda 6 meses por si vuelve.
       *
       * La deuda que ya tenía NO se toca. Reposo congela, no perdona: mientras esté
       * en reposo no se le suma cuota ni le llegan avisos, pero el número queda
       * registrado. Para perdonarla existe "perdonar deuda", que lo deja auditado.
       */
      const ponerEnReposo = (id: string, motivo?: string) => {
        const cliente = clientes.find(c => c.id === id);
        if (!cliente) return;

        const hoy = hoyArgentina();
        const turnosQueTenia = turnos
          .filter(t => t.asignados_ids.includes(id))
          .map(t => t.id);

        const datosReposo = iniciarReposo(hoy, motivo, turnosQueTenia);

        let updatedClientes = clientes.map(c =>
          c.id === id
            ? { ...c, activo: false, estado: 'INACTIVO' as EstadoCliente, turnos_fijos: [], reposo: datosReposo }
            : c
        );

        // Libera los turnos y promueve de la espera igual que una baja: el lugar
        // físico queda disponible desde hoy, no dentro de 6 meses.
        const promovidosInfo: Array<{ clienteId: string; turnoId: string; clienteNombre: string }> = [];
        const updatedTurnos = turnos.map(t => {
          const estabaEnAsignados = t.asignados_ids.includes(id);
          const filtradoAsignados = t.asignados_ids.filter(cid => cid !== id);
          let nuevaWaitlist = t.lista_espera_ids.filter(cid => cid !== id);
          let nuevosAsignados = [...filtradoAsignados];

          if (estabaEnAsignados && nuevaWaitlist.length > 0 && nuevosAsignados.length < t.cupo_maximo) {
            const ordenada = ordenarEsperaSemanal(nuevaWaitlist, t.id, sociosPrioritarios);
            const promovidoId = ordenada[0];
            nuevosAsignados.push(promovidoId);
            nuevaWaitlist = nuevaWaitlist.filter(cid => cid !== promovidoId);
            const promCli = updatedClientes.find(c => c.id === promovidoId);
            promovidosInfo.push({
              clienteId: promovidoId,
              turnoId: t.id,
              clienteNombre: promCli ? `${promCli.nombre} ${promCli.apellido}` : 'Socio'
            });
          }

          return { ...t, asignados_ids: nuevosAsignados, lista_espera_ids: nuevaWaitlist };
        });

        if (promovidosInfo.length > 0) {
          updatedClientes = updatedClientes.map(c => {
            const promos = promovidosInfo.filter(p => p.clienteId === c.id);
            if (promos.length === 0) return c;
            const newTurnosFijos = [...c.turnos_fijos];
            promos.forEach(p => { if (!newTurnosFijos.includes(p.turnoId)) newTurnosFijos.push(p.turnoId); });
            return { ...c, tipo: 'FIJO' as TipoCliente, turnos_fijos: newTurnosFijos };
          });
        }

        const updatedWaitlistReservas = waitlistReservas.filter(w => w.cliente_id !== id);

        saveState(updatedClientes, planes, historialPrecios, updatedTurnos, pagos, recuperos, auditLogs);
        setWaitlistReservas(updatedWaitlistReservas);
        localStorage.setItem('gym_waitlist_reservas', JSON.stringify(updatedWaitlistReservas));

        if (supabase) {
          supabase.from('clientes')
            .update({ activo: false, estado: 'INACTIVO', reposo: datosReposo })
            .eq('id', id)
            .then(({ error }) => {
              if (error) {
                console.error('Error al poner en reposo en Supabase:', error);
                addToast('error', 'El reposo no se guardó en la base. Reintentá.');
              }
            });
          supabase.from('asignaciones_turnos').delete().eq('cliente_id', id).then(({ error }) => {
            if (error) console.error('Error al liberar turnos por reposo:', error);
          });
          supabase.from('lista_espera_turnos').delete().eq('cliente_id', id).then(({ error }) => {
            if (error) console.error('Error al limpiar espera semanal por reposo:', error);
          });
          supabase.from('lista_espera_reservas').delete().eq('cliente_id', id).then(({ error }) => {
            if (error) console.error('Error al limpiar espera por fecha en reposo:', error);
          });

          promovidosInfo.forEach(({ clienteId: promId, turnoId: tId, clienteNombre }) => {
            resolveTurnoUuid(tId).then((turnoUuid) => {
              if (!turnoUuid) return;
              supabase.from('lista_espera_turnos').delete()
                .eq('cliente_id', promId).eq('turno_id', turnoUuid)
                .then(({ error }) => { if (error) console.error('Error al remover de espera tras reposo:', error); });
              supabase.from('asignaciones_turnos').insert({ cliente_id: promId, turno_id: turnoUuid })
                .then(({ error }) => { if (error) console.error('Error al promover tras reposo:', error); });
            });
            notificarAltaWaitlist(promId, tId);
            addAuditLog('LISTA_ESPERA_PROMOCION_AUTO', {
              cliente_id: promId,
              cliente_nombre: clienteNombre,
              turno_id: tId,
              motivo: 'Cupo liberado por reposo de socio'
            });
            addToast('success', `¡Cupo liberado! Se promovió automáticamente a ${clienteNombre}.`);
          });
        }

        addAuditLog('SOCIO_EN_REPOSO', {
          cliente_id: id,
          cliente: `${cliente.nombre} ${cliente.apellido}`,
          desde: datosReposo.desde,
          hasta: datosReposo.hasta,
          motivo: motivo || undefined,
          turnos_liberados: turnosQueTenia,
          deuda_congelada: cliente.deuda_acumulada || 0
        });
        addToast('success', `${cliente.nombre} queda en reposo hasta el ${datosReposo.hasta}. La ficha no se borra.`);
      };

      /**
       * Volver del reposo: reactiva la ficha tal cual estaba.
       * No devuelve los turnos automáticamente porque en 6 meses lo más probable es
       * que los haya tomado otro; el admin se los reasigna desde la grilla.
       */
      const sacarDeReposo = (id: string) => {
        const cliente = clientes.find(c => c.id === id);
        if (!cliente) return;

        const turnosQueTenia = cliente.reposo?.turnos_liberados || [];

        const updatedClientes = clientes.map(c =>
          c.id === id
            ? { ...c, activo: true, estado: (c.deuda_acumulada > 0 ? 'CON_DEUDA' : 'ACTIVO') as EstadoCliente, reposo: null }
            : c
        );

        saveState(updatedClientes);

        if (supabase) {
          supabase.from('clientes')
            .update({
              activo: true,
              estado: cliente.deuda_acumulada > 0 ? 'CON_DEUDA' : 'ACTIVO',
              reposo: null
            })
            .eq('id', id)
            .then(({ error }) => {
              if (error) {
                console.error('Error al reactivar del reposo en Supabase:', error);
                addToast('error', 'La reactivación no se guardó en la base. Reintentá.');
              }
            });
        }

        addAuditLog('SOCIO_VUELVE_DE_REPOSO', {
          cliente_id: id,
          cliente: `${cliente.nombre} ${cliente.apellido}`,
          turnos_que_tenia: turnosQueTenia
        });
        addToast('success',
          turnosQueTenia.length > 0
            ? `${cliente.nombre} vuelve. Tenía: ${turnosQueTenia.join(', ')}. Reasignale los turnos desde la grilla.`
            : `${cliente.nombre} vuelve a estar activo.`
        );
      };

      const altaCliente = (id: string) => {
        const hoyArg = hoyArgentina();
        const mesActual = hoyArg.slice(0, 7);

        const updatedClientes = clientes.map(c => {
          if (c.id === id) {
            const nuevoUltimoMes = (!c.ultimo_mes_pagado || c.ultimo_mes_pagado < mesActual) ? mesActual : c.ultimo_mes_pagado;
            return {
              ...c,
              activo: true,
              estado: 'ACTIVO' as EstadoCliente,
              deuda_acumulada: 0,
              ultimo_mes_pagado: nuevoUltimoMes
            };
          }
          return c;
        });

        saveState(updatedClientes);

        if (supabase) {
          const c = updatedClientes.find(cl => cl.id === id);
          supabase.from('clientes').update({
            activo: true,
            estado: 'ACTIVO',
            deuda_acumulada: 0,
            ultimo_mes_pagado: c?.ultimo_mes_pagado || mesActual
          }).eq('id', id).then(({ error }) => {
            if (error) console.error("Error al dar de alta en Supabase:", error);
          });
        }

        const c = clientes.find(cl => cl.id === id);
        addAuditLog('CLIENTE_ALTA', { id, nombre: c ? `${c.nombre} ${c.apellido}` : '' });
        addToast('add', 'Socio dado de alta y regularizado exitosamente.');
      };

      const bajaClasesSocio = (
        clienteId: string,
        clases: { turno_id: string; fecha: string }[],
        opciones?: { esBajaTemporal?: boolean; exencionCobro?: 'SUSPENDIDO' | 'POSTERGADO' | 'NINGUNA' }
      ) => {
        const cliente = clientes.find(c => c.id === clienteId);
        if (!cliente) return { success: false, message: 'Cliente no encontrado.' };

        const nuevasSuspensiones: ClaseSuspendida[] = [];
        const localRecs = [...recuperos];
        const newlyCreatedRecs: RecuperoTurno[] = [];
        let canceladasCount = 0;

        clases.forEach(({ turno_id, fecha }) => {
          const alreadySuspended = (cliente.clases_suspendidas || []).some(s => s.turno_id === turno_id && s.fecha === fecha);
          if (!alreadySuspended) {
            nuevasSuspensiones.push({
              turno_id,
              fecha,
              reintegrado: true,
              creado_at: new Date().toISOString()
            });

            // Generar ticket de recupero
            const expDate = new Date(fecha);
            expDate.setDate(expDate.getDate() + 30);
            const expDateStr = expDate.toISOString().slice(0, 10);

            const newRec: RecuperoTurno = {
              id: `rec-${Date.now()}-${canceladasCount}`,
              cliente_id: clienteId,
              cliente_nombre: `${cliente.nombre} ${cliente.apellido}`,
              turno_original_id: turno_id,
              fecha_inasistencia: fecha,
              turno_recupero_id: 'PENDIENTE_DEFINICION',
              fecha_recupero: '',
              estado: 'PENDIENTE',
              fecha_limite: expDateStr
            };
            localRecs.push(newRec);
            newlyCreatedRecs.push(newRec);
            canceladasCount++;
          }
        });

        const updatedClientes = clientes.map(c => {
          if (c.id === clienteId) {
            const canceledKeys = new Set(clases.map(cl => `${cl.turno_id}_${cl.fecha}`));
            const filteredReservas = (c.reservas_individuales || []).filter(
              r => !canceledKeys.has(`${r.turno_id}_${r.fecha}`)
            );

            return {
              ...c,
              exencion_cobro: opciones?.esBajaTemporal ? (opciones.exencionCobro || 'SUSPENDIDO') : c.exencion_cobro,
              reservas_individuales: filteredReservas,
              clases_suspendidas: [...(c.clases_suspendidas || []), ...nuevasSuspensiones]
            };
          }
          return c;
        });

        const finalClientes = procesarPromocionLote(
          clases.map(cl => ({ turnoId: cl.turno_id, fecha: cl.fecha, excludeClienteId: clienteId })),
          { currentClientes: updatedClientes, currentRecuperos: localRecs, skipClientesStateUpdate: true }
        );

        saveState(finalClientes, planes, historialPrecios, turnos, pagos, localRecs, auditLogs, novedades);
        syncRecuperosToSupabase(newlyCreatedRecs);

        // Sync updated client to Supabase
        if (supabase) {
          const targetClient = finalClientes.find(c => c.id === clienteId);
          if (targetClient) {
            supabase.from('clientes').update({
              reservas_individuales: targetClient.reservas_individuales || [],
              clases_suspendidas: targetClient.clases_suspendidas || []
            }).eq('id', clienteId).then(({ error }) => {
              if (error) console.error('Error al sincronizar baja clases en Supabase:', error);
            });
          }
        }

        addAuditLog('CLIENTE_BAJA_CLASES_MES', {
          cliente: `${cliente.nombre} ${cliente.apellido}`,
          clases_dadas_de_baja: canceladasCount,
          baja_temporal: !!opciones?.esBajaTemporal
        });
        addToast('delete', `Se dieron de baja ${canceladasCount} clase(s) del socio.`);

        return {
          success: true,
          message: `Se registraron de baja ${canceladasCount} clase(s) exitosamente${opciones?.esBajaTemporal ? ' y se aplicó suspensión temporal' : ''}.`
        };
      };

      const autorizarCliente = (id: string, planId?: string, tipo?: TipoCliente) => {
        const matched = clientes.find(c => c.id === id);
        if (!matched) return { success: false, message: 'Cliente no encontrado.' };

        const finalPlanId = planId || matched.plan_id || 'p-none';
        const finalTipo = tipo || 'FIJO';

        const updatedClientes = clientes.map(c => {
          if (c.id === id) {
            return { ...c, autorizado: true, plan_id: finalPlanId, tipo: finalTipo };
          }
          return c;
        });

        saveState(updatedClientes, planes, historialPrecios, turnos, pagos, recuperos, auditLogs);

        if (supabase) {
          supabase.from('clientes').update({
            autorizado: true,
            plan_id: finalPlanId === 'p-none' ? '00000000-0000-0000-0000-000000000000' : finalPlanId,
            tipo: finalTipo
          }).eq('id', id).then(({ error }) => {
            if (error) console.error("Error al autorizar cliente en Supabase:", error);
          });
        }

        addAuditLog('CLIENTE_AUTORIZADO', { id, nombre: `${matched.nombre} ${matched.apellido}`, email: matched.email });
        addToast('success', 'Socio autorizado exitosamente.');
        return { success: true, message: 'Cliente autorizado exitosamente.' };
      };

      const eliminarCliente = (id: string) => {
        let updatedClientes = clientes.filter(c => c.id !== id);

        const promovidosInfo: Array<{ clienteId: string; turnoId: string; clienteNombre: string }> = [];

        // Desasignar de todos los turnos fijos y variables y auto-promover si hay lista de espera
        const updatedTurnos = turnos.map(t => {
          const estabaEnAsignados = t.asignados_ids.includes(id);
          const filtradoAsignados = t.asignados_ids.filter(cid => cid !== id);
          let nuevaWaitlist = t.lista_espera_ids.filter(cid => cid !== id);
          let nuevosAsignados = [...filtradoAsignados];

          // Auto-promover si se liberó lugar de un asignado fijo y hay cupo libre
          if (estabaEnAsignados && nuevaWaitlist.length > 0 && nuevosAsignados.length < t.cupo_maximo) {
            const ordenada = ordenarEsperaSemanal(nuevaWaitlist, t.id, sociosPrioritarios);
            const promovidoId = ordenada[0];
            nuevosAsignados.push(promovidoId);
            nuevaWaitlist = nuevaWaitlist.filter(cid => cid !== promovidoId);

            const promCli = updatedClientes.find(c => c.id === promovidoId);
            promovidosInfo.push({
              clienteId: promovidoId,
              turnoId: t.id,
              clienteNombre: promCli ? `${promCli.nombre} ${promCli.apellido}` : 'Socio'
            });
          }

          return {
            ...t,
            asignados_ids: nuevosAsignados,
            lista_espera_ids: nuevaWaitlist
          };
        });

        if (promovidosInfo.length > 0) {
          updatedClientes = updatedClientes.map(c => {
            const promos = promovidosInfo.filter(p => p.clienteId === c.id);
            if (promos.length > 0) {
              const newTurnosFijos = [...c.turnos_fijos];
              promos.forEach(p => {
                if (!newTurnosFijos.includes(p.turnoId)) {
                  newTurnosFijos.push(p.turnoId);
                }
              });
              return {
                ...c,
                tipo: 'FIJO' as TipoCliente,
                turnos_fijos: newTurnosFijos
              };
            }
            return c;
          });
        }

        // En la base, socios_prioritarios y lista_espera_reservas tienen
        // ON DELETE CASCADE por cliente_id: al borrar la fila de clientes se limpian
        // solas. El estado LOCAL no tiene ese cascade, así que se limpia a mano para
        // no dejar al socio eliminado colgado en memoria hasta el próximo reload.
        const updatedWaitlistReservas = waitlistReservas.filter(w => w.cliente_id !== id);
        const clavePrefijo = `${id}::`;
        const updatedSociosPrioritarios = new Set(
          Array.from(sociosPrioritarios).filter(clave => !clave.startsWith(clavePrefijo))
        );

        saveState(updatedClientes, planes, historialPrecios, updatedTurnos, pagos, recuperos, auditLogs);
        setWaitlistReservas(updatedWaitlistReservas);
        localStorage.setItem('gym_waitlist_reservas', JSON.stringify(updatedWaitlistReservas));
        setSociosPrioritarios(updatedSociosPrioritarios);

        if (supabase) {
          supabase.from('clientes').delete().eq('id', id).then(({ error }) => {
            if (error) console.error("Error al eliminar cliente de Supabase:", error);
          });
          supabase.from('asignaciones_turnos').delete().eq('cliente_id', id).then(({ error }) => {
            if (error) console.error("Error al remover asignaciones fijas en Supabase:", error);
          });

          if (promovidosInfo.length > 0) {
            promovidosInfo.forEach(({ clienteId: promId, turnoId: tId, clienteNombre }) => {
              resolveTurnoUuid(tId).then((turnoUuid) => {
                if (!turnoUuid) return;
                supabase.from('lista_espera_turnos').delete()
                  .eq('cliente_id', promId).eq('turno_id', turnoUuid)
                  .then(({ error }) => { if (error) console.error('Error al remover de lista espera en Supabase:', error); });
                supabase.from('asignaciones_turnos').insert({ cliente_id: promId, turno_id: turnoUuid })
                  .then(({ error }) => { if (error) console.error('Error al promover a asignados en Supabase:', error); });
              });
              notificarAltaWaitlist(promId, tId);
              addAuditLog('LISTA_ESPERA_PROMOCION_AUTO', {
                cliente_id: promId,
                cliente_nombre: clienteNombre,
                turno_id: tId,
                motivo: 'Cupo liberado por eliminación de socio'
              });
              addToast('success', `¡Cupo liberado! Se promovió automáticamente a ${clienteNombre}.`);
            });
          }
        }

        const c = clientes.find(cl => cl.id === id);
        addAuditLog('CLIENTE_ELIMINADO_PERMANENTE', { id, nombre: c ? `${c.nombre} ${c.apellido}` : '' });
        addToast('delete', 'Socio eliminado permanentemente.');
      };

      const perdonarDeudaSocio = (clienteId: string, userEmail?: string) => {
        const cli = clientes.find(c => c.id === clienteId);
        if (!cli) return { success: false, message: 'Socio no encontrado' };

        const plan = planes.find(p => p.id === cli.plan_id);
        const cuota = cli.precio_personalizado != null ? Number(cli.precio_personalizado) : (plan ? Number(plan.precio) : 0);
        const montoPerdonado = cli.deuda_acumulada > 0 ? cli.deuda_acumulada : cuota;
        const mesActual = hoyArgentina().slice(0, 7);

        updateCliente(clienteId, {
          deuda_acumulada: 0,
          exencion_cobro: 'NINGUNA',
          deuda_perdonada: montoPerdonado,
          ultimo_mes_pagado: mesActual,
          estado: 'ACTIVO'
        }, `Deuda perdonada para ${mesActual} ($${montoPerdonado.toLocaleString('es-AR')})`);

        if (supabase) {
          supabase.from('clientes').update({
            deuda_acumulada: 0,
            exencion_cobro: 'NINGUNA',
            ultimo_mes_pagado: mesActual,
            estado: 'ACTIVO'
          }).eq('id', clienteId).then(({ error }) => {
            if (error) console.error("Error al persistir perdón de deuda en Supabase:", error);
          });
        }

        addAuditLog('DEUDA_PERDONADA', {
          cliente_id: clienteId,
          cliente_nombre: `${cli.nombre} ${cli.apellido}`,
          monto_perdonado: montoPerdonado,
          mes: mesActual,
          fecha: new Date().toISOString()
        }, userEmail);

        addToast('success', `Se perdonó la deuda de ${cli.nombre} ${cli.apellido}.`);
        return { success: true, message: `Deuda perdonada a ${cli.nombre} ${cli.apellido}.` };
      };

      const revertirPerdonDeuda = (clienteId: string, userEmail?: string) => {
        const cli = clientes.find(c => c.id === clienteId);
        if (!cli) return { success: false, message: 'Socio no encontrado' };

        const plan = planes.find(p => p.id === cli.plan_id);
        const cuota = cli.precio_personalizado != null ? Number(cli.precio_personalizado) : (plan ? Number(plan.precio) : 0);
        const montoRestaurado = cli.deuda_perdonada && cli.deuda_perdonada > 0 ? cli.deuda_perdonada : (cli.deuda_acumulada > 0 ? cli.deuda_acumulada : cuota);

        updateCliente(clienteId, {
          deuda_acumulada: montoRestaurado,
          exencion_cobro: 'NINGUNA',
          deuda_perdonada: undefined,
          estado: 'MOROSO'
        }, `Exención/prórroga retirada. Deuda restablecida en $${montoRestaurado.toLocaleString('es-AR')}`);

        if (supabase) {
          supabase.from('clientes').update({
            deuda_acumulada: montoRestaurado,
            exencion_cobro: 'NINGUNA',
            estado: 'MOROSO'
          }).eq('id', clienteId).then(({ error }) => {
            if (error) console.error("Error al persistir revocación de exención en Supabase:", error);
          });
        }

        addAuditLog('EXENCION_REVOCADA', {
          cliente_id: clienteId,
          cliente_nombre: `${cli.nombre} ${cli.apellido}`,
          monto_deuda_restablecido: montoRestaurado,
          fecha: new Date().toISOString()
        }, userEmail);

        addToast('success', `Se restableció la condición normal a ${cli.nombre} ${cli.apellido}. Deuda: $${montoRestaurado.toLocaleString('es-AR')}.`);
        return { success: true, message: `Condición normal restablecida a ${cli.nombre} ${cli.apellido}.` };
      };

      const prorrogarDeudaSocio = (clienteId: string, userEmail?: string) => {
        const cli = clientes.find(c => c.id === clienteId);
        if (!cli) return { success: false, message: 'Socio no encontrado' };

        updateCliente(clienteId, {
          exencion_cobro: 'POSTERGADO',
          estado: 'ACTIVO'
        }, 'Prórroga de deuda otorgada por 1 semana');

        if (supabase) {
          supabase.from('clientes').update({
            exencion_cobro: 'POSTERGADO',
            estado: 'ACTIVO'
          }).eq('id', clienteId).then(({ error }) => {
            if (error) console.error("Error al persistir prórroga en Supabase:", error);
          });
        }

        addAuditLog('DEUDA_PRORROGADA_1_SEMANA', {
          cliente_id: clienteId,
          cliente_nombre: `${cli.nombre} ${cli.apellido}`,
          fecha: new Date().toISOString()
        }, userEmail);

        addToast('success', `Se prorrogó la deuda 1 semana a ${cli.nombre} ${cli.apellido}. Turnos fijos conservados.`);
        return { success: true, message: `Prórroga de 1 semana otorgada a ${cli.nombre} ${cli.apellido}.` };
      };

      const pausarSocio = (clienteId: string, userEmail?: string, mesPausa?: string) => {
        const cli = clientes.find(c => c.id === clienteId);
        if (!cli) return { success: false, message: 'Socio no encontrado' };

        const mes = mesPausa || hoyArgentina().slice(0, 7);
        const nuevaNota = generarNotaPausa(mes, cli.nota_plan_personalizado);

        updateCliente(clienteId, {
          exencion_cobro: 'SUSPENDIDO',
          estado: 'ACTIVO',
          nota_plan_personalizado: nuevaNota
        }, `Membresía pausada para el mes ${mes} (cupos liberados en Turnera, lugar reservado en Matriz)`);

        if (supabase) {
          supabase.from('clientes').update({
            exencion_cobro: 'SUSPENDIDO',
            estado: 'ACTIVO',
            nota_plan_personalizado: nuevaNota
          }).eq('id', clienteId).then(({ error }) => {
            if (error) console.error("Error al persistir pausa de socio en Supabase:", error);
          });
        }

        // Promover automáticamente a quienes esperan en los turnos fijos que acaba de liberar
        if (cli.turnos_fijos && cli.turnos_fijos.length > 0) {
          const clientesConPausa = latestStateRef.current.clientes.map(c =>
            c.id === clienteId
              ? { ...c, exencion_cobro: 'SUSPENDIDO' as const, estado: 'ACTIVO' as EstadoCliente, nota_plan_personalizado: nuevaNota }
              : c
          );
          const slotsLiberados = construirSlotsConEsperaActiva({
            turnos: latestStateRef.current.turnos,
            waitlistReservas: latestStateRef.current.waitlistReservas,
            sociosPrioritarios: latestStateRef.current.sociosPrioritarios,
            desdeStr: hoyArgentina(),
            semanas: 4,
            soloTurnoIds: cli.turnos_fijos
          }).map(s => ({ ...s, excludeClienteId: clienteId }));

          if (slotsLiberados.length > 0) {
            procesarPromocionLote(slotsLiberados, { currentClientes: clientesConPausa });
          }
        }

        addAuditLog('SOCIO_PAUSADO', {
          cliente_id: clienteId,
          cliente_nombre: `${cli.nombre} ${cli.apellido}`,
          mes_pausa: mes,
          fecha: new Date().toISOString()
        }, userEmail);

        addToast('success', `Se pausó la membresía de ${cli.nombre} ${cli.apellido} para ${mes}. Turnera liberada y Matriz conservada.`);
        return { success: true, message: `Socio pausado: ${cli.nombre} ${cli.apellido}.` };
      };

      const retomarSocioPausado = (clienteId: string, userEmail?: string) => {
        const cli = clientes.find(c => c.id === clienteId);
        if (!cli) return { success: false, message: 'Socio no encontrado' };

        const limpiaNota = removerNotaPausa(cli.nota_plan_personalizado);

        updateCliente(clienteId, {
          exencion_cobro: 'NINGUNA',
          estado: 'ACTIVO',
          nota_plan_personalizado: limpiaNota
        }, 'Socio retoma actividad: fin de pausa, reactivado en Turnera');

        if (supabase) {
          supabase.from('clientes').update({
            exencion_cobro: 'NINGUNA',
            estado: 'ACTIVO',
            nota_plan_personalizado: limpiaNota
          }).eq('id', clienteId).then(({ error }) => {
            if (error) console.error("Error al persistir reactivación de socio en Supabase:", error);
          });
        }

        addAuditLog('SOCIO_PAUSA_RETOMADA', {
          cliente_id: clienteId,
          cliente_nombre: `${cli.nombre} ${cli.apellido}`,
          fecha: new Date().toISOString()
        }, userEmail);

        addToast('success', `${cli.nombre} ${cli.apellido} retomó sus clases. Vuelve a figurar en la Turnera.`);
        return { success: true, message: `Socio ${cli.nombre} ${cli.apellido} retomó exitosamente.` };
      };

      const postergarPausaSocio = (clienteId: string, userEmail?: string, nuevoMes?: string) => {
        const cli = clientes.find(c => c.id === clienteId);
        if (!cli) return { success: false, message: 'Socio no encontrado' };

        const mes = nuevoMes || hoyArgentina().slice(0, 7);
        const nuevaNota = generarNotaPausa(mes, cli.nota_plan_personalizado);

        updateCliente(clienteId, {
          exencion_cobro: 'SUSPENDIDO',
          estado: 'ACTIVO',
          nota_plan_personalizado: nuevaNota
        }, `Pausa postergada al mes ${mes}`);

        if (supabase) {
          supabase.from('clientes').update({
            exencion_cobro: 'SUSPENDIDO',
            estado: 'ACTIVO',
            nota_plan_personalizado: nuevaNota
          }).eq('id', clienteId).then(({ error }) => {
            if (error) console.error("Error al persistir prórroga de pausa en Supabase:", error);
          });
        }

        addAuditLog('SOCIO_PAUSA_POSTERGADA', {
          cliente_id: clienteId,
          cliente_nombre: `${cli.nombre} ${cli.apellido}`,
          mes_postergado: mes,
          fecha: new Date().toISOString()
        }, userEmail);

        addToast('success', `Se postergó la pausa de ${cli.nombre} ${cli.apellido} para el mes ${mes}.`);
        return { success: true, message: `Pausa postergada a ${mes}.` };
      };

      // IMPORTACIÓN MASIVA CSV CLIENTES
      const importarClientesCSV = (clientesImportados: Array<{ nombre: string; apellido: string; email: string; telefono: string; tipo: TipoCliente; plan_nombre: string }>) => {
        let procesados = 0;
        let insertados = 0;
        const errores: string[] = [];
        const listadoClasificacion = [...clientes];

        const planesMapeados: { [key: string]: string } = {};
        planes.forEach(p => {
          planesMapeados[p.nombre.toLowerCase().trim()] = p.id;
        });

        const nuevosClientes: Cliente[] = [];

        clientesImportados.forEach((row, i) => {
          procesados++;
          const email = row.email?.trim();
          const nombre = row.nombre?.trim();
          const apellido = row.apellido?.trim();
          const tCliente = 'FIJO' as TipoCliente;

          const planId = planesMapeados[row.plan_nombre?.toLowerCase().trim()] || planes[0]?.id; // Default al primero si no machea

          if (!nombre || !apellido || !email) {
            errores.push(`Fila ${i + 1}: Datos obligatorios incompletos (Nombre, Apellido, Email).`);
            return;
          }

          // Validar duplicado en base actual o en esta misma tanda
          const duplicadoActual = listadoClasificacion.some(c => c.activo && c.email.toLowerCase().trim() === email.toLowerCase().trim());
          const duplicadoEnImportacion = nuevosClientes.some(c => c.email.toLowerCase().trim() === email.toLowerCase().trim());

          if (duplicadoActual || duplicadoEnImportacion) {
            errores.push(`Fila ${i + 1}: El email ${email} ya está registrado y activo.`);
            return;
          }

          const clientAdded: Cliente = {
            id: `c-imp-${Date.now()}-${i}`,
            nombre,
            apellido,
            email,
            telefono: row.telefono || '',
            tipo: tCliente,
            estado: 'ACTIVO',
            plan_id: planId,
            activo: true,
            deuda_acumulada: 0,
            ultimo_mes_pagado: new Date().toISOString().slice(0, 7),
            turnos_fijos: [],
            creado_at: new Date().toISOString(),
            autorizado: true
          };

          nuevosClientes.push(clientAdded);
          insertados++;
        });

        if (nuevosClientes.length > 0) {
          const finalClientes = [...nuevosClientes, ...clientes];
          saveState(finalClientes);
          addAuditLog('IMPORTACION_MASIVA_CSV_CLIENTES', { procesados, insertados, errores: errores.length });
        }

        return { procesados, insertados, errores };
      };

      // HISTORIAL PRECIO PLANES (no retroactivo)
      const updatePrecioPlan = (planId: string, nuevoPrecio: number, userEmail: string) => {
        const plan = planes.find(p => p.id === planId);
        if (!plan) return;

        const precioViejo = plan.precio;
        const updatedPlanes = planes.map(p => {
          if (p.id === planId) {
            return { ...p, precio: nuevoPrecio };
          }
          return p;
        });

        const newCambioHistorial: HistorialPrecioPlan = {
          id: `h-${Date.now()}`,
          plan_id: planId,
          nombre_plan: plan.nombre,
          precio_anterior: precioViejo,
          precio_nuevo: nuevoPrecio,
          fecha_cambio: new Date().toISOString(),
          cambiado_por: userEmail
        };

        const updatedHistorial = [newCambioHistorial, ...historialPrecios];

        saveState(clientes, updatedPlanes, updatedHistorial, turnos, pagos, recuperos, auditLogs);

        if (supabase) {
          // 1. Actualizar precio en la tabla planes
          supabase.from('planes').update({
            precio: nuevoPrecio,
            actualizado_at: new Date().toISOString()
          }).eq('id', planId).then(({ error }) => {
            if (error) console.error("Error al actualizar precio de plan en Supabase:", error);
          });

          // 2. Registrar el cambio en la tabla historial_precios_planes (deja ID automático)
          supabase.from('historial_precios_planes').insert({
            plan_id: planId,
            precio_anterior: precioViejo,
            precio_nuevo: nuevoPrecio,
            fecha_cambio: newCambioHistorial.fecha_cambio
          }).then(({ error }) => {
            if (error) console.error("Error al registrar historial de precio en Supabase:", error);
          });
        }

        addAuditLog('PRECIO_PLAN_MODIFICADO', {
          plan: plan.nombre,
          antes: precioViejo,
          despues: nuevoPrecio,
          ejecutado_por: userEmail
        });
      };

      // TURNOS
      const asignarClienteFijo = (clienteId: string, turnoId: string, opciones?: { forzar?: boolean; reemplazarTurnoId?: string; nuevoPlanId?: string; imputarDiferenciaDeuda?: boolean }) => {
        const cliente = clientes.find(c => c.id === clienteId);
        const turno = turnos.find(t => t.id === turnoId);

        if (!cliente || !turno) {
          return { success: false, message: 'Turno o cliente no válido.' };
        }

        // Verificar si el cliente ya está asignado en este turno exacto o como variable
        if (cliente.turnos_fijos.includes(turnoId)) {
          return { success: false, message: 'El socio ya tiene asignado este turno fijo.' };
        }

        const hoyStr = hoyArgentina();

        // 1. Si el turno fijo semanal está COMPLETO (ej: 7/7 en Matriz), el socio NO ocupa
        // un cupo fijo todavía: entra directamente a la Lista de Espera de Matriz Fija
        // (suplente fijo permanente + primer suplente variable con prioridad en la Turnera).
        // Debe evaluarse ANTES de `excedePlan` y `conflictosAlAgregarFijo` para no bloquear
        // el ingreso a la lista de espera ni obligar a darle de baja su turno actual antes de tiempo.
        const ocupadoActualmente = turno.asignados_ids.length;
        if (ocupadoActualmente >= turno.cupo_maximo) {
          const actualWaitlist = turno.lista_espera_ids.includes(clienteId);
          if (actualWaitlist) {
            const ordenada = ordenarEsperaSemanal(turno.lista_espera_ids, turnoId, sociosPrioritarios);
            const puesto = ordenada.indexOf(clienteId) + 1;
            const msg = `${cliente.nombre} ${cliente.apellido} ya está como suplente en la Lista de Espera de ${turnoId} (Puesto P${puesto} de ${ordenada.length} con prioridad de Matriz).`;
            addToast('success', msg);
            return {
              success: true,
              putInWaitlist: true,
              yaEnEspera: true,
              puestoEnEspera: puesto,
              totalEnEspera: ordenada.length,
              message: msg
            };
          }

          const updatedTurnos = turnos.map(t => {
            if (t.id === turnoId) {
              return { ...t, lista_espera_ids: [...t.lista_espera_ids, clienteId] };
            }
            return t;
          });

          saveState(clientes, planes, historialPrecios, updatedTurnos, pagos, recuperos, auditLogs);

          // Asegurar filas en lista_espera_reservas para las próximas 6 semanas de este turno
          const fechas = fechasFuturasDelTurno(turnoId, hoyStr, 6);
          const nuevasFilasEspera: WaitlistReserva[] = [];
          fechas.forEach(f => {
            const yaEspera = waitlistReservas.some(w => w.cliente_id === clienteId && w.turno_id === turnoId && w.fecha === f);
            const yaReserva = (cliente.reservas_individuales || []).some(r => r.turno_id === turnoId && r.fecha === f);
            const tieneSuspension = (cliente.clases_suspendidas || []).some(s => s.turno_id === turnoId && s.fecha === f);
            if (!yaEspera && !yaReserva && !tieneSuspension) {
              nuevasFilasEspera.push({
                id: `wl-matriz-${clienteId.slice(0, 8)}-${f}-${Date.now()}`,
                cliente_id: clienteId,
                turno_id: turnoId,
                fecha: f,
                creado_at: new Date().toISOString()
              });
              persistirEsperaEnSupabase('alta', clienteId, turnoId, f);
            }
          });

          if (nuevasFilasEspera.length > 0) {
            setWaitlistReservas(prev => {
              const unidas = [...prev, ...nuevasFilasEspera];
              try {
                localStorage.setItem('gym_waitlist_reservas', JSON.stringify(unidas));
              } catch (e) {}
              return unidas;
            });
          }

          if (supabase) {
            resolveTurnoUuid(turnoId).then((turnoUuid) => {
              if (!turnoUuid) {
                console.warn(`No se pudo resolver el UUID del turno ${turnoId}; espera no persistida en Supabase.`);
                addToast('error', 'Se anotó localmente, pero no se pudo guardar la lista de espera en la base. Reintentá desde "Gestionar Turnos".');
                return;
              }
              supabase.from('lista_espera_turnos').upsert({
                cliente_id: clienteId,
                turno_id: turnoUuid
              }, { onConflict: 'turno_id,cliente_id' }).then(({ error }) => {
                if (error) console.error("Error al agregar a lista de espera en Supabase:", error);
              });
            });
          }

          addAuditLog('TURNO_LISTA_ESPERA_AGREGADO', { cliente: `${cliente.nombre} ${cliente.apellido}`, turno: turnoId });
          addToast('add', `${cliente.nombre} ${cliente.apellido} quedó como suplente en ${turnoId} (Matriz y Turnera).`);
          return {
            success: true,
            message: `El horario está completo (${turno.asignados_ids.length}/${turno.cupo_maximo}). ${cliente.nombre} ${cliente.apellido} quedó en la Lista de Espera de Matriz (suplente fijo y 1° suplente variable semanal).`,
            putInWaitlist: true
          };
        }

        // Límite estricto de acuerdo al plan seleccionado para el socio (cuando SÍ hay vacante fija).
        // Si viene reemplazarTurnoId se salta esta validación: el admin decidió hacer swap.
        // Si viene nuevoPlanId se evalúa el límite contra el nuevo plan seleccionado.
        const plan = planes.find(p => p.id === cliente.plan_id);
        const nuevoPlan = opciones?.nuevoPlanId ? planes.find(p => p.id === opciones.nuevoPlanId) : null;
        const diasUnicos = new Set(cliente.turnos_fijos.map(tId => tId.split('-')[0]));
        const maxDias = nuevoPlan
          ? nuevoPlan.dias_por_semana
          : (cliente.dias_personalizados ?? (plan ? plan.dias_por_semana : 2));
        const esMismoDia = turno.dia && diasUnicos.has(turno.dia);
        if (!esMismoDia && diasUnicos.size >= maxDias && !opciones?.reemplazarTurnoId && !opciones?.nuevoPlanId) {
          return {
            success: false,
            excedePlan: true,
            turnosFijosActuales: [...cliente.turnos_fijos],
            maxDias,
            clienteNombre: `${cliente.nombre} ${cliente.apellido}`,
            planActualId: cliente.plan_id,
            diasRequeridos: diasUnicos.size + 1,
            message: `Límite alcanzado: El plan del socio (${plan?.nombre || 'Sin Plan'}) permite como máximo ${maxDias} días distintos por semana.`
          };
        }

        const conflictos = conflictosAlAgregarFijo(turno, clientes, recuperos, hoyStr, clienteId);
        if (conflictos.length > 0 && !opciones?.forzar) {
          const detalle = conflictos
            .map(c => `${c.fecha.slice(8, 10)}/${c.fecha.slice(5, 7)} (${c.ocupacionConElFijo}/${c.cupo})`)
            .join(', ');
          return {
            success: false,
            requiereConfirmacion: true,
            conflictos,
            message: `Este turno ya tiene reservas puntuales de otros socios que quedarían por encima del cupo: ${detalle}. Podés asignarlo igual y esas reservas pasarán a lista de espera.`
          };
        }

        // Asignación limpia exitosa — calcular diferencia de plan si se está ampliando
        const diffPlan = nuevoPlan ? calcularDiferenciaPlan(cliente, nuevoPlan.id, planes) : { precioAnterior: 0, precioNuevo: 0, diferencia: 0 };
        const debeImputarDeuda = Boolean(nuevoPlan && opciones?.imputarDiferenciaDeuda !== false && diffPlan.diferencia > 0);

        // El socio pasa a ser fijo de este turno: sus reservas SUELTAS futuras del MISMO
        // turno ya no tienen sentido y lo duplicarían (contaría como fijo y como reserva).
        // Es el flujo normal del gimnasio: prueba clases sueltas y después se hace fijo.
        // Verificado en producción: los 10 casos de duplicación venían de acá.
        const fechasDuplicadas = reservasPropiasDuplicadas(cliente, turnoId, hoyStr);

        const updatedClientes = clientes.map(c => {
          if (c.id === clienteId) {
            // Si es un swap, quitar el turno viejo y agregar el nuevo
            const turnosFijosBase = opciones?.reemplazarTurnoId
              ? c.turnos_fijos.filter(tId => tId !== opciones.reemplazarTurnoId)
              : c.turnos_fijos;

            let nuevaDeuda = Number(c.deuda_acumulada || 0);
            let nuevoEstado = c.estado;
            if (debeImputarDeuda) {
              nuevaDeuda = Math.round(nuevaDeuda + diffPlan.diferencia);
              if (nuevaDeuda > 0 && (nuevoEstado === 'ACTIVO' || !nuevoEstado)) {
                nuevoEstado = 'CON_DEUDA';
              }
            }

            return {
              ...c,
              tipo: 'FIJO' as TipoCliente,
              plan_id: nuevoPlan ? nuevoPlan.id : c.plan_id,
              dias_personalizados: nuevoPlan ? null : c.dias_personalizados,
              deuda_acumulada: nuevaDeuda,
              estado: nuevoEstado,
              turnos_fijos: [...turnosFijosBase, turnoId],
              turno_variable: c.turno_variable === turnoId ? undefined : c.turno_variable,
              reservas_individuales: (c.reservas_individuales || []).filter(
                r => !(r.turno_id === turnoId && r.fecha >= hoyStr)
              )
            };
          }
          return c;
        });

        const clienteYaEnEspera = turno.lista_espera_ids.includes(clienteId);

        const updatedTurnos = turnos.map(t => {
          // Si es un swap, quitar al cliente del turno viejo
          if (opciones?.reemplazarTurnoId && t.id === opciones.reemplazarTurnoId) {
            return {
              ...t,
              asignados_ids: t.asignados_ids.filter(id => id !== clienteId),
              lista_espera_ids: t.lista_espera_ids.filter(id => id !== clienteId)
            };
          }
          if (t.id === turnoId) {
            return {
              ...t,
              // Agrega a asignados (sin duplicados)
              asignados_ids: [...t.asignados_ids.filter(id => id !== clienteId), clienteId],
              // Remueve de lista de espera si estaba anotado ahí
              lista_espera_ids: t.lista_espera_ids.filter(id => id !== clienteId)
            };
          }
          return t;
        });

        // Si estaba en lista de espera en Supabase, eliminarlo de esa tabla también
        if (clienteYaEnEspera && supabase) {
          resolveTurnoUuid(turnoId).then((turnoUuid) => {
            if (turnoUuid) {
              supabase.from('lista_espera_turnos').delete()
                .eq('cliente_id', clienteId).eq('turno_id', turnoUuid)
                .then(({ error }) => {
                  if (error) console.error("Error al remover de lista de espera al asignar:", error);
                });
            }
          });
        }

        saveState(updatedClientes, planes, historialPrecios, updatedTurnos, pagos, recuperos, auditLogs);

        // Persistir en Supabase actualización de plan / deuda si hubo ampliación de plan
        if (supabase && nuevoPlan) {
          const targetCli = updatedClientes.find(c => c.id === clienteId);
          if (targetCli) {
            supabase.from('clientes')
              .update({
                plan_id: nuevoPlan.id,
                dias_personalizados: null,
                deuda_acumulada: targetCli.deuda_acumulada,
                estado: targetCli.estado
              })
              .eq('id', clienteId)
              .then(({ error }) => {
                if (error) console.error("Error al actualizar plan y deuda del socio en Supabase:", error);
              });
          }
        }

        // Persistir la limpieza de las reservas duplicadas del propio socio.
        if (supabase && fechasDuplicadas.length > 0) {
          const target = updatedClientes.find(c => c.id === clienteId);
          if (target) {
            supabase.from('clientes')
              .update({ reservas_individuales: target.reservas_individuales || [] })
              .eq('id', clienteId)
              .then(({ error }) => {
                if (error) console.error('Error al limpiar reservas duplicadas al asignar fijo:', error);
              });
          }
          addAuditLog('RESERVAS_DUPLICADAS_LIMPIADAS', {
            cliente: `${cliente.nombre} ${cliente.apellido}`,
            turno_id: turnoId,
            fechas: fechasDuplicadas,
            motivo: 'El socio pasó a ser fijo de este turno; sus reservas sueltas lo duplicaban.'
          });
        }

        if (supabase) {
          resolveTurnoUuid(turnoId).then(async (turnoUuid) => {
            if (!turnoUuid) {
              console.warn(`No se pudo resolver el UUID del turno ${turnoId}; asignación no persistida en Supabase.`);
              addToast('error', 'La asignación no se sincronizó con la base (turno sin ID). Reintentá desde "Gestionar Turnos".');
              return;
            }
            const { error } = await supabase.from('asignaciones_turnos').insert({
              cliente_id: clienteId,
              turno_id: turnoUuid
            });
            if (error) {
              console.error("Error al asignar turno fijo en Supabase:", error);
              addToast('error', 'La asignación no se guardó en la base de datos. Reintentá la asignación.');
            }

            // Si es un swap, eliminar la asignación vieja de Supabase
            if (opciones?.reemplazarTurnoId) {
              const turnoViejoUuid = await resolveTurnoUuid(opciones.reemplazarTurnoId);
              if (turnoViejoUuid) {
                supabase.from('asignaciones_turnos')
                  .delete()
                  .eq('cliente_id', clienteId)
                  .eq('turno_id', turnoViejoUuid)
                  .then(({ error: errDel }) => {
                    if (errDel) console.error('Error al eliminar asignación vieja en swap:', errDel);
                  });
              }
            }
          });
        }

        if (nuevoPlan) {
          addAuditLog('CAMBIO_PLAN_SOCIO', {
            cliente: `${cliente.nombre} ${cliente.apellido}`,
            planAnterior: plan?.nombre || 'Sin Plan',
            planNuevo: nuevoPlan.nombre,
            diferenciaImputada: debeImputarDeuda ? diffPlan.diferencia : 0,
            deudaTotal: updatedClientes.find(c => c.id === clienteId)?.deuda_acumulada || 0,
            motivo: `Ampliación a ${nuevoPlan.dias_por_semana} días por asignación de turno fijo ${turnoId}`
          });
        }

        addAuditLog('TURNO_ASIGNACION_FIJA', { cliente: `${cliente.nombre} ${cliente.apellido}`, turno: turnoId });
        const msgFinal = nuevoPlan
          ? `Asignación exitosa. Se actualizó el plan a ${nuevoPlan.nombre}${debeImputarDeuda ? ` y se sumó una deuda de $${diffPlan.diferencia.toLocaleString('es-AR')}` : ''}.`
          : 'Asignación directa de horario completada exitosamente.';

        addToast('add', nuevoPlan ? `Plan ampliado a ${nuevoPlan.nombre} y turno asignado.` : 'Asignación directa de horario completada.');
        return { success: true, message: msgFinal, diferenciaDeuda: debeImputarDeuda ? diffPlan.diferencia : 0 };
      };

      // Aviso por email al socio de una baja de clase (vía /api/notify-baja -> Resend).
      // fecha opcional: presente = baja de una clase puntual (turnera de tiempo real);
      // ausente = baja del horario fijo semanal. Fire-and-forget; devuelve true si se
      // disparó el aviso (socio con email real, no invitado).
      const notificarBajaClase = (clienteId: string, turnoId: string, fecha?: string): boolean => {
        const socio = clientes.find(c => c.id === clienteId);
        if (!socio) return false;
        const email = (socio.email || '').trim().toLowerCase();
        const esInvitado = email.startsWith('invitado-') && email.endsWith('@kaha.com');
        const emailValido = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && !esInvitado;
        // Teléfono con al menos 8 dígitos = candidato a WhatsApp (el server normaliza y valida).
        const tieneTelefono = (socio.telefono || '').replace(/\D/g, '').length >= 8;
        // Si no hay ni email válido ni teléfono, no hay a dónde avisar.
        if (!emailValido && !tieneTelefono) return false;
        const turno = turnos.find(t => t.id === turnoId);
        fetch('/api/notify-baja', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: socio.email,
            telefono: socio.telefono || '',
            nombre: socio.nombre,
            apellido: socio.apellido,
            dia: turno?.dia || turnoId.split('-')[0] || '',
            hora: turno?.hora || turnoId.split('-')[1] || '',
            fecha: fecha || ''
          })
        }).catch(() => { /* en dev local /api no existe; se ignora silenciosamente */ });
        return true;
      };

      // Aviso por email y notificación al socio cuando es promovido de Lista de Espera a turno confirmado.
      const notificarAltaWaitlist = (clienteId: string, turnoId: string, fecha?: string): boolean => {
        const socio = clientes.find(c => c.id === clienteId);
        if (!socio) return false;
        const email = (socio.email || '').trim().toLowerCase();
        const esInvitado = email.startsWith('invitado-') && email.endsWith('@kaha.com');
        const emailValido = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) && !esInvitado;
        const tieneTelefono = (socio.telefono || '').replace(/\D/g, '').length >= 8;
        const turno = turnos.find(t => t.id === turnoId);
        const dia = turno?.dia || turnoId.split('-')[0] || '';
        const hora = turno?.hora || turnoId.split('-')[1] || '';

        // 1. Guardar aviso en localStorage para el modal llamativo del socio cuando ingrese a la app
        try {
          const pendingKey = `kaha_waitlist_promocion_${socio.id}`;
          const existing = JSON.parse(localStorage.getItem(pendingKey) || '[]');
          const newPromo = {
            id: `promo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            clienteId: socio.id,
            nombre: socio.nombre,
            turnoId,
            dia,
            hora,
            fecha: fecha || '',
            timestamp: Date.now()
          };
          localStorage.setItem(pendingKey, JSON.stringify([newPromo, ...existing]));
        } catch (e) {
          console.error("Error al guardar aviso de promoción de lista de espera:", e);
        }

        // 2. Crear notificación en el buzón interno
        const notifText = fecha
          ? `¡Se liberó tu lugar! Fuiste confirmado/a para el turno del ${dia} ${fecha} a las ${hora} hs.`
          : `¡Se liberó tu lugar fijo! Fuiste confirmado/a para el turno semanal de los ${dia} a las ${hora} hs.`;

        const newNotif: AlertaNotificacion = {
          id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
          tipo: 'WAITLIST_PROMOCION',
          titulo: '🎉 ¡Lugar Confirmado por Lista de Espera!',
          mensaje: notifText,
          fecha: new Date().toISOString(),
          leido: false,
          cliente_id: socio.id,
          metadata: { turno_id: turnoId, dia, hora, fecha_clase: fecha }
        };

        try {
          const storedNotifs = localStorage.getItem('gym_notificaciones');
          const parsedNotifs = storedNotifs ? JSON.parse(storedNotifs) : [];
          localStorage.setItem('gym_notificaciones', JSON.stringify([newNotif, ...parsedNotifs]));
          setNotificaciones([newNotif, ...parsedNotifs]);
        } catch (e) { }

        // 3. Enviar mail vía backend
        if (emailValido || tieneTelefono) {
          fetch('/api/notify-waitlist-alta', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: socio.email,
              telefono: socio.telefono || '',
              nombre: socio.nombre,
              apellido: socio.apellido,
              dia,
              hora,
              fecha: fecha || ''
            })
          }).catch(() => { });
        }

        return true;
      };

      const removerAsignacionFija = (clienteId: string, turnoId: string) => {
        let waitlistClientLiberado: string | null = null;
        let waitlistClientNombre = '';
        let estabaEnAsignados = false;
        let estabaEnWaitlist = false;

        // Modificar el turno
        const updatedTurnos = turnos.map(t => {
          if (t.id === turnoId) {
            estabaEnAsignados = t.asignados_ids.includes(clienteId);
            estabaEnWaitlist = t.lista_espera_ids.includes(clienteId);

            // Si estaba en asignados, lo quitamos de asignados
            const filtradoAsignados = t.asignados_ids.filter(cid => cid !== clienteId);
            // Si estaba en waitlist, lo quitamos de waitlist
            let nuevaWaitlist = t.lista_espera_ids.filter(cid => cid !== clienteId);
            let nuevosAsignados = [...filtradoAsignados];

            // Promover de forma automática desde la lista de espera SOLO SI se liberó un lugar de un asignado fijo y hay cupo libre!
            if (estabaEnAsignados && nuevaWaitlist.length > 0 && nuevosAsignados.length < t.cupo_maximo) {
              // VIP primero, despues orden de llegada. Antes tomaba nuevaWaitlist[0],
              // asi que marcar a alguien como prioritario no le servia de nada para
              // entrar al horario fijo, que es la lista que mas le importa al socio.
              const ordenada = ordenarEsperaSemanal(nuevaWaitlist, t.id, sociosPrioritarios);
              const promovidoId = ordenada[0];
              waitlistClientLiberado = promovidoId;
              nuevosAsignados.push(promovidoId);
              nuevaWaitlist = nuevaWaitlist.filter(id => id !== promovidoId);
            }

            return {
              ...t,
              asignados_ids: nuevosAsignados,
              lista_espera_ids: nuevaWaitlist
            };
          }
          return t;
        });

        // Modificar clientes (Remover del saliente si era asignado fijo, e integrar al promovido de waitlist si hubiere)
        const updatedClientes = clientes.map(c => {
          if (c.id === clienteId && estabaEnAsignados) {
            return { ...c, turnos_fijos: c.turnos_fijos.filter(tid => tid !== turnoId) };
          }
          if (waitlistClientLiberado && c.id === waitlistClientLiberado) {
            waitlistClientNombre = `${c.nombre} ${c.apellido}`;
            return { ...c, tipo: 'FIJO' as TipoCliente, turnos_fijos: [...c.turnos_fijos, turnoId] };
          }
          return c;
        });

        saveState(updatedClientes, planes, historialPrecios, updatedTurnos, pagos, recuperos, auditLogs);

        if (supabase) {
          resolveTurnoUuid(turnoId).then((turnoUuid) => {
            if (turnoUuid) {
              if (estabaEnAsignados) {
                supabase.from('asignaciones_turnos').delete().eq('cliente_id', clienteId).eq('turno_id', turnoUuid).then(({ error }) => {
                  if (error) console.error("Error al remover asignación fija en Supabase:", error);
                });
              }
              if (estabaEnWaitlist) {
                supabase.from('lista_espera_turnos').delete().eq('cliente_id', clienteId).eq('turno_id', turnoUuid).then(({ error }) => {
                  if (error) console.error("Error al remover de lista de espera en Supabase:", error);
                });
              }
              if (waitlistClientLiberado) {
                supabase.from('lista_espera_turnos').delete().eq('cliente_id', waitlistClientLiberado).eq('turno_id', turnoUuid).then(({ error }) => {
                  if (error) console.error("Error al remover de lista de espera en Supabase:", error);
                });
                supabase.from('asignaciones_turnos').insert({
                  cliente_id: waitlistClientLiberado,
                  turno_id: turnoUuid
                }).then(({ error }) => {
                  if (error) console.error("Error al promover de lista de espera en Supabase:", error);
                });
              }
            }
          });
        }

        addAuditLog(estabaEnAsignados ? 'TURNO_ASIGNACION_REMOCION' : 'TURNO_WAITLIST_REMOCION', {
          cliente_id: clienteId,
          turno_id: turnoId,
          tipo_remocion: estabaEnAsignados ? 'ASIGNADO_FIJO' : 'LISTA_DE_ESPERA',
          promocion_automatica: waitlistClientLiberado ? `Se promovió automáticamente de lista de espera a ${waitlistClientNombre}` : 'Ninguno'
        });

        if (estabaEnAsignados) {
          // Aviso automático al socio dado de baja de este horario fijo (WhatsApp o email).
          const avisado = notificarBajaClase(clienteId, turnoId);
          addToast('delete', avisado
            ? 'Asignación removida. Se le avisó al socio de la baja.'
            : 'Asignación de turno removida.');
        } else if (estabaEnWaitlist) {
          addToast('delete', 'Socio removido de la lista de espera.');
        } else {
          addToast('delete', 'Registro de turno actualizado.');
        }

        if (waitlistClientLiberado) {
          notificarAltaWaitlist(waitlistClientLiberado, turnoId);
          addToast('success', `¡Cupo liberado! Se promovió y notificó por email a ${waitlistClientNombre}.`);
        }
      };

      const darDeBajaTurnosFijosSocio = (clienteId: string, motivo: string = 'Falta de pago (Día 10)', userEmail?: string) => {
        const cli = clientes.find(c => c.id === clienteId);
        if (!cli) return { success: false, message: 'Cliente no encontrado' };

        const turnosAQuitar = [...cli.turnos_fijos];
        if (turnosAQuitar.length === 0) {
          return { success: true, message: 'El socio no posee turnos fijos asignados.' };
        }

        turnosAQuitar.forEach(tId => {
          removerAsignacionFija(clienteId, tId);
        });

        addAuditLog('CLIENTE_BAJA_TURNOS_FIJOS_MANUAL', {
          cliente_id: clienteId,
          cliente_nombre: `${cli.nombre} ${cli.apellido}`,
          turnos_dados_de_baja: turnosAQuitar,
          motivo,
          fecha: new Date().toISOString()
        }, userEmail);

        addToast('delete', `Turnos fijos de ${cli.nombre} ${cli.apellido} dados de baja correctamente (${turnosAQuitar.length} turno/s liberado/s).`);

        return { success: true, message: `Se dieron de baja ${turnosAQuitar.length} turno(s) fijo(s) de ${cli.nombre} ${cli.apellido}.` };
      };

      const darDeBajaTurnosFijosMultiple = (clienteIds: string[], motivo: string = 'Falta de pago (Día 10)', userEmail?: string) => {
        let procesados = 0;
        clienteIds.forEach(cid => {
          const res = darDeBajaTurnosFijosSocio(cid, motivo, userEmail);
          if (res.success) procesados++;
        });

        addToast('delete', `Se procesaron las bajas de turnos fijos para ${procesados} socio(s).`);
        return { success: true, procesados };
      };

      const asignarTurnoVariable = (clienteId: string, turnoId: string | null) => {
        const cliente = clientes.find(c => c.id === clienteId);
        if (!cliente) {
          return { success: false, message: 'Socio no encontrado.' };
        }

        if (turnoId) {
          const turno = turnos.find(t => t.id === turnoId);
          if (!turno) {
            return { success: false, message: 'Turno no válido.' };
          }

          // Verificar si ya tiene este turno como fijo
          if (cliente.turnos_fijos.includes(turnoId)) {
            return { success: false, message: 'Ya tienes este horario asignado como TU TURNO FIJO.' };
          }

          // Calcular ocupación en tiempo real: asignados fijos + personas que tienen este turno_variable
          const fixedCount = turno.asignados_ids.length;
          const variableCount = clientes.filter(c => c.activo && c.id !== clienteId && c.turno_variable === turnoId).length;
          const totalOccupied = fixedCount + variableCount;

          if (totalOccupied >= turno.cupo_maximo) {
            return { success: false, message: `El horario en tiempo real está completo para este día (${totalOccupied}/${turno.cupo_maximo}).` };
          }
        }

        const updatedClientes = clientes.map(c => {
          if (c.id === clienteId) {
            return { ...c, turno_variable: turnoId || undefined };
          }
          return c;
        });

        saveState(updatedClientes);
        addAuditLog('TURNO_VARIABLE_ESTADO', {
          cliente: `${cliente.nombre} ${cliente.apellido}`,
          turno_id: turnoId || 'Ninguno'
        });

        return { success: true, message: turnoId ? 'Turno variable asignado con éxito.' : 'Turno variable liberado con éxito.' };
      };

      // Simular check-in Flexible del día a día (asistencia temporal)
      const checkInFlexible = (clienteId: string, turnoId: string) => {
        const cliente = clientes.find(c => c.id === clienteId);
        if (!cliente) return { success: false, message: 'Cliente no existente.' };

        // Validar estado de la cuota para permitir el acceso
        if (cliente.estado === 'MOROSO') {
          return { success: false, message: 'Acceso Denegado: El cliente es MOROSO con cuota impaga.' };
        }

        const turno = turnos.find(t => t.id === turnoId);
        if (!turno) return { success: false, message: 'Turno no encontrado.' };

        const totalActual = turno.asignados_ids.length; // Fijos toman lugar físico permanente
        if (totalActual >= turno.cupo_maximo) {
          return { success: false, message: `El turno está saturado (${totalActual}/${turno.cupo_maximo}). Intente ingresar en otro horario.` };
        }

        // Registra logística de visita como auditoría de asistencia
        addAuditLog('ASISTENCIA_FLEXIBLE_REGISTRADA', { cliente: `${cliente.nombre} ${cliente.apellido}`, turno: turnoId });
        return { success: true, message: `Asistencia aprobada para ${cliente.nombre} ${cliente.apellido} en el turno ${turno.dia} ${turno.hora}.` };
      };

      const agregarRecupero = (data: Omit<RecuperoTurno, 'id' | 'estado' | 'fecha_limite'> & { fecha_limite?: string }) => {
        const cli = clientes.find(c => c.id === data.cliente_id);
        if (!cli) return { success: false, message: 'Cliente inválido.' };

        if (data.turno_recupero_id !== 'PENDIENTE_DEFINICION') {
          const recTurno = turnos.find(t => t.id === data.turno_recupero_id);
          if (!recTurno) return { success: false, message: 'Turno de recupero inválido.' };

          if (data.fecha_recupero) {
            const statusFeriado = estadoTurnoFeriado(data.fecha_recupero, recTurno.hora, latestStateRef.current.feriados);
            if (statusFeriado.cerrado) {
              return { success: false, message: statusFeriado.motivo || 'Este turno se encuentra cerrado por feriado.' };
            }
          }

          // Validar cupos para la fecha destino con el mismo criterio que
          // programarRecuperoPendiente: fijos ACTIVOS (sin los suspendidos ese día) +
          // reservas individuales + otros recuperos ya agendados en esa fecha.
          const fechaDest = data.fecha_recupero;
          const fijosActivos = recTurno.asignados_ids.filter(fid => {
            const fc = clientes.find(c => c.id === fid);
            return !((fc?.clases_suspendidas || []).some(s => s.turno_id === recTurno.id && s.fecha === fechaDest));
          }).length;
          const individualCount = clientes.reduce((acc, c) =>
            acc + (c.reservas_individuales || []).filter(r => r.turno_id === recTurno.id && r.fecha === fechaDest).length, 0);
          const recuperosCount = recuperos.filter(r => r.estado === 'PENDIENTE' && r.turno_recupero_id === recTurno.id && r.fecha_recupero === fechaDest).length;
          const totalOccupied = fijosActivos + individualCount + recuperosCount;

          if (totalOccupied >= recTurno.cupo_maximo) {
            return { success: false, message: `El turno del recupero ya está completo para esa fecha (${totalOccupied}/${recTurno.cupo_maximo}).` };
          }
        }

        let limitStr = data.fecha_limite;
        if (!limitStr && data.fecha_inasistencia) {
          const inasDate = new Date(data.fecha_inasistencia + 'T00:00:00');
          inasDate.setDate(inasDate.getDate() + 30);
          const limitY = inasDate.getFullYear();
          const limitM = String(inasDate.getMonth() + 1).padStart(2, '0');
          const limitD = String(inasDate.getDate()).padStart(2, '0');
          limitStr = `${limitY}-${limitM}-${limitD}`;
        }

        const nuevoRec: RecuperoTurno = {
          ...data,
          id: `rec-${Date.now()}`,
          estado: 'PENDIENTE',
          fecha_limite: limitStr || ''
        };

        const updatedRecs = [nuevoRec, ...recuperos];
        saveState(clientes, planes, historialPrecios, turnos, pagos, updatedRecs, auditLogs);
        addAuditLog('RECUPERO_TURNO_PROGRAMADO', { cliente: data.cliente_nombre, para_fecha: data.fecha_recupero || 'Pendiente' });
        return { success: true, message: 'Recupero de turno agendado exitosamente.' };
      };

      const actualizarEstadoRecupero = (id: string, estado: 'PENDIENTE' | 'COMPLETADO' | 'EXPIRADO') => {
        const updated = recuperos.map(r => {
          if (r.id === id) {
            return { ...r, estado };
          }
          return r;
        });
        saveState(clientes, planes, historialPrecios, turnos, pagos, updated, auditLogs);
        addAuditLog('RECUPERO_TURNO_ESTADO_CAMBIADO', { id, nuevo_estado: estado });
      };

      const programarRecuperoPendiente = (recuperoId: string, turnoRecuperoId: string, fechaRecupero: string) => {
        const rec = recuperos.find(r => r.id === recuperoId);
        if (!rec) return { success: false, message: 'Ticket de recupero no encontrado.' };

        const recTurno = turnos.find(t => t.id === turnoRecuperoId);
        if (!recTurno) return { success: false, message: 'Turno de recupero inválido.' };

        const statusFeriado = estadoTurnoFeriado(fechaRecupero, recTurno.hora, latestStateRef.current.feriados);
        if (statusFeriado.cerrado) {
          return { success: false, message: statusFeriado.motivo || 'Este turno se encuentra cerrado por feriado.' };
        }

        // Validar cupos en el turno de recupero para la fecha destino
        const fijosCount = recTurno.asignados_ids.length;
        // Count fijos who suspended on this date
        const fijosSuspendedCount = clientes.reduce((acc, c) => {
          if (recTurno.asignados_ids.includes(c.id)) {
            const isSusp = (c.clases_suspendidas || []).some(s => s.turno_id === turnoRecuperoId && s.fecha === fechaRecupero);
            if (isSusp) return acc + 1;
          }
          return acc;
        }, 0);
        // Count individual/variable bookings on this date
        const individualCount = clientes.reduce((acc, c) => {
          const bookingsOnDate = (c.reservas_individuales || []).filter(r => r.turno_id === turnoRecuperoId && r.fecha === fechaRecupero);
          return acc + bookingsOnDate.length;
        }, 0);
        // Count other recuperos on this date
        const recuperosCount = recuperos.filter(r => r.id !== recuperoId && r.estado === 'PENDIENTE' && r.turno_recupero_id === turnoRecuperoId && r.fecha_recupero === fechaRecupero).length;

        const totalOccupied = fijosCount - fijosSuspendedCount + individualCount + recuperosCount;
        if (totalOccupied >= recTurno.cupo_maximo) {
          return { success: false, message: `El turno de recupero ya está completo para esa fecha (${totalOccupied}/${recTurno.cupo_maximo}).` };
        }

        const updated = recuperos.map(r => {
          if (r.id === recuperoId) {
            return {
              ...r,
              turno_recupero_id: turnoRecuperoId,
              fecha_recupero: fechaRecupero,
              estado: 'PENDIENTE' as const
            };
          }
          return r;
        });

        saveState(clientes, planes, historialPrecios, turnos, pagos, updated, auditLogs);
        addAuditLog('RECUPERO_PENDIENTE_PROGRAMADO', {
          id: recuperoId,
          turno_recupero_id: turnoRecuperoId,
          fecha_recupero: fechaRecupero
        });
        return { success: true, message: 'Recupero programado exitosamente.' };
      };

      const modificarPrecioOCupoTurno = (turnoId: string, nuevoCupo: number) => {
        let updatedClientes = [...clientes];

        const updated = turnos.map(t => {
          if (t.id !== turnoId) return t;

          let nuevosAsignados = [...t.asignados_ids];
          let nuevaWaitlist = [...t.lista_espera_ids];
          const promovidos: string[] = [];

          // Promover automáticamente desde lista de espera hasta cubrir el nuevo cupo
          while (nuevaWaitlist.length > 0 && nuevosAsignados.length < nuevoCupo) {
            // Mismo criterio que al liberarse un lugar: VIP primero.
            const promovidoId = ordenarEsperaSemanal(nuevaWaitlist, t.id, sociosPrioritarios)[0];
            nuevaWaitlist = nuevaWaitlist.filter(id => id !== promovidoId);
            nuevosAsignados.push(promovidoId);
            promovidos.push(promovidoId);
          }

          // Actualizar turnos_fijos de los clientes promovidos
          if (promovidos.length > 0) {
            updatedClientes = updatedClientes.map(c => {
              if (promovidos.includes(c.id) && !c.turnos_fijos.includes(turnoId)) {
                return { ...c, tipo: 'FIJO' as TipoCliente, turnos_fijos: [...c.turnos_fijos, turnoId] };
              }
              return c;
            });

            // Sincronizar en Supabase
            if (supabase) {
              resolveTurnoUuid(turnoId).then((turnoUuid) => {
                if (!turnoUuid) return;
                promovidos.forEach(promovidoId => {
                  supabase.from('lista_espera_turnos').delete()
                    .eq('cliente_id', promovidoId).eq('turno_id', turnoUuid)
                    .then(({ error }) => { if (error) console.error('Error al remover de lista espera en Supabase:', error); });
                  supabase.from('asignaciones_turnos').insert({ cliente_id: promovidoId, turno_id: turnoUuid })
                    .then(({ error }) => { if (error) console.error('Error al promover a asignados en Supabase:', error); });
                });
              });
            }

            if (promovidos.length > 0) {
              addToast('add', `${promovidos.length} socio(s) promovido(s) automáticamente desde la lista de espera.`);
            }
          }

          return { ...t, cupo_maximo: nuevoCupo, asignados_ids: nuevosAsignados, lista_espera_ids: nuevaWaitlist };
        });

        // Update cupo in Supabase
        if (supabase) {
          resolveTurnoUuid(turnoId).then((turnoUuid) => {
            if (turnoUuid) {
              supabase.from('turnos').update({ cupo_maximo: nuevoCupo }).eq('id', turnoUuid)
                .then(({ error }) => { if (error) console.error('Error al actualizar cupo en Supabase:', error); });
            }
          });
        }

        // Promover también lista de espera por fecha en las próximas 4 semanas si quedó cupo libre
        const slotsTurnoCupo = construirSlotsConEsperaActiva({
          turnos: updated,
          waitlistReservas: latestStateRef.current.waitlistReservas,
          sociosPrioritarios: latestStateRef.current.sociosPrioritarios,
          desdeStr: hoyArgentina(),
          semanas: 4,
          soloTurnoIds: [turnoId]
        });
        if (slotsTurnoCupo.length > 0) {
          updatedClientes = procesarPromocionLote(slotsTurnoCupo, {
            currentClientes: updatedClientes,
            currentTurnos: updated,
            skipClientesStateUpdate: true
          });
        }

        saveState(updatedClientes, planes, historialPrecios, updated, pagos, recuperos, auditLogs);
        addAuditLog('CUPO_TURNO_EDITADO', { turno_id: turnoId, nuevo_cupo: nuevoCupo });
      };

      const crearReservaIndividual = async (clienteId: string, turnoId: string, fecha: string) => {
        const cliente = clientes.find(c => c.id === clienteId);
        if (!cliente) return { success: false, message: 'Cliente no encontrado.' };

        const turno = turnos.find(t => t.id === turnoId);
        if (!turno) return { success: false, message: 'Turno no encontrado.' };

        const statusFeriado = estadoTurnoFeriado(fecha, turno.hora, latestStateRef.current.feriados);
        if (statusFeriado.cerrado) {
          return { success: false, message: statusFeriado.motivo || 'Este turno se encuentra cerrado por feriado.' };
        }

        // Ocupación local, solo para el mensaje que ve el socio. La decisión REAL la
        // toma la base (ver abajo): el estado del navegador puede tener horas.
        let totalOccupied = calcularOcupacion(turno, fecha, clientes, recuperos).total;

        // Check duplicate: cannot book the EXACT SAME shift twice on the same date
        const alreadyBookedThisShiftOnDate = (cliente.reservas_individuales || []).some(r => r.turno_id === turnoId && r.fecha === fecha) ||
          (cliente.turnos_fijos.some(tfId => {
            if (tfId !== turnoId) return false;
            const isSuspended = (cliente.clases_suspendidas || []).some(s => s.turno_id === tfId && s.fecha === fecha);
            return !isSuspended;
          }));

        if (alreadyBookedThisShiftOnDate) {
          return { success: false, message: `Ya tienes este turno reservado para el día ${fecha}.` };
        }

        // ---------------------------------------------------------------------
        // El cupo lo decide la BASE, no el navegador.
        // kaha_crear_reserva bloquea la fila del turno (FOR UPDATE), cuenta con el
        // candado tomado y recién ahí inserta. Sin esto, dos dispositivos con estado
        // viejo veían los dos "6 ocupados" y los dos entraban: paso de verdad, dos
        // socios reservaron el mismo lugar con 5 minutos de diferencia.
        // ---------------------------------------------------------------------
        if (supabase) {
          const turnoUuid = await resolveTurnoUuid(turnoId);
          if (turnoUuid) {
            const { data, error } = await supabase.rpc('kaha_crear_reserva', {
              p_cliente_id: clienteId, p_turno_id: turnoUuid, p_fecha: fecha
            });

            if (!error && data) {
              if (data.ok && data.reserva) {
                // La base ya guardó la reserva; solo falta reflejarla en memoria.
                const nueva = data.reserva as ReservaIndividual;
                const actualizados = clientes.map(c => c.id === clienteId
                  ? { ...c, reservas_individuales: [...(c.reservas_individuales || []), nueva] }
                  : c);
                saveState(actualizados, planes, historialPrecios, turnos, pagos, recuperos, auditLogs);
                addAuditLog('RESERVA_INDIVIDUAL_CREADA', {
                  cliente: `${cliente.nombre} ${cliente.apellido}`, turno_id: turnoId, fecha
                });
                addToast('add', `Reserva confirmada para ${cliente.nombre} (${data.ocupacion}/${data.cupo}).`);
                return { success: true, message: 'Reserva agendada exitosamente.' };
              }

              if (data.motivo === 'duplicada') {
                return { success: false, message: `Ya tienes este turno reservado para el día ${fecha}.` };
              }

              if (data.motivo === 'lleno') {
                // La base vio el turno lleno aunque el navegador creyera que había lugar.
                totalOccupied = data.ocupacion ?? totalOccupied;
                const wlRes = agregarListaEsperaReserva(clienteId, turnoId, fecha);
                if (wlRes.success) {
                  addToast('add', `Turno completo (${totalOccupied}/${data.cupo}). ${cliente.nombre} anotado/a en lista de espera.`);
                  return {
                    success: true,
                    message: `El turno está completo (${totalOccupied}/${data.cupo}). ${cliente.nombre} ${cliente.apellido} ha sido anotado/a en la lista de espera.`,
                    putInWaitlist: true
                  };
                }
                // Si ya estaba en lista de espera, no retornar el mensaje de error confuso sino avisar que sigue en espera
                return {
                  success: false,
                  message: `El turno está completo (${totalOccupied}/${data.cupo}). ${cliente.nombre} ya permanece en la lista de espera.`,
                  putInWaitlist: true
                };
              }

              return { success: false, message: `No se pudo reservar (${data.motivo || 'error'}).` };
            }

            // La llamada falló (sin red, función caída). Se avisa en vez de escribir
            // por las nuestras: escribir directo es justamente lo que causaba sobrecupo.
            console.error('kaha_crear_reserva falló:', error);
            return { success: false, message: 'No se pudo confirmar la reserva contra el servidor. Probá de nuevo.' };
          }
        }

        // Sin Supabase (desarrollo local sin credenciales): camino viejo, solo local.
        if (totalOccupied >= turno.cupo_maximo) {
          const wlRes = agregarListaEsperaReserva(clienteId, turnoId, fecha);
          if (wlRes.success) {
            addToast('add', `Turno completo (${totalOccupied}/${turno.cupo_maximo}). ${cliente.nombre} anotado/a en lista de espera.`);
            return {
              success: true,
              message: `El turno está completo (${totalOccupied}/${turno.cupo_maximo}). ${cliente.nombre} ${cliente.apellido} ha sido anotado/a en la lista de espera. Si alguien se da de baja, ingresará automáticamente y se le enviará un correo de confirmación.`,
              putInWaitlist: true
            };
          }
          return {
            success: false,
            message: `El turno está completo (${totalOccupied}/${turno.cupo_maximo}). ${cliente.nombre} ya permanece en la lista de espera.`,
            putInWaitlist: true
          };
        }

        const nuevaReserva: ReservaIndividual = {
          id: `res-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          turno_id: turnoId,
          fecha,
          creado_at: new Date().toISOString()
        };

        const updatedClientes = clientes.map(c => {
          if (c.id === clienteId) {
            const reservas = [...(c.reservas_individuales || []), nuevaReserva];
            return {
              ...c,
              reservas_individuales: reservas
            };
          }
          return c;
        });

        saveState(updatedClientes, planes, historialPrecios, turnos, pagos, recuperos, auditLogs);

        if (supabase) {
          const targetClient = updatedClientes.find(c => c.id === clienteId);
          if (targetClient) {
            supabase.from('clientes').update({
              reservas_individuales: targetClient.reservas_individuales
            }).eq('id', clienteId).then(({ error }) => {
              if (error) console.error("Error al guardar reserva en Supabase:", error);
            });
          }
        }
        addAuditLog('RESERVA_INDIVIDUAL_CREADA', {
          cliente: `${cliente.nombre} ${cliente.apellido}`,
          turno_id: turnoId,
          fecha
        });

        return { success: true, message: 'Reserva agendada exitosamente.' };
      };

      /**
       * Sincroniza la lista de espera POR FECHA con Supabase (tabla lista_espera_reservas).
       * Es distinta de lista_espera_turnos, que es la lista semanal del turno.
       * Falla en silencio a propósito: el estado local ya se actualizó, así que un
       * problema de red no debe romperle la acción al socio. Al recargar se reconcilia.
       */
      const persistirEsperaEnSupabase = async (
        accion: 'alta' | 'baja',
        clienteId: string,
        turnoId: string,
        fecha: string
      ): Promise<boolean> => {
        if (!supabase) return true;
        try {
          const turnoUuid = await resolveTurnoUuid(turnoId);
          if (!turnoUuid) {
            console.warn(`Lista de espera: no se pudo resolver el UUID del turno ${turnoId}.`);
            return false;
          }
          if (accion === 'alta') {
            const { error } = await supabase
              .from('lista_espera_reservas')
              .upsert({ cliente_id: clienteId, turno_id: turnoUuid, fecha }, { onConflict: 'turno_id,cliente_id,fecha' });
            if (error) {
              console.error('Error al guardar la lista de espera en Supabase:', error);
              return false;
            }
            return true;
          } else {
            const { error } = await supabase
              .from('lista_espera_reservas')
              .delete()
              .eq('cliente_id', clienteId)
              .eq('turno_id', turnoUuid)
              .eq('fecha', fecha);
            if (error) {
              console.error('Error al borrar de la lista de espera en Supabase:', error);
              return false;
            }
            return true;
          }
        } catch (err) {
          console.error('Error de red al persistir lista de espera en Supabase:', err);
          return false;
        }
      };

      /**
       * Marca a un socio como PRIORITARIO en la espera de un turno puntual.
       * Es por (socio, turno): ser VIP del JUEVES-19:00 no da prioridad en otros horarios.
       */
      const marcarSocioPrioritario = async (clienteId: string, turnoId: string, nota?: string) => {
        const cliente = clientes.find(c => c.id === clienteId);
        if (!cliente) return { success: false, message: 'Socio no encontrado.' };

        const clave = clavePrioridad(clienteId, turnoId);
        if (sociosPrioritarios.has(clave)) {
          return { success: false, message: `${cliente.nombre} ya tiene prioridad en ${turnoId}.` };
        }

        // Optimista: la UI reacciona ya; si la base falla se revierte.
        setSociosPrioritarios(prev => {
          const n = new Set(prev).add(clave);
          try {
            localStorage.setItem('gym_socios_prioritarios', JSON.stringify(Array.from(n)));
          } catch (e) { }
          return n;
        });

        // 1. Si no es fijo de este turno, asegurar que figure en la espera semanal fija
        const turnoObj = turnos.find(t => t.id === turnoId);
        if (turnoObj && !turnoObj.asignados_ids.includes(clienteId) && !turnoObj.lista_espera_ids.includes(clienteId)) {
          const updatedTurnos = turnos.map(t => t.id === turnoId ? { ...t, lista_espera_ids: [...t.lista_espera_ids, clienteId] } : t);
          setTurnos(updatedTurnos);
          saveState(clientes, planes, historialPrecios, updatedTurnos, pagos, recuperos, auditLogs);
          if (supabase) {
            resolveTurnoUuid(turnoId).then(turnoUuid => {
              if (turnoUuid) {
                supabase.from('lista_espera_turnos')
                  .upsert({ cliente_id: clienteId, turno_id: turnoUuid }, { onConflict: 'cliente_id,turno_id' })
                  .then(({ error }) => { if (error) console.error('Error al agregar a lista de espera semanal:', error); });
              }
            });
          }
        }

        // 2. Generar y asegurar entradas con prioridad en TODAS las semanas futuras de este turno
        const fechas = fechasFuturasDelTurno(turnoId, hoyArgentina(), 6);
        const nuevasFilasEspera: WaitlistReserva[] = [];
        fechas.forEach(f => {
          const yaEspera = waitlistReservas.some(w => w.cliente_id === clienteId && w.turno_id === turnoId && w.fecha === f);
          const yaReserva = (cliente.reservas_individuales || []).some(r => r.turno_id === turnoId && r.fecha === f);
          const esFijo = cliente.turnos_fijos.includes(turnoId);
          const tieneSuspension = (cliente.clases_suspendidas || []).some(s => s.turno_id === turnoId && s.fecha === f);
          if (!yaEspera && !yaReserva && !esFijo && !tieneSuspension) {
            const item: WaitlistReserva = {
              id: `wl-vip-${clienteId.slice(0, 8)}-${f}-${Date.now()}`,
              cliente_id: clienteId,
              turno_id: turnoId,
              fecha: f,
              creado_at: new Date().toISOString()
            };
            nuevasFilasEspera.push(item);
            persistirEsperaEnSupabase('alta', clienteId, turnoId, f);
          }
        });

        if (nuevasFilasEspera.length > 0) {
          setWaitlistReservas(prev => {
            const unidas = [...prev, ...nuevasFilasEspera];
            localStorage.setItem('gym_waitlist_reservas', JSON.stringify(unidas));
            return unidas;
          });
        }

        if (supabase) {
          const turnoUuid = await resolveTurnoUuid(turnoId);
          if (!turnoUuid) {
            setSociosPrioritarios(prev => { const n = new Set(prev); n.delete(clave); return n; });
            return { success: false, message: 'No se pudo resolver el turno en la base.' };
          }
          const { error } = await supabase.from('socios_prioritarios')
            .upsert({ cliente_id: clienteId, turno_id: turnoUuid, nota: nota || null }, { onConflict: 'cliente_id,turno_id' });
          if (error) {
            setSociosPrioritarios(prev => { const n = new Set(prev); n.delete(clave); return n; });
            console.error('Error al marcar socio prioritario:', error);
            return { success: false, message: 'No se pudo guardar la prioridad en la base.' };
          }
        }

        addAuditLog('SOCIO_PRIORITARIO_AGREGADO', {
          cliente: `${cliente.nombre} ${cliente.apellido}`, turno_id: turnoId, nota: nota || ''
        });
        addToast('add', `${cliente.nombre} tiene prioridad máxima en TODAS las semanas de ${turnoId}.`);
        return { success: true, message: `${cliente.nombre} ${cliente.apellido} ahora tiene prioridad máxima en TODAS las semanas de ${turnoId}.` };
      };

      const quitarSocioPrioritario = async (clienteId: string, turnoId: string) => {
        const cliente = clientes.find(c => c.id === clienteId);
        const clave = clavePrioridad(clienteId, turnoId);
        if (!sociosPrioritarios.has(clave)) {
          return { success: false, message: 'Ese socio no tiene prioridad en este turno.' };
        }

        setSociosPrioritarios(prev => {
          const n = new Set(prev);
          n.delete(clave);
          try {
            localStorage.setItem('gym_socios_prioritarios', JSON.stringify(Array.from(n)));
          } catch (e) { }
          return n;
        });

        if (supabase) {
          const turnoUuid = await resolveTurnoUuid(turnoId);
          if (turnoUuid) {
            const { error } = await supabase.from('socios_prioritarios')
              .delete().eq('cliente_id', clienteId).eq('turno_id', turnoUuid);
            if (error) {
              setSociosPrioritarios(prev => new Set(prev).add(clave));
              console.error('Error al quitar socio prioritario:', error);
              return { success: false, message: 'No se pudo quitar la prioridad en la base.' };
            }
          }
        }

        addAuditLog('SOCIO_PRIORITARIO_QUITADO', {
          cliente: cliente ? `${cliente.nombre} ${cliente.apellido}` : clienteId, turno_id: turnoId
        });
        return { success: true, message: 'Prioridad quitada.' };
      };

      const agregarListaEsperaReserva = (clienteId: string, turnoId: string, fecha: string) => {
        const cliente = clientes.find(c => c.id === clienteId);
        if (!cliente) return { success: false, message: 'Cliente no encontrado.' };

        const turnoWl = turnos.find(t => t.id === turnoId || t.db_uuid === turnoId);
        if (turnoWl) {
          const statusFeriado = estadoTurnoFeriado(fecha, turnoWl.hora, latestStateRef.current.feriados);
          if (statusFeriado.cerrado) {
            return { success: false, message: statusFeriado.motivo || 'No se puede anotar en lista de espera: este turno no abre por feriado.' };
          }
        }

        const alreadyWaiting = waitlistReservas.some(w => w.cliente_id === clienteId && w.turno_id === turnoId && w.fecha === fecha);
        if (alreadyWaiting) {
          return { success: false, message: 'Ya te encuentras en la lista de espera para este turno y fecha.' };
        }

        const nuevoEnEspera: WaitlistReserva = {
          id: `wl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          cliente_id: clienteId,
          turno_id: turnoId,
          fecha,
          creado_at: new Date().toISOString()
        };

        const updatedWl = [...latestStateRef.current.waitlistReservas, nuevoEnEspera];
        waitlistMutationEpochRef.current += 1;
        latestStateRef.current = { ...latestStateRef.current, waitlistReservas: updatedWl };
        setWaitlistReservas(updatedWl);
        localStorage.setItem('gym_waitlist_reservas', JSON.stringify(updatedWl));

        // Si el socio tenía una suspensión registrada para esta fecha, la limpiamos ya que
        // explícitamente eligió volver a anotarse en la espera para esta fecha
        if ((cliente.clases_suspendidas || []).some(s => s.turno_id === turnoId && s.fecha === fecha)) {
          const updatedClientes = clientes.map(c => {
            if (c.id === clienteId) {
              return {
                ...c,
                clases_suspendidas: (c.clases_suspendidas || []).filter(s => !(s.turno_id === turnoId && s.fecha === fecha))
              };
            }
            return c;
          });
          setClientes(updatedClientes);
          if (supabase) {
            const target = updatedClientes.find(c => c.id === clienteId);
            if (target) {
              supabase.from('clientes').update({ clases_suspendidas: target.clases_suspendidas || [] }).eq('id', clienteId).then();
            }
          }
        }

        // Persistir en Supabase. Sin esto la espera vivía SOLO en el localStorage del
        // navegador que la creó: el admin no la veía, se perdía al cambiar de
        // dispositivo o limpiar el navegador. Era el bug de "no me quedan guardados".
        persistirEsperaEnSupabase('alta', clienteId, turnoId, fecha);

        addAuditLog('LISTA_ESPERA_RESERVA_AGREGADO', {
          cliente: `${cliente.nombre} ${cliente.apellido}`,
          turno_id: turnoId,
          fecha
        });

        // Si el turno en esta fecha tiene cupos disponibles, auto-promover inmediatamente por defecto
        const turno = turnos.find(t => t.id === turnoId || t.db_uuid === turnoId);
        if (turno) {
          const ocupacion = calcularOcupacion(turno, fecha, clientes, recuperos).total;
          if (ocupacion < turno.cupo_maximo) {
            procesarPromocionListaEspera(turnoId, fecha, undefined, undefined, updatedWl);
          }
        }

        return { success: true, message: 'Te has anotado en la lista de espera exitosamente.' };
      };

      const removerListaEsperaReserva = (clienteId: string, turnoId: string, fecha: string) => {
        const cliente = clientes.find(c => c.id === clienteId);
        if (!cliente) return { success: false, message: 'Cliente no encontrado.' };

        const filtered = latestStateRef.current.waitlistReservas.filter(w => !(w.cliente_id === clienteId && w.turno_id === turnoId && w.fecha === fecha));
        waitlistMutationEpochRef.current += 1;
        latestStateRef.current = { ...latestStateRef.current, waitlistReservas: filtered };
        setWaitlistReservas(filtered);
        localStorage.setItem('gym_waitlist_reservas', JSON.stringify(filtered));
        persistirEsperaEnSupabase('baja', clienteId, turnoId, fecha);

        // Si tiene prioridad VIP o espera fija, registrar también la suspensión de esa fecha
        // para evitar que el algoritmo lo vuelva a sintetizar automáticamente como vip-auto
        const esVip = sociosPrioritarios.has(clavePrioridad(clienteId, turnoId));
        const turnoActual = turnos.find(t => t.id === turnoId);
        const esFija = (turnoActual?.lista_espera_ids || []).includes(clienteId);
        if (esVip || esFija) {
          const yaSuspendida = (cliente.clases_suspendidas || []).some(s => s.turno_id === turnoId && s.fecha === fecha);
          if (!yaSuspendida) {
            const updatedClientes = clientes.map(c => {
              if (c.id === clienteId) {
                return {
                  ...c,
                  clases_suspendidas: [
                    ...(c.clases_suspendidas || []),
                    { turno_id: turnoId, fecha, reintegrado: true, creado_at: new Date().toISOString() }
                  ]
                };
              }
              return c;
            });
            setClientes(updatedClientes);
            if (supabase) {
              const target = updatedClientes.find(c => c.id === clienteId);
              if (target) {
                supabase.from('clientes').update({ clases_suspendidas: target.clases_suspendidas || [] }).eq('id', clienteId).then();
              }
            }
          }
        }

        addAuditLog('LISTA_ESPERA_RESERVA_REMOVIDO', {
          cliente: `${cliente.nombre} ${cliente.apellido}`,
          turno_id: turnoId,
          fecha
        });

        return { success: true, message: 'Te has retirado de la lista de espera.' };
      };

      const reordenarEsperaTurno = (turnoId: string, fecha: string, nuevoOrdenClienteIds: string[]) => {
        // Calculamos una base temporal usando la fecha más temprana de los que están en esta espera
        const entriesCoincidentes = waitlistReservas.filter(w => w.turno_id === turnoId && w.fecha === fecha);
        const earliestTime = entriesCoincidentes.length > 0
          ? Math.min(...entriesCoincidentes.map(w => new Date(w.creado_at).getTime()).filter(t => !isNaN(t) && t > 0))
          : (Date.now() - 3600000);
        const baseTime = !isNaN(earliestTime) && earliestTime < Date.now() ? earliestTime : (Date.now() - 3600000);

        const updatesParaDb: Array<{ id: string; creado_at: string }> = [];

        setWaitlistReservas(prev => {
          const updated = prev.map(w => {
            if (w.turno_id === turnoId && w.fecha === fecha) {
              const idx = nuevoOrdenClienteIds.indexOf(w.cliente_id);
              if (idx !== -1) {
                const nuevoCreadoAt = new Date(baseTime + idx * 1000).toISOString();
                if (w.id && !w.id.startsWith('matriz-auto-') && !w.id.startsWith('vip-auto-')) {
                  updatesParaDb.push({ id: w.id, creado_at: nuevoCreadoAt });
                }
                return {
                  ...w,
                  creado_at: nuevoCreadoAt
                };
              }
            }
            return w;
          });
          localStorage.setItem('gym_waitlist_reservas', JSON.stringify(updated));
          return updated;
        });

        if (supabase && updatesParaDb.length > 0) {
          Promise.all(
            updatesParaDb.map(u =>
              supabase.from('lista_espera_reservas').update({ creado_at: u.creado_at }).eq('id', u.id)
            )
          ).then(() => {
            console.log(`[Supabase] ${updatesParaDb.length} registros de lista_espera_reservas actualizados en Supabase.`);
          }).catch(err => {
            console.warn('Error al actualizar orden en lista_espera_reservas:', err);
          });
        }

        addAuditLog('ESPERA_REORDENADA', { turno_id: turnoId, fecha, nuevo_orden: nuevoOrdenClienteIds });
        addToast('success', 'Orden de lista de espera guardado.');
      };

      const procesarPromocionLote = (
        slots: SlotPromocion[],
        opciones?: {
          currentClientes?: Cliente[];
          currentTurnos?: Turno[];
          currentRecuperos?: RecuperoTurno[];
          currentWaitlist?: WaitlistReserva[];
          skipClientesStateUpdate?: boolean;
        }
      ): Cliente[] => {
        const snap = latestStateRef.current;
        const baseClientes = opciones?.currentClientes ?? snap.clientes;
        const baseTurnos = opciones?.currentTurnos ?? snap.turnos;
        const baseRecuperos = opciones?.currentRecuperos ?? snap.recuperos;
        const baseWaitlist = opciones?.currentWaitlist ?? snap.waitlistReservas;

        const res = promoverLoteListaEspera({
          slots,
          clientes: baseClientes,
          turnos: baseTurnos,
          recuperos: baseRecuperos,
          waitlistReservas: baseWaitlist,
          sociosPrioritarios: snap.sociosPrioritarios,
          feriados: snap.feriados
        });

        // Persistir de una sola vez las entradas inválidas que se fueron descartando
        if (res.entradasAEliminar.length > 0) {
          res.entradasAEliminar.forEach(e => {
            if (!e.id.startsWith('matriz-auto-') && !e.id.startsWith('vip-auto-')) {
              persistirEsperaEnSupabase('baja', e.cliente_id, e.turno_id, e.fecha);
            }
          });
        }

        if (res.promovidos.length > 0) {
          // Actualizar ref sincrónicamente para evitar race conditions / dobles promociones en el mismo tick
          waitlistMutationEpochRef.current += 1;
          latestStateRef.current = {
            ...snap,
            clientes: res.clientes,
            turnos: baseTurnos,
            recuperos: baseRecuperos,
            waitlistReservas: res.waitlistReservas
          };

          setWaitlistReservas(res.waitlistReservas);
          localStorage.setItem('gym_waitlist_reservas', JSON.stringify(res.waitlistReservas));

          if (!opciones?.skipClientesStateUpdate) {
            saveState(res.clientes, planes, historialPrecios, baseTurnos, pagos, baseRecuperos, auditLogs);
          }

          // Persistir en Supabase una sola vez por cliente modificado (con todas sus reservas acumuladas)
          if (supabase) {
            for (const cid of res.clientesModificadosIds) {
              const promovido = res.clientes.find(c => c.id === cid);
              if (promovido) {
                supabase.from('clientes')
                  .update({
                    reservas_individuales: promovido.reservas_individuales || [],
                    clases_suspendidas: promovido.clases_suspendidas || []
                  })
                  .eq('id', cid)
                  .then(({ error }) => {
                    if (error) console.error('Error al persistir la reserva del socio promovido:', error);
                  });
              }
            }
          }

          const nuevasNotifs: AlertaNotificacion[] = [];
          for (const promo of res.promovidos) {
            if (!promo.waitlistEntry.id.startsWith('matriz-auto-') && !promo.waitlistEntry.id.startsWith('vip-auto-')) {
              persistirEsperaEnSupabase('baja', promo.waitlistEntry.cliente_id, promo.turnoId, promo.fecha);
            }

            nuevasNotifs.push({
              id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
              tipo: 'SISTEMA',
              titulo: '¡Cupo Asignado por Lista de Espera!',
              mensaje: `Se liberó un cupo y fuiste promovido al turno de las ${promo.horaClase} hs el día ${promo.fecha}.`,
              fecha: new Date().toISOString(),
              leido: false
            });

            addAuditLog('LISTA_ESPERA_PROMOCION_AUTO', {
              cliente: promo.clienteNombre,
              turno_id: promo.turnoId,
              fecha: promo.fecha
            });

            notificarAltaWaitlist(promo.clienteId, promo.turnoId, promo.fecha);
          }

          try {
            const storedNotifs = localStorage.getItem('gym_notificaciones');
            const parsedNotifs = storedNotifs ? JSON.parse(storedNotifs) : [];
            const mergedNotifs = [...nuevasNotifs, ...parsedNotifs];
            localStorage.setItem('gym_notificaciones', JSON.stringify(mergedNotifs));
            setNotificaciones(mergedNotifs);
          } catch (e) { }
        } else if (res.entradasAEliminar.length > 0) {
          latestStateRef.current = {
            ...snap,
            waitlistReservas: res.waitlistReservas
          };
          setWaitlistReservas(res.waitlistReservas);
          localStorage.setItem('gym_waitlist_reservas', JSON.stringify(res.waitlistReservas));
        }

        return res.clientes;
      };

      const procesarPromocionListaEspera = (
        turnoId: string,
        fecha: string,
        currentClientes?: Cliente[],
        excludeClienteId?: string,
        currentWaitlist?: WaitlistReserva[]
      ): Cliente[] => {
        return procesarPromocionLote(
          [{ turnoId, fecha, excludeClienteId }],
          {
            currentClientes,
            currentWaitlist,
            skipClientesStateUpdate: Boolean(currentClientes)
          }
        );
      };

      const sincronizarEsperaTurno = async (turnoId: string, fecha: string): Promise<void> => {
        if (!supabase) return;
        const epochInicio = waitlistMutationEpochRef.current;
        try {
          const turnoUuid = await resolveTurnoUuid(turnoId);
          if (!turnoUuid) return;
          const { data: remoteWl, error: wlErr } = await supabase
            .from('lista_espera_reservas')
            .select('*')
            .eq('turno_id', turnoUuid)
            .eq('fecha', fecha);

          // Si hubo una promoción o baja local mientras la consulta viajaba, no pisar con datos viejos
          if (waitlistMutationEpochRef.current !== epochInicio) return;

          if (!wlErr && remoteWl) {
            const prevWl = latestStateRef.current.waitlistReservas;
            const prevSlotEntries = prevWl.filter(w => w.turno_id === turnoId && w.fecha === fecha);
            const otherSlots = prevWl.filter(w => !(w.turno_id === turnoId && w.fecha === fecha));
            const mappedRemote: WaitlistReserva[] = remoteWl.map(rw => ({
              id: rw.id,
              cliente_id: rw.cliente_id,
              turno_id: turnoId,
              fecha: typeof rw.fecha === 'string' ? rw.fecha.slice(0, 10) : rw.fecha,
              creado_at: rw.creado_at
            }));

            // Solo actualizar estado si efectivamente cambió algo para este turno/fecha
            const sigPrev = prevSlotEntries
              .map(w => `${w.cliente_id}:${w.creado_at}`)
              .sort()
              .join('|');
            const sigRemote = mappedRemote
              .map(w => `${w.cliente_id}:${w.creado_at}`)
              .sort()
              .join('|');

            let combinedAll = prevWl;
            if (sigPrev !== sigRemote) {
              combinedAll = [...otherSlots, ...mappedRemote];
              latestStateRef.current = {
                ...latestStateRef.current,
                waitlistReservas: combinedAll
              };
              setWaitlistReservas(combinedAll);
              localStorage.setItem('gym_waitlist_reservas', JSON.stringify(combinedAll));
            }

            // Promover con el estado más reciente en latestStateRef (evita closures viejos tras await)
            procesarPromocionLote([{ turnoId, fecha }], { currentWaitlist: combinedAll });
          }
        } catch (e) {
          console.warn('Error al sincronizar espera del turno:', e);
        }
      };

      const promoverDeListaEspera = async (
        clienteId: string,
        turnoId: string,
        fecha: string
      ): Promise<{ success: boolean; message: string }> => {
        const snap = latestStateRef.current;
        const cliente = snap.clientes.find(c => c.id === clienteId);
        if (!cliente) return { success: false, message: 'Cliente no encontrado.' };

        const turno = snap.turnos.find(t => t.id === turnoId || t.db_uuid === turnoId);
        const turnoLocalId = turno ? turno.id : turnoId;

        // Invalidar cualquier sincronizarEsperaTurno en vuelo para que no vuelva a meter al socio
        waitlistMutationEpochRef.current += 1;

        const esFijoDelTurno = Boolean(turno && (turno.asignados_ids || []).includes(clienteId));

        // 1. Crear reserva individual manual garantizada (o restaurar su lugar fijo si estaba suspendido)
        const nuevaReserva: ReservaIndividual = {
          id: `res-manual-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          turno_id: turnoLocalId,
          fecha,
          creado_at: new Date().toISOString()
        };

        const yaTieneReserva = (cliente.reservas_individuales || []).some(
          r => r.turno_id === turnoLocalId && r.fecha === fecha
        );

        const filtradasReservas = (cliente.reservas_individuales || []).filter(
          r => !(r.turno_id === turnoLocalId && r.fecha === fecha)
        );
        const nuevasReservas = esFijoDelTurno
          ? (cliente.reservas_individuales || [])
          : yaTieneReserva
            ? (cliente.reservas_individuales || [])
            : [...filtradasReservas, nuevaReserva];

        // Limpiar suspensión de esta fecha si existía para que figure activo en la clase
        const nuevasSuspensiones = (cliente.clases_suspendidas || []).filter(
          s => !(s.turno_id === turnoLocalId && s.fecha === fecha)
        );

        const updatedClientes = snap.clientes.map(c => {
          if (c.id === clienteId) {
            return {
              ...c,
              reservas_individuales: nuevasReservas,
              clases_suspendidas: nuevasSuspensiones
            };
          }
          return c;
        });

        // 2. Remover de waitlist local y actualizar latestStateRef sincrónicamente
        const newWl = snap.waitlistReservas.filter(
          w => !(w.cliente_id === clienteId && (w.turno_id === turnoLocalId || w.turno_id === turnoId) && w.fecha === fecha)
        );
        latestStateRef.current = {
          ...snap,
          clientes: updatedClientes,
          waitlistReservas: newWl
        };
        setWaitlistReservas(newWl);
        localStorage.setItem('gym_waitlist_reservas', JSON.stringify(newWl));

        // 3. Persistir estado local (saveState actualiza clientes + localStorage)
        saveState(updatedClientes, planes, historialPrecios, snap.turnos, pagos, snap.recuperos, auditLogs);

        // 4. Esperar a que Supabase confirme AMBOS cambios (reserva del cliente + baja en lista de espera)
        if (supabase) {
          const [updateCliRes] = await Promise.all([
            supabase
              .from('clientes')
              .update({
                reservas_individuales: nuevasReservas,
                clases_suspendidas: nuevasSuspensiones
              })
              .eq('id', clienteId),
            persistirEsperaEnSupabase('baja', clienteId, turnoLocalId, fecha)
          ]);
          if (updateCliRes.error) {
            console.error('Error al persistir promoción manual en Supabase:', updateCliRes.error);
          }
        }

        // 5. Notificaciones y Auditoría
        const horaClase = turno ? turno.hora : '00:00';
        const newNotif: AlertaNotificacion = {
          id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
          tipo: 'SISTEMA',
          titulo: '¡Cupo Asignado a la Clase!',
          mensaje: `Fuiste promovido/a al turno de las ${horaClase} hs el día ${fecha}.`,
          fecha: new Date().toISOString(),
          leido: false
        };

        try {
          const storedNotifs = localStorage.getItem('gym_notificaciones');
          const parsedNotifs = storedNotifs ? JSON.parse(storedNotifs) : [];
          localStorage.setItem('gym_notificaciones', JSON.stringify([newNotif, ...parsedNotifs]));
          setNotificaciones([newNotif, ...parsedNotifs]);
        } catch (e) { }

        addAuditLog('LISTA_ESPERA_PROMOCION_MANUAL', {
          cliente: `${cliente.nombre} ${cliente.apellido}`,
          turno_id: turnoLocalId,
          fecha
        });

        notificarAltaWaitlist(clienteId, turnoLocalId, fecha);

        return {
          success: true,
          message: `¡${cliente.nombre} ${cliente.apellido} promovido/a a la clase exitosamente!`
        };
      };

      const cancelarReservaIndividual = (clienteId: string, reservaId: string) => {
        const cliente = clientes.find(c => c.id === clienteId);
        if (!cliente) return { success: false, message: 'Cliente no encontrado.' };

        const reserva = (cliente.reservas_individuales || []).find(r => r.id === reservaId);
        if (!reserva) return { success: false, message: 'Reserva no encontrada.' };

        const turno = turnos.find(t => t.id === reserva.turno_id);
        const horaClase = turno ? turno.hora : '00:00';

        // Check 3 hours notice
        const now = new Date();
        const classDateTime = new Date(`${reserva.fecha}T${horaClase}:00`);
        const diffHours = (classDateTime.getTime() - now.getTime()) / (1000 * 60 * 60);

        const reintegrado = diffHours >= 3.0;

        const updatedClientes = clientes.map(c => {
          if (c.id === clienteId) {
            const filtradas = (c.reservas_individuales || []).filter(r => r.id !== reservaId);

            // Registrar siempre la suspensión/cancelación para que el sistema sepa
            // que el socio no asistirá en esta fecha y NO lo vuelva a auto-promover (especialmente si es VIP).
            const yaSuspendida = (c.clases_suspendidas || []).some(
              s => s.turno_id === reserva.turno_id && s.fecha === reserva.fecha
            );
            const clasesSuspendidas = yaSuspendida
              ? [...(c.clases_suspendidas || [])]
              : [
                ...(c.clases_suspendidas || []),
                {
                  turno_id: reserva.turno_id,
                  fecha: reserva.fecha,
                  reintegrado,
                  creado_at: new Date().toISOString()
                }
              ];

            return {
              ...c,
              reservas_individuales: filtradas,
              clases_suspendidas: clasesSuspendidas
            };
          }
          return c;
        });

        // Limpiar también cualquier fila en la espera de este turno y fecha para este socio
        const newWl = waitlistReservas.filter(w => !(w.cliente_id === clienteId && w.turno_id === reserva.turno_id && w.fecha === reserva.fecha));
        setWaitlistReservas(newWl);
        localStorage.setItem('gym_waitlist_reservas', JSON.stringify(newWl));
        persistirEsperaEnSupabase('baja', clienteId, reserva.turno_id, reserva.fecha);

        const finalClientes = procesarPromocionListaEspera(reserva.turno_id, reserva.fecha, updatedClientes, clienteId);
        saveState(finalClientes, planes, historialPrecios, turnos, pagos, recuperos, auditLogs);
        sincronizarEsperaTurno(reserva.turno_id, reserva.fecha);

        if (supabase) {
          const targetClient = finalClientes.find(c => c.id === clienteId);
          if (targetClient) {
            supabase.from('clientes').update({
              reservas_individuales: targetClient.reservas_individuales || [],
              clases_suspendidas: targetClient.clases_suspendidas || []
            }).eq('id', clienteId).then(({ error }) => {
              if (error) console.error("Error al actualizar cancelacion en Supabase:", error);
            });
          }
        }
        addAuditLog('RESERVA_INDIVIDUAL_CANCELADA', {
          cliente: `${cliente.nombre} ${cliente.apellido}`,
          turno_id: reserva.turno_id,
          fecha: reserva.fecha,
          reintegrado
        });

        if (reintegrado) {
          return { success: true, message: 'Reserva cancelada. Cupo reintegrado a tu balance mensual.' };
        } else {
          return { success: true, message: 'Reserva liberada para el gimnasio. El cupo no se reintegra por cancelarse con menos de 3 horas de anticipación.' };
        }
      };

      const suspenderClaseFija = (clienteId: string, turnoId: string, fecha: string) => {
        const cliente = clientes.find(c => c.id === clienteId);
        if (!cliente) return { success: false, message: 'Cliente no encontrado.' };

        if (!cliente.turnos_fijos.includes(turnoId)) {
          return { success: false, message: 'No tienes este turno asignado como fijo.' };
        }

        const alreadySuspended = (cliente.clases_suspendidas || []).some(s => s.turno_id === turnoId && s.fecha === fecha);
        if (alreadySuspended) {
          return { success: false, message: 'Esta sesión ya ha sido suspendida para esta fecha.' };
        }

        const turno = turnos.find(t => t.id === turnoId);
        const horaClase = turno ? turno.hora : '00:00';

        // Check 3 hours notice
        const now = new Date();
        const classDateTime = new Date(`${fecha}T${horaClase}:00`);
        const diffHours = (classDateTime.getTime() - now.getTime()) / (1000 * 60 * 60);

        const reintegrado = diffHours >= 3.0;

        const updatedClientes = clientes.map(c => {
          if (c.id === clienteId) {
            const clasesSuspendidas = [...(c.clases_suspendidas || [])];
            clasesSuspendidas.push({
              turno_id: turnoId,
              fecha,
              reintegrado,
              creado_at: new Date().toISOString()
            });

            return {
              ...c,
              clases_suspendidas: clasesSuspendidas
            };
          }
          return c;
        });

        const finalClientes = procesarPromocionListaEspera(turnoId, fecha, updatedClientes, clienteId);
        saveState(finalClientes, planes, historialPrecios, turnos, pagos, recuperos, auditLogs);
        sincronizarEsperaTurno(turnoId, fecha);

        if (supabase) {
          const targetClient = finalClientes.find(c => c.id === clienteId);
          if (targetClient) {
            supabase.from('clientes').update({
              clases_suspendidas: targetClient.clases_suspendidas || []
            }).eq('id', clienteId).then(({ error }) => {
              if (error) console.error("Error al actualizar suspension en Supabase:", error);
            });
          }
        }
        addAuditLog('CLASE_FIJA_SUSPENDIDA', {
          cliente: `${cliente.nombre} ${cliente.apellido}`,
          turno_id: turnoId,
          fecha,
          reintegrado
        });

        if (reintegrado) {
          return { success: true, message: 'Sesión suspendida. Cupo de recuperación acreditado en tus disponibles.' };
        } else {
          return { success: true, message: 'Sesión suspendida. El cupo no se acredita por suspender con menos de 3 horas de anticipación.' };
        }
      };

      const revertirSuspensionClaseFija = (clienteId: string, turnoId: string, fecha: string) => {
        const cliente = clientes.find(c => c.id === clienteId);
        if (!cliente) return { success: false, message: 'Cliente no encontrado.' };

        const isSuspended = (cliente.clases_suspendidas || []).some(s => s.turno_id === turnoId && s.fecha === fecha);
        if (!isSuspended) {
          return { success: false, message: 'Esta sesión no está suspendida para esta fecha.' };
        }

        const turno = turnos.find(t => t.id === turnoId);
        if (turno) {
          const statusFeriado = estadoTurnoFeriado(fecha, turno.hora, latestStateRef.current.feriados);
          if (statusFeriado.cerrado) {
            return { success: false, message: statusFeriado.motivo || 'Este turno se encuentra cerrado por feriado.' };
          }
          // Este socio está suspendido ese día, así que hoy NO cuenta en la ocupación.
          // Retomar lo suma de nuevo: hay que ver si entra. Antes esta copia de la
          // fórmula se olvidaba de los recuperos y dejaba retomar por encima del cupo.
          const o = calcularOcupacion(turno, fecha, clientes, recuperos);
          if (o.total >= turno.cupo_maximo) {
            return { success: false, message: `El turno se encuentra completo para retomar en esta fecha (${o.total}/${turno.cupo_maximo}).` };
          }
        }

        const updatedClientes = clientes.map(c => {
          if (c.id === clienteId) {
            const clasesSuspendidas = (c.clases_suspendidas || []).filter(
              s => !(s.turno_id === turnoId && s.fecha === fecha)
            );
            return {
              ...c,
              clases_suspendidas: clasesSuspendidas
            };
          }
          return c;
        });

        saveState(updatedClientes, planes, historialPrecios, turnos, pagos, recuperos, auditLogs);

        if (supabase) {
          const targetClient = updatedClientes.find(c => c.id === clienteId);
          if (targetClient) {
            supabase.from('clientes').update({
              clases_suspendidas: targetClient.clases_suspendidas || []
            }).eq('id', clienteId).then(({ error }) => {
              if (error) console.error("Error al actualizar suspension en Supabase:", error);
            });
          }
        }

        addAuditLog('CLASE_FIJA_RESTABLECIDA', {
          cliente: `${cliente.nombre} ${cliente.apellido}`,
          turno_id: turnoId,
          fecha
        });

        return { success: true, message: 'Asistencia restablecida con éxito.' };
      };

      const asignarProfesorTurno = (turnoId: string, profesor: string) => {
        const updated = turnos.map(t => {
          if (t.id === turnoId) {
            return { ...t, profesor: profesor.trim() || undefined };
          }
          return t;
        });
        saveState(clientes, planes, historialPrecios, updated, pagos, recuperos, auditLogs);

        if (supabase) {
          const dbUuid = getUuidFromTurnoId(turnoId);
          if (dbUuid) {
            supabase.from('turnos').update({
              profesor: profesor.trim() || null
            }).eq('id', dbUuid).then(({ error }) => {
              if (error) console.error("Error al actualizar profesor del turno en Supabase:", error);
            });
          }
        }
        addAuditLog('PROFESOR_TURNO_ASIGNADO', { turno_id: turnoId, profesor });
      };

      const registrarVacaciones = (clienteId: string, fechaInicio: string, fechaFin: string) => {
        const cliente = clientes.find(c => c.id === clienteId);
        if (!cliente) return { success: false, message: 'Cliente no encontrado.' };

        const start = new Date(fechaInicio + 'T00:00:00');
        const end = new Date(fechaFin + 'T00:00:00');
        if (isNaN(start.getTime()) || isNaN(end.getTime()) || start > end) {
          return { success: false, message: 'Rango de fechas inválido.' };
        }

        const localRecs = [...recuperos];
        const nuevasSuspensiones: { turno_id: string; fecha: string; reintegrado: boolean; creado_at: string }[] = [];
        const removedReservaIds = new Set<string>();
        const newlyCreatedRecs: RecuperoTurno[] = [];
        let inasistenciasRegistradas = 0;

        // Helper: generate recovery ticket
        const addRecupero = (turnoId: string, dateStr: string, idx: number) => {
          const expDate = new Date(dateStr + 'T00:00:00');
          expDate.setDate(expDate.getDate() + 30);
          const expDateStr = expDate.toISOString().slice(0, 10);
          const rec: RecuperoTurno = {
            id: `rec-${Date.now()}-${idx}`,
            cliente_id: clienteId,
            cliente_nombre: `${cliente.nombre} ${cliente.apellido}`,
            turno_original_id: turnoId,
            fecha_inasistencia: dateStr,
            turno_recupero_id: 'PENDIENTE_DEFINICION',
            fecha_recupero: '',
            estado: 'PENDIENTE',
            fecha_limite: expDateStr
          };
          localRecs.push(rec);
          newlyCreatedRecs.push(rec);
        };

        // Day-of-week index map
        const daysMap: Record<string, number> = {
          DOMINGO: 0, LUNES: 1, MARTES: 2, MIERCOLES: 3, JUEVES: 4, VIERNES: 5, SABADO: 6
        };

        // --- 1. TURNOS FIJOS ---
        // For each fixed shift, iterate all dates in range that match its weekday
        (cliente.turnos_fijos || []).forEach(tfId => {
          const turno = turnos.find(t => t.id === tfId);
          if (!turno) return;
          const targetDow = daysMap[turno.dia];
          if (targetDow === undefined) return;

          const cur = new Date(start);
          while (cur <= end) {
            if (cur.getDay() === targetDow) {
              const dateStr = cur.toISOString().slice(0, 10);
              const alreadySuspended =
                (cliente.clases_suspendidas || []).some(s => s.turno_id === tfId && s.fecha === dateStr) ||
                nuevasSuspensiones.some(s => s.turno_id === tfId && s.fecha === dateStr);

              if (!alreadySuspended) {
                nuevasSuspensiones.push({ turno_id: tfId, fecha: dateStr, reintegrado: true, creado_at: new Date().toISOString() });
                addRecupero(tfId, dateStr, inasistenciasRegistradas);
                inasistenciasRegistradas++;
              }
            }
            cur.setDate(cur.getDate() + 1);
          }
        });

        // --- 2. TURNOS VARIABLES (reservas individuales) ---
        (cliente.reservas_individuales || []).forEach(res => {
          const resDate = new Date(res.fecha + 'T00:00:00');
          if (resDate >= start && resDate <= end && !removedReservaIds.has(res.id)) {
            removedReservaIds.add(res.id);

            const alreadySuspended =
              (cliente.clases_suspendidas || []).some(s => s.turno_id === res.turno_id && s.fecha === res.fecha) ||
              nuevasSuspensiones.some(s => s.turno_id === res.turno_id && s.fecha === res.fecha);

            if (!alreadySuspended) {
              nuevasSuspensiones.push({ turno_id: res.turno_id, fecha: res.fecha, reintegrado: true, creado_at: new Date().toISOString() });
              addRecupero(res.turno_id, res.fecha, inasistenciasRegistradas);
              inasistenciasRegistradas++;
            }
          }
        });

        // Track which (turnoId, fecha) combos from variable reservations need waitlist processing
        const cancelledVariableSlots: { turnoId: string; fecha: string }[] = [];

        if (inasistenciasRegistradas > 0) {
          let updatedClientes = clientes.map(c => {
            if (c.id === clienteId) {
              const filteredReservas = (c.reservas_individuales || []).filter(r => !removedReservaIds.has(r.id));
              return {
                ...c,
                reservas_individuales: filteredReservas,
                clases_suspendidas: [...(c.clases_suspendidas || []), ...nuevasSuspensiones]
              };
            }
            return c;
          });

          // Collect cancelled variable slots for waitlist processing
          (cliente.reservas_individuales || []).forEach(res => {
            if (removedReservaIds.has(res.id)) {
              cancelledVariableSlots.push({ turnoId: res.turno_id, fecha: res.fecha });
            }
          });

          // Procesar atómicamente las promociones para TODOS los cupos liberados (tanto fijos suspendidos como reservas canceladas)
          const todosLosSlotsLiberados: SlotPromocion[] = [
            ...nuevasSuspensiones.map(s => ({ turnoId: s.turno_id, fecha: s.fecha, excludeClienteId: clienteId })),
            ...cancelledVariableSlots.map(s => ({ turnoId: s.turnoId, fecha: s.fecha, excludeClienteId: clienteId }))
          ];
          if (todosLosSlotsLiberados.length > 0) {
            updatedClientes = procesarPromocionLote(todosLosSlotsLiberados, {
              currentClientes: updatedClientes,
              currentRecuperos: localRecs,
              skipClientesStateUpdate: true
            });
          }

          saveState(updatedClientes, planes, historialPrecios, turnos, pagos, localRecs, auditLogs, novedades);
          syncRecuperosToSupabase(newlyCreatedRecs);

          // Sync updated client to Supabase
          if (supabase) {
            const targetClient = updatedClientes.find(c => c.id === clienteId);
            if (targetClient) {
              supabase.from('clientes').update({
                reservas_individuales: targetClient.reservas_individuales || [],
                clases_suspendidas: targetClient.clases_suspendidas || []
              }).eq('id', clienteId).then(({ error }) => {
                if (error) console.error('Error al sincronizar vacaciones en Supabase:', error);
              });
            }
          }

          addAuditLog('CLIENTE_REGISTRO_VACACIONES', {
            cliente: `${cliente.nombre} ${cliente.apellido}`,
            desde: fechaInicio,
            hasta: fechaFin,
            dias_afectados: inasistenciasRegistradas
          });

          return { success: true, message: `Vacaciones / Viaje registrado. Se dieron de baja ${inasistenciasRegistradas} clase${inasistenciasRegistradas !== 1 ? 's' : ''} (fijas y/o variables) y se generaron sus cupones de recupero.` };
        }

        return { success: false, message: 'No se encontraron clases fijas ni reservas de cupos para este socio en el rango de fechas seleccionado.' };
      };

      // TRANSFERENCIAS EN REVISIÓN
      const solicitarPagoTransferencia = (clienteId: string, montoCustom?: number, mesCustom?: string): { success: boolean; message: string } => {
        const cli = clientes.find(c => c.id === clienteId);
        if (!cli) return { success: false, message: 'Cliente no encontrado.' };

        // Check if there's already a pending review for this client
        const yaExiste = pagosEnRevision.some(p => p.cliente_id === clienteId && p.estado === 'PENDIENTE');
        if (yaExiste) return { success: false, message: 'Ya existe una transferencia en revisión para este socio.' };

        const hasDebt = cli.deuda_acumulada > 0 || cli.estado === 'CON_DEUDA' || cli.estado === 'MOROSO';
        const planDelSocio = planes.find(p => p.id === cli.plan_id);
        const planPrecio = cli.precio_personalizado ?? (planDelSocio ? planDelSocio.precio : 0);
        const montoRevision = montoCustom !== undefined && montoCustom > 0
          ? montoCustom
          : (hasDebt ? cli.deuda_acumulada : planPrecio);

        const targetMes = mesCustom || new Date().toISOString().slice(0, 7);

        const nuevaRevision: PagoEnRevision = {
          id: `rev-${Date.now()}`,
          cliente_id: clienteId,
          cliente_nombre_completo: `${cli.nombre} ${cli.apellido}`,
          monto: montoRevision,
          mes_correspondiente: targetMes,
          solicitado_por_email: cli.email,
          solicitado_at: new Date().toISOString(),
          estado: 'PENDIENTE'
        };

        const updated = [nuevaRevision, ...pagosEnRevision];
        setPagosEnRevision(updated);
        localStorage.setItem('gym_pagos_revision', JSON.stringify(updated));
        return { success: true, message: '¡Transferencia enviada! El equipo de KAHA GYM la revisará y confirmará tu pago.' };
      };

      const aprobarPagoTransferencia = (revisionId: string, adminEmail: string, destinoTransferencia?: 'JUANCHI' | 'RULO' | string, montoOverride?: number): { success: boolean; message: string } => {
        const revision = pagosEnRevision.find(p => p.id === revisionId);
        if (!revision) return { success: false, message: 'Revisión no encontrada.' };

        const cli = clientes.find(c => c.id === revision.cliente_id);
        const planDelSocio = cli ? planes.find(p => p.id === cli.plan_id) : undefined;
        const planPrecio = cli?.precio_personalizado ?? (planDelSocio ? planDelSocio.precio : 0);
        const hasDebt = cli ? (cli.deuda_acumulada > 0 || cli.estado === 'CON_DEUDA' || cli.estado === 'MOROSO') : false;

        // Si la revisión tenía monto 0 o se pasa montoOverride, aseguramos el monto real
        const montoFinal = montoOverride !== undefined && montoOverride > 0
          ? montoOverride
          : revision.monto > 0
            ? revision.monto
            : (hasDebt ? (cli?.deuda_acumulada || planPrecio) : planPrecio);

        const destino = destinoTransferencia || 'JUANCHI';

        // Register the actual payment
        const res = registrarPago({
          cliente_id: revision.cliente_id,
          cliente_nombre_completo: revision.cliente_nombre_completo,
          monto: montoFinal,
          medio_pago: 'TRANSFERENCIA',
          mes_correspondiente: revision.mes_correspondiente,
          hash_transaccion: `TRF-APROBADO-${revisionId}`,
          destino_transferencia: destino,
          registrado_por: adminEmail
        }, adminEmail);

        if (!res.success) return res;

        // Mark as approved
        const updated = pagosEnRevision.map(p => p.id === revisionId ? { ...p, monto: montoFinal, estado: 'APROBADO' as const, destino_transferencia: destino } : p);
        setPagosEnRevision(updated);
        localStorage.setItem('gym_pagos_revision', JSON.stringify(updated));
        return { success: true, message: `Transferencia a ${destino} aprobada y pago de $${montoFinal.toLocaleString('es-AR')} registrado correctamente.` };
      };

      const rechazarPagoTransferencia = (revisionId: string): { success: boolean; message: string } => {
        const revision = pagosEnRevision.find(p => p.id === revisionId);
        if (!revision) return { success: false, message: 'Revisión no encontrada.' };

        const updated = pagosEnRevision.map(p => p.id === revisionId ? { ...p, estado: 'RECHAZADO' as const } : p);
        setPagosEnRevision(updated);
        localStorage.setItem('gym_pagos_revision', JSON.stringify(updated));
        return { success: true, message: 'Transferencia rechazada.' };
      };

      // CLIENT PAGOS OPERATIONS
      const registrarPago = (pagoData: Omit<Pago, 'id' | 'creado_at' | 'fecha_pago'>, userEmail: string) => {
        const isExterno = Boolean(pagoData.es_externo || (pagoData.cliente_id && pagoData.cliente_id.startsWith('ext-')));
        const cli = isExterno ? null : clientes.find(c => c.id === pagoData.cliente_id);
        if (!cli && !isExterno) return { success: false, message: 'Cliente no encontrado.' };

        const pagadorExt = isExterno ? pagadoresExternos.find(pe => pe.id === pagoData.cliente_id) : null;
        const nombreCompleto = isExterno
          ? (pagoData.cliente_nombre_completo || pagadorExt?.nombre || 'Pagador Externo')
          : `${cli!.nombre} ${cli!.apellido}`;

        let cleanHash = pagoData.hash_transaccion?.trim() || `TXN-${Date.now()}`;

        // Prevención de duplicados por hash:
        // Solo bloqueamos si es exactamente el MISMO cliente/pagador, para el MISMO mes y con el MISMO hash
        if (pagoData.hash_transaccion) {
          const cleanInputHash = pagoData.hash_transaccion.trim();
          const duplicadoMismoClienteYMes = pagos.some(
            p => (p.hash_transaccion === cleanInputHash || p.hash_transaccion?.startsWith(`${cleanInputHash}#`)) &&
              p.cliente_id === pagoData.cliente_id &&
              p.mes_correspondiente === pagoData.mes_correspondiente
          );
          if (duplicadoMismoClienteYMes) {
            return { success: false, message: 'Este pago ya se encuentra registrado para este pagador y mes (Detección de duplicado).' };
          }
        }

        // Generar UUID real compatible con Supabase
        const pagoId = typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `pay-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

        // Si el hash ya existe en otro pago (ej: 1 transferencia bancaria que cubre múltiples cuotas o personas),
        // agregamos un sufijo único para no violar la restricción UNIQUE de la columna hash_transaccion en Supabase.
        if (pagos.some(p => p.hash_transaccion === cleanHash)) {
          cleanHash = `${cleanHash}#${pagoId.slice(0, 6)}`;
        }

        const now = new Date().toISOString();

        const nuevoPago: Pago = {
          ...pagoData,
          id: pagoId,
          cliente_nombre_completo: nombreCompleto,
          es_externo: isExterno,
          concepto: pagoData.concepto || pagadorExt?.concepto || undefined,
          fecha_pago: now,
          hash_transaccion: cleanHash,
          creado_at: now
        };

        // Actualizar ficha del cliente (solo si es un socio del gimnasio)
        let updatedClientes = clientes;
        if (cli) {
          updatedClientes = clientes.map(c => {
            if (c.id === pagoData.cliente_id) {
              const nuevaDeuda = Math.max(0, c.deuda_acumulada - pagoData.monto);
              let ultimoMes = c.ultimo_mes_pagado;
              if (!ultimoMes || pagoData.mes_correspondiente > ultimoMes) {
                ultimoMes = pagoData.mes_correspondiente;
              }
              let nuevoEstado = c.estado;
              if (nuevaDeuda === 0) {
                nuevoEstado = 'ACTIVO';
              } else if (nuevoEstado === 'MOROSO' && nuevaDeuda > 0) {
                nuevoEstado = 'CON_DEUDA';
              }
              return {
                ...c,
                activo: nuevaDeuda === 0 ? true : c.activo,
                deuda_acumulada: nuevaDeuda,
                ultimo_mes_pagado: ultimoMes,
                estado: nuevoEstado as EstadoCliente
              };
            }
            return c;
          });
        }

        const updatedPagos = [nuevoPago, ...pagos];

        saveState(updatedClientes, planes, historialPrecios, turnos, updatedPagos, recuperos, auditLogs);

        if (supabase) {
          // 1. Insertar pago en Supabase
          const isUuid = (str: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
          const dbClienteId = (isExterno || !isUuid(nuevoPago.cliente_id)) ? null : nuevoPago.cliente_id;

          const pagoInsertPayload: any = {
            id: pagoId,
            cliente_id: dbClienteId,
            monto: nuevoPago.monto,
            medio_pago: nuevoPago.medio_pago,
            mes_correspondiente: nuevoPago.mes_correspondiente,
            hash_transaccion: cleanHash,
            destino_transferencia: nuevoPago.destino_transferencia || null,
            fecha_pago: now,
            creado_at: now
          };
          if (nuevoPago.es_externo) pagoInsertPayload.es_externo = true;
          if (nuevoPago.concepto) pagoInsertPayload.concepto = nuevoPago.concepto;
          if (nuevoPago.cliente_nombre_completo) pagoInsertPayload.cliente_nombre_completo = nuevoPago.cliente_nombre_completo;

          supabase.from('pagos').insert(pagoInsertPayload).then(({ error }) => {
            if (error) {
              console.error('[Supabase] Error al insertar pago:', error.message, error.details, error.hint);
              // Reintento seguro con payload estándar
              const safePayload = {
                id: pagoId,
                cliente_id: dbClienteId,
                monto: nuevoPago.monto,
                medio_pago: nuevoPago.medio_pago,
                mes_correspondiente: nuevoPago.mes_correspondiente,
                hash_transaccion: cleanHash,
                fecha_pago: now,
                creado_at: now
              };
              supabase.from('pagos').insert(safePayload);
            } else {
              console.log('[Supabase] Pago guardado correctamente:', pagoId);
            }
          });

          // 2. Actualizar deuda y estado del cliente en Supabase si es socio
          if (cli) {
            const targetClient = updatedClientes.find(c => c.id === pagoData.cliente_id);
            if (targetClient) {
              supabase.from('clientes').update({
                activo: targetClient.activo,
                deuda_acumulada: targetClient.deuda_acumulada,
                ultimo_mes_pagado: targetClient.ultimo_mes_pagado,
                estado: targetClient.estado
              }).eq('id', pagoData.cliente_id).then(({ error }) => {
                if (error) console.error('[Supabase] Error al actualizar deuda del cliente:', error.message);
              });
            }
          }
        }

        addAuditLog('PAGO_REGISTRADO', {
          cliente: nombreCompleto + (isExterno ? ' [EXTERNO]' : ''),
          monto: pagoData.monto,
          mes: pagoData.mes_correspondiente,
          medio: pagoData.medio_pago,
          registrado_por: userEmail
        }, userEmail);

        addNotificacion(
          'PAGO_REALIZADO',
          isExterno ? 'Ingreso Externo Confirmado 🏢' : 'Pago Confirmado 💰',
          isExterno
            ? `Se registró un cobro de $${pagoData.monto.toLocaleString('es-AR')} ARS a ${nombreCompleto} (${nuevoPago.concepto || 'Ingreso externo'}).`
            : `El socio ${cli!.nombre} ${cli!.apellido} abonó $${pagoData.monto.toLocaleString('es-AR')} ARS por el mes de ${pagoData.mes_correspondiente} (${pagoData.medio_pago === 'MERCADO_PAGO' ? 'Mercado Pago' : pagoData.medio_pago}).`
        );

        // ── Novedad privada de agradecimiento solo para socios del gimnasio ───────────────
        if (cli) {
          const yaTieneMensajeGracias = novedades.some(n =>
            n.socio_id === cli.id && n.titulo.includes('Gracias por tu pago')
          );

          if (!yaTieneMensajeGracias) {
            const GRACIAS_PAGO = `Ya lo registramos y tus turnos fijos se renovaron correctamente 🙌\n\nRecordá que, si algún día vas a ausentarte, podés avisarlo directamente desde la app. De esta manera liberamos ese lugar para que otra persona pueda aprovecharlo y facilitamos la organización de recuperaciones para todos.\n\nEntre todos hacemos que KAHA funcione cada vez mejor 🤝💚`;
            addNovedad({
              titulo: '💚 ¡Gracias por tu pago!',
              contenido: GRACIAS_PAGO,
              categoria: 'INFORMACION',
              destacado: false,
              creado_por: 'KAHA GYM',
              socio_id: cli.id
            });
          }
        }

        addToast('add', isExterno ? 'Ingreso externo registrado exitosamente.' : 'Pago registrado exitosamente.');

        return {
          success: true,
          message: isExterno ? 'Ingreso externo registrado exitosamente.' : 'Pago registrado exitosamente. Comprobante de cobertura generado.'
        };
      };

      // CLIENT PAGOS OPERATIONS - MULTIPLES (Lote / Batch / Cuotas múltiples)
      const registrarPagosMultiples = (
        pagosList: Array<{
          cliente_id: string;
          monto: number;
          medio_pago: MedioPago;
          mes_correspondiente: string;
          hash_transaccion?: string;
          destino_transferencia?: 'JUANCHI' | 'RULO' | 'EFECTIVO';
          registrado_por?: string;
          fecha_pago?: string;
          es_externo?: boolean;
          concepto?: string;
          cliente_nombre_completo?: string;
        }>,
        userEmail: string = 'operator@gimnasio.com.ar'
      ): { success: boolean; message: string; generatedPagos: Pago[] } => {
        if (!pagosList || pagosList.length === 0) {
          return { success: false, message: 'No hay pagos para registrar.', generatedPagos: [] };
        }

        // Validación preliminar de todos los ítems
        for (const p of pagosList) {
          const isExt = Boolean(p.es_externo || (p.cliente_id && p.cliente_id.startsWith('ext-')));
          const cli = isExt ? null : clientes.find(c => c.id === p.cliente_id);
          const pagadorExt = isExt ? pagadoresExternos.find(pe => pe.id === p.cliente_id) : null;
          if (!cli && !isExt) {
            return { success: false, message: `Socio no encontrado para uno de los cobros.`, generatedPagos: [] };
          }
          const titular = isExt ? (p.cliente_nombre_completo || pagadorExt?.nombre || 'Pagador Externo') : `${cli!.nombre} ${cli!.apellido}`;
          if (isNaN(p.monto) || p.monto <= 0) {
            return { success: false, message: `El monto para ${titular} debe ser mayor a 0 pesos.`, generatedPagos: [] };
          }
          if (!p.mes_correspondiente) {
            return { success: false, message: `Falta mes correspondiente para ${titular}.`, generatedPagos: [] };
          }
        }

        const now = new Date().toISOString();
        const nuevosPagos: Pago[] = [];
        const baseHash = (pagosList[0]?.hash_transaccion?.trim()) || `MP-${Date.now()}`;

        // Copia de trabajo para acumular secuencialmente las reducciones de deuda
        let currentClientes = [...clientes];

        pagosList.forEach((pagoItem, idx) => {
          const pagoId = typeof crypto !== 'undefined' && crypto.randomUUID
            ? crypto.randomUUID()
            : `pay-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 9)}`;

          // Asignar hash único a cada registro para evitar colisión de la restricción UNIQUE de Supabase
          let itemHash = pagosList.length > 1
            ? `${baseHash}#${idx + 1}`
            : baseHash;

          // Si colisiona con algún pago preexistente en la base
          if (pagos.some(p => p.hash_transaccion === itemHash)) {
            itemHash = `${itemHash}_${pagoId.slice(0, 4)}`;
          }

          const isExt = Boolean(pagoItem.es_externo || (pagoItem.cliente_id && pagoItem.cliente_id.startsWith('ext-')));
          const cli = isExt ? null : currentClientes.find(c => c.id === pagoItem.cliente_id);
          const pagadorExt = isExt ? pagadoresExternos.find(pe => pe.id === pagoItem.cliente_id) : null;
          const nombreCompleto = isExt
            ? (pagoItem.cliente_nombre_completo || pagadorExt?.nombre || 'Pagador Externo')
            : (cli ? `${cli.nombre} ${cli.apellido}` : '');

          const nuevoPago: Pago = {
            id: pagoId,
            cliente_id: pagoItem.cliente_id,
            cliente_nombre_completo: nombreCompleto,
            monto: pagoItem.monto,
            medio_pago: pagoItem.medio_pago,
            mes_correspondiente: pagoItem.mes_correspondiente,
            hash_transaccion: itemHash,
            destino_transferencia: pagoItem.destino_transferencia || 'RULO',
            registrado_por: userEmail,
            fecha_pago: pagoItem.fecha_pago || now,
            creado_at: now,
            es_externo: isExt,
            concepto: pagoItem.concepto || pagadorExt?.concepto || undefined
          };

          nuevosPagos.push(nuevoPago);

          // Reducción acumulativa de la deuda del cliente (solo socios de KAHA)
          if (cli) {
            currentClientes = currentClientes.map(c => {
              if (c.id === pagoItem.cliente_id) {
                const nuevaDeuda = Math.max(0, c.deuda_acumulada - pagoItem.monto);
                let ultimoMes = c.ultimo_mes_pagado;
                if (!ultimoMes || pagoItem.mes_correspondiente > ultimoMes) {
                  ultimoMes = pagoItem.mes_correspondiente;
                }
                let nuevoEstado = c.estado;
                if (nuevaDeuda === 0) {
                  nuevoEstado = 'ACTIVO';
                } else if (nuevoEstado === 'MOROSO' && nuevaDeuda > 0) {
                  nuevoEstado = 'CON_DEUDA';
                }
                return {
                  ...c,
                  activo: nuevaDeuda === 0 ? true : c.activo,
                  deuda_acumulada: nuevaDeuda,
                  ultimo_mes_pagado: ultimoMes,
                  estado: nuevoEstado as EstadoCliente
                };
              }
              return c;
            });
          }
        });

        const updatedPagos = [...nuevosPagos, ...pagos];

        // Guardado atómico en React State y localStorage
        saveState(currentClientes, planes, historialPrecios, turnos, updatedPagos, recuperos, auditLogs);

        // Sincronización con Supabase en lote
        if (supabase) {
          const payloads = nuevosPagos.map(np => {
            const item: any = {
              id: np.id,
              cliente_id: (np.es_externo || !isUuid(np.cliente_id)) ? null : np.cliente_id,
              monto: np.monto,
              medio_pago: np.medio_pago,
              mes_correspondiente: np.mes_correspondiente,
              hash_transaccion: np.hash_transaccion,
              destino_transferencia: np.destino_transferencia || null,
              fecha_pago: np.fecha_pago,
              creado_at: np.creado_at
            };
            if (np.es_externo) item.es_externo = true;
            if (np.concepto) item.concepto = np.concepto;
            if (np.cliente_nombre_completo) item.cliente_nombre_completo = np.cliente_nombre_completo;
            return item;
          });

          supabase.from('pagos').insert(payloads).then(({ error }) => {
            if (error) {
              console.error('[Supabase] Error al registrar pagos múltiples:', error.message, error.details);
              // Si destino_transferencia no existe en schema, reintentar sin ella
              if (error.code === '42703' || error.message?.includes('destino_transferencia')) {
                const safePayloads = payloads.map(p => {
                  const cp = { ...p };
                  delete (cp as any).destino_transferencia;
                  return cp;
                });
                supabase.from('pagos').insert(safePayloads);
              }
            } else {
              console.log(`[Supabase] ${nuevosPagos.length} pagos insertados exitosamente.`);
              // El recibo sale sólo después de que Supabase confirmó las filas.
              // Los pagos divididos en varios medios se dejan para envío manual:
              // cada fila representa sólo una parte y enviar ambas duplicaría chats.
              if (sessionStorage.getItem('kaha_receipt_auth') === '1') {
                nuevosPagos.forEach(np => {
                  const cliente = clientes.find(c => c.id === np.cliente_id);
                  const partesDelMismoCobro = nuevosPagos.filter(p => p.cliente_id === np.cliente_id && p.mes_correspondiente === np.mes_correspondiente);
                  if (!cliente?.recibos_whatsapp_consentimiento || partesDelMismoCobro.length !== 1) return;
                  fetch('/api/send-payment-receipt', {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ paymentId: np.id })
                  }).then(async response => {
                    const result = await response.json().catch(() => ({}));
                    if (!response.ok || result.status === 'FALLIDO' || result.status === 'INCIERTO') {
                      addToast('error', `No se confirmó el envío automático del recibo de ${cliente.nombre}. Revisá su estado antes de enviarlo manualmente.`);
                    }
                    if (response.status === 401) sessionStorage.removeItem('kaha_receipt_auth');
                  }).catch(() => addToast('error', `No se pudo confirmar el envío automático del recibo de ${cliente.nombre}.`));
                });
              }
            }
          });

          // Actualizar en Supabase solo los socios reales
          const isUuidCheck = (str: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
          const uniqueClientIds = Array.from(new Set(pagosList.map(p => p.cliente_id))).filter(id => !id.startsWith('ext-') && isUuidCheck(id));
          uniqueClientIds.forEach(cId => {
            const clientActualizado = currentClientes.find(c => c.id === cId);
            if (clientActualizado) {
              supabase.from('clientes').update({
                activo: clientActualizado.activo,
                deuda_acumulada: clientActualizado.deuda_acumulada,
                ultimo_mes_pagado: clientActualizado.ultimo_mes_pagado,
                estado: clientActualizado.estado
              }).eq('id', cId).then(({ error }) => {
                if (error) console.error('[Supabase] Error al actualizar cliente tras pago múltiple:', error.message);
              });
            }
          });
        }

        // Auditoría y notificaciones
        const montoTotal = nuevosPagos.reduce((acc, p) => acc + p.monto, 0);
        addAuditLog('PAGO_REGISTRADO', {
          tipo: 'PAGO_MULTIPLE',
          cantidad: nuevosPagos.length,
          monto_total: montoTotal,
          medio: pagosList[0]?.medio_pago,
          registrado_por: userEmail
        }, userEmail);

        addNotificacion(
          'PAGO_REALIZADO',
          'Cobros Registrados 💰',
          `Se registraron exitosamente ${nuevosPagos.length} pagos por un total de $${montoTotal.toLocaleString('es-AR')} ARS.`
        );

        addToast('add', `${nuevosPagos.length} pagos registrados exitosamente.`);

        return {
          success: true,
          message: `${nuevosPagos.length} pagos registrados exitosamente.`,
          generatedPagos: nuevosPagos
        };
      };

      // ACTUALIZAR PAGO EXISTENTE (MONTO, CLIENTE, MES, MEDIO, DESTINO, ETC)
      const actualizarPago = (
        pagoId: string,
        updates: Partial<Pick<Pago, 'cliente_id' | 'monto' | 'medio_pago' | 'mes_correspondiente' | 'hash_transaccion' | 'destino_transferencia' | 'fecha_pago' | 'concepto' | 'cliente_nombre_completo' | 'es_externo'>>,
        userEmail: string = 'admin@gimnasio.com.ar'
      ) => {
        const prevPago = pagos.find(p => p.id === pagoId);
        if (!prevPago) return { success: false, message: 'Pago no encontrado.' };

        let clienteNombre = updates.cliente_nombre_completo || prevPago.cliente_nombre_completo;
        let isExt = updates.es_externo ?? prevPago.es_externo;

        if (updates.cliente_id) {
          if (updates.cliente_id.startsWith('ext-')) {
            isExt = true;
            const pe = pagadoresExternos.find(x => x.id === updates.cliente_id);
            if (pe) clienteNombre = pe.nombre;
          } else {
            const cli = clientes.find(c => c.id === updates.cliente_id);
            if (cli) {
              clienteNombre = `${cli.nombre} ${cli.apellido}`;
              isExt = false;
            }
          }
        }

        const updatedPagos = pagos.map(p =>
          p.id === pagoId ? {
            ...p,
            ...updates,
            cliente_nombre_completo: clienteNombre,
            es_externo: isExt
          } : p
        );
        setPagos(updatedPagos);
        localStorage.setItem('gym_pagos', JSON.stringify(updatedPagos));

        if (supabase) {
          const isUuid = (str: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
          const payload: any = {};
          if (updates.cliente_id !== undefined) payload.cliente_id = (!isExt && isUuid(updates.cliente_id)) ? updates.cliente_id : null;
          if (updates.monto !== undefined) payload.monto = updates.monto;
          if (updates.medio_pago !== undefined) payload.medio_pago = updates.medio_pago;
          if (updates.mes_correspondiente !== undefined) payload.mes_correspondiente = updates.mes_correspondiente;
          if (updates.hash_transaccion !== undefined) payload.hash_transaccion = updates.hash_transaccion;
          if (updates.destino_transferencia !== undefined) payload.destino_transferencia = updates.destino_transferencia;
          if (updates.fecha_pago !== undefined) payload.fecha_pago = updates.fecha_pago;
          if (updates.concepto !== undefined) payload.concepto = updates.concepto;
          if (clienteNombre !== undefined) payload.cliente_nombre_completo = clienteNombre;
          if (isExt !== undefined) payload.es_externo = isExt;

          supabase.from('pagos').update(payload).eq('id', pagoId).then(({ error }) => {
            if (error) {
              console.error('[Supabase] Error al actualizar pago:', error.message);
              const safe = { ...payload };
              delete safe.destino_transferencia;
              delete safe.es_externo;
              delete safe.concepto;
              delete safe.cliente_nombre_completo;
              supabase.from('pagos').update(safe).eq('id', pagoId);
            }
          });
        }

        addAuditLog('PAGO_MODIFICADO', {
          pago_id: pagoId,
          monto_anterior: prevPago.monto,
          monto_nuevo: updates.monto ?? prevPago.monto,
          mes_anterior: prevPago.mes_correspondiente,
          mes_nuevo: updates.mes_correspondiente ?? prevPago.mes_correspondiente,
          cliente_anterior: prevPago.cliente_id,
          cliente_nuevo: updates.cliente_id ?? prevPago.cliente_id,
          modificado_por: userEmail
        }, userEmail);

        addToast('success', 'Pago actualizado exitosamente.');
        return { success: true, message: 'Pago actualizado exitosamente.' };
      };

      // ACTUALIZAR DESTINO (JUANCHI / RULO) DE UN PAGO EXISTENTE
      const actualizarDestinoPago = (pagoId: string, destino: 'JUANCHI' | 'RULO' | 'EFECTIVO') => {
        actualizarPago(pagoId, { destino_transferencia: destino });
      };

      // ELIMINAR UN PAGO REGISTRADO
      const eliminarPago = (pagoId: string) => {
        const updatedPagos = pagos.filter(p => p.id !== pagoId);
        setPagos(updatedPagos);
        localStorage.setItem('gym_pagos', JSON.stringify(updatedPagos));
        if (supabase) {
          supabase.from('pagos').delete().eq('id', pagoId).then(({ error }) => {
            if (error) console.error("Error al eliminar pago de Supabase:", error);
          });
        }
        addToast('delete', 'Pago eliminado.');
      };

      // IMPORTACIÓN CSV EXTRACTO
      const importarPagosCSV = (pagosImportados: Array<{ cliente_email: string; monto: number; fecha_pago: string; medio_pago: MedioPago; mes: string; hash: string }>, userEmail: string) => {
        let procesados = 0;
        let insertados = 0;
        let duplicados = 0;
        const errores: string[] = [];

        const listadoPagos = [...pagos];
        const listadoClientes = [...clientes];

        const nuevosPagos: Pago[] = [];
        const hashUnicosNuevos = new Set<string>();

        pagosImportados.forEach((row, idx) => {
          procesados++;
          const email = row.cliente_email?.trim();
          const hash = row.hash?.trim();

          if (!email || !hash || !row.monto) {
            errores.push(`ID Fila ${idx + 1}: Información incompleta para procesar la transacción.`);
            return;
          }

          // Validar duplicado por hash de transacción
          const duplicadoHistorial = listadoPagos.some(p => p.hash_transaccion === hash);
          const enEstaTanda = hashUnicosNuevos.has(hash);

          if (duplicadoHistorial || enEstaTanda) {
            duplicados++;
            return;
          }

          // Asociar cliente por email
          const clienteEncontrado = listadoClientes.find(c => c.activo && c.email.toLowerCase().trim() === email.toLowerCase().trim());
          if (!clienteEncontrado) {
            errores.push(`ID Fila ${idx + 1}: Cliente con email [${email}] no está activo o registrado en el sistema.`);
            return;
          }

          const pagoCreado: Pago = {
            id: `pay-imp-${Date.now()}-${idx}`,
            cliente_id: clienteEncontrado.id,
            cliente_nombre_completo: `${clienteEncontrado.nombre} ${clienteEncontrado.apellido}`,
            monto: Number(row.monto),
            fecha_pago: row.fecha_pago || new Date().toISOString(),
            medio_pago: row.medio_pago || 'TRANSFERENCIA',
            mes_correspondiente: row.mes || new Date().toISOString().slice(0, 7),
            hash_transaccion: hash,
            registrado_por: userEmail,
            creado_at: new Date().toISOString()
          };

          hashUnicosNuevos.add(hash);
          nuevosPagos.push(pagoCreado);
          insertados++;

          // Descontar deuda del cliente en caliente
          clienteEncontrado.deuda_acumulada = Math.max(0, clienteEncontrado.deuda_acumulada - row.monto);
          if (clienteEncontrado.deuda_acumulada === 0) {
            clienteEncontrado.estado = 'ACTIVO';
          }
          if (!clienteEncontrado.ultimo_mes_pagado || row.mes > clienteEncontrado.ultimo_mes_pagado) {
            clienteEncontrado.ultimo_mes_pagado = row.mes;
          }
        });

        if (nuevosPagos.length > 0) {
          const finalPagos = [...nuevosPagos, ...pagos];
          saveState(listadoClientes, planes, historialPrecios, turnos, finalPagos, recuperos, auditLogs);
          addAuditLog('IMPORTACION_MASIVA_EXTRACTO_PAGOS', { procesados, insertados, duplicados, errores: errores.length });
        }

        return { procesados, insertados, duplicados, errores };
      };

      // CONTROL DE MOROSIDAD (Simulación del Cron de Supabase Edge Function interactivo desde el panel)
      const ejecutarCronMorosidad = (simularFecha: string) => {
        const simFechaObj = new Date(simularFecha);

        // Obtener día y mes simulated
        const diaDelMes = simFechaObj.getUTCDate(); // usar UTC para evitar desfases de timezone locales
        const deMesFormato = simularFecha.slice(0, 7); // "YYYY-MM"

        // Regla: a partir del día 11 a las 23:59 (hora Argentina) sin pago del mes -> MOROSO
        const esFechaLimitePasada = diaDelMes >= 11;

        let procesados = 0;
        let nuevosMorosos = 0;
        let deudaTotal = 0;
        let suspendidosSemanaCount = 0;
        let dadosBajaCount = 0;
        const logLineas: string[] = [];

        logLineas.push(`>> [Cron Server] Iniciando proceso de control de morosidad...`);
        logLineas.push(`>> Fecha Simulada: ${simularFecha} (Día ${diaDelMes} del mes)`);

        let listadoTurnos = [...turnos];
        let listadoClientesActualizado = clientes.map(c => ({ ...c }));

        listadoClientesActualizado = listadoClientesActualizado.map(cli => {
          if (!cli.activo) return cli;
          procesados++;

          const precioPlan = planes.find(p => p.id === cli.plan_id)?.precio || 0;
          let nuevoEstado = cli.estado;
          let deudaActualizada = cli.deuda_acumulada;

          const pagoEsteMes = cli.ultimo_mes_pagado >= deMesFormato;
          const tieneExencion = cli.exencion_cobro && cli.exencion_cobro !== 'NINGUNA';

          // 1. Cargar deuda y cambiar estado a MOROSO si venció el plazo (día 11+)
          if (pagoEsteMes) {
            if (deudaActualizada <= 0) {
              nuevoEstado = 'ACTIVO';
            } else {
              nuevoEstado = 'CON_DEUDA';
            }
          } else if (esFechaLimitePasada) {
            nuevoEstado = 'MOROSO';
            if (deudaActualizada < precioPlan) {
              deudaActualizada = precioPlan; // cargar la cuota este mes
            }
          } else if (!esFechaLimitePasada && nuevoEstado === 'ACTIVO') {
            nuevoEstado = 'ACTIVO'; // Aún en periodo regular de pago (días 1 al 10)
          }

          if (deudaActualizada > 0) {
            deudaTotal += deudaActualizada;
            if (nuevoEstado !== 'MOROSO') {
              nuevoEstado = 'CON_DEUDA';
            }
          }

          if (nuevoEstado === 'MOROSO' && cli.estado !== 'MOROSO') {
            nuevosMorosos++;
          }

          // 2. Procesar reglas según el día del mes
          if (!pagoEsteMes) {
            if (tieneExencion) {
              logLineas.push(`>> [EXCEPCIÓN] Socio ${cli.nombre} ${cli.apellido} exceptuado de penalizaciones por estado: ${cli.exencion_cobro}.`);
            } else {
              // Regla Día 11 (11 en adelante): Revisión manual del Admin (no se baja a ciegas)
              if (diaDelMes >= 11) {
                if (cli.turnos_fijos.length > 0) {
                  logLineas.push(`>> [REVISIÓN REQUERIDA - DÍA 11+] Alumno ${cli.nombre} ${cli.apellido} (${cli.turnos_fijos.length} turnos fijos) no pagó la cuota. Requiere confirmación manual del Administrador para proceder con la baja.`);
                }
              }
            }
          }

          return {
            ...cli,
            estado: nuevoEstado as EstadoCliente,
            deuda_acumulada: deudaActualizada
          };
        });

        saveState(listadoClientesActualizado, planes, historialPrecios, listadoTurnos, pagos, recuperos, auditLogs);
        addAuditLog('CRON_DETECCION_MOROSIDAD_MANUAL', {
          simulacion_mes: deMesFormato,
          dia_mes: diaDelMes,
          fecha_limite_pasada: esFechaLimitePasada,
          total_analizados: procesados,
          nuevos_morosos_detectados: nuevosMorosos,
          deuda_total_acumulada: deudaTotal,
          suspendidos_semana: suspendidosSemanaCount,
          bajas_oficiales: dadosBajaCount
        });

        logLineas.push(`>> [Cron Server] Control finalizado. Procesados: ${procesados} | Nuevos Morosos: ${nuevosMorosos} | Suspendidos Semana: ${suspendidosSemanaCount} | Bajas Oficiales: ${dadosBajaCount}`);

        return { procesados, nuevosMorosos, deudaTotal, suspendidosSemanaCount, dadosBajaCount, logLineas };
      };

      const resolverProfesorPorEmailRemotoOLocal = async (cleanMail: string): Promise<Profesor | null> => {
        const localMatch = buscarProfesorActivoPorEmail(cleanMail, profesores);
        if (localMatch) return localMatch;

        if (supabase) {
          try {
            const { data: profLogs } = await supabase
              .from('logs_auditoria')
              .select('*')
              .like('accion', 'PROFESOR_%')
              .order('creado_at', { ascending: true });

            if (profLogs && profLogs.length > 0) {
              const res = reconstruirProfesoresDesdeAuditLogs({
                logs: profLogs,
                profesoresLocales: profesores
              });
              setProfesores(res.profesores);
              localStorage.setItem('gym_profesores', JSON.stringify(res.profesores));
              return buscarProfesorActivoPorEmail(cleanMail, res.profesores);
            }
          } catch (e) {
            console.warn('[KAHA] Error al consultar profesores en Supabase durante login:', e);
          }
        }
        return null;
      };

      const signInWithGoogle = async (email: string, nameName: string, picture?: string) => {
        const cleanMail = email.trim().toLowerCase();
        let detectedRole: RolUsuario = 'SOCIO';
        let targetSocioId: string | null = null;
        let resolvedName = nameName;

        if (
          cleanMail === 'tobiasarraiza17@gmail.com' ||
          cleanMail === 'totoarr17@gmail.com' ||
          cleanMail === 'jmferrariprofe@gmail.com' ||
          cleanMail === 'ianvelazquez97@gmail.com'
        ) {
          detectedRole = 'ADMIN';
        } else if (cleanMail === 'profe@gimnasio.com.ar' || cleanMail === 'profe@aresgym.com') {
          detectedRole = 'OPERADOR';
        } else {
          const profMatched = await resolverProfesorPorEmailRemotoOLocal(cleanMail);
          if (
            profMatched ||
            cleanMail === 'denisetomatis@gmail.com' ||
            cleanMail === 'lucasobueno@live.com' ||
            cleanMail === 'christian.martinez04@hotmail.com'
          ) {
            detectedRole = 'PROFESOR';
            if (profMatched?.nombre) {
              resolvedName = profMatched.nombre;
            }
          } else {
            // Intentar buscar socio existente localmente
            let socioExistente = clientes.find(c => c.activo && c.email.toLowerCase().trim() === cleanMail);

            // Si no se encuentra localmente (por ejemplo, si aún se está cargando la base de datos),
            // buscar directamente en la base de datos de Supabase para evitar registrar de nuevo
            if (!socioExistente && supabase) {
              try {
                const { data: dbClient } = await supabase
                  .from('clientes')
                  .select('*')
                  .eq('email', email.trim())
                  .eq('activo', true)
                  .maybeSingle();

                if (dbClient) {
                  // Sincronizar estado local llamando a loadSupabaseData
                  await loadSupabaseData();
                  // Buscar nuevamente tras la recarga
                  socioExistente = clientes.find(c => c.activo && c.email.toLowerCase().trim() === cleanMail) || {
                    id: dbClient.id,
                    nombre: dbClient.nombre,
                    apellido: dbClient.apellido,
                    email: dbClient.email,
                    telefono: dbClient.telefono || '',
                    tipo: dbClient.tipo as TipoCliente,
                    estado: dbClient.estado as EstadoCliente,
                    plan_id: dbClient.plan_id || 'p-none',
                    activo: dbClient.activo,
                    deuda_acumulada: Number(dbClient.deuda_acumulada),
                    ultimo_mes_pagado: dbClient.ultimo_mes_pagado || '',
                    turnos_fijos: [],
                    exencion_cobro: (dbClient.exencion_cobro || 'NINGUNA') as any,
                    autorizado: dbClient.autorizado ?? true,
                    reservas_individuales: dbClient.reservas_individuales || [],
                    clases_suspendidas: dbClient.clases_suspendidas || [],
                    creado_at: dbClient.creado_at
                  };
                }
              } catch (err) {
                console.error("Error al buscar socio en Supabase en inicio de sesión:", err);
              }
            }

            if (socioExistente) {
              detectedRole = 'SOCIO';
              targetSocioId = socioExistente.id;
            } else {
              // Redireccionar al formulario de registro para pedir celular
              setPendingRegistrationUser({ email: cleanMail, name: nameName, picture });
              return;
            }
          }
        }

        const newUser = { email, name: resolvedName, picture, role: detectedRole };
        setGoogleUser(newUser);
        localStorage.setItem('gym_google_user', JSON.stringify(newUser));
        setRolActivo(detectedRole);
        localStorage.setItem('gym_rol_activo', detectedRole);

        if (targetSocioId) {
          setSelectedSocioId(targetSocioId);
        }

        addAuditLog('SESION_INICIO_GOOGLE', { email, rol: detectedRole, nombre: resolvedName });
      };

      const signInWithEmailAndPassword = async (email: string, pass: string) => {
        const cleanMail = email.trim().toLowerCase();
        const cleanPass = pass.trim();

        if (!cleanMail || !cleanMail.includes('@')) {
          throw new Error('Ingresá un correo electrónico válido.');
        }
        if (!cleanPass) {
          throw new Error('Por favor ingresá tu contraseña.');
        }

        let detectedRole: RolUsuario = 'SOCIO';
        let targetSocioId: string | null = null;
        let userName = cleanMail.split('@')[0];

        if (cleanMail === 'ianvelazquez97@gmail.com' || cleanMail.startsWith('ianvelazquez')) {
          if (cleanPass !== 'kaha5330') {
            throw new Error('Contraseña de administrador incorrecta.');
          }
          detectedRole = 'ADMIN';
        } else if (
          cleanMail === 'tobiasarraiza17@gmail.com' ||
          cleanMail === 'totoarr17@gmail.com' ||
          cleanMail === 'jmferrariprofe@gmail.com'
        ) {
          if (cleanPass !== 'admin123' && cleanPass !== 'kaha2026' && cleanPass !== 'admin' && cleanPass !== 'kaha5330') {
            throw new Error('Contraseña de administrador incorrecta.');
          }
          detectedRole = 'ADMIN';
        } else if (cleanMail === 'profe@gimnasio.com.ar' || cleanMail === 'profe@aresgym.com') {
          if (!validarPasswordProfesor(cleanPass)) {
            throw new Error('Contraseña de operador incorrecta.');
          }
          detectedRole = 'OPERADOR';
        } else {
          const profMatched = await resolverProfesorPorEmailRemotoOLocal(cleanMail);
          if (
            profMatched ||
            cleanMail === 'denisetomatis@gmail.com' ||
            cleanMail === 'lucasobueno@live.com' ||
            cleanMail === 'christian.martinez04@hotmail.com'
          ) {
            if (!validarPasswordProfesor(cleanPass, profMatched)) {
              throw new Error('Contraseña de profesor incorrecta. Podés ingresar con tu clave asignada, tu celular o profe123 / kaha1234.');
            }
            detectedRole = 'PROFESOR';
            userName = profMatched?.nombre || (cleanMail === 'christian.martinez04@hotmail.com' ? 'Christian Martínez' : userName);
          } else {
            let socioExistente = clientes.find(c => c.activo && c.email.toLowerCase().trim() === cleanMail);

            if (!socioExistente && supabase) {
              try {
                const { data: dbClient } = await supabase
                  .from('clientes')
                  .select('*')
                  .eq('email', email.trim())
                  .eq('activo', true)
                  .maybeSingle();

                if (dbClient) {
                  await loadSupabaseData();
                  socioExistente = dbClient as any;
                }
              } catch (err) {
                console.error("Error al buscar socio en Supabase en login con clave:", err);
              }
            }

            if (socioExistente) {
              const cleanPhone = (socioExistente.telefono || '').replace(/\D/g, '');
              const passDigits = cleanPass.replace(/\D/g, '');

              const isPhoneMatch = cleanPhone.length > 0 && (cleanPhone === passDigits || cleanPhone.endsWith(passDigits) || passDigits.endsWith(cleanPhone));
              const isDefaultPass = cleanPass === 'kaha1234' || cleanPass === '123456' || cleanPass === '1234';

              if (!isPhoneMatch && !isDefaultPass && (socioExistente as any).password !== cleanPass) {
                throw new Error('Contraseña incorrecta. Recordá que tu contraseña por defecto es tu número de celular registrado.');
              }

              detectedRole = 'SOCIO';
              targetSocioId = socioExistente.id;
              userName = `${socioExistente.nombre} ${socioExistente.apellido}`;
            } else {
              throw new Error('No se encontró ninguna cuenta registrada con este correo electrónico.');
            }
          }
        }

        const newUser = { email, name: userName, role: detectedRole };
        setGoogleUser(newUser);
        localStorage.setItem('gym_google_user', JSON.stringify(newUser));
        setRolActivo(detectedRole);
        localStorage.setItem('gym_rol_activo', detectedRole);

        if (targetSocioId) {
          setSelectedSocioId(targetSocioId);
        }

        addAuditLog('SESION_INICIO_CORREO', { email, rol: detectedRole, nombre: userName });
      };

      const completeSocioRegistration = async (nombre: string, apellido: string, telefono: string) => {
        if (!pendingRegistrationUser) return;
        const { email, picture } = pendingRegistrationUser;
        const cleanMail = email.trim().toLowerCase();

        // Doble verificación para evitar duplicados en registro asíncrono
        let socioExistente = clientes.find(c => c.activo && c.email.toLowerCase().trim() === cleanMail);
        if (!socioExistente && supabase) {
          try {
            const { data: dbClient } = await supabase
              .from('clientes')
              .select('*')
              .eq('email', email.trim())
              .eq('activo', true)
              .maybeSingle();

            if (dbClient) {
              // La ficha ya vino en dbClient. NO volver a buscar en `clientes`: es el
              // array capturado en el closure de este render, y loadSupabaseData
              // actualiza el estado de forma asincronica, asi que seguiria dando
              // undefined. Releerlo hacia fallar el login de un socio recien creado
              // ("no se encontro la cuenta" con la cuenta existiendo) y anulaba el
              // chequeo anti-duplicados del registro, que terminaba creando otra ficha.
              await loadSupabaseData();
              socioExistente = dbClient as any;
            }
          } catch (err) {
            console.error("Error al comprobar duplicado en registro:", err);
          }
        }

        if (socioExistente) {
          // Si ya existe, simplemente lo logueamos y evitamos duplicar la ficha
          const newUser = { email, name: `${socioExistente.nombre} ${socioExistente.apellido}`, picture, role: 'SOCIO' as RolUsuario };
          setGoogleUser(newUser);
          localStorage.setItem('gym_google_user', JSON.stringify(newUser));
          setRolActivo('SOCIO');
          localStorage.setItem('gym_rol_activo', 'SOCIO');
          setSelectedSocioId(socioExistente.id);
          setPendingRegistrationUser(null);
          addToast('success', 'Inicio de sesión exitoso (cuenta existente).');
          return;
        }

        const newSocioId = crypto.randomUUID();
        const nuevoCliente: Cliente = {
          id: newSocioId,
          nombre: nombre.trim(),
          apellido: apellido.trim(),
          email: email,
          telefono: telefono.trim() || '11-0000-0000',
          tipo: 'FIJO',
          estado: 'ACTIVO',
          plan_id: 'p-none',
          activo: true,
          deuda_acumulada: 0,
          ultimo_mes_pagado: new Date().toISOString().slice(0, 7),
          turnos_fijos: [],
          exencion_cobro: 'NINGUNA',
          creado_at: new Date().toISOString(),
          autorizado: false
        };

        const updated = [nuevoCliente, ...clientes];
        saveState(updated, planes, historialPrecios, turnos, pagos, recuperos, auditLogs);

        if (supabase) {
          supabase.from('clientes').insert({
            id: nuevoCliente.id,
            nombre: nuevoCliente.nombre,
            apellido: nuevoCliente.apellido,
            email: nuevoCliente.email,
            telefono: nuevoCliente.telefono,
            tipo: nuevoCliente.tipo,
            estado: nuevoCliente.estado,
            plan_id: '00000000-0000-0000-0000-000000000000', // "Aún no sabe"
            activo: nuevoCliente.activo,
            deuda_acumulada: nuevoCliente.deuda_acumulada,
            ultimo_mes_pagado: nuevoCliente.ultimo_mes_pagado,
            exencion_cobro: nuevoCliente.exencion_cobro,
            autorizado: nuevoCliente.autorizado,
            creado_at: nuevoCliente.creado_at
          }).then(({ error }) => {
            if (error) console.error("Error al registrar nuevo socio en Supabase:", error);
          });
        }

        const newUser = { email, name: `${nombre} ${apellido}`, picture, role: 'SOCIO' as RolUsuario };
        setGoogleUser(newUser);
        localStorage.setItem('gym_google_user', JSON.stringify(newUser));
        setRolActivo('SOCIO');
        localStorage.setItem('gym_rol_activo', 'SOCIO');
        setSelectedSocioId(newSocioId);

        addAuditLog('CLIENTE_REGISTRADO_ONBOARDING', { email, nombre: `${nombre} ${apellido}` });
        addNotificacion(
          'SISTEMA',
          'Nuevo Registro Pendiente 👤',
          `El usuario ${nombre} ${apellido} se registró y espera autorización. Celular: ${telefono}`
        );

        setPendingRegistrationUser(null);
      };

      const signOutGoogle = () => {
        sessionStorage.removeItem('kaha_receipt_auth');
        void fetch('/api/auth/google-receipts/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => undefined);
        addAuditLog('SESION_CERRADA_GOOGLE', { email: googleUser?.email });
        setGoogleUser(null);
        setPendingRegistrationUser(null);
        localStorage.removeItem('gym_google_user');
        setRolActivo('SOCIO');
        localStorage.setItem('gym_rol_activo', 'SOCIO');
        setSelectedSocioId(null);
      };

      const addNotificacion = (tipo: 'PAGO_REALIZADO' | 'SISTEMA' | 'DEUDA_VENCIDA', titulo: string, mensaje: string) => {
        const newNotif: AlertaNotificacion = {
          id: `notif-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
          tipo,
          titulo,
          mensaje,
          fecha: new Date().toISOString(),
          leido: false
        };
        setNotificaciones(prev => {
          const updated = [newNotif, ...prev];
          localStorage.setItem('gym_notificaciones', JSON.stringify(updated));
          return updated;
        });
      };

      const marcarNotificacionesLeidas = () => {
        setNotificaciones(prev => {
          const updated = prev.map(n => ({ ...n, leido: true }));
          localStorage.setItem('gym_notificaciones', JSON.stringify(updated));
          return updated;
        });
      };

      const eliminarNotificacion = (id: string) => {
        setNotificaciones(prev => {
          const updated = prev.filter(n => n.id !== id);
          localStorage.setItem('gym_notificaciones', JSON.stringify(updated));
          return updated;
        });
      };

      const registrarGasto = (gastoData: Omit<Gasto, 'id' | 'creado_at'>) => {
        const nuevoGasto: Gasto = {
          ...gastoData,
          efectuado_por: gastoData.efectuado_por || 'EFECTIVO_CAJA',
          id: `gas-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
          creado_at: new Date().toISOString()
        };
        setGastos(prev => {
          const updated = [nuevoGasto, ...prev];
          localStorage.setItem('gym_gastos', JSON.stringify(updated));
          return updated;
        });

        if (supabase) {
          supabase.from('gastos').insert({
            id: nuevoGasto.id,
            concepto: nuevoGasto.concepto,
            monto: nuevoGasto.monto,
            categoria: nuevoGasto.categoria,
            efectuado_por: nuevoGasto.efectuado_por,
            fecha: nuevoGasto.fecha,
            registrado_por: nuevoGasto.registrado_por || 'admin@gimnasio.com.ar',
            creado_at: nuevoGasto.creado_at
          }).then(({ error }) => {
            if (error) console.warn('[KAHA] Error al insertar gasto en Supabase:', error.message);
          });
        }

        addAuditLog('GASTO_REGISTRADO', {
          concepto: gastoData.concepto,
          monto: gastoData.monto,
          efectuado_por: nuevoGasto.efectuado_por
        });
        addToast('add', 'Gasto registrado exitosamente.');
        return { success: true, message: 'Gasto registrado exitosamente.' };
      };

      const actualizarGasto = (id: string, updates: Partial<Omit<Gasto, 'id' | 'creado_at'>>) => {
        const prevGasto = gastos.find(g => g.id === id);
        if (!prevGasto) return { success: false, message: 'Gasto no encontrado.' };

        const updatedGastos = gastos.map(g =>
          g.id === id ? { ...g, ...updates } : g
        );
        setGastos(updatedGastos);
        localStorage.setItem('gym_gastos', JSON.stringify(updatedGastos));

        if (supabase) {
          const payload: any = {};
          if (updates.concepto !== undefined) payload.concepto = updates.concepto;
          if (updates.monto !== undefined) payload.monto = updates.monto;
          if (updates.categoria !== undefined) payload.categoria = updates.categoria;
          if (updates.efectuado_por !== undefined) payload.efectuado_por = updates.efectuado_por;
          if (updates.fecha !== undefined) payload.fecha = updates.fecha;
          if (updates.registrado_por !== undefined) payload.registrado_por = updates.registrado_por;

          supabase.from('gastos').update(payload).eq('id', id).then(({ error }) => {
            if (error) console.warn('[KAHA] Error al actualizar gasto en Supabase:', error.message);
          });
        }

        addAuditLog('GASTO_ACTUALIZADO', {
          id,
          concepto: updates.concepto ?? prevGasto.concepto,
          monto: updates.monto ?? prevGasto.monto,
          categoria: updates.categoria ?? prevGasto.categoria,
          efectuado_por: updates.efectuado_por ?? prevGasto.efectuado_por
        });
        addToast('success', 'Gasto actualizado exitosamente.');
        return { success: true, message: 'Gasto actualizado exitosamente.' };
      };

      const eliminarGasto = (id: string) => {
        setGastos(prev => {
          const updated = prev.filter(g => g.id !== id);
          localStorage.setItem('gym_gastos', JSON.stringify(updated));
          return updated;
        });

        if (supabase) {
          supabase.from('gastos').delete().eq('id', id).then(({ error }) => {
            if (error) console.warn('[KAHA] Error al eliminar gasto en Supabase:', error.message);
          });
        }

        addAuditLog('GASTO_ELIMINADO', { id });
        addToast('delete', 'Gasto eliminado exitosamente.');
      };

      const registrarProfesor = (profesorData: Omit<Profesor, 'id' | 'activo'>) => {
        const nombreLimpio = (profesorData.nombre || '').trim();
        const emailLimpio = (profesorData.email || '').trim().toLowerCase();
        if (!nombreLimpio) {
          return { success: false, message: 'El nombre del profesor es obligatorio.' };
        }
        const nuevoProfesor: Profesor = {
          ...profesorData,
          nombre: nombreLimpio,
          email: emailLimpio,
          telefono: (profesorData.telefono || '').trim(),
          valor_hora: Number(profesorData.valor_hora) || 2200,
          id: `prof-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
          activo: true
        };
        setProfesores(prev => {
          // Si ya existía inactivo con el mismo email, reactivarlo y actualizarlo
          const existingIdx = emailLimpio
            ? prev.findIndex(p => (p.email || '').trim().toLowerCase() === emailLimpio)
            : -1;
          const updated =
            existingIdx >= 0
              ? prev.map((p, idx) => (idx === existingIdx ? { ...p, ...nuevoProfesor, id: p.id, activo: true } : p))
              : [...prev, nuevoProfesor];
          localStorage.setItem('gym_profesores', JSON.stringify(updated));
          return updated;
        });
        addAuditLog(
          'PROFESOR_REGISTRADO',
          {
            id: nuevoProfesor.id,
            nombre: nuevoProfesor.nombre,
            email: nuevoProfesor.email,
            telefono: nuevoProfesor.telefono,
            valor_hora: nuevoProfesor.valor_hora,
            profesor: nuevoProfesor
          },
          googleUser?.email
        );
        addToast('add', `Profesor "${nuevoProfesor.nombre}" registrado exitosamente.`);
        return { success: true, message: 'Profesor registrado exitosamente.' };
      };

      const updateProfesor = (id: string, updates: Partial<Profesor>) => {
        let updatedTarget: Profesor | undefined;
        setProfesores(prev => {
          const updated = prev.map(p => {
            if (p.id === id) {
              updatedTarget = { ...p, ...updates };
              return updatedTarget;
            }
            return p;
          });
          localStorage.setItem('gym_profesores', JSON.stringify(updated));
          return updated;
        });
        addAuditLog(
          'PROFESOR_MODIFICADO',
          {
            id,
            updates,
            profesor: updatedTarget,
            cambiados: Object.keys(updates)
          },
          googleUser?.email
        );
        addToast('success', 'Datos del profesor actualizados.');
        return { success: true, message: 'Profesor modificado exitosamente.' };
      };

      const eliminarProfesor = (id: string) => {
        const target = profesores.find(p => p.id === id);
        setProfesores(prev => {
          const updated = prev.map(p => (p.id === id ? { ...p, activo: false } : p));
          localStorage.setItem('gym_profesores', JSON.stringify(updated));
          return updated;
        });
        addAuditLog('PROFESOR_ELIMINADO', { id, nombre: target?.nombre, email: target?.email }, googleUser?.email);
        addToast('delete', 'Profesor dado de baja.');
      };

      const registrarNovedadProfesor = (novedadData: Omit<NovedadProfesor, 'id' | 'creado_at'>) => {
        const nuevaNovedad: NovedadProfesor = {
          ...novedadData,
          id: `nov-p-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
          creado_at: new Date().toISOString()
        };
        setNovedadesProfesores(prev => {
          const updated = [nuevaNovedad, ...prev];
          localStorage.setItem('gym_novedades_profesores', JSON.stringify(updated));
          return updated;
        });
        addAuditLog(
          'NOVEDAD_PROFESOR_REGISTRADA',
          { id: nuevaNovedad.id, tipo: novedadData.tipo, fecha: novedadData.fecha, novedad: nuevaNovedad },
          googleUser?.email
        );
        addToast('add', 'Novedad de profesor registrada.');
        return { success: true, message: 'Novedad de profesor registrada exitosamente.' };
      };

      const eliminarNovedadProfesor = (id: string) => {
        setNovedadesProfesores(prev => {
          const updated = prev.filter(n => n.id !== id);
          localStorage.setItem('gym_novedades_profesores', JSON.stringify(updated));
          return updated;
        });
        addAuditLog('NOVEDAD_PROFESOR_ELIMINADA', { id });
        addToast('delete', 'Novedad de profesor eliminada.');
      };

      const addNovedad = (novData: Omit<Novedad, 'id' | 'fecha'>) => {
        const formatTime = () => {
          const d = new Date();
          const yr = d.getFullYear();
          const mo = String(d.getMonth() + 1).padStart(2, '0');
          const dy = String(d.getDate()).padStart(2, '0');
          const hr = String(d.getHours()).padStart(2, '0');
          const mi = String(d.getMinutes()).padStart(2, '0');
          return `${yr}-${mo}-${dy} ${hr}:${mi}`;
        };

        const newNov: Novedad = {
          ...novData,
          id: `nov-${Date.now()}`,
          fecha: formatTime()
        };

        const updated = [newNov, ...novedades];
        setNovedades(updated);
        localStorage.setItem('gym_novedades', JSON.stringify(updated));

        // Sincronizar a Supabase en paralelo
        if (supabase) {
          supabase.from('novedades').insert({
            id: newNov.id,
            titulo: newNov.titulo,
            contenido: newNov.contenido,
            fecha: newNov.fecha,
            categoria: newNov.categoria,
            creado_por: newNov.creado_por,
            destacado: newNov.destacado,
            ...(newNov.socio_id ? { socio_id: newNov.socio_id } : {})
          }).then(({ error }) => {
            if (error) console.warn('[KAHA] Error al subir novedad a Supabase:', error.message);
          });
        }

        addAuditLog('NOVEDAD_CREADA', { id: newNov.id, titulo: newNov.titulo, privada: !!newNov.socio_id });
        // No mostrar toast para novedades privadas (evitar ruido en el admin cuando se registra un pago)
        if (!newNov.socio_id) {
          addToast('add', 'Novedad publicada exitosamente.');
        }
        return { success: true, message: 'Novedad publicada exitosamente.', id: newNov.id };
      };

      const updateNovedad = (id: string, updates: Partial<Novedad>) => {
        const updated = novedades.map(n => n.id === id ? { ...n, ...updates } : n);
        setNovedades(updated);
        localStorage.setItem('gym_novedades', JSON.stringify(updated));

        // Sincronizar a Supabase en paralelo
        if (supabase) {
          supabase.from('novedades').update({
            titulo: updates.titulo,
            contenido: updates.contenido,
            categoria: updates.categoria,
            destacado: updates.destacado,
            creado_por: updates.creado_por
          }).eq('id', id).then(({ error }) => {
            if (error) console.warn('[KAHA] Error al actualizar novedad en Supabase:', error.message);
          });
        }

        addAuditLog('NOVEDAD_MODIFICADA', { id, titulo_nuevo: updates.titulo });
        return { success: true, message: 'Novedad modificada exitosamente.' };
      };

      const deleteNovedad = (id: string, silent: boolean = false) => {
        let matchedTitle: string | undefined;
        setNovedades(prev => {
          const matched = prev.find(n => n.id === id);
          matchedTitle = matched?.titulo;
          const updated = prev.filter(n => n.id !== id);
          try {
            localStorage.setItem('gym_novedades', JSON.stringify(updated));
          } catch (e) {
            console.warn('[KAHA] Error saving to localStorage:', e);
          }
          return updated;
        });

        // Sincronizar a Supabase en paralelo
        if (supabase) {
          supabase.from('novedades').delete().eq('id', id).then(({ error }) => {
            if (error) console.warn('[KAHA] Error al eliminar novedad en Supabase:', error.message);
          });
        }

        addAuditLog('NOVEDAD_ELIMINADA', { id, titulo: matchedTitle });
        if (!silent) {
          addToast('delete', 'Novedad eliminada exitosamente.');
        }
      };

      // Feriados Methods
      const agregarFeriado = async (nuevo: Omit<Feriado, 'id' | 'creado_at'>): Promise<{ success: boolean; message: string; feriado?: Feriado }> => {
        if (!nuevo.fecha || !nuevo.nombre?.trim()) {
          return { success: false, message: 'La fecha y el nombre del feriado son obligatorios.' };
        }
        const yaExiste = feriados.some(f => f.fecha === nuevo.fecha && f.activo);
        if (yaExiste) {
          return { success: false, message: `Ya existe un feriado activo configurado para la fecha ${nuevo.fecha}. Podés editarlo desde la lista.` };
        }
        // Entrada libre (sin turnos): se guarda cerrado para los turnos, pero conserva su franja horaria.
        const entradaLibre = nuevo.tipo === 'ENTRADA_LIBRE';
        const cerrado = entradaLibre || nuevo.cerrado !== false;
        const conservaHorario = !cerrado || entradaLibre;
        const horasNorm = cerrado ? [] : normalizarHorasHabilitadas(nuevo.horas_habilitadas);
        const feriadoCompleto: Feriado = {
          ...nuevo,
          id: `feriado-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          fecha: nuevo.fecha.trim().slice(0, 10),
          nombre: nuevo.nombre.trim(),
          tipo: nuevo.tipo || 'GIMNASIO',
          activo: nuevo.activo !== false,
          cerrado,
          horario_especial: conservaHorario ? (nuevo.horario_especial || '').trim() : '',
          horas_habilitadas: horasNorm,
          hora_desde: conservaHorario ? (nuevo.hora_desde || '').trim() : '',
          hora_hasta: conservaHorario ? (nuevo.hora_hasta || '').trim() : '',
          observaciones: (nuevo.observaciones || '').trim(),
          creado_at: new Date().toISOString()
        };
        const actualizados = [...feriados, feriadoCompleto].sort((a, b) => a.fecha.localeCompare(b.fecha));
        latestStateRef.current = { ...latestStateRef.current, feriados: actualizados };
        setFeriados(actualizados);
        localStorage.setItem('gym_feriados', JSON.stringify(actualizados));

        if (supabase) {
          try {
            await supabase.from('feriados').insert(feriadoCompleto);
          } catch (e) {
            console.warn('[Supabase] Error insertando feriado:', e);
          }
        }

        addAuditLog('ALTA_FERIADO', {
          id: feriadoCompleto.id,
          fecha: feriadoCompleto.fecha,
          nombre: feriadoCompleto.nombre,
          tipo: feriadoCompleto.tipo,
          cerrado: feriadoCompleto.cerrado,
          horario_especial: feriadoCompleto.horario_especial,
          horas_habilitadas: feriadoCompleto.horas_habilitadas,
          observaciones: feriadoCompleto.observaciones,
          activo: feriadoCompleto.activo,
          feriado: feriadoCompleto
        }, googleUser?.email);

        addToast('add', `Feriado "${feriadoCompleto.nombre}" registrado para el ${feriadoCompleto.fecha}.`);
        return { success: true, message: 'Feriado agregado con éxito.', feriado: feriadoCompleto };
      };

      const editarFeriado = async (id: string, updates: Partial<Feriado>): Promise<{ success: boolean; message: string }> => {
        const target = feriados.find(f => f.id === id);
        if (!target) return { success: false, message: 'Feriado no encontrado.' };

        const fechaFinal = (updates.fecha ?? target.fecha).trim().slice(0, 10);
        const activoFinal = updates.activo !== undefined ? updates.activo : target.activo;
        if (activoFinal && feriados.some(f => f.id !== id && f.fecha === fechaFinal && f.activo)) {
          return { success: false, message: `Ya existe otro feriado activo configurado para la fecha ${fechaFinal}.` };
        }

        const tipoFinal = updates.tipo !== undefined ? updates.tipo : target.tipo;
        const entradaLibreFinal = tipoFinal === 'ENTRADA_LIBRE';
        const cerradoFinal = entradaLibreFinal || (updates.cerrado !== undefined ? updates.cerrado : target.cerrado);
        const conservaHorarioFinal = !cerradoFinal || entradaLibreFinal;
        const horasRaw = updates.horas_habilitadas !== undefined ? updates.horas_habilitadas : target.horas_habilitadas;
        const feriadoActualizado: Feriado = {
          ...target,
          ...updates,
          fecha: fechaFinal,
          nombre: (updates.nombre ?? target.nombre).trim(),
          cerrado: cerradoFinal,
          activo: activoFinal,
          tipo: tipoFinal,
          horario_especial: conservaHorarioFinal ? ((updates.horario_especial ?? target.horario_especial) || '').trim() : '',
          horas_habilitadas: cerradoFinal ? [] : normalizarHorasHabilitadas(horasRaw),
          hora_desde: conservaHorarioFinal ? ((updates.hora_desde ?? target.hora_desde) || '').trim() : '',
          hora_hasta: conservaHorarioFinal ? ((updates.hora_hasta ?? target.hora_hasta) || '').trim() : '',
          observaciones: ((updates.observaciones ?? target.observaciones) || '').trim()
        };

        const actualizados = feriados
          .map(f => f.id === id ? feriadoActualizado : f)
          .sort((a, b) => a.fecha.localeCompare(b.fecha));
        latestStateRef.current = { ...latestStateRef.current, feriados: actualizados };
        setFeriados(actualizados);
        localStorage.setItem('gym_feriados', JSON.stringify(actualizados));

        if (supabase) {
          try {
            await supabase.from('feriados').update(feriadoActualizado).eq('id', id);
          } catch (e) {
            console.warn('[Supabase] Error actualizando feriado:', e);
          }
        }

        addAuditLog('FERIADO_EDITADO', {
          id: feriadoActualizado.id,
          fecha: feriadoActualizado.fecha,
          nombre: feriadoActualizado.nombre,
          cerrado: feriadoActualizado.cerrado,
          horario_especial: feriadoActualizado.horario_especial,
          horas_habilitadas: feriadoActualizado.horas_habilitadas,
          activo: feriadoActualizado.activo,
          updates,
          feriado: feriadoActualizado
        }, googleUser?.email);

        addToast('success', `Feriado "${feriadoActualizado.nombre}" actualizado.`);
        return { success: true, message: 'Feriado modificado con éxito.' };
      };

      const eliminarFeriado = async (id: string): Promise<{ success: boolean; message: string }> => {
        const target = feriados.find(f => f.id === id);
        const filtrados = feriados.filter(f => f.id !== id);
        latestStateRef.current = { ...latestStateRef.current, feriados: filtrados };
        setFeriados(filtrados);
        localStorage.setItem('gym_feriados', JSON.stringify(filtrados));

        if (supabase) {
          try {
            await supabase.from('feriados').delete().eq('id', id);
          } catch (e) {
            console.warn('[Supabase] Error eliminando feriado:', e);
          }
        }

        if (target) {
          addAuditLog('BAJA_FERIADO', { id, fecha: target.fecha, nombre: target.nombre }, googleUser?.email);
          addToast('delete', `Feriado "${target.nombre}" eliminado.`);
        }
        return { success: true, message: 'Feriado eliminado.' };
      };

      const toggleFeriadoActivo = async (id: string): Promise<{ success: boolean; message: string }> => {
        const target = feriados.find(f => f.id === id);
        if (!target) return { success: false, message: 'Feriado no encontrado.' };
        return editarFeriado(id, { activo: !target.activo });
      };

      const cargarFeriadosNacionales = async (anio: number = new Date().getFullYear()): Promise<{ success: boolean; message: string; agregados: number }> => {
        const nacionales = generarFeriadosNacionales(anio);
        const fechasExistentes = new Set(feriados.map(f => f.fecha));
        const nuevosParaAgregar: Feriado[] = [];

        nacionales.forEach((nac, idx) => {
          if (!fechasExistentes.has(nac.fecha)) {
            nuevosParaAgregar.push({
              ...nac,
              id: `feriado-${anio}-${Date.now()}-${idx}`,
              creado_at: new Date().toISOString()
            });
          }
        });

        if (nuevosParaAgregar.length === 0) {
          addToast('success', `Los feriados nacionales de ${anio} ya estaban cargados.`);
          return { success: true, message: `Los feriados de ${anio} ya están cargados.`, agregados: 0 };
        }

        const actualizados = [...feriados, ...nuevosParaAgregar].sort((a, b) => a.fecha.localeCompare(b.fecha));
        latestStateRef.current = { ...latestStateRef.current, feriados: actualizados };
        setFeriados(actualizados);
        localStorage.setItem('gym_feriados', JSON.stringify(actualizados));

        if (supabase) {
          try {
            await supabase.from('feriados').insert(nuevosParaAgregar);
          } catch (e) {
            console.warn('[Supabase] Error cargando feriados nacionales:', e);
          }
        }

        addAuditLog('CARGA_FERIADOS_NACIONALES', { anio, cantidad: nuevosParaAgregar.length, feriados: nuevosParaAgregar }, googleUser?.email);
        addToast('add', `Se cargaron ${nuevosParaAgregar.length} feriados nacionales de ${anio}.`);
        return { success: true, message: `Se agregaron ${nuevosParaAgregar.length} feriados oficiales.`, agregados: nuevosParaAgregar.length };
      };

      const publicarFeriadoComoNovedad = async (feriadoId: string): Promise<{ success: boolean; message: string }> => {
        const feriado = feriados.find(f => f.id === feriadoId);
        if (!feriado) return { success: false, message: 'Feriado no encontrado.' };

        const payload = generarNovedadDeFeriado(feriado, googleUser?.name || 'Administración');
        const res = addNovedad({
          titulo: payload.titulo,
          contenido: payload.contenido,
          categoria: payload.categoria,
          destacado: payload.destacado,
          creado_por: googleUser?.email || 'admin@kaha.fit'
        });

        if (res.success) {
          addToast('success', `Novedad comunicada para el feriado "${feriado.nombre}".`);
          return { success: true, message: 'Novedad de feriado comunicada a los socios.' };
        }
        return { success: false, message: 'No se pudo publicar la novedad.' };
      };

      // --- PRs (Personal Records) Methods ---
      const agregarEjercicioPR = async (
        data: Omit<EjercicioPR, 'id' | 'creado_at' | 'orden'>
      ): Promise<{ success: boolean; message: string; ejercicio?: EjercicioPR }> => {
        const nombreLimpio = (data.nombre || '').trim();
        if (!nombreLimpio) {
          return { success: false, message: 'El nombre del ejercicio es obligatorio.' };
        }
        const maxOrden = ejerciciosPR.reduce((acc, e) => Math.max(acc, e.orden || 0), 0);
        const nuevo: EjercicioPR = {
          id: `pr-${nombreLimpio.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`,
          nombre: nombreLimpio,
          categoria: data.categoria?.trim() || 'Fuerza',
          instruccion_titulo: data.instruccion_titulo?.trim() || nombreLimpio,
          instruccion_detalle: data.instruccion_detalle?.trim() || '',
          unidad: data.unidad || 'kg',
          orden: maxOrden + 1,
          activo: data.activo !== false,
          creado_at: new Date().toISOString()
        };

        const actualizados = [...ejerciciosPR, nuevo].sort((a, b) => a.orden - b.orden);
        setEjerciciosPR(actualizados);
        localStorage.setItem('gym_ejercicios_pr', JSON.stringify(actualizados));

        if (supabase) {
          try {
            await supabase.from('ejercicios_pr').upsert(nuevo);
          } catch (e) {
            console.warn('[Supabase] Error guardando ejercicio PR:', e);
          }
        }

        addAuditLog('PR_EJERCICIO_AGREGADO', { id: nuevo.id, nombre: nuevo.nombre, ejercicio: nuevo }, googleUser?.email);
        addToast('add', `Ejercicio "${nuevo.nombre}" agregado al catálogo de PRs.`);
        return { success: true, message: 'Ejercicio agregado con éxito.', ejercicio: nuevo };
      };

      const editarEjercicioPR = async (
        id: string,
        updates: Partial<EjercicioPR>
      ): Promise<{ success: boolean; message: string }> => {
        const target = ejerciciosPR.find(e => e.id === id);
        if (!target) return { success: false, message: 'Ejercicio no encontrado.' };

        const actualizados = ejerciciosPR
          .map(e => (e.id === id ? { ...e, ...updates } : e))
          .sort((a, b) => a.orden - b.orden);
        setEjerciciosPR(actualizados);
        localStorage.setItem('gym_ejercicios_pr', JSON.stringify(actualizados));

        if (supabase) {
          try {
            await supabase.from('ejercicios_pr').update(updates).eq('id', id);
          } catch (e) {
            console.warn('[Supabase] Error actualizando ejercicio PR:', e);
          }
        }

        addAuditLog('PR_EJERCICIO_EDITADO', { id, updates, ejercicio: { ...target, ...updates } }, googleUser?.email);
        addToast('success', `Ejercicio "${updates.nombre || target.nombre}" actualizado.`);
        return { success: true, message: 'Ejercicio modificado con éxito.' };
      };

      const eliminarEjercicioPR = async (id: string): Promise<{ success: boolean; message: string }> => {
        const target = ejerciciosPR.find(e => e.id === id);
        if (!target) return { success: false, message: 'Ejercicio no encontrado.' };

        const filtrados = ejerciciosPR.filter(e => e.id !== id);
        setEjerciciosPR(filtrados);
        localStorage.setItem('gym_ejercicios_pr', JSON.stringify(filtrados));

        if (supabase) {
          try {
            await supabase.from('ejercicios_pr').delete().eq('id', id);
          } catch (e) {
            console.warn('[Supabase] Error eliminando ejercicio PR:', e);
          }
        }

        addAuditLog('PR_EJERCICIO_ELIMINADO', { id, nombre: target.nombre }, googleUser?.email);
        addToast('delete', `Ejercicio "${target.nombre}" eliminado.`);
        return { success: true, message: 'Ejercicio eliminado.' };
      };

      const guardarPRSocio = async (params: {
        cliente_id: string;
        ejercicio_id: string;
        marca_base?: { reps: RepMaxKey; peso: number | null } | null;
        rm_1?: number | null;
        rm_2?: number | null;
        rm_3?: number | null;
        rm_4?: number | null;
        rm_5?: number | null;
        fecha?: string;
        nota?: string;
      }): Promise<{ success: boolean; message: string; registro?: SocioEjercicioPR }> => {
        const { cliente_id, ejercicio_id } = params;
        if (!cliente_id || !ejercicio_id) {
          return { success: false, message: 'Faltan datos del socio o del ejercicio.' };
        }

        const recordId = `${cliente_id}__${ejercicio_id}`;
        const actual = registrosPR.find(r => r.id === recordId || (r.cliente_id === cliente_id && r.ejercicio_id === ejercicio_id)) || null;

        const actualizado = aplicarActualizacionPR({
          actual,
          cliente_id,
          ejercicio_id,
          marca_base: params.marca_base,
          rm_1: params.rm_1,
          rm_2: params.rm_2,
          rm_3: params.rm_3,
          rm_4: params.rm_4,
          rm_5: params.rm_5,
          fecha: params.fecha || hoyArgentina(),
          nota: params.nota,
          registrado_por: googleUser?.email || 'socio@kaha.fit'
        });

        const nuevaLista = actual
          ? registrosPR.map(r => (r.id === actual.id ? actualizado : r))
          : [actualizado, ...registrosPR];

        setRegistrosPR(nuevaLista);
        localStorage.setItem('gym_registros_pr', JSON.stringify(nuevaLista));

        if (supabase) {
          try {
            await supabase.from('registros_pr').upsert({
              id: actualizado.id,
              cliente_id: actualizado.cliente_id,
              ejercicio_id: actualizado.ejercicio_id,
              rm_1: actualizado.rm_1,
              rm_2: actualizado.rm_2,
              rm_3: actualizado.rm_3,
              rm_5: actualizado.rm_5,
              historial: actualizado.historial,
              actualizado_at: actualizado.actualizado_at
            });
          } catch (e) {
            console.warn('[Supabase] Error guardando PR de socio:', e);
          }
        }

        const ej = ejerciciosPR.find(e => e.id === ejercicio_id);
        const cli = clientes.find(c => c.id === cliente_id);
        addAuditLog(
          'PR_SOCIO_ACTUALIZADO',
          {
            cliente_id,
            ejercicio_id,
            socio: cli ? `${cli.nombre} ${cli.apellido}` : cliente_id,
            ejercicio: ej?.nombre || ejercicio_id,
            marca_base: params.marca_base ?? null,
            rm_1: actualizado.rm_1,
            rm_2: actualizado.rm_2,
            rm_3: actualizado.rm_3,
            rm_4: actualizado.rm_4 ?? null,
            rm_5: actualizado.rm_5,
            rm_base_reps: actualizado.rm_base_reps ?? null,
            rm_base_peso: actualizado.rm_base_peso ?? null,
            fecha: params.fecha || hoyArgentina(),
            nota: params.nota,
            registro: actualizado
          },
          googleUser?.email
        );

        addToast('success', `Marcas de ${ej?.nombre || 'ejercicio'} guardadas y planilla recalculada.`);
        return { success: true, message: 'PRs actualizados correctamente.', registro: actualizado };
      };

      const eliminarHistorialPRItem = async (
        cliente_id: string,
        ejercicio_id: string,
        itemId: string
      ): Promise<{ success: boolean; message: string }> => {
        const recordId = `${cliente_id}__${ejercicio_id}`;
        const actual = registrosPR.find(r => r.id === recordId || (r.cliente_id === cliente_id && r.ejercicio_id === ejercicio_id));
        if (!actual) return { success: false, message: 'Registro no encontrado.' };

        const actualizado: SocioEjercicioPR = {
          ...actual,
          historial: (actual.historial || []).filter(h => h.id !== itemId),
          actualizado_at: new Date().toISOString()
        };

        const nuevaLista = registrosPR.map(r => (r.id === actual.id ? actualizado : r));
        setRegistrosPR(nuevaLista);
        localStorage.setItem('gym_registros_pr', JSON.stringify(nuevaLista));

        if (supabase) {
          try {
            await supabase.from('registros_pr').upsert(actualizado);
          } catch (e) { }
        }

        addAuditLog('PR_HISTORIAL_ITEM_ELIMINADO', { cliente_id, ejercicio_id, item_id: itemId }, googleUser?.email);

        return { success: true, message: 'Entrada de historial eliminada.' };
      };

      // --- Rutinas por Tiempo (WODs / Benchmarks con PR de tiempo) ---
      const agregarRutinaPR = async (
        data: Omit<RutinaTiempoPR, 'id' | 'creado_at'>
      ): Promise<{ success: boolean; message: string; rutina?: RutinaTiempoPR }> => {
        const tituloLimpio = (data.titulo || '').trim();
        if (!tituloLimpio) {
          return { success: false, message: 'El título de la rutina es obligatorio.' };
        }
        const nueva: RutinaTiempoPR = {
          id: `rutina-${tituloLimpio.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`,
          titulo: tituloLimpio.toUpperCase(),
          subtitulo: (data.subtitulo || 'For time of:').trim(),
          items: (data.items || []).map(i => i.trim()).filter(Boolean),
          movimientos: data.movimientos || [],
          asignado_todos: data.asignado_todos,
          clientes_ids: data.clientes_ids || [],
          creado_por: googleUser?.email || 'admin@kaha.fit',
          activo: data.activo !== false,
          creado_at: new Date().toISOString()
        };

        const actualizadas = [nueva, ...rutinasPR];
        setRutinasPR(actualizadas);
        localStorage.setItem('gym_rutinas_pr', JSON.stringify(actualizadas));

        addAuditLog('PR_RUTINA_CREADA', { id: nueva.id, titulo: nueva.titulo, rutina: nueva }, googleUser?.email);
        addToast('add', `Rutina "${nueva.titulo}" creada y asignada.`);
        return { success: true, message: 'Rutina creada con éxito.', rutina: nueva };
      };

      const editarRutinaPR = async (
        id: string,
        updates: Partial<RutinaTiempoPR>
      ): Promise<{ success: boolean; message: string }> => {
        const target = rutinasPR.find(r => r.id === id);
        if (!target) return { success: false, message: 'Rutina no encontrada.' };

        const actualizadas = rutinasPR.map(r => (r.id === id ? { ...r, ...updates } : r));
        setRutinasPR(actualizadas);
        localStorage.setItem('gym_rutinas_pr', JSON.stringify(actualizadas));

        addAuditLog('PR_RUTINA_EDITADA', { id, updates, rutina: { ...target, ...updates } }, googleUser?.email);
        addToast('success', `Rutina "${updates.titulo || target.titulo}" actualizada.`);
        return { success: true, message: 'Rutina actualizada con éxito.' };
      };

      const eliminarRutinaPR = async (id: string): Promise<{ success: boolean; message: string }> => {
        const target = rutinasPR.find(r => r.id === id);
        if (!target) return { success: false, message: 'Rutina no encontrada.' };

        const filtradas = rutinasPR.filter(r => r.id !== id);
        setRutinasPR(filtradas);
        localStorage.setItem('gym_rutinas_pr', JSON.stringify(filtradas));

        addAuditLog('PR_RUTINA_ELIMINADA', { id, titulo: target.titulo }, googleUser?.email);
        addToast('delete', `Rutina "${target.titulo}" eliminada.`);
        return { success: true, message: 'Rutina eliminada.' };
      };

      const registrarTiempoRutinaPR = async (params: {
        rutina_id: string;
        cliente_id: string;
        tiempo_texto: string;
        fecha?: string;
        nota?: string;
      }): Promise<{ success: boolean; message: string; registro?: RegistroTiempoRutinaPR }> => {
        const { rutina_id, cliente_id, tiempo_texto } = params;
        const segundos = parsearTiempoASegundos(tiempo_texto);
        if (segundos === null) {
          addToast('error', 'Ingresá un tiempo válido en formato MM:SS (ej: 23:30).');
          return { success: false, message: 'Formato de tiempo inválido. Usá MM:SS (ej: 23:30).' };
        }

        const nuevo: RegistroTiempoRutinaPR = {
          id: `reg-rut-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          rutina_id,
          cliente_id,
          tiempo_segundos: segundos,
          tiempo_texto: formatearSegundosATiempo(segundos),
          fecha: params.fecha || hoyArgentina(),
          nota: params.nota?.trim() || undefined,
          registrado_por: googleUser?.email || 'socio@kaha.fit',
          creado_at: new Date().toISOString()
        };

        setRegistrosRutinaPR(prev => {
          const actualizados = [nuevo, ...prev];
          localStorage.setItem('gym_registros_rutina_pr', JSON.stringify(actualizados));
          return actualizados;
        });

        const rut = rutinasPR.find(r => r.id === rutina_id);
        addAuditLog(
          'PR_TIEMPO_RUTINA_REGISTRADO',
          {
            id: nuevo.id,
            rutina_id,
            rutina: rut?.titulo || rutina_id,
            cliente_id,
            tiempo: nuevo.tiempo_texto,
            tiempo_segundos: nuevo.tiempo_segundos,
            fecha: nuevo.fecha,
            nota: nuevo.nota,
            registro: nuevo
          },
          googleUser?.email
        );

        addToast('success', `Tiempo ${nuevo.tiempo_texto} registrado en ${rut?.titulo || 'la rutina'}.`);
        return { success: true, message: 'Tiempo registrado con éxito.', registro: nuevo };
      };

      const eliminarTiempoRutinaPR = async (id: string): Promise<{ success: boolean; message: string }> => {
        setRegistrosRutinaPR(prev => {
          const filtrados = prev.filter(r => r.id !== id);
          localStorage.setItem('gym_registros_rutina_pr', JSON.stringify(filtrados));
          return filtrados;
        });
        addAuditLog('PR_TIEMPO_RUTINA_ELIMINADO', { id }, googleUser?.email);
        addToast('delete', 'Registro de tiempo eliminado.');
        return { success: true, message: 'Registro eliminado.' };
      };

      const borrarHistorial = () => {
        localStorage.removeItem('gym_clientes');
        localStorage.removeItem('gym_planes');
        localStorage.removeItem('gym_historial_precios');
        localStorage.removeItem('gym_turnos');
        localStorage.removeItem('gym_pagos');
        localStorage.removeItem('gym_recuperos');
        localStorage.removeItem('gym_novedades');
        localStorage.removeItem('gym_feriados');
        localStorage.removeItem('gym_notificaciones');
        localStorage.removeItem('gym_gastos');
        localStorage.removeItem('gym_profesores');
        localStorage.removeItem('gym_novedades_profesores');
        localStorage.removeItem('gym_audit_logs');
        localStorage.removeItem('gym_google_user');
        localStorage.removeItem('gym_rol_activo');
        localStorage.removeItem('gym_waitlist_reservas');
        window.location.reload();
      };

      const addToast = useCallback((type: 'add' | 'delete' | 'success' | 'error', message: string) => {
        setToasts(prev => {
          // Evitar duplicar toasts idénticos si ya están en pantalla
          if (prev.some(t => t.message === message && t.type === type)) {
            return prev;
          }
          if (rolActivo === 'ADMIN' || rolActivo === 'OPERADOR') {
            playAudioTone(type);
            triggerVibration(type);
          }
          const newToast: ToastMessage = {
            id: `toast-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
            type,
            message
          };
          return [...prev, newToast];
        });
      }, [rolActivo]);

      const removeToast = useCallback((id: string) => {
        setToasts(prev => {
          const target = prev.find(t => t.id === id);
          if (!target) return prev.filter(t => t.id !== id);
          // Elimina el toast seleccionado y cualquier duplicado idéntico por seguridad
          return prev.filter(t => t.id !== id && !(t.message === target.message && t.type === target.type));
        });
      }, []);

      return (
        <GymContext.Provider value={{
          clientes, planes, historialPrecios, turnos, pagos, recuperos, auditLogs, novedades,
          feriados, agregarFeriado, editarFeriado, eliminarFeriado, toggleFeriadoActivo, cargarFeriadosNacionales, publicarFeriadoComoNovedad,
          ejerciciosPR, registrosPR, agregarEjercicioPR, editarEjercicioPR, eliminarEjercicioPR, guardarPRSocio, eliminarHistorialPRItem,
          rutinasPR, registrosRutinaPR, agregarRutinaPR, editarRutinaPR, eliminarRutinaPR, registrarTiempoRutinaPR, eliminarTiempoRutinaPR,
          notificaciones, gastos, profesores, novedadesProfesores, rolActivo,
          setRolActivo: handleSetRolActivo,
          selectedSocioId, setSelectedSocioId,
          googleUser, signInWithGoogle, signInWithEmailAndPassword, signOutGoogle,
          pendingRegistrationUser, completeSocioRegistration,
          waitlistReservas, agregarListaEsperaReserva, removerListaEsperaReserva, reordenarEsperaTurno,
          procesarPromocionListaEspera, procesarPromocionLote, sincronizarEsperaTurno, promoverDeListaEspera,
          sociosPrioritarios, marcarSocioPrioritario, quitarSocioPrioritario,
          addCliente, updateCliente, autorizarCliente, bajaLogicaCliente, ponerEnReposo, sacarDeReposo, altaCliente, eliminarCliente, perdonarDeudaSocio, revertirPerdonDeuda, prorrogarDeudaSocio, pausarSocio, retomarSocioPausado, postergarPausaSocio, bajaClasesSocio, importarClientesCSV,
          updatePrecioPlan,
          asignarClienteFijo, removerAsignacionFija, darDeBajaTurnosFijosSocio, darDeBajaTurnosFijosMultiple, notificarBajaClase, notificarAltaWaitlist, asignarTurnoVariable, checkInFlexible, agregarRecupero, actualizarEstadoRecupero, programarRecuperoPendiente, modificarPrecioOCupoTurno,
          asignarProfesorTurno, registrarVacaciones,
          crearReservaIndividual, cancelarReservaIndividual, suspenderClaseFija, revertirSuspensionClaseFija,
          registrarPago, registrarPagosMultiples, actualizarPago, actualizarDestinoPago, eliminarPago, importarPagosCSV,
          pagadoresExternos, registrarPagadorExterno, eliminarPagadorExterno,
          pagosEnRevision,
          solicitarPagoTransferencia,
          aprobarPagoTransferencia,
          rechazarPagoTransferencia,
          addNotificacion, marcarNotificacionesLeidas, eliminarNotificacion,
          registrarGasto, actualizarGasto, eliminarGasto, registrarProfesor, updateProfesor, eliminarProfesor, registrarNovedadProfesor, eliminarNovedadProfesor,
          addNovedad, updateNovedad, deleteNovedad,
          ejecutarCronMorosidad,
          borrarHistorial,
          addAuditLog,
          toasts,
          addToast,
          removeToast,
          loading
        }}>
          {children}
        </GymContext.Provider>
      );
    };

    export const useGym = () => {
      const context = useContext(GymContext);
      if (!context) throw new Error('useGym debe ser utilizado dentro de GymProvider');
      return context;
    };
