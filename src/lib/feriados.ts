// src/lib/feriados.ts
// Gestión de feriados nacionales y días no laborables para KAHA GYM (Argentina)

// ENTRADA_LIBRE: el gimnasio abre en una franja horaria pero SIN turnos (va el que quiere).
// Todos los turnos de ese día quedan cerrados y su cupo vuelve al socio, igual que en un cierre.
// Se guarda con `cerrado: true` para que versiones viejas de la app también cierren los turnos.
export type TipoFeriado = 'INAMOVIBLE' | 'TRASLADABLE' | 'PUENTE' | 'GIMNASIO' | 'ENTRADA_LIBRE';

export interface Feriado {
  id: string;
  fecha: string; // Formato 'YYYY-MM-DD'
  nombre: string;
  tipo?: TipoFeriado;
  cerrado: boolean; // true = gimnasio cerrado todo el día, false = horario especial
  horario_especial?: string; // ej: "09:30 a 13:00"
  horas_habilitadas?: string[]; // ej: ['09:30', '10:30', '11:30'] - turnos que abren ese feriado
  hora_desde?: string; // ej: "09:30"
  hora_hasta?: string; // ej: "13:00"
  observaciones?: string;
  activo: boolean;
  creado_at: string;
}

/**
 * Horarios oficiales estándar de clases en KAHA GYM
 */
export const HORAS_GIMNASIO_ESTANDAR = [
  '07:30', '08:30', '09:30', '10:30', '11:30', '12:00',
  '15:00',
  '16:00', '17:00', '18:00', '19:00', '20:00', '21:00'
] as const;

/**
 * Feriados Nacionales Oficiales de Argentina para 2025, 2026 y 2027
 * Fuente: Ministerio del Interior / Ley 27.399
 */
