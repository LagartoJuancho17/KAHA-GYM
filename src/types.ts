// src/types.ts
// Definición de tipos estricta para el Sistema del Gimnasio (Argentina)

export type TipoCliente = 'FIJO' | 'FLEXIBLE';
export type EstadoCliente = 'ACTIVO' | 'CON_DEUDA' | 'MOROSO' | 'INACTIVO';
export type MedioPago = 'EFECTIVO' | 'TRANSFERENCIA' | 'MERCADO_PAGO' | 'UALA' | 'OTRO';
export type RolUsuario = 'ADMIN' | 'OPERADOR' | 'PROFESOR' | 'SOCIO';

export interface ReservaIndividual {
  id: string;
  turno_id: string;
  fecha: string; // Formato 'YYYY-MM-DD'
  creado_at: string;
}

export interface ClaseSuspendida {
  turno_id: string;
  fecha: string; // Formato 'YYYY-MM-DD'
  reintegrado: boolean; // Indica si se le devolvió el cupo al socio (aviso > 3 horas)
  creado_at: string;
}

// Cuenta congelada: sale de los turnos y deja de generar deuda, pero la ficha
// se conserva 6 meses por si el socio vuelve. Ver src/lib/reposo.ts.
export interface DatosReposo {
  desde: string;  // 'YYYY-MM-DD'
  hasta: string;  // 'YYYY-MM-DD'
  motivo?: string;
  turnos_liberados?: string[];
}

export interface Cliente {
  id: string;
  codigo_socio?: string; // ID / código de socio personalizado, ej: "SOC-001"
  nombre: string;
  apellido: string;
  email: string;
  telefono: string;
  recibos_whatsapp_consentimiento?: boolean;
  tipo: TipoCliente;
  estado: EstadoCliente;
  plan_id: string;
  activo: boolean; // para baja lógica
  deuda_acumulada: number;
  ultimo_mes_pagado: string; // Formato 'YYYY-MM'
  turnos_fijos: string[]; // IDs de los turnos asignados (si es FIJO)
  turno_variable?: string; // ID del turno variable asignado en tiempo real
  exencion_cobro?: 'NINGUNA' | 'SUSPENDIDO' | 'POSTERGADO' | 'PERDONADO' | 'BECADO';
  deuda_perdonada?: number; // Monto de deuda real perdonado/becado (para mostrar tachado)
  reservas_individuales?: ReservaIndividual[];
  clases_suspendidas?: ClaseSuspendida[];
  creado_at: string;
  autorizado?: boolean;
  // Plan Personalizado: sobreescribe precio y/o días del plan base para este socio en particular
  precio_personalizado?: number | null;  // Si está definido, reemplaza plan.precio para este socio
  dias_personalizados?: number | null;   // Si está definido, reemplaza plan.dias_por_semana para este socio
  nota_plan_personalizado?: string | null; // Descripción/motivo del plan especial
  foto_url?: string; // URL o DataURL en base64 de la foto de perfil del socio
  reposo?: DatosReposo | null; // Cuenta congelada temporalmente (no borrada)
}

export interface Plan {
  id: string;
  nombre: string;
  dias_por_semana: number;
  precio: number;
  creado_at: string;
}

export interface HistorialPrecioPlan {
  id: string;
  plan_id: string;
  nombre_plan: string;
  precio_anterior: number;
  precio_nuevo: number;
  fecha_cambio: string;
  cambiado_por: string;
}

export interface Turno {
  id: string; // ej: "LUNES-07:30"
  dia: 'LUNES' | 'MARTES' | 'MIERCOLES' | 'JUEVES' | 'VIERNES';
  hora: string; // "07:30", "15:00", etc.
  cupo_maximo: number;
  asignados_ids: string[]; // cliente_id de clientes asignados fijos
  lista_espera_ids: string[]; // cliente_id de clientes en lista de espera
  profesor?: string; // Profesor asignado a este turno
  db_uuid?: string; // UUID real en la base de datos de Supabase
}

export interface PagadorExterno {
  id: string;
  nombre: string;
  concepto?: string; // ej: "Alquiler consultorio", "Servicio masajes"
  telefono?: string;
  email?: string;
  creado_at: string;
}

export interface Pago {
  id: string;
  cliente_id: string;
  cliente_nombre_completo: string;
  monto: number;
  fecha_pago: string;
  medio_pago: MedioPago;
  mes_correspondiente: string; // Formato 'YYYY-MM'
  hash_transaccion?: string;
  destino_transferencia?: 'JUANCHI' | 'RULO' | string;
  registrado_por: string; // email del operador/admin
  creado_at: string;
  es_externo?: boolean; // true si es un ingreso/pago de un pagador externo (no socio)
  concepto?: string; // motivo/concepto opcional (ej: "Alquiler del local")
}

export interface PagoEnRevision {
  id: string;
  cliente_id: string;
  cliente_nombre_completo: string;
  monto: number;
  mes_correspondiente: string;
  solicitado_por_email: string;
  solicitado_at: string;
  estado: 'PENDIENTE' | 'APROBADO' | 'RECHAZADO';
  destino_transferencia?: 'JUANCHI' | 'RULO' | string;
}

export interface RecuperoTurno {
  id: string;
  cliente_id: string;
  cliente_nombre: string;
  turno_original_id: string;
  fecha_inasistencia: string;
  turno_recupero_id: string; // ID del turno de recupero, o 'PENDIENTE_DEFINICION'
  fecha_recupero: string; // Fecha de recupero, o vacía ''
  estado: 'PENDIENTE' | 'COMPLETADO' | 'EXPIRADO';
  fecha_limite: string; // Fecha máxima para recuperar (1 mes desde inasistencia)
}

