// Gate tests del motor atómico de auto-promoción por lote.
//   npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { promoverLoteListaEspera, construirSlotsConEsperaActiva } from './autoPromocion';
import { clavePrioridad } from './listaEspera';
import { Cliente, Feriado, Turno, WaitlistReserva } from '../types';

const makeCliente = (id: string, nombre: string, overrides: Partial<Cliente> = {}): Cliente => ({
  id,
  nombre,
  apellido: 'Test',
  email: `${id}@kaha.com`,
  telefono: '1122334455',
  tipo: 'FIJO',
  estado: 'ACTIVO',
  plan_id: 'plan-1',
  activo: true,
  deuda_acumulada: 0,
  ultimo_mes_pagado: '2026-12',
  turnos_fijos: [],
  reservas_individuales: [],
  clases_suspendidas: [],
  creado_at: '2026-01-01T00:00:00Z',
  ...overrides
});

const makeTurno = (id: string, dia: Turno['dia'], hora: string, asignados_ids: string[], cupo_maximo = 7, lista_espera_ids: string[] = []): Turno => ({
  id,
  dia,
  hora,
  cupo_maximo,
  asignados_ids,
  lista_espera_ids
});

test('REGRESION: 5 ocupados de 7 + 3 en espera promueve exactamente a los 2 primeros en una sola pasada', () => {
  // Caso reportado: lunes 07:30 con 5 activos (2 lugares libres de 7) y 3 personas esperando
  const fijos = [
    makeCliente('f1', 'Beatriz', { turnos_fijos: ['LUNES-07:30'] }),
    makeCliente('f2', 'Nestor', { turnos_fijos: ['LUNES-07:30'] }),
    makeCliente('f3', 'Exequiel', { turnos_fijos: ['LUNES-07:30'] }),
    makeCliente('f4', 'Karin', { turnos_fijos: ['LUNES-07:30'] }),
    makeCliente('f5', 'Jaqueline', { turnos_fijos: ['LUNES-07:30'] }),
    // f6 pausada desde noviembre (sigue pausada en diciembre)
    makeCliente('f6', 'Georgina', {
      turnos_fijos: ['LUNES-07:30'],
      exencion_cobro: 'SUSPENDIDO',
      nota_plan_personalizado: 'PAUSA:2026-11'
    }),
    // f7 suspendió esa fecha puntual
    makeCliente('f7', 'Mariela', {
      turnos_fijos: ['LUNES-07:30'],
      clases_suspendidas: [{ turno_id: 'LUNES-07:30', fecha: '2026-12-07', reintegrado: true, creado_at: '2026-12-01T10:00:00Z' }]
    })
  ];
  const esperando = [
    makeCliente('w1', 'Vanina'),   // En matriz fija (prioridad máxima)
    makeCliente('w2', 'Fernando'), // Primero en espera puntual
    makeCliente('w3', 'Ignacio')   // Segundo en espera puntual
  ];

  const turno = makeTurno('LUNES-07:30', 'LUNES', '07:30', fijos.map(f => f.id), 7, ['w1']);
  const waitlist: WaitlistReserva[] = [
    { id: 'wl-2', cliente_id: 'w2', turno_id: 'LUNES-07:30', fecha: '2026-12-07', creado_at: '2026-11-19T10:00:00Z' },
    { id: 'wl-3', cliente_id: 'w3', turno_id: 'LUNES-07:30', fecha: '2026-12-07', creado_at: '2026-12-01T10:00:00Z' }
  ];

  const res = promoverLoteListaEspera({
    slots: [{ turnoId: 'LUNES-07:30', fecha: '2026-12-07' }],
    clientes: [...fijos, ...esperando],
    turnos: [turno],
    recuperos: [],
    waitlistReservas: waitlist,
    sociosPrioritarios: new Set()
  });

  assert.equal(res.promovidos.length, 2, 'Debe promover exactamente 2 para completar 7/7');
  assert.deepEqual(res.promovidos.map(p => p.clienteId), ['w1', 'w2'], 'Vanina (matriz) y Fernando (primero en llegar)');
  assert.equal(res.waitlistReservas.length, 1, 'Ignacio queda en espera');
  assert.equal(res.waitlistReservas[0].cliente_id, 'w3');
});