export const FERIADOS_OFICIALES_ARGENTINA: Record<number, Array<{
  fecha: string;
  nombre: string;
  tipo: TipoFeriado;
}>> = {
  2025: [
    { fecha: '2025-01-01', nombre: 'Año Nuevo', tipo: 'INAMOVIBLE' },
    { fecha: '2025-03-03', nombre: 'Carnaval (Lunes)', tipo: 'INAMOVIBLE' },
    { fecha: '2025-03-04', nombre: 'Carnaval (Martes)', tipo: 'INAMOVIBLE' },
    { fecha: '2025-03-24', nombre: 'Día Nacional de la Memoria por la Verdad y la Justicia', tipo: 'INAMOVIBLE' },
    { fecha: '2025-04-02', nombre: 'Día del Veterano y de los Caídos en Malvinas', tipo: 'INAMOVIBLE' },
    { fecha: '2025-04-18', nombre: 'Viernes Santo', tipo: 'INAMOVIBLE' },
    { fecha: '2025-05-01', nombre: 'Día del Trabajador', tipo: 'INAMOVIBLE' },
    { fecha: '2025-05-02', nombre: 'Feriado Puente Turístico', tipo: 'PUENTE' },
    { fecha: '2025-05-25', nombre: 'Día de la Revolución de Mayo', tipo: 'INAMOVIBLE' },
    { fecha: '2025-06-16', nombre: 'Paso a la Inmortalidad del Gral. Güemes (Trasladado)', tipo: 'TRASLADABLE' },
    { fecha: '2025-06-20', nombre: 'Paso a la Inmortalidad del Gral. Belgrano (Día de la Bandera)', tipo: 'INAMOVIBLE' },
    { fecha: '2025-07-09', nombre: 'Día de la Independencia', tipo: 'INAMOVIBLE' },
    { fecha: '2025-08-15', nombre: 'Feriado Puente Turístico', tipo: 'PUENTE' },
    { fecha: '2025-08-17', nombre: 'Paso a la Inmortalidad del Gral. José de San Martín', tipo: 'TRASLADABLE' },
    { fecha: '2025-10-12', nombre: 'Día del Respeto a la Diversidad Cultural', tipo: 'TRASLADABLE' },
    { fecha: '2025-11-21', nombre: 'Feriado Puente Turístico', tipo: 'PUENTE' },
    { fecha: '2025-11-24', nombre: 'Día de la Soberanía Nacional (Trasladado)', tipo: 'TRASLADABLE' },
    { fecha: '2025-12-08', nombre: 'Inmaculada Concepción de María', tipo: 'INAMOVIBLE' },
    { fecha: '2025-12-25', nombre: 'Navidad', tipo: 'INAMOVIBLE' },
  ],
  2026: [
    { fecha: '2026-01-01', nombre: 'Año Nuevo', tipo: 'INAMOVIBLE' },
    { fecha: '2026-02-16', nombre: 'Carnaval (Lunes)', tipo: 'INAMOVIBLE' },
    { fecha: '2026-02-17', nombre: 'Carnaval (Martes)', tipo: 'INAMOVIBLE' },
    { fecha: '2026-03-24', nombre: 'Día Nacional de la Memoria por la Verdad y la Justicia', tipo: 'INAMOVIBLE' },
    { fecha: '2026-04-02', nombre: 'Día del Veterano y de los Caídos en Malvinas', tipo: 'INAMOVIBLE' },
    { fecha: '2026-04-03', nombre: 'Viernes Santo', tipo: 'INAMOVIBLE' },
    { fecha: '2026-05-01', nombre: 'Día del Trabajador', tipo: 'INAMOVIBLE' },
    { fecha: '2026-05-25', nombre: 'Día de la Revolución de Mayo', tipo: 'INAMOVIBLE' },
    { fecha: '2026-06-17', nombre: 'Paso a la Inmortalidad del Gral. Güemes', tipo: 'TRASLADABLE' },
    { fecha: '2026-06-20', nombre: 'Paso a la Inmortalidad del Gral. Belgrano (Día de la Bandera)', tipo: 'INAMOVIBLE' },
    { fecha: '2026-07-09', nombre: 'Día de la Independencia', tipo: 'INAMOVIBLE' },
    { fecha: '2026-07-10', nombre: 'Feriado Puente Turístico', tipo: 'PUENTE' },
    { fecha: '2026-08-17', nombre: 'Paso a la Inmortalidad del Gral. José de San Martín', tipo: 'TRASLADABLE' },
    { fecha: '2026-10-12', nombre: 'Día del Respeto a la Diversidad Cultural', tipo: 'TRASLADABLE' },
    { fecha: '2026-11-23', nombre: 'Día de la Soberanía Nacional (Trasladado)', tipo: 'TRASLADABLE' },
    { fecha: '2026-12-08', nombre: 'Inmaculada Concepción de María', tipo: 'INAMOVIBLE' },
    { fecha: '2026-12-25', nombre: 'Navidad', tipo: 'INAMOVIBLE' },
  ],
  2027: [
    { fecha: '2027-01-01', nombre: 'Año Nuevo', tipo: 'INAMOVIBLE' },
    { fecha: '2027-02-08', nombre: 'Carnaval (Lunes)', tipo: 'INAMOVIBLE' },
    { fecha: '2027-02-09', nombre: 'Carnaval (Martes)', tipo: 'INAMOVIBLE' },
    { fecha: '2027-03-24', nombre: 'Día Nacional de la Memoria por la Verdad y la Justicia', tipo: 'INAMOVIBLE' },
    { fecha: '2027-03-26', nombre: 'Viernes Santo', tipo: 'INAMOVIBLE' },
    { fecha: '2027-04-02', nombre: 'Día del Veterano y de los Caídos en Malvinas', tipo: 'INAMOVIBLE' },
    { fecha: '2027-05-01', nombre: 'Día del Trabajador', tipo: 'INAMOVIBLE' },
    { fecha: '2027-05-25', nombre: 'Día de la Revolución de Mayo', tipo: 'INAMOVIBLE' },
    { fecha: '2027-06-17', nombre: 'Paso a la Inmortalidad del Gral. Güemes', tipo: 'TRASLADABLE' },
    { fecha: '2027-06-20', nombre: 'Paso a la Inmortalidad del Gral. Belgrano', tipo: 'INAMOVIBLE' },
    { fecha: '2027-07-09', nombre: 'Día de la Independencia', tipo: 'INAMOVIBLE' },
    { fecha: '2027-08-16', nombre: 'Paso a la Inmortalidad del Gral. San Martín (Trasladado)', tipo: 'TRASLADABLE' },
    { fecha: '2027-10-11', nombre: 'Día del Respeto a la Diversidad Cultural (Trasladado)', tipo: 'TRASLADABLE' },
    { fecha: '2027-11-20', nombre: 'Día de la Soberanía Nacional', tipo: 'TRASLADABLE' },
    { fecha: '2027-12-08', nombre: 'Inmaculada Concepción de María', tipo: 'INAMOVIBLE' },
    { fecha: '2027-12-25', nombre: 'Navidad', tipo: 'INAMOVIBLE' },
  ]
};

/**
 * Genera la lista de feriados nacionales oficiales para un año determinado.
 * Por defecto el gimnasio permanece cerrado durante los feriados nacionales.
 */
