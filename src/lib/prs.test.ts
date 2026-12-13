// src/lib/prs.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_EJERCICIOS_PR,
  DEFAULT_RUTINAS_PR,
  PORCENTAJES_PR,
  PORCENTAJES_PR_SUBIDA,
  REP_MAX_KEYS,
  calcular1RMTeorico,
  calcularRMsDesdeMarca,
  resolverPerfilPR,
  calcularTablaPorcentajes,
  formatearFechaCortaPR,
  aplicarActualizacionPR,
  obtenerPesoPorReps,
  parsearTiempoASegundos,
  formatearSegundosATiempo,
  formatearFechaRutinaPR,
  obtenerMejorTiempoSegundos,
  reconstruirPRsDesdeAuditLogs
} from './prs';

test('incluye los 5 ejercicios base por defecto', () => {
  assert.equal(DEFAULT_EJERCICIOS_PR.length, 5);
  assert.deepEqual(
    DEFAULT_EJERCICIOS_PR.map(e => e.nombre),
    ['Clean', 'Snatch', 'Back Squat', 'Bench Press', 'Deadlift']
  );
});

test('calcula los 16 porcentajes desde 105% hasta 30% igual que la pantalla de referencia', () => {
  assert.equal(PORCENTAJES_PR.length, 16);
  assert.equal(PORCENTAJES_PR[0], 105);
  assert.equal(PORCENTAJES_PR[1], 100);
  assert.equal(PORCENTAJES_PR[15], 30);

  const tabla = calcularTablaPorcentajes(100);
  assert.equal(tabla[0].pesoFormateado, '105');
  assert.equal(tabla[1].pesoFormateado, '100');
  assert.equal(tabla[1].esCienPorciento, true);
  assert.equal(tabla[2].pesoFormateado, '95');
  assert.equal(tabla[15].pesoFormateado, '30');
});

test('devuelve "--" cuando el RM seleccionado aún no tiene peso cargado', () => {
  const tabla = calcularTablaPorcentajes(null);
  assert.ok(tabla.every(c => c.pesoFormateado === '--'));
});

test('aplicarActualizacionPR actualiza marcas y agrega entrada al historial automáticamente', () => {
  const reg1 = aplicarActualizacionPR({
    cliente_id: 'socio-1',
    ejercicio_id: 'pr-clean',
    rm_1: 100,
    fecha: '2026-10-13',
    registrado_por: 'socio@kaha.com'
  });

  assert.equal(reg1.rm_1, 100);
  assert.equal(reg1.rm_2, null);
  assert.equal(reg1.historial.length, 1);
  assert.equal(reg1.historial[0].reps, 1);
  assert.equal(reg1.historial[0].peso, 100);
  assert.equal(formatearFechaCortaPR(reg1.historial[0].fecha), 'oct 13');
  assert.equal(obtenerPesoPorReps(reg1, 1), 100);
  assert.equal(obtenerPesoPorReps(reg1, 2), null);
});

test('parsea y formatea tiempos de rutinas (BULGER 23:30) y detecta el menor tiempo como PR', () => {
  assert.equal(DEFAULT_RUTINAS_PR[0].titulo, 'BULGER');
  const segs = parsearTiempoASegundos('23:30');
  assert.equal(segs, 1410);
  assert.equal(formatearSegundosATiempo(segs!), '23:30');
  assert.equal(formatearFechaRutinaPR('2026-07-30'), '30 jul 2026');

  const mejor = obtenerMejorTiempoSegundos([
    {
      id: '1',
      rutina_id: 'rutina-bulger',
      cliente_id: 's1',
      tiempo_segundos: 1500,
      tiempo_texto: '25:00',
      fecha: '2026-07-01',
      creado_at: '2026-07-01T10:00:00Z'
    },
    {
      id: '2',
      rutina_id: 'rutina-bulger',
      cliente_id: 's1',
      tiempo_segundos: 1410,
      tiempo_texto: '23:30',
      fecha: '2026-07-30',
      nota: 'Vertical + Push up',
      creado_at: '2026-07-30T10:00:00Z'
    }
  ]);
  assert.equal(mejor, 1410);
});

