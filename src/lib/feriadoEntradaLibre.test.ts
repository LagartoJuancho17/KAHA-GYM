// src/lib/feriadoEntradaLibre.test.ts
// 24 y 31 de diciembre: KAHA abre de 9 a 11 sin turnos (entrada libre)
// y a los socios se les devuelve el cupo de los turnos de esos días.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  esEntradaLibre,
  franjaEntradaLibre,
  textoEntradaLibre,
  estadoTurnoFeriado,
  estaCerradoPorFeriado,
  contarClasesFijasCerradasPorFeriado,
  reservaCerradaPorFeriado,
  recuperoCerradoPorFeriado,
  generarNovedadDeFeriado,
  reconstruirFeriadosDesdeAuditLogs,
  Feriado
} from './feriados';

const nochebuena: Feriado = {
  id: 'f-2412',
  fecha: '2026-12-24',
  nombre: 'Nochebuena',
  tipo: 'ENTRADA_LIBRE',
  cerrado: true,
  horario_especial: '9 a 11 hs, entrada libre',
  hora_desde: '09:00',
  hora_hasta: '11:00',
  activo: true,
  creado_at: '2026-12-21T00:00:00Z'
};
const finDeAnio: Feriado = { ...nochebuena, id: 'f-3112', fecha: '2026-12-31', nombre: 'Fin de año' };
const feriados = [nochebuena, finDeAnio];

describe('Feriado con entrada libre (sin turnos)', () => {
  it('reconoce el modo y su franja', () => {
    assert.equal(esEntradaLibre(nochebuena), true);
    assert.equal(esEntradaLibre({ ...nochebuena, tipo: 'GIMNASIO' }), false);
    assert.deepEqual(franjaEntradaLibre(nochebuena), { desde: '09:00', hasta: '11:00' });
    assert.equal(textoEntradaLibre(nochebuena), 'Entrada libre de 09:00 a 11:00 hs, sin turnos');
  });

  it('lee la franja del texto si faltan hora_desde y hora_hasta', () => {
    const f = { ...nochebuena, hora_desde: '', hora_hasta: '' };
    assert.deepEqual(franjaEntradaLibre(f), { desde: '09:00', hasta: '11:00' });
  });

  it('cierra todos los turnos del día, también los de 9:30 y 10:30', () => {
    for (const hora of ['07:30', '09:30', '10:30', '18:00']) {
      const st = estadoTurnoFeriado('2026-12-24', hora, feriados);
      assert.equal(st.cerrado, true, hora);
      assert.equal(st.entradaLibre, true);
      assert.match(st.motivo || '', /Entrada libre de 09:00 a 11:00/);
    }
    // Aunque alguien lo haya guardado con cerrado:false, sigue sin turnos
    const st = estadoTurnoFeriado('2026-12-24', '09:30', [{ ...nochebuena, cerrado: false }]);
    assert.equal(st.cerrado, true);
  });

  it('no cuenta como gimnasio cerrado todo el día', () => {
    assert.equal(estaCerradoPorFeriado('2026-12-24', feriados), false);
  });

  it('devuelve el cupo de las clases fijas del jueves 24 y 31', () => {
    // 24 y 31 de diciembre de 2026 son jueves
    const n = contarClasesFijasCerradasPorFeriado({
      turnosFijos: ['JUEVES-09:30', 'LUNES-18:00'],
      mes: '2026-12',
      feriados
    });
    assert.equal(n, 2);
  });

  it('las reservas sueltas de esos días no consumen cupo', () => {
    assert.equal(reservaCerradaPorFeriado({ turno_id: 'JUEVES-19:00', fecha: '2026-12-31' }, feriados), true);
    assert.equal(reservaCerradaPorFeriado({ turno_id: 'MIERCOLES-19:00', fecha: '2026-12-23' }, feriados), false);
  });

  it('los recuperos agendados esos días vuelven a quedar para reprogramar', () => {
    assert.equal(recuperoCerradoPorFeriado({ turno_recupero_id: 'JUEVES-09:30', fecha_recupero: '2026-12-24', estado: 'PENDIENTE' }, feriados), true);
    assert.equal(recuperoCerradoPorFeriado({ turno_recupero_id: 'JUEVES-09:30', fecha_recupero: '2026-12-24', estado: 'COMPLETADO' }, feriados), false);
    assert.equal(recuperoCerradoPorFeriado({ turno_recupero_id: 'PENDIENTE_DEFINICION', fecha_recupero: '', estado: 'PENDIENTE' }, feriados), false);
    assert.equal(recuperoCerradoPorFeriado({ turno_recupero_id: 'VIERNES-09:30', fecha_recupero: '2026-12-25', estado: 'PENDIENTE' }, feriados), false);
  });

  it('la novedad dice que abre de 9 a 11 sin turnos', () => {
    const n = generarNovedadDeFeriado(nochebuena);
    assert.match(n.contenido, /de 09:00 a 11:00 hs con ENTRADA LIBRE/);
    assert.doesNotMatch(n.contenido, /CERRADO todo el día/);
  });

  it('se reconstruye desde los logs conservando la franja horaria', () => {
    const { feriados: res } = reconstruirFeriadosDesdeAuditLogs({
      logs: [{ accion: 'ALTA_FERIADO', creado_at: '2026-12-21T10:00:00Z', detalles: { feriado: { ...nochebuena, cerrado: false } } }],
      anioBase: 2026
    });
    const f = res.find(x => x.fecha === '2026-12-24');
    assert.ok(f);
    assert.equal(f!.cerrado, true);
    assert.equal(f!.tipo, 'ENTRADA_LIBRE');
    assert.equal(f!.hora_desde, '09:00');
    assert.equal(f!.hora_hasta, '11:00');
  });
});
