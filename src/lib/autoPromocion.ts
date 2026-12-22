// src/lib/autoPromocion.ts
// Motor puro y atómico de auto-promoción de lista de espera por lote.
//
// Resuelve el problema de estado obsoleto (stale closure): cuando varios turnos
// tienen vacantes simultáneamente (por ejemplo al cambiar de semana, al cargar
// la app, al pausar un socio o al registrar vacaciones), todos los slots se
// resuelven en UNA SOLA pasada acumulativa sobre una copia de `clientes` y
// `waitlistReservas`. Así una promoción nunca pisa a otra en memoria ni en
// Supabase, y se evita promover dos veces a la misma persona.

import { Cliente, Feriado, RecuperoTurno, ReservaIndividual, Turno, WaitlistReserva } from '../types';
import { calcularOcupacion } from './ocupacion';
import { esperaDelTurno } from './listaEspera';
import { estaPausadoEnFecha } from './pausa';
import { estadoTurnoFeriado } from './feriados';
import { fechasFuturasDelTurno } from './fechas';

export interface SlotPromocion {
  turnoId: string;
  fecha: string;
  excludeClienteId?: string;
}

export interface PromocionRealizada {
  clienteId: string;
  clienteNombre: string;
  turnoId: string;
  fecha: string;
  horaClase: string;
  waitlistEntry: WaitlistReserva;
  reserva: ReservaIndividual;
}

export interface ResultadoPromocionLote {
  clientes: Cliente[];
  waitlistReservas: WaitlistReserva[];
  promovidos: PromocionRealizada[];
  entradasAEliminar: WaitlistReserva[];
  clientesModificadosIds: Set<string>;
}

/**
 * Construye los slots (turnoId, fecha) de las próximas `semanas` semanas para
 * todos los turnos que tengan algún candidato potencial en lista de espera
 * (reserva puntual, matriz fija o socio VIP), más cualquier fecha futura que ya
 * tenga filas explícitas en `waitlistReservas`.
 */
export function construirSlotsConEsperaActiva(params: {
  turnos: Turno[];
  waitlistReservas: WaitlistReserva[];
  sociosPrioritarios: Set<string>;
  desdeStr: string;
  semanas?: number;
  soloTurnoIds?: string[];
}): SlotPromocion[] {
  const { turnos, waitlistReservas, sociosPrioritarios, desdeStr, semanas = 4, soloTurnoIds } = params;
  const filtroTurnos = soloTurnoIds ? new Set(soloTurnoIds) : null;

  const vistos = new Set<string>();
  const slots: SlotPromocion[] = [];
  const agregarSlot = (turnoId: string, fecha: string) => {
    if (!turnoId || !fecha || fecha < desdeStr) return;
    if (filtroTurnos && !filtroTurnos.has(turnoId)) return;
    const key = `${turnoId}__${fecha}`;
    if (vistos.has(key)) return;
    vistos.add(key);
    slots.push({ turnoId, fecha });
  };

  // 1. Todas las filas explícitas futuras en waitlistReservas
  for (const w of waitlistReservas || []) {
    agregarSlot(w.turno_id, w.fecha);
  }

  // 2. Turnos con lista de espera semanal (matriz fija) o socios VIP prioritarios
  const turnosConVip = new Set<string>();
  if (sociosPrioritarios) {
    for (const clave of sociosPrioritarios) {
      const idx = clave.indexOf('::');
      if (idx !== -1) {
        turnosConVip.add(clave.slice(idx + 2));
      }
    }
  }

  for (const t of turnos || []) {
    if (filtroTurnos && !filtroTurnos.has(t.id)) continue;
    const tieneMatriz = (t.lista_espera_ids || []).length > 0;
    const tieneVip = turnosConVip.has(t.id);
    if (!tieneMatriz && !tieneVip) continue;

    const fechas = fechasFuturasDelTurno(t.id, desdeStr, semanas);
    for (const f of fechas) {
      agregarSlot(t.id, f);
    }
  }

  // Ordenar por fecha ascendente para promover de manera determinista (lo más próximo primero)
  slots.sort((a, b) => (a.fecha !== b.fecha ? a.fecha.localeCompare(b.fecha) : a.turnoId.localeCompare(b.turnoId)));
  return slots;
}

/**
 * Resuelve atómicamente todas las promociones de lista de espera para uno o
 * varios slots (turnoId, fecha). No muta las colecciones de entrada.
 */