export function generarFeriadosNacionales(anio: number = 2026): Omit<Feriado, 'id' | 'creado_at'>[] {
  const lista = FERIADOS_OFICIALES_ARGENTINA[anio] || [
    { fecha: `${anio}-01-01`, nombre: 'Año Nuevo', tipo: 'INAMOVIBLE' as TipoFeriado },
    { fecha: `${anio}-03-24`, nombre: 'Día Nacional de la Memoria', tipo: 'INAMOVIBLE' as TipoFeriado },
    { fecha: `${anio}-04-02`, nombre: 'Día del Veterano de Malvinas', tipo: 'INAMOVIBLE' as TipoFeriado },
    { fecha: `${anio}-05-01`, nombre: 'Día del Trabajador', tipo: 'INAMOVIBLE' as TipoFeriado },
    { fecha: `${anio}-05-25`, nombre: 'Día de la Revolución de Mayo', tipo: 'INAMOVIBLE' as TipoFeriado },
    { fecha: `${anio}-06-20`, nombre: 'Día de la Bandera', tipo: 'INAMOVIBLE' as TipoFeriado },
    { fecha: `${anio}-07-09`, nombre: 'Día de la Independencia', tipo: 'INAMOVIBLE' as TipoFeriado },
    { fecha: `${anio}-12-08`, nombre: 'Inmaculada Concepción', tipo: 'INAMOVIBLE' as TipoFeriado },
    { fecha: `${anio}-12-25`, nombre: 'Navidad', tipo: 'INAMOVIBLE' as TipoFeriado },
  ];

  return lista.map(item => ({
    fecha: item.fecha,
    nombre: item.nombre,
    tipo: item.tipo,
    cerrado: true,
    activo: true,
    horario_especial: '',
    observaciones: 'Feriado Nacional Oficial de la República Argentina'
  }));
}

/**
 * True si el día abre con entrada libre y sin turnos (ej: 24 y 31 de diciembre, 9 a 11 hs).
 */
export function esEntradaLibre(f?: Partial<Feriado> | null): boolean {
  return Boolean(f && f.tipo === 'ENTRADA_LIBRE');
}

/**
 * Franja de apertura de un día de entrada libre ("09:00" a "11:00").
 * Usa hora_desde/hora_hasta y, si faltan, intenta leer el texto de horario_especial.
 */
export function franjaEntradaLibre(f?: Partial<Feriado> | null): { desde: string; hasta: string } | null {
  if (!esEntradaLibre(f)) return null;
  const desde = (f?.hora_desde || '').trim().substring(0, 5);
  const hasta = (f?.hora_hasta || '').trim().substring(0, 5);
  if (/^\d{2}:\d{2}$/.test(desde) && /^\d{2}:\d{2}$/.test(hasta)) return { desde, hasta };
  return extraerRangoHorarioTexto(f?.horario_especial);
}

/**
 * Texto corto para mostrar a socios y admin: "Entrada libre de 09:00 a 11:00 hs, sin turnos".
 */
export function textoEntradaLibre(f?: Partial<Feriado> | null): string {
  const franja = franjaEntradaLibre(f);
  return franja
    ? `Entrada libre de ${franja.desde} a ${franja.hasta} hs, sin turnos`
    : 'Entrada libre, sin turnos';
}

/**
 * Verifica si una fecha puntual ('YYYY-MM-DD') coincide con un feriado activo.
 */
export function esFeriado(fecha: string, feriados: Feriado[] = []): Feriado | undefined {
  if (!fecha || !Array.isArray(feriados)) return undefined;
  return feriados.find(f => f.activo && f.fecha === fecha);
}

/**
 * Estado detallado de un turno u horario en relación a un feriado
 */
export interface EstadoTurnoFeriado {
  esFeriado: boolean;
  cerrado: boolean; // true = este turno específico no abre
  feriado?: Feriado;
  motivo?: string;
  esHorarioEspecial?: boolean; // true = es feriado pero este turno SÍ está habilitado
  entradaLibre?: boolean; // true = el gimnasio abre sin turnos (entrada libre); ningún turno se dicta
}

/**
 * Extrae un rango horario ("HH:mm" a "HH:mm") desde un texto libre de horario especial
 * como "07:30 a 12:00 hs", "9:30 a 13 hs" o "Solo Mañana (07:30 - 12:00)".
 */
export function extraerRangoHorarioTexto(texto?: string): { desde: string; hasta: string } | null {
  if (!texto || typeof texto !== 'string') return null;
  const match = texto.match(/(\d{1,2})(?::(\d{2}))?\s*(?:hs?)?\s*(?:a|-|–|hasta)\s*(\d{1,2})(?::(\d{2}))?/i);
  if (!match) return null;
  const h1 = Number(match[1]);
  const m1 = Number(match[2] ?? '0');
  const h2 = Number(match[3]);
  const m2 = Number(match[4] ?? '0');
  if (
    !Number.isFinite(h1) || !Number.isFinite(m1) ||
    !Number.isFinite(h2) || !Number.isFinite(m2) ||
    h1 < 0 || h1 > 23 || m1 < 0 || m1 > 59 ||
    h2 < 0 || h2 > 23 || m2 < 0 || m2 > 59
  ) {
    return null;
  }
  const desde = `${String(h1).padStart(2, '0')}:${String(m1).padStart(2, '0')}`;
  const hasta = `${String(h2).padStart(2, '0')}:${String(m2).padStart(2, '0')}`;
  if (desde > hasta) return null;
  return { desde, hasta };
}