export interface AuditLog {
  id: string;
  usuario_id: string;
  usuario_email: string;
  accion: string;
  detalles: any;
  creado_at: string;
}

export interface Novedad {
  id: string;
  titulo: string;
  contenido: string;
  fecha: string; // 'YYYY-MM-DD HH:mm' o similar
  categoria: 'ARANCELES' | 'TURNOS' | 'INFORMACION' | 'EVENTOS';
  creado_por: string;
  destacado: boolean;
  /** Si está presente, la novedad es privada y solo la ve ese socio en su cartelera */
  socio_id?: string;
}

export interface AlertaNotificacion {
  id: string;
  tipo: 'PAGO_REALIZADO' | 'SISTEMA' | 'DEUDA_VENCIDA' | 'WAITLIST_PROMOCION';
  titulo: string;
  mensaje: string;
  fecha: string; // ISO string
  leido: boolean;
  cliente_id?: string;
  metadata?: {
    turno_id?: string;
    dia?: string;
    hora?: string;
    fecha_clase?: string;
  };
}

export type OrigenGasto = 'JUANCHI_TRANSFERENCIA' | 'RULO_TRANSFERENCIA' | 'EFECTIVO_CAJA';

export interface Gasto {
  id: string;
  concepto: string;
  monto: number;
  categoria: 'PROFESORES' | 'SERVICIOS' | 'ALQUILER' | 'INSUMOS' | 'OTROS';
  efectuado_por?: OrigenGasto; // 'JUANCHI_TRANSFERENCIA' | 'RULO_TRANSFERENCIA' | 'EFECTIVO_CAJA'
  fecha: string; // 'YYYY-MM-DD'
  registrado_por: string;
  creado_at: string;
}

export interface Profesor {
  id: string;
  nombre: string;
  email: string;
  telefono: string;
  valor_hora: number;
  activo: boolean;
  password?: string;
}

export interface NovedadProfesor {
  id: string;
  profesor_id: string; // Profesor ausente / a reemplazar
  fecha: string; // 'YYYY-MM-DD'
  turno_id: string;
  tipo: 'AUSENCIA' | 'REEMPLAZO';
  reemplazo_profesor_id?: string; // Profesor que lo cubre, si aplica
  creado_at: string;
}

export interface WaitlistReserva {
  id: string;
  cliente_id: string;
  turno_id: string;
  fecha: string;
  creado_at: string;
}

export interface ToastMessage {
  id: string;
  type: 'add' | 'delete' | 'success' | 'error';
  message: string;
}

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

export type RepMaxKey = 1 | 2 | 3 | 4 | 5;

export interface EjercicioPR {
  id: string;
  nombre: string; // ej: "Clean", "Back Squat", "Bench Press", "Deadlift", "Snatch"
  categoria?: string; // ej: "Olímpico", "Fuerza"
  instruccion_titulo?: string; // ej: "Squat Clean"
  instruccion_detalle?: string; // Explicación técnica del movimiento
  unidad?: 'kg' | 'lb';
  orden: number;
  activo: boolean;
  creado_at: string;
}

export interface HistorialPRItem {
  id: string;
  fecha: string; // 'YYYY-MM-DD'
  reps: RepMaxKey; // 1, 2, 3, 4 o 5
  peso: number;
  nota?: string;
  registrado_por?: string; // email del socio o admin
  creado_at: string;
}

export interface SocioEjercicioPR {
  id: string; // `${cliente_id}__${ejercicio_id}`
  cliente_id: string;
  ejercicio_id: string;
  rm_1?: number | null; // 1 REP MAX
  rm_2?: number | null; // 2 REP MAX
  rm_3?: number | null; // 3 REP MAX
  rm_4?: number | null; // 4 REP MAX
  rm_5?: number | null; // 5 REP MAX
  rm_base_reps?: RepMaxKey | null; // RM real ingresado desde el cual se calculan el resto y la planilla
  rm_base_peso?: number | null; // Peso real ingresado en rm_base_reps
  historial: HistorialPRItem[];
  actualizado_at: string;
}

export interface MovimientoRutinaPR {
  id: string;
  nombre: string; // ej: "Chest-to-Bar Pull-up"
  videos_count: number; // ej: 2 ("2 vídeos")
  video_url?: string;
}

export interface RutinaTiempoPR {
  id: string;
  titulo: string; // ej: "BULGER"
  subtitulo: string; // ej: "Ten rounds for time of:"
  items: string[]; // ej: ["Run 150 meters", "7 Chest to bar pull-ups", ...]
  movimientos: MovimientoRutinaPR[];
  asignado_todos: boolean; // true = visible para todos los socios, false = solo clientes_ids
  clientes_ids: string[]; // IDs de socios seleccionados por el admin/profe
  creado_por?: string;
  activo: boolean;
  creado_at: string;
}

export interface RegistroTiempoRutinaPR {
  id: string;
  rutina_id: string;
  cliente_id: string;
  tiempo_segundos: number; // ej: 23*60 + 30 = 1410
  tiempo_texto: string; // ej: "23:30"
  fecha: string; // 'YYYY-MM-DD'
  nota?: string; // ej: "Vertical + Push up"
  registrado_por?: string;
  creado_at: string;
}