export function promoverLoteListaEspera(params: {
  slots: SlotPromocion[];
  clientes: Cliente[];
  turnos: Turno[];
  recuperos: RecuperoTurno[];
  waitlistReservas: WaitlistReserva[];
  sociosPrioritarios: Set<string>;
  feriados?: Feriado[];
  now?: Date;
}): ResultadoPromocionLote {
  const {
    slots,
    clientes,
    turnos,
    recuperos,
    waitlistReservas,
    sociosPrioritarios,
    feriados = [],
    now = new Date()
  } = params;

  const updatedClientes = [...(clientes || [])];
  const clienteIdxById = new Map<string, number>();
  for (let i = 0; i < updatedClientes.length; i++) {
    clienteIdxById.set(updatedClientes[i].id, i);
  }

  let esperaLocal = [...(waitlistReservas || [])];
  const entradasAEliminar: WaitlistReserva[] = [];
  const promovidos: PromocionRealizada[] = [];
  const clientesModificadosIds = new Set<string>();

  const nowIso = now.toISOString();
  const baseTs = now.getTime();
  let seq = 0;

  // Deduplicar slots combinando excludeClienteId si aplica
  const slotsDeduplicados: SlotPromocion[] = [];
  const slotMap = new Map<string, SlotPromocion>();
  for (const s of slots || []) {
    if (!s.turnoId || !s.fecha) continue;
    const key = `${s.turnoId}__${s.fecha}`;
    const existing = slotMap.get(key);
    if (!existing) {
      const copy = { ...s };
      slotMap.set(key, copy);
      slotsDeduplicados.push(copy);
    } else if (s.excludeClienteId && !existing.excludeClienteId) {
      existing.excludeClienteId = s.excludeClienteId;
    }
  }

  for (const slot of slotsDeduplicados) {
    const turno = (turnos || []).find(t => t.id === slot.turnoId || t.db_uuid === slot.turnoId);
    if (!turno || turno.cupo_maximo <= 0) continue;

    const turnoId = turno.id;
    const fecha = slot.fecha;
    const excludeClienteId = slot.excludeClienteId;

    // Nunca auto-promover en un turno cerrado por feriado
    if (feriados.length > 0 && estadoTurnoFeriado(fecha, turno.hora, feriados).cerrado) {
      continue;
    }

    if (excludeClienteId) {
      esperaLocal = esperaLocal.filter(
        w => !(w.cliente_id === excludeClienteId && w.turno_id === turnoId && w.fecha === fecha)
      );
    }

    while (true) {
      const ocupacionActual = calcularOcupacion(turno, fecha, updatedClientes, recuperos).total;
      if (ocupacionActual >= turno.cupo_maximo) {
        break;
      }

      const waitingList = esperaDelTurno(esperaLocal, turnoId, fecha, sociosPrioritarios, {
        clientes: updatedClientes,
        turnos
      });
      if (waitingList.length === 0) {
        break;
      }

      const candidato = waitingList[0];

      if (excludeClienteId && candidato.cliente_id === excludeClienteId) {
        entradasAEliminar.push(candidato);
        esperaLocal = esperaLocal.filter(w => w.id !== candidato.id && !(w.cliente_id === excludeClienteId && w.turno_id === turnoId && w.fecha === fecha));
        continue;
      }

      const idx = clienteIdxById.get(candidato.cliente_id);
      const cliente = idx !== undefined ? updatedClientes[idx] : undefined;

      if (!cliente || cliente.activo === false || cliente.reposo != null || estaPausadoEnFecha(cliente, fecha)) {
        entradasAEliminar.push(candidato);
        esperaLocal = esperaLocal.filter(w => w.id !== candidato.id);
        continue;
      }

      const yaTieneReserva = (cliente.reservas_individuales || []).some(
        r => r.turno_id === turnoId && r.fecha === fecha
      );
      const yaEsFijoActivo =
        (cliente.turnos_fijos || []).includes(turnoId) &&
        !(cliente.clases_suspendidas || []).some(s => s.turno_id === turnoId && s.fecha === fecha);

      if (yaTieneReserva || yaEsFijoActivo) {
        entradasAEliminar.push(candidato);
        esperaLocal = esperaLocal.filter(w => w.id !== candidato.id);
        continue;
      }

      // Promover candidato de forma inmutable en el acumulador del lote
      seq += 1;
      const esFijoDelTurno = (turno.asignados_ids || []).includes(cliente.id);
      const nuevaReserva: ReservaIndividual = {
        id: `res-auto-${baseTs}-${seq}-${Math.random().toString(36).slice(2, 6)}`,
        turno_id: turnoId,
        fecha,
        creado_at: nowIso
      };

      const nuevasSuspensiones = (cliente.clases_suspendidas || []).filter(
        s => !(s.turno_id === turnoId && s.fecha === fecha)
      );
      const clienteActualizado: Cliente = {
        ...cliente,
        reservas_individuales: esFijoDelTurno
          ? (cliente.reservas_individuales || [])
          : [...(cliente.reservas_individuales || []), nuevaReserva],
        clases_suspendidas: nuevasSuspensiones
      };
      updatedClientes[idx!] = clienteActualizado;
      clientesModificadosIds.add(cliente.id);

      promovidos.push({
        clienteId: cliente.id,
        clienteNombre: `${cliente.nombre} ${cliente.apellido}`.trim(),
        turnoId,
        fecha,
        horaClase: turno.hora || '00:00',
        waitlistEntry: candidato,
        reserva: nuevaReserva
      });

      esperaLocal = esperaLocal.filter(
        w => w.id !== candidato.id && !(w.cliente_id === candidato.cliente_id && w.turno_id === turnoId && w.fecha === fecha)
      );
    }
  }

  return {
    clientes: updatedClientes,
    waitlistReservas: esperaLocal,
    promovidos,
    entradasAEliminar,
    clientesModificadosIds
  };
}
