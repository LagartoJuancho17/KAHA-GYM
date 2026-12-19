// src/lib/feriados.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  esFeriado,
  estaCerradoPorFeriado,
  estadoTurnoFeriado,
  estaTurnoCerradoPorFeriado,
  extraerRangoHorarioTexto,
  contarClasesFijasCerradasPorFeriado,
  reconstruirFeriadosDesdeAuditLogs,
  feriadosDelMes,
  proximosFeriados,
  generarFeriadosNacionales,
  formatearFechaFeriado,
  generarNovedadDeFeriado,
  Feriado
} from './feriados';

describe('Gestión de Feriados - KAHA GYM', () => {
  const mockFeriados: Feriado[] = [
    {
      id: 'f-1',
      fecha: '2026-05-25',
      nombre: 'Día de la Revolución de Mayo',
      tipo: 'INAMOVIBLE',
      cerrado: true,
      activo: true,
      creado_at: '2026-01-01T00:00:00Z'
    },
    {
      id: 'f-2',
      fecha: '2026-06-20',
      nombre: 'Día de la Bandera',
      tipo: 'INAMOVIBLE',
      cerrado: false,
      horario_especial: 'Turno Mañana (07:30 a 12:00 hs)',
      horas_habilitadas: ['07:30', '08:30', '09:30', '10:30', '11:30', '12:00'],
      activo: true,
      creado_at: '2026-01-01T00:00:00Z'
    },
    {
      id: 'f-3',
      fecha: '2026-07-09',
      nombre: 'Día de la Independencia (Desactivado)',
      tipo: 'INAMOVIBLE',
      cerrado: true,
      activo: false, // inactivo
      creado_at: '2026-01-01T00:00:00Z'
    },
    {
      id: 'f-4',
      fecha: '2026-05-01',
      nombre: 'Día del Trabajador',
      tipo: 'INAMOVIBLE',
      cerrado: true,
      activo: true,
      creado_at: '2026-01-01T00:00:00Z'
    },
    {
      id: 'f-5',
      fecha: '2026-11-23',
      nombre: 'Día de la Soberanía Nacional (Trasladado)',
      tipo: 'TRASLADABLE',
      cerrado: false,
      hora_desde: '10:00',
      hora_hasta: '18:00',
      horario_especial: 'Horario corrido 10:00 a 18:00',
      activo: true,
      creado_at: '2026-01-01T00:00:00Z'
    }
  ];

  it('detecta correctamente un feriado activo en una fecha', () => {
    const f = esFeriado('2026-05-25', mockFeriados);
    assert.ok(f);
    assert.equal(f?.nombre, 'Día de la Revolución de Mayo');
  });

  it('no detecta un feriado que está desactivado', () => {
    const f = esFeriado('2026-07-09', mockFeriados);
    assert.equal(f, undefined);
  });

  it('devuelve undefined si la fecha no es feriado', () => {
    const f = esFeriado('2026-05-26', mockFeriados);
    assert.equal(f, undefined);
  });

  it('estaCerradoPorFeriado devuelve true solo si el feriado tiene cerrado=true', () => {
    assert.equal(estaCerradoPorFeriado('2026-05-25', mockFeriados), true);
    // El 20 de Junio está abierto con horario especial: cerrado=false
    assert.equal(estaCerradoPorFeriado('2026-06-20', mockFeriados), false);
    // Un día común no está cerrado por feriado
    assert.equal(estaCerradoPorFeriado('2026-05-15', mockFeriados), false);
  });

  it('estadoTurnoFeriado: día cerrado por completo cierra todos los horarios', () => {
    const status07 = estadoTurnoFeriado('2026-05-25', '07:30', mockFeriados);
    assert.equal(status07.esFeriado, true);
    assert.equal(status07.cerrado, true);

    const status18 = estadoTurnoFeriado('2026-05-25', '18:00', mockFeriados);
    assert.equal(status18.cerrado, true);
    assert.equal(estaTurnoCerradoPorFeriado('2026-05-25', '18:00', mockFeriados), true);
  });

  it('estadoTurnoFeriado: feriado con turnos habilitados permite los horarios seleccionados y cierra los restantes', () => {
    // 09:30 está en horas_habilitadas: debe estar ABIERTO
    const status0930 = estadoTurnoFeriado('2026-06-20', '09:30', mockFeriados);
    assert.equal(status0930.esFeriado, true);
    assert.equal(status0930.cerrado, false);
    assert.equal(status0930.esHorarioEspecial, true);
    assert.equal(estaTurnoCerradoPorFeriado('2026-06-20', '09:30', mockFeriados), false);

    // 17:00 NO está en horas_habilitadas: debe estar CERRADO
    const status1700 = estadoTurnoFeriado('2026-06-20', '17:00', mockFeriados);
    assert.equal(status1700.esFeriado, true);
    assert.equal(status1700.cerrado, true);
    assert.ok(status1700.motivo?.includes('Fuera del horario especial'));
    assert.equal(estaTurnoCerradoPorFeriado('2026-06-20', '17:00', mockFeriados), true);
  });

  it('estadoTurnoFeriado: feriado con rango horario respeta hora_desde y hora_hasta', () => {
    // 11:30 está dentro de 10:00 a 18:00
    const status1130 = estadoTurnoFeriado('2026-11-23', '11:30', mockFeriados);
    assert.equal(status1130.cerrado, false);

    // 07:30 está antes de las 10:00
    const status0730 = estadoTurnoFeriado('2026-11-23', '07:30', mockFeriados);
    assert.equal(status0730.cerrado, true);

    // 20:00 está después de las 18:00
    const status2000 = estadoTurnoFeriado('2026-11-23', '20:00', mockFeriados);
    assert.equal(status2000.cerrado, true);
  });

  it('estadoTurnoFeriado: día normal sin feriado retorna cerrado=false', () => {
    const status = estadoTurnoFeriado('2026-11-15', '09:30', mockFeriados);
    assert.equal(status.esFeriado, false);
    assert.equal(status.cerrado, false);
  });

  it('feriadosDelMes filtra y ordena correctamente los feriados de un mes', () => {
    const feriadosMayo = feriadosDelMes(mockFeriados, '2026-05');
    assert.equal(feriadosMayo.length, 2);
    assert.equal(feriadosMayo[0].fecha, '2026-05-01');
    assert.equal(feriadosMayo[1].fecha, '2026-05-25');
  });

  it('proximosFeriados devuelve los feriados futuros ordenados cronológicamente', () => {
    const proximos = proximosFeriados(mockFeriados, '2026-05-10', 5);
    assert.equal(proximos.length, 3);
    assert.equal(proximos[0].fecha, '2026-05-25');
    assert.equal(proximos[1].fecha, '2026-06-20');
    assert.equal(proximos[2].fecha, '2026-11-23');
  });

  it('generarFeriadosNacionales genera lista de feriados oficiales de Argentina para 2026', () => {
    const oficiales = generarFeriadosNacionales(2026);
    assert.ok(oficiales.length >= 15);
    const revMayo = oficiales.find(f => f.fecha === '2026-05-25');
    assert.ok(revMayo);
    assert.equal(revMayo?.nombre, 'Día de la Revolución de Mayo');
    assert.equal(revMayo?.cerrado, true);
    assert.equal(revMayo?.activo, true);
  });

  it('formatearFechaFeriado produce una fecha legible en español', () => {
    const formatted = formatearFechaFeriado('2026-05-25');
    assert.ok(formatted.toLowerCase().includes('25'));
    assert.ok(formatted.toLowerCase().includes('mayo'));
  });

  it('generarNovedadDeFeriado arma el comunicado con turnos habilitados detallados', () => {
    const novCerrado = generarNovedadDeFeriado(mockFeriados[0]);
    assert.ok(novCerrado.titulo.includes('Día de la Revolución de Mayo'));
    assert.ok(novCerrado.contenido.includes('CERRADO'));

    const novEspecial = generarNovedadDeFeriado(mockFeriados[1]);
    assert.ok(novEspecial.contenido.includes('Turno Mañana'));
    assert.ok(novEspecial.contenido.includes('Turnos habilitados'));
  });

  it('estadoTurnoFeriado: 24 y 31 de diciembre con horario especial mañana abre mañana y cierra tarde (incluso con HH:mm:ss)', () => {
    const feriadosDic: Feriado[] = [
      {
        id: 'f-24',
        fecha: '2026-12-24',
        nombre: 'Noche Buena',
        tipo: 'GIMNASIO',
        cerrado: false,
        horario_especial: 'Turno Mañana (07:30 a 12:00 hs)',
        horas_habilitadas: ['07:30', '08:30', '09:30', '10:30', '12:00'],
        activo: true,
        creado_at: '2026-12-17T03:16:06Z'
      },
      {
        id: 'f-31',
        fecha: '2026-12-31',
        nombre: 'Fin de año',
        tipo: 'GIMNASIO',
        cerrado: false,
        horario_especial: 'Turno Mañana (07:30 a 12:00 hs)',
        horas_habilitadas: ['07:30', '08:30', '09:30', '10:30', '12:00'],
        activo: true,
        creado_at: '2026-12-17T03:16:59Z'
      }
    ];

    // Turnos habilitados (con y sin segundos)
    assert.equal(estadoTurnoFeriado('2026-12-24', '07:30:00', feriadosDic).cerrado, false);
    assert.equal(estadoTurnoFeriado('2026-12-24', '09:30', feriadosDic).esHorarioEspecial, true);
    assert.equal(estadoTurnoFeriado('2026-12-31', '12:00:00', feriadosDic).cerrado, false);

    // Turnos de tarde cerrados
    assert.equal(estadoTurnoFeriado('2026-12-24', '15:00:00', feriadosDic).cerrado, true);
    assert.equal(estadoTurnoFeriado('2026-12-24', '19:00', feriadosDic).cerrado, true);
    assert.equal(estadoTurnoFeriado('2026-12-31', '21:00:00', feriadosDic).cerrado, true);
  });

  it('estadoTurnoFeriado: fallback de texto horario_especial cierra turnos fuera del rango si horas_habilitadas vino vacío', () => {
    assert.deepEqual(extraerRangoHorarioTexto('Solo Mañana (07:30 a 12:00 hs)'), { desde: '07:30', hasta: '12:00' });
    assert.deepEqual(extraerRangoHorarioTexto('9:30 a 13 hs'), { desde: '09:30', hasta: '13:00' });

    const feriadoTexto: Feriado[] = [
      {
        id: 'f-txt',
        fecha: '2026-12-24',
        nombre: 'Noche Buena',
        cerrado: false,
        horario_especial: '08:30 a 12:00 hs',
        horas_habilitadas: [],
        activo: true,
        creado_at: '2026-12-17T00:00:00Z'
      }
    ];
    assert.equal(estadoTurnoFeriado('2026-12-24', '07:30', feriadoTexto).cerrado, true);
    assert.equal(estadoTurnoFeriado('2026-12-24', '09:30', feriadoTexto).cerrado, false);
    assert.equal(estadoTurnoFeriado('2026-12-24', '18:00', feriadoTexto).cerrado, true);
  });

  it('reconstruirFeriadosDesdeAuditLogs sincroniza 24/12 y 31/12 con horas_habilitadas, ediciones, bajas y backfill local', () => {
    const res = reconstruirFeriadosDesdeAuditLogs({
      anioBase: 2026,
      logs: [
        // Log legado sin horas_habilitadas (como los existentes del 17/12)
        {
          id: 'log-1',
          accion: 'ALTA_FERIADO',
          detalles: { fecha: '2026-12-24', nombre: 'Noche Buena', cerrado: false },
          creado_at: '2026-12-17T03:16:06Z'
        },
        {
          id: 'log-2',
          accion: 'ALTA_FERIADO',
          detalles: { fecha: '2026-12-31', nombre: 'Fin de año', cerrado: false },
          creado_at: '2026-12-17T03:16:59Z'
        },
        // Edición posterior con horas_habilitadas completas
        {
          id: 'log-3',
          accion: 'FERIADO_EDITADO',
          detalles: {
            fecha: '2026-12-24',
            updates: {
              cerrado: false,
              horario_especial: 'Turno Mañana (07:30 a 12:00 hs)',
              horas_habilitadas: ['07:30', '08:30', '09:30', '10:30', '12:00']
            }
          },
          creado_at: '2026-12-19T18:00:00Z'
        },
        // Baja de un feriado custom previo
        {
          id: 'log-4',
          accion: 'ALTA_FERIADO',
          detalles: { id: 'f-tmp', fecha: '2026-12-28', nombre: 'Prueba', cerrado: true },
          creado_at: '2026-12-19T18:05:00Z'
        },
        {
          id: 'log-5',
          accion: 'BAJA_FERIADO',
          detalles: { id: 'f-tmp', fecha: '2026-12-28', nombre: 'Prueba' },
          creado_at: '2026-12-19T18:06:00Z'
        }
      ],
      feriadosLocales: [
        // Local tiene horas_habilitadas para el 31/12 que el log legado no tenía -> debe hacer backfill
        {
          id: 'feriado-local-31',
          fecha: '2026-12-31',
          nombre: 'Fin de año',
          tipo: 'GIMNASIO',
          cerrado: false,
          horario_especial: 'Mañana (07:30 a 12:00 hs)',
          horas_habilitadas: ['07:30', '08:30', '09:30', '10:30', '12:00'],
          activo: true,
          creado_at: '2026-12-17T03:16:59Z'
        },
        // Borrado remoto no debe resucitar desde localStorage
        {
          id: 'f-tmp',
          fecha: '2026-12-28',
          nombre: 'Prueba',
          cerrado: true,
          activo: true,
          creado_at: '2026-12-19T18:05:00Z'
        }
      ]
    });

    const f24 = res.feriados.find(f => f.fecha === '2026-12-24');
    const f31 = res.feriados.find(f => f.fecha === '2026-12-31');
    const f28 = res.feriados.find(f => f.fecha === '2026-12-28');
    const f25 = res.feriados.find(f => f.fecha === '2026-12-25');

    assert.ok(f24);
    assert.deepEqual(f24?.horas_habilitadas, ['07:30', '08:30', '09:30', '10:30', '12:00']);
    assert.ok(f31);
    assert.deepEqual(f31?.horas_habilitadas, ['07:30', '08:30', '09:30', '10:30', '12:00']);
    assert.equal(f28, undefined, 'Un feriado eliminado en logs no debe resucitar');
    assert.ok(f25 && f25.cerrado === true, 'Navidad oficial sigue cargada');
    assert.equal(res.feriadosParaBackfill.length, 1);
    assert.equal(res.feriadosParaBackfill[0].fecha, '2026-12-31');
  });

  it('contarClasesFijasCerradasPorFeriado descuenta fijos de la tarde en 24 y 31 sin descontar fijos habilitados de la mañana', () => {
    const feriadosDic: Feriado[] = [
      {
        id: 'f-24',
        fecha: '2026-12-24',
        nombre: 'Noche Buena',
        cerrado: false,
        horas_habilitadas: ['07:30', '08:30', '09:30', '10:30', '12:00'],
        activo: true,
        creado_at: '2026-12-17T00:00:00Z'
      },
      {
        id: 'f-25',
        fecha: '2026-12-25',
        nombre: 'Navidad',
        cerrado: true,
        activo: true,
        creado_at: '2026-01-01T00:00:00Z'
      },
      {
        id: 'f-31',
        fecha: '2026-12-31',
        nombre: 'Fin de año',
        cerrado: false,
        horas_habilitadas: ['07:30', '08:30', '09:30', '10:30', '12:00'],
        activo: true,
        creado_at: '2026-12-17T00:00:00Z'
      }
    ];

    // Socio de jueves 19:00 -> pierde 24/12 y 31/12 = 2 clases
    assert.equal(
      contarClasesFijasCerradasPorFeriado({
        turnosFijos: ['JUEVES-19:00'],
        mes: '2026-12',
        feriados: feriadosDic
      }),
      2
    );

    // Socio de jueves 09:30 -> sus clases están HABILITADAS en 24 y 31 = 0 cerradas
    assert.equal(
      contarClasesFijasCerradasPorFeriado({
        turnosFijos: ['JUEVES-09:30'],
        mes: '2026-12',
        feriados: feriadosDic
      }),
      0
    );

    // Socio de jueves 19:00 + viernes 09:30 -> pierde 24/12, 25/12 y 31/12 = 3 (o 2 si ya suspendió 24/12 con crédito)
    assert.equal(
      contarClasesFijasCerradasPorFeriado({
        turnosFijos: ['JUEVES-19:00', 'VIERNES-09:30'],
        mes: '2026-12',
        feriados: feriadosDic,
        clasesSuspendidas: [{ turno_id: 'JUEVES-19:00', fecha: '2026-12-24', reintegrado: true }]
      }),
      2
    );
  });
});