test('REGRESION: múltiples turnos con vacantes en el mismo barrido NO se pisan entre sí', () => {
  // Caso real del 04/12 a las 08:29: LUNES-07:30, MIERCOLES-08:30 y MIERCOLES-20:00 tenían
  // vacantes al mismo tiempo y antes el segundo/tercer llamado pisaba al primero en estado React.
  const c1 = makeCliente('vanina', 'Vanina');
  const c2 = makeCliente('cinthia', 'Cinthia');
  const c3 = makeCliente('cecilia', 'Cecilia');
  const fijo1 = makeCliente('f1', 'Fijo1', { turnos_fijos: ['LUNES-07:30', 'MIERCOLES-08:30', 'MIERCOLES-20:00'] });

  const turnos = [
    makeTurno('LUNES-07:30', 'LUNES', '07:30', ['f1'], 2, ['vanina']),
    makeTurno('MIERCOLES-08:30', 'MIERCOLES', '08:30', ['f1'], 2),
    makeTurno('MIERCOLES-20:00', 'MIERCOLES', '20:00', ['f1'], 2)
  ];

  const waitlist: WaitlistReserva[] = [
    { id: 'wl-c2', cliente_id: 'cinthia', turno_id: 'MIERCOLES-08:30', fecha: '2026-12-09', creado_at: '2026-12-01T10:00:00Z' },
    { id: 'wl-c3', cliente_id: 'cecilia', turno_id: 'MIERCOLES-20:00', fecha: '2026-12-09', creado_at: '2026-12-01T10:00:00Z' }
  ];

  const res = promoverLoteListaEspera({
    slots: [
      { turnoId: 'LUNES-07:30', fecha: '2026-12-07' },
      { turnoId: 'MIERCOLES-08:30', fecha: '2026-12-09' },
      { turnoId: 'MIERCOLES-20:00', fecha: '2026-12-09' }
    ],
    clientes: [fijo1, c1, c2, c3],
    turnos,
    recuperos: [],
    waitlistReservas: waitlist,
    sociosPrioritarios: new Set()
  });

  assert.equal(res.promovidos.length, 3, 'Los 3 socios deben promocionarse en el mismo lote');
  assert.equal(res.clientes.find(c => c.id === 'vanina')?.reservas_individuales?.length, 1);
  assert.equal(res.clientes.find(c => c.id === 'cinthia')?.reservas_individuales?.length, 1);
  assert.equal(res.clientes.find(c => c.id === 'cecilia')?.reservas_individuales?.length, 1);
  assert.equal(res.waitlistReservas.length, 0);

  // Idempotencia: correr de nuevo el mismo barrido no vuelve a promover a nadie
  const res2 = promoverLoteListaEspera({
    slots: [
      { turnoId: 'LUNES-07:30', fecha: '2026-12-07' },
      { turnoId: 'MIERCOLES-08:30', fecha: '2026-12-09' },
      { turnoId: 'MIERCOLES-20:00', fecha: '2026-12-09' }
    ],
    clientes: res.clientes,
    turnos,
    recuperos: [],
    waitlistReservas: res.waitlistReservas,
    sociosPrioritarios: new Set()
  });
  assert.equal(res2.promovidos.length, 0, 'Un segundo barrido no debe duplicar promociones');
});

test('un mismo socio promovido en dos fechas distintas conserva ambas reservas', () => {
  const vanina = makeCliente('vanina', 'Vanina');
  const turno = makeTurno('LUNES-07:30', 'LUNES', '07:30', [], 2, ['vanina']);

  const res = promoverLoteListaEspera({
    slots: [
      { turnoId: 'LUNES-07:30', fecha: '2026-12-07' },
      { turnoId: 'LUNES-07:30', fecha: '2026-12-14' }
    ],
    clientes: [vanina],
    turnos: [turno],
    recuperos: [],
    waitlistReservas: [],
    sociosPrioritarios: new Set()
  });

  assert.equal(res.promovidos.length, 2);
  const vActual = res.clientes.find(c => c.id === 'vanina')!;
  assert.equal(vActual.reservas_individuales?.length, 2);
  assert.deepEqual(vActual.reservas_individuales?.map(r => r.fecha), ['2026-12-07', '2026-12-14']);
});