/**
 * Normaliza una lista de horas habilitadas a formato "HH:mm" sin duplicados y ordenadas.
 */
export function normalizarHorasHabilitadas(horas?: unknown): string[] {
  if (!Array.isArray(horas)) return [];
  const set = new Set<string>();
  for (const h of horas) {
    if (typeof h !== 'string') continue;
    const clean = h.trim().substring(0, 5);
    if (/^\d{2}:\d{2}$/.test(clean)) {
      set.add(clean);
    }
  }
  return Array.from(set).sort();
}

/**
 * Determina el estado de un turno específico (fecha y hora) durante un feriado.
 * Permite manejar feriados de cierre total o feriados con horarios especiales/reducidos.
 */
export function estadoTurnoFeriado(
  fecha: string,
  hora?: string,
  feriados: Feriado[] = []
): EstadoTurnoFeriado {
  const f = esFeriado(fecha, feriados);
  if (!f) {
    return { esFeriado: false, cerrado: false };
  }

  // 0. Entrada libre sin turnos: ningún turno se dicta, aunque el gimnasio abra una franja
  if (esEntradaLibre(f)) {
    return {
      esFeriado: true,
      cerrado: true,
      feriado: f,
      motivo: `Ese día no hay turnos: ${textoEntradaLibre(f)}.`,
      esHorarioEspecial: false,
      entradaLibre: true
    };
  }

  // 1. Cierre completo de todo el día
  if (f.cerrado) {
    return {
      esFeriado: true,
      cerrado: true,
      feriado: f,
      motivo: `Cerrado todo el día por feriado: ${f.nombre}`,
      esHorarioEspecial: false
    };
  }

  // 2. Si no se especificó una hora particular, el feriado como tal no está cerrado completamente
  if (!hora) {
    return {
      esFeriado: true,
      cerrado: false,
      feriado: f,
      esHorarioEspecial: true
    };
  }

  // Limpiamos la hora para comparar formato "HH:mm" (ej: "07:30" desde "07:30:00")
  const horaClean = hora.trim().substring(0, 5);

  // 3. Verificamos si hay lista explícita de turnos habilitados
  const horasNorm = normalizarHorasHabilitadas(f.horas_habilitadas);
  if (horasNorm.length > 0) {
    const habilitado = horasNorm.includes(horaClean);
    if (!habilitado) {
      return {
        esFeriado: true,
        cerrado: true,
        feriado: f,
        motivo: `Fuera del horario especial del feriado (${f.horario_especial || horasNorm.join(', ') + ' hs'})`,
        esHorarioEspecial: false
      };
    }
    return {
      esFeriado: true,
      cerrado: false,
      feriado: f,
      esHorarioEspecial: true
    };
  }

  // 4. Verificamos si hay rango horario (hora_desde y/o hora_hasta)
  if (f.hora_desde || f.hora_hasta) {
    const desde = (f.hora_desde || '00:00').substring(0, 5);
    const hasta = (f.hora_hasta || '23:59').substring(0, 5);
    const enRango = horaClean >= desde && horaClean <= hasta;
    if (!enRango) {
      return {
        esFeriado: true,
        cerrado: true,
        feriado: f,
        motivo: `Fuera del rango especial de atención (${desde} a ${hasta} hs)`,
        esHorarioEspecial: false
      };
    }
    return {
      esFeriado: true,
      cerrado: false,
      feriado: f,
      esHorarioEspecial: true
    };
  }

  // 5. Fallback defensivo: si el feriado tiene texto de horario especial con rango ("07:30 a 12:00")
  const rangoTexto = extraerRangoHorarioTexto(f.horario_especial);
  if (rangoTexto) {
    const enRango = horaClean >= rangoTexto.desde && horaClean <= rangoTexto.hasta;
    if (!enRango) {
      return {
        esFeriado: true,
        cerrado: true,
        feriado: f,
        motivo: `Fuera del horario especial del feriado (${rangoTexto.desde} a ${rangoTexto.hasta} hs)`,
        esHorarioEspecial: false
      };
    }
    return {
      esFeriado: true,
      cerrado: false,
      feriado: f,
      esHorarioEspecial: true
    };
  }

  // 6. Sin filtros específicos por turno: opera todo el día con horario especial
  return {
    esFeriado: true,
    cerrado: false,
    feriado: f,
    esHorarioEspecial: true
  };
}

/**
 * Verifica si un turno en una fecha y hora específicas se encuentra cerrado por feriado.
 */
export function estaTurnoCerradoPorFeriado(
  fecha: string,
  hora: string,
  feriados: Feriado[] = []
): boolean {
  return estadoTurnoFeriado(fecha, hora, feriados).cerrado;
}

/**
 * Verifica si el gimnasio se encuentra cerrado todo el día debido a un feriado en una fecha dada.
 */