test('reconstruirPRsDesdeAuditLogs reconstruye ejercicios personalizados, RMs, historial y WODs entre dispositivos', () => {
  const res = reconstruirPRsDesdeAuditLogs({
    logs: [
      {
        id: 'log-ej-1',
        accion: 'PR_EJERCICIO_AGREGADO',
        detalles: { id: 'pr-trap-bar-mwdpg5zp', nombre: 'Trap bar' },
        creado_at: '2026-11-12T15:30:50.606Z',
        usuario_email: 'ianvelazquez97@gmail.com'
      },
      {
        id: 'log-rm-1',
        accion: 'PR_SOCIO_ACTUALIZADO',
        detalles: {
          cliente_id: 'socio-mel',
          socio: 'Mel Galeano',
          ejercicio: 'Clean',
          rm_1: 65,
          rm_2: 60,
          rm_3: null,
          rm_5: 50
        },
        creado_at: '2026-11-12T15:32:00.000Z',
        usuario_email: 'ianvelazquez97@gmail.com'
      },
      {
        id: 'log-rm-2',
        accion: 'PR_SOCIO_ACTUALIZADO',
        detalles: {
          cliente_id: 'socio-mel',
          socio: 'Mel Galeano',
          ejercicio: 'Trap bar',
          rm_1: 110,
          rm_2: null,
          rm_3: null,
          rm_5: null
        },
        creado_at: '2026-11-12T15:35:00.000Z',
        usuario_email: 'ianvelazquez97@gmail.com'
      },
      {
        id: 'log-wod-1',
        accion: 'PR_TIEMPO_RUTINA_REGISTRADO',
        detalles: {
          rutina: 'BULGER',
          cliente_id: 'socio-mel',
          tiempo: '23:20'
        },
        creado_at: '2026-11-12T15:40:00.000Z',
        usuario_email: 'ianvelazquez97@gmail.com'
      }
    ]
  });

  assert.ok(res.ejercicios.some(e => e.id === 'pr-trap-bar-mwdpg5zp' && e.nombre === 'Trap bar'));
  const cleanMel = res.registros.find(r => r.cliente_id === 'socio-mel' && r.ejercicio_id === 'pr-clean');
  assert.ok(cleanMel);
  assert.equal(cleanMel.rm_1, 65);
  assert.equal(cleanMel.rm_2, 60);
  assert.equal(cleanMel.rm_5, 50);
  assert.equal(cleanMel.historial.length, 3);

  const trapMel = res.registros.find(r => r.cliente_id === 'socio-mel' && r.ejercicio_id === 'pr-trap-bar-mwdpg5zp');
  assert.ok(trapMel);
  assert.equal(trapMel.rm_1, 110);

  assert.equal(res.registrosRutina.length, 1);
  assert.equal(res.registrosRutina[0].tiempo_segundos, 1400);
  assert.equal(res.registrosRutina[0].tiempo_texto, '23:20');
});

test('soporta 1, 2, 3, 4 y 5 RM y calcula todos los RMs teóricos desde cualquier marca base', () => {
  assert.deepEqual([...REP_MAX_KEYS], [1, 2, 3, 4, 5]);

  // Desde 5 RM = 87 kg -> 1 RM teórico = 100 kg
  assert.equal(calcular1RMTeorico(87, 5), 100);
  const desde5 = calcularRMsDesdeMarca(87, 5);
  assert.equal(desde5.oneRm, 100);
  assert.equal(desde5.rm_1, 100);
  assert.equal(desde5.rm_2, 95);
  assert.equal(desde5.rm_3, 93);
  assert.equal(desde5.rm_4, 90);
  assert.equal(desde5.rm_5, 87);

  // Desde 4 RM = 90 kg -> 1 RM teórico = 100 kg
  const desde4 = calcularRMsDesdeMarca(90, 4);
  assert.equal(desde4.oneRm, 100);
  assert.equal(desde4.rm_1, 100);
  assert.equal(desde4.rm_4, 90);
  assert.equal(desde4.rm_5, 87);
});