test('REGRESION: socio pausado (aunque sea VIP) NO es auto-promovido', () => {
  const juana = makeCliente('juana', 'Juana', {
    exencion_cobro: 'SUSPENDIDO',
    nota_plan_personalizado: 'PAUSA:2026-11'
  });
  const otro = makeCliente('otro', 'Otro');
  const turno = makeTurno('LUNES-09:30', 'LUNES', '09:30', [], 1);
  const prios = new Set([clavePrioridad('juana', 'LUNES-09:30')]);
  const waitlist: WaitlistReserva[] = [
    { id: 'wl-1', cliente_id: 'otro', turno_id: 'LUNES-09:30', fecha: '2026-12-07', creado_at: '2026-12-01T10:00:00Z' }
  ];

  const res = promoverLoteListaEspera({
    slots: [{ turnoId: 'LUNES-09:30', fecha: '2026-12-07' }],
    clientes: [juana, otro],
    turnos: [turno],
    recuperos: [],
    waitlistReservas: waitlist,
    sociosPrioritarios: prios
  });

  assert.equal(res.promovidos.length, 1);
  assert.equal(res.promovidos[0].clienteId, 'otro', 'Debe saltear a Juana pausada y promover al siguiente');
});

test('NO auto-promueve en turnos cerrados por feriado', () => {
  const alumno = makeCliente('a1', 'Alumno');
  const turno = makeTurno('VIERNES-20:00', 'VIERNES', '20:00', [], 7, ['a1']);
  const feriados: Feriado[] = [
    {
      id: 'navidad',
      fecha: '2026-12-25',
      nombre: 'Navidad',
      tipo: 'INAMOVIBLE',
      activo: true,
      cerrado: true,
      creado_at: '2026-01-01T00:00:00Z'
    }
  ];

  const res = promoverLoteListaEspera({
    slots: [{ turnoId: 'VIERNES-20:00', fecha: '2026-12-25' }],
    clientes: [alumno],
    turnos: [turno],
    recuperos: [],
    waitlistReservas: [],
    sociosPrioritarios: new Set(),
    feriados
  });

  assert.equal(res.promovidos.length, 0);
});

test('construirSlotsConEsperaActiva incluye matriz fija, VIP y filas futuras sin duplicados', () => {
  const turnos = [
    makeTurno('LUNES-07:30', 'LUNES', '07:30', [], 7, ['vanina']),
    makeTurno('MARTES-09:30', 'MARTES', '09:30', [], 7, [])
  ];
  const prios = new Set([clavePrioridad('emanuel', 'MARTES-09:30')]);
  const wl: WaitlistReserva[] = [
    { id: 'wl-1', cliente_id: 'ignacio', turno_id: 'LUNES-07:30', fecha: '2026-12-07', creado_at: '2026-12-01T10:00:00Z' },
    { id: 'wl-old', cliente_id: 'viejo', turno_id: 'LUNES-07:30', fecha: '2026-11-30', creado_at: '2026-11-01T10:00:00Z' }
  ];

  const slots = construirSlotsConEsperaActiva({
    turnos,
    waitlistReservas: wl,
    sociosPrioritarios: prios,
    desdeStr: '2026-12-04',
    semanas: 2
  });

  assert.equal(slots.some(s => s.fecha === '2026-11-30'), false, 'Ignora fechas pasadas');
  assert.equal(slots.filter(s => s.turnoId === 'LUNES-07:30' && s.fecha === '2026-12-07').length, 1, 'Sin duplicados');
  assert.equal(slots.filter(s => s.turnoId === 'LUNES-07:30').length, 2, '2 lunes futuros');
  assert.equal(slots.filter(s => s.turnoId === 'MARTES-09:30').length, 2, '2 martes futuros');
});