export function estaCerradoPorFeriado(fecha: string, feriados: Feriado[] = []): boolean {
  const f = esFeriado(fecha, feriados);
  return Boolean(f && f.cerrado && !esEntradaLibre(f));
}

/**
 * Filtra los feriados correspondientes a un mes específico ('YYYY-MM').
 */
export function feriadosDelMes(feriados: Feriado[] = [], mesYYYYMM: string): Feriado[] {
  if (!mesYYYYMM || !Array.isArray(feriados)) return [];
  return feriados
    .filter(f => f.activo && f.fecha.startsWith(mesYYYYMM))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/**
 * Devuelve los próximos feriados a partir de una fecha base (por defecto hoy).
 */
export function proximosFeriados(
  feriados: Feriado[] = [],
  desdeFecha: string = new Date().toISOString().slice(0, 10),
  limite: number = 5
): Feriado[] {
  if (!Array.isArray(feriados)) return [];
  return feriados
    .filter(f => f.activo && f.fecha >= desdeFecha)
    .sort((a, b) => a.fecha.localeCompare(b.fecha))
    .slice(0, limite);
}

/**
 * Formato amigable en español para una fecha 'YYYY-MM-DD'
 * Ej: '2026-05-25' -> 'Lunes 25 de mayo de 2026'
 */
export function formatearFechaFeriado(fecha: string, incluirDiaSemana: boolean = true): string {
  if (!fecha) return '';
  const [y, m, d] = fecha.split('-').map(Number);
  if (!y || !m || !d) return fecha;
  const date = new Date(y, m - 1, d);
  const options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  };
  if (incluirDiaSemana) {
    options.weekday = 'long';
  }
  const str = date.toLocaleDateString('es-AR', options);
  return str.charAt(0).toUpperCase() + str.slice(1);
}

/**
 * Genera el payload de Novedad para comunicar un feriado a los socios
 */
export function generarNovedadDeFeriado(feriado: Feriado, publicadoPor: string = 'Administración'): {
  titulo: string;
  contenido: string;
  categoria: 'TURNOS' | 'INFORMACION';
  destacado: boolean;
} {
  const fechaTexto = formatearFechaFeriado(feriado.fecha);
  let estadoTexto = '';
  if (esEntradaLibre(feriado)) {
    const franja = franjaEntradaLibre(feriado);
    estadoTexto = franja
      ? `el gimnasio abrirá de ${franja.desde} a ${franja.hasta} hs con ENTRADA LIBRE: no hay turnos, viene quien quiera.`
      : 'el gimnasio abrirá con ENTRADA LIBRE: no hay turnos, viene quien quiera.';
    estadoTexto += '\n\nLas clases de ese día no se dictan y el cupo de tu turno vuelve a tu saldo del mes para usarlo otro día.';
  } else if (feriado.cerrado) {
    estadoTexto = 'el gimnasio permanecerá CERRADO todo el día y no se dictarán clases.';
  } else {
    const detalleTurnos = Array.isArray(feriado.horas_habilitadas) && feriado.horas_habilitadas.length > 0
      ? `\n\n🕒 Turnos habilitados para entrenar: ${feriado.horas_habilitadas.map(h => `${h} hs`).join(', ')}.\nLos turnos no incluidos en esta lista permanecerán cerrados.`
      : '';
    estadoTexto = `el gimnasio operará con HORARIO ESPECIAL: ${feriado.horario_especial || 'Consulte turnos disponibles en el panel'}.${detalleTurnos}`;
  }

  return {
    titulo: `Feriado: ${feriado.nombre}`,
    contenido: `Les recordamos que el día ${fechaTexto} es feriado (${feriado.nombre}).\n\nPor este motivo, ${estadoTexto}\n\n${feriado.observaciones ? feriado.observaciones + '\n\n' : ''}¡Muchas gracias por su atención!`,
    categoria: 'TURNOS',
    destacado: true
  };
}

/**
 * Cuenta cuántas clases fijas de un socio dentro de un mes ('YYYY-MM') caen en
 * turnos cerrados por feriado (cierre total o fuera del horario especial),
 * sin contar duplicadas aquellas que el socio ya suspendió con crédito.
 */