test('planilla única teórica soporta Subida (30% -> 105%) y Bajada (105% -> 30%) con zonas', () => {
  assert.equal(PORCENTAJES_PR_SUBIDA[0], 30);
  assert.equal(PORCENTAJES_PR_SUBIDA[15], 105);

  const subida = calcularTablaPorcentajes(100, 'SUBIDA');
  assert.equal(subida.length, 16);
  assert.equal(subida[0].porcentaje, 30);
  assert.equal(subida[0].pesoFormateado, '30');
  assert.equal(subida[0].zona, 'CALENTAMIENTO');
  assert.equal(subida[14].porcentaje, 100);
  assert.equal(subida[14].esCienPorciento, true);
  assert.equal(subida[15].porcentaje, 105);
  assert.equal(subida[15].zona, 'MAXIMO');

  const bajada = calcularTablaPorcentajes(100, 'BAJADA');
  assert.equal(bajada[0].porcentaje, 105);
  assert.equal(bajada[15].porcentaje, 30);
});

test('aplicarActualizacionPR con marca_base calcula los 5 RMs y agrega solo la marca real al historial', () => {
  const reg = aplicarActualizacionPR({
    cliente_id: 'socio-2',
    ejercicio_id: 'pr-back-squat',
    marca_base: { reps: 3, peso: 93 },
    fecha: '2026-12-13',
    nota: 'Sin cinturón',
    registrado_por: 'socio@kaha.com'
  });

  assert.equal(reg.rm_base_reps, 3);
  assert.equal(reg.rm_base_peso, 93);
  assert.equal(reg.rm_1, 100);
  assert.equal(reg.rm_2, 95);
  assert.equal(reg.rm_3, 93);
  assert.equal(reg.rm_4, 90);
  assert.equal(reg.rm_5, 87);
  assert.equal(reg.historial.length, 1);
  assert.equal(reg.historial[0].reps, 3);
  assert.equal(reg.historial[0].peso, 93);

  const perfil = resolverPerfilPR(reg);
  assert.equal(perfil.tieneMarca, true);
  assert.equal(perfil.baseReps, 3);
  assert.equal(perfil.oneRm, 100);
  assert.equal(perfil.oneRmEsTeorico, true);
  assert.equal(perfil.rms.find(r => r.reps === 3)?.esBase, true);
  assert.equal(perfil.rms.find(r => r.reps === 4)?.esTeorico, true);
  assert.equal(perfil.rms.find(r => r.reps === 4)?.peso, 90);
});

test('resolverPerfilPR completa 4 RM y 1 RM teórico automáticamente para registros legados', () => {
  const perfilLegado = resolverPerfilPR({
    rm_1: null,
    rm_2: null,
    rm_3: null,
    rm_5: 87
  });

  assert.equal(perfilLegado.tieneMarca, true);
  assert.equal(perfilLegado.baseReps, 5);
  assert.equal(perfilLegado.oneRm, 100);
  assert.equal(perfilLegado.oneRmEsTeorico, true);
  assert.equal(perfilLegado.rms.find(r => r.reps === 1)?.peso, 100);
  assert.equal(perfilLegado.rms.find(r => r.reps === 4)?.peso, 90);
  assert.equal(perfilLegado.rms.find(r => r.reps === 5)?.esBase, true);
});

test('reconstruirPRsDesdeAuditLogs preserva marca_base y rm_4 entre dispositivos', () => {
  const res = reconstruirPRsDesdeAuditLogs({
    logs: [
      {
        id: 'log-rm-4',
        accion: 'PR_SOCIO_ACTUALIZADO',
        detalles: {
          cliente_id: 'socio-3',
          ejercicio_id: 'pr-deadlift',
          ejercicio: 'Deadlift',
          marca_base: { reps: 4, peso: 90 },
          rm_1: 100,
          rm_2: 95,
          rm_3: 93,
          rm_4: 90,
          rm_5: 87,
          rm_base_reps: 4,
          rm_base_peso: 90
        },
        creado_at: '2026-12-13T20:00:00.000Z',
        usuario_email: 'profe@kaha.com'
      }
    ]
  });

  const dl = res.registros.find(r => r.cliente_id === 'socio-3' && r.ejercicio_id === 'pr-deadlift');
  assert.ok(dl);
  assert.equal(dl.rm_1, 100);
  assert.equal(dl.rm_4, 90);
  assert.equal(dl.rm_base_reps, 4);
  assert.equal(dl.historial.length, 1);
  assert.equal(dl.historial[0].reps, 4);
  assert.equal(dl.historial[0].peso, 90);
});