export function contarClasesFijasCerradasPorFeriado(params: {
  turnosFijos: string[];
  mes: string;
  feriados: Feriado[];
  clasesSuspendidas?: Array<{ turno_id: string; fecha: string; reintegrado?: boolean }>;
}): number {
  const { turnosFijos = [], mes, feriados = [], clasesSuspendidas = [] } = params;
  if (!mes || !Array.isArray(turnosFijos) || turnosFijos.length === 0 || !Array.isArray(feriados) || feriados.length === 0) {
    return 0;
  }
  const [anio, m] = mes.split('-').map(Number);
  if (!anio || !m || m < 1 || m > 12) return 0;

  const DIAS_NUM: Record<string, number> = {
    DOMINGO: 0, LUNES: 1, MARTES: 2, MIERCOLES: 3, JUEVES: 4, VIERNES: 5, SABADO: 6
  };
  const diasDelMes = new Date(anio, m, 0).getDate();
  let cerradas = 0;

  for (const tfId of turnosFijos) {
    const [diaStr, horaStr] = String(tfId || '').split('-');
    const targetDay = DIAS_NUM[diaStr?.toUpperCase?.()];
    if (targetDay === undefined || !horaStr) continue;

    for (let d = 1; d <= diasDelMes; d++) {
      if (new Date(anio, m - 1, d).getDay() !== targetDay) continue;
      const fecha = `${anio}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (!estadoTurnoFeriado(fecha, horaStr, feriados).cerrado) continue;
      const yaSuspendidaConCredito = clasesSuspendidas.some(
        s => s.turno_id === tfId && s.fecha === fecha && s.reintegrado
      );
      if (!yaSuspendidaConCredito) {
        cerradas++;
      }
    }
  }
  return cerradas;
}

/** Hora "HH:mm" de un id local de turno tipo "JUEVES-09:30". */
function horaDeTurnoLocal(turnoId: string): string {
  return (String(turnoId || '').split('-')[1] || '').trim().substring(0, 5);
}

/**
 * True si una reserva individual (turno suelto) cae en un turno que no se dicta por feriado.
 * Esas reservas no consumen cupo del mes: el cupo vuelve al socio.
 */
export function reservaCerradaPorFeriado(
  reserva: { turno_id: string; fecha: string },
  feriados: Feriado[] = []
): boolean {
  if (!reserva?.fecha || !reserva?.turno_id) return false;
  const hora = horaDeTurnoLocal(reserva.turno_id);
  if (!hora) return false;
  return estadoTurnoFeriado(reserva.fecha, hora, feriados).cerrado;
}

/**
 * True si un recupero ya agendado cae en un turno que no se dicta por feriado.
 * Esos recuperos vuelven a quedar "pendientes de reprogramar" para el socio.
 */
export function recuperoCerradoPorFeriado(
  recupero: { turno_recupero_id: string; fecha_recupero: string; estado: string },
  feriados: Feriado[] = []
): boolean {
  if (!recupero || recupero.estado !== 'PENDIENTE') return false;
  if (!recupero.fecha_recupero || !recupero.turno_recupero_id || recupero.turno_recupero_id === 'PENDIENTE_DEFINICION') {
    return false;
  }
  const hora = horaDeTurnoLocal(recupero.turno_recupero_id);
  if (!hora) return false;
  return estadoTurnoFeriado(recupero.fecha_recupero, hora, feriados).cerrado;
}

export interface AuditLogFeriadoInput {
  id?: string;
  accion: string;
  detalles: any;
  creado_at: string;
  usuario_email?: string;
}

export interface ResultadoReconstruccionFeriados {
  feriados: Feriado[];
  feriadosParaBackfill: Feriado[];
}

function normalizarObjetoFeriado(raw: any, fallbackId: string, fallbackCreadoAt: string): Feriado | null {
  const fecha = typeof raw?.fecha === 'string' ? raw.fecha.trim().slice(0, 10) : '';
  const nombre = typeof raw?.nombre === 'string' ? raw.nombre.trim() : '';
  if (!fecha || !nombre) return null;

  const entradaLibre = raw.tipo === 'ENTRADA_LIBRE';
  // Entrada libre siempre se guarda como cerrado (sin turnos), pero conserva su franja horaria.
  const cerrado = entradaLibre ? true : raw.cerrado !== false;
  const conservaHorario = !cerrado || entradaLibre;
  const horasHabilitadas = cerrado ? [] : normalizarHorasHabilitadas(raw.horas_habilitadas);
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : fallbackId,
    fecha: fecha === '2026-11-20' ? '2026-11-23' : fecha,
    nombre: fecha === '2026-11-20' ? 'Día de la Soberanía Nacional (Trasladado)' : nombre,
    tipo: (raw.tipo as TipoFeriado) || 'INAMOVIBLE',
    cerrado,
    horario_especial: conservaHorario ? (typeof raw.horario_especial === 'string' ? raw.horario_especial.trim() : '') : '',
    horas_habilitadas: horasHabilitadas,
    hora_desde: conservaHorario ? (typeof raw.hora_desde === 'string' ? raw.hora_desde.trim() : '') : '',
    hora_hasta: conservaHorario ? (typeof raw.hora_hasta === 'string' ? raw.hora_hasta.trim() : '') : '',
    observaciones: typeof raw.observaciones === 'string' ? raw.observaciones.trim() : '',
    activo: raw.activo !== false,
    creado_at: typeof raw.creado_at === 'string' && raw.creado_at ? raw.creado_at : fallbackCreadoAt
  };
}

/**
 * Reconstruye la lista autoritativa de feriados combinando:
 * 1. Feriados nacionales del año base (seed inicial),
 * 2. Filas de la tabla `feriados` de Supabase (si existe),
 * 3. Eventos en `logs_auditoria` (`ALTA_FERIADO`, `FERIADO_EDITADO`, `BAJA_FERIADO`, `CARGA_FERIADOS_NACIONALES`),
 * 4. Feriados locales más completos que aún no se respaldaron en `logs_auditoria` (backfill).
 *
 * Garantiza sincronización 100% entre dispositivos (Admin PC/Celular <-> Socios)
 * incluso cuando la tabla dedicada `feriados` no fue creada todavía en Supabase.
 */
export function reconstruirFeriadosDesdeAuditLogs(params: {
  logs: AuditLogFeriadoInput[];
  feriadosDb?: Feriado[];
  feriadosLocales?: Feriado[];
  anioBase?: number;
}): ResultadoReconstruccionFeriados {
  const {
    logs = [],
    feriadosDb = [],
    feriadosLocales = [],
    anioBase = new Date().getFullYear()
  } = params;

  const map = new Map<string, Feriado>();

  const buscarKeyPorIdOFecha = (id?: string, fecha?: string): string | undefined => {
    if (id && map.has(id)) return id;
    if (fecha) {
      for (const [k, v] of map.entries()) {
        if (v.fecha === fecha) return k;
      }
    }
    return undefined;
  };

  // 1. Base: tabla feriados de DB si existe, si no seed oficial del año base
  if (Array.isArray(feriadosDb) && feriadosDb.length > 0) {
    feriadosDb.forEach((raw, idx) => {
      const f = normalizarObjetoFeriado(raw, `feriado-db-${idx + 1}`, new Date().toISOString());
      if (f) map.set(f.id, f);
    });
  } else {
    const seed = generarFeriadosNacionales(anioBase);
    seed.forEach((raw, idx) => {
      const f = normalizarObjetoFeriado(raw, `feriado-${anioBase}-${idx + 1}`, `${anioBase}-01-01T00:00:00.000Z`);
      if (f) map.set(f.id, f);
    });
  }

  const eliminadosIds = new Set<string>();
  const eliminadosFechas = new Set<string>();
  const fechasConLogCompleto = new Set<string>();
  const fechasDesdeLogs = new Set<string>();

  // 2. Reproducir logs en orden cronológico ascendente
  const logsOrdenados = [...logs]
    .filter(l =>
      l && (
        l.accion === 'ALTA_FERIADO' ||
        l.accion === 'FERIADO_EDITADO' ||
        l.accion === 'BAJA_FERIADO' ||
        l.accion === 'CARGA_FERIADOS_NACIONALES'
      )
    )
    .sort((a, b) => String(a.creado_at || '').localeCompare(String(b.creado_at || '')));

  for (const log of logsOrdenados) {
    const det = log.detalles || {};
    const ts = log.creado_at || new Date().toISOString();

    if (log.accion === 'CARGA_FERIADOS_NACIONALES') {
      if (Array.isArray(det.feriados)) {
        for (const raw of det.feriados) {
          const f = normalizarObjetoFeriado(raw, `feriado-nac-${raw?.fecha || ts}`, ts);
          if (!f) continue;
          if (!buscarKeyPorIdOFecha(f.id, f.fecha)) {
            map.set(f.id, f);
          }
          eliminadosIds.delete(f.id);
          eliminadosFechas.delete(f.fecha);
        }
      } else if (det.anio) {
        const anio = Number(det.anio);
        const oficiales = generarFeriadosNacionales(anio);
        oficiales.forEach((raw, idx) => {
          const f = normalizarObjetoFeriado(raw, `feriado-${anio}-${idx + 1}`, ts);
          if (f && !buscarKeyPorIdOFecha(f.id, f.fecha)) {
            map.set(f.id, f);
          }
        });
      }
      continue;
    }

    if (log.accion === 'ALTA_FERIADO') {
      const fuente = det.feriado && typeof det.feriado === 'object' ? det.feriado : det;
      const fechaRaw = typeof fuente?.fecha === 'string' ? fuente.fecha.trim().slice(0, 10) : '';
      const fallbackId = (typeof fuente?.id === 'string' && fuente.id) || (typeof det.id === 'string' && det.id) || `feriado-log-${fechaRaw || log.id || ts}`;
      const f = normalizarObjetoFeriado(fuente, fallbackId, ts);
      if (!f) continue;

      const existingKey = buscarKeyPorIdOFecha(f.id, f.fecha);
      if (existingKey && existingKey !== f.id) {
        map.delete(existingKey);
      }
      map.set(f.id, f);
      eliminadosIds.delete(f.id);
      eliminadosFechas.delete(f.fecha);
      fechasDesdeLogs.add(f.fecha);

      const tieneDetalleCompleto =
        Boolean(det.feriado) ||
        f.cerrado ||
        (Array.isArray(fuente.horas_habilitadas) && fuente.horas_habilitadas.length > 0) ||
        Boolean(fuente.horario_especial) ||
        Boolean(fuente.hora_desde || fuente.hora_hasta);
      if (tieneDetalleCompleto) {
        fechasConLogCompleto.add(f.fecha);
      }
      continue;
    }

    if (log.accion === 'FERIADO_EDITADO') {
      const fuenteCompleta = det.feriado && typeof det.feriado === 'object' ? det.feriado : null;
      const updates = det.updates && typeof det.updates === 'object' ? det.updates : {};
      const targetId = det.id || fuenteCompleta?.id;
      const targetFecha = fuenteCompleta?.fecha || det.fecha || updates.fecha;

      const existingKey = buscarKeyPorIdOFecha(targetId, targetFecha);
      const previo = existingKey ? map.get(existingKey) : undefined;

      const mergedRaw = previo
        ? { ...previo, ...updates, ...(fuenteCompleta || {}) }
        : (fuenteCompleta || { id: targetId, ...updates });

      const f = normalizarObjetoFeriado(
        mergedRaw,
        previo?.id || targetId || `feriado-edit-${targetFecha || ts}`,
        previo?.creado_at || ts
      );
      if (!f) continue;

      if (existingKey && existingKey !== f.id) {
        map.delete(existingKey);
      }
      map.set(f.id, f);
      eliminadosIds.delete(f.id);
      eliminadosFechas.delete(f.fecha);
      fechasDesdeLogs.add(f.fecha);
      fechasConLogCompleto.add(f.fecha);
      continue;
    }

    if (log.accion === 'BAJA_FERIADO') {
      const targetId = typeof det.id === 'string' ? det.id : undefined;
      const targetFecha = typeof det.fecha === 'string' ? det.fecha.trim().slice(0, 10) : undefined;
      const existingKey = buscarKeyPorIdOFecha(targetId, targetFecha);
      if (existingKey) {
        const removed = map.get(existingKey);
        if (removed) {
          eliminadosIds.add(removed.id);
          eliminadosFechas.add(removed.fecha);
        }
        map.delete(existingKey);
      }
      if (targetId) eliminadosIds.add(targetId);
      if (targetFecha) eliminadosFechas.add(targetFecha);
    }
  }

  // 3. Backfill desde localStorage si este navegador tiene feriados custom o más completos
  // que todavía no llegaron a logs_auditoria (ej: horas_habilitadas creadas antes de este fix).
  const seedFechasOficiales = new Set(generarFeriadosNacionales(anioBase).map(f => f.fecha));
  const feriadosParaBackfill: Feriado[] = [];

  if (Array.isArray(feriadosLocales) && feriadosLocales.length > 0) {
    for (const rawLocal of feriadosLocales) {
      const localF = normalizarObjetoFeriado(rawLocal, rawLocal?.id || `feriado-local-${rawLocal?.fecha}`, new Date().toISOString());
      if (!localF) continue;
      if (eliminadosIds.has(localF.id) || eliminadosFechas.has(localF.fecha)) continue;

      const existingKey = buscarKeyPorIdOFecha(localF.id, localF.fecha);
      const existente = existingKey ? map.get(existingKey) : undefined;

      if (!existente) {
        // Feriado creado localmente en este navegador que aún no está en Supabase
        if (!seedFechasOficiales.has(localF.fecha)) {
          map.set(localF.id, localF);
          feriadosParaBackfill.push(localF);
        }
      } else {
        // Si el log remoto era legado (sin horas_habilitadas ni horario_especial) y el local sí los tiene,
        // enriquecemos con el local y lo subimos a Supabase.
        const localTieneHorarioEspecial =
          !localF.cerrado &&
          ((localF.horas_habilitadas && localF.horas_habilitadas.length > 0) ||
            Boolean(localF.horario_especial) ||
            Boolean(localF.hora_desde || localF.hora_hasta));
        const existenteSinDetalle =
          !fechasConLogCompleto.has(localF.fecha) &&
          (!existente.horas_habilitadas || existente.horas_habilitadas.length === 0) &&
          !existente.horario_especial &&
          !existente.hora_desde &&
          !existente.hora_hasta;

        const esSeedModificadoLocalmente =
          seedFechasOficiales.has(localF.fecha) &&
          !fechasDesdeLogs.has(localF.fecha) &&
          (localF.cerrado !== existente.cerrado || localF.activo !== existente.activo || localTieneHorarioEspecial);

        if ((localTieneHorarioEspecial && existenteSinDetalle) || esSeedModificadoLocalmente) {
          const combinado: Feriado = {
            ...existente,
            ...localF,
            id: existente.id
          };
          map.set(existente.id, combinado);
          feriadosParaBackfill.push(combinado);
        }
      }
    }
  }

  const feriados = Array.from(map.values()).sort((a, b) => a.fecha.localeCompare(b.fecha));
  return { feriados, feriadosParaBackfill };
}
