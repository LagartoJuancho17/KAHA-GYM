// src/components/Turnos/FeriadosConfigModal.tsx
import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useGym } from '../../GymContext';
import { Feriado, TipoFeriado } from '../../types';
import { 
  X, Calendar, Plus, Trash2, Edit2, Megaphone, Check, AlertTriangle, 
  Sparkles, CalendarOff, Clock, Search, ArrowLeft
} from 'lucide-react';
import { formatearFechaFeriado, HORAS_GIMNASIO_ESTANDAR, esEntradaLibre, textoEntradaLibre } from '../../lib/feriados';
import { hoyArgentina } from '../../lib/fechas';

interface FeriadosConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const FeriadosConfigModal: React.FC<FeriadosConfigModalProps> = ({ isOpen, onClose }) => {
  const { 
    feriados, agregarFeriado, editarFeriado, eliminarFeriado, 
    toggleFeriadoActivo, cargarFeriadosNacionales, publicarFeriadoComoNovedad,
    clientes, turnos, addToast
  } = useGym();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedYear, setSelectedYear] = useState<number>(() => {
    const hoy = hoyArgentina();
    return Number(hoy.split('-')[0]) || 2026;
  });
  const [filterType, setFilterType] = useState<string>('TODOS');
  
  // Form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formData, setFormData] = useState<{
    fecha: string;
    nombre: string;
    tipo: TipoFeriado;
    cerrado: boolean;
    horario_especial: string;
    horas_habilitadas: string[];
    hora_desde: string;
    hora_hasta: string;
    observaciones: string;
    activo: boolean;
    notificarEmail: boolean;
  }>({
    fecha: '',
    nombre: '',
    tipo: 'INAMOVIBLE',
    cerrado: true,
    horario_especial: '',
    horas_habilitadas: [],
    hora_desde: '',
    hora_hasta: '',
    observaciones: '',
    activo: true,
    notificarEmail: true
  });

  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notifiedId, setNotifiedId] = useState<string | null>(null);

  // Close on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showForm) {
          setShowForm(false);
          setEditingId(null);
        } else {
          onClose();
        }
      }
    };
    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, showForm, onClose]);

  const handleOpenNew = () => {
    const hoyStr = hoyArgentina();
    const fechaDefault = hoyStr.startsWith(String(selectedYear)) ? hoyStr : `${selectedYear}-01-01`;
    setEditingId(null);
    setFormData({
      fecha: fechaDefault,
      nombre: '',
      tipo: 'GIMNASIO',
      cerrado: true,
      horario_especial: '',
      horas_habilitadas: [],
      hora_desde: '',
      hora_hasta: '',
      observaciones: '',
      activo: true,
      notificarEmail: true
    });
    setFormError(null);
    setShowForm(true);
  };

  const handleOpenEdit = (f: Feriado) => {
    setEditingId(f.id);
    setFormData({
      fecha: f.fecha,
      nombre: f.nombre,
      tipo: f.tipo || 'INAMOVIBLE',
      cerrado: f.cerrado,
      horario_especial: f.horario_especial || '',
      horas_habilitadas: Array.isArray(f.horas_habilitadas) ? [...f.horas_habilitadas] : [],
      hora_desde: f.hora_desde || '',
      hora_hasta: f.hora_hasta || '',
      observaciones: f.observaciones || '',
      activo: f.activo,
      notificarEmail: true
    });
    setFormError(null);
    setShowForm(true);
  };

  // Modalidad del día: cerrado, horario especial con turnos, o entrada libre sin turnos (ej: 24 y 31 de diciembre)
  const modalidad: 'CERRADO' | 'ESPECIAL' | 'LIBRE' =
    formData.tipo === 'ENTRADA_LIBRE' ? 'LIBRE' : formData.cerrado ? 'CERRADO' : 'ESPECIAL';

  const elegirModalidad = (m: 'CERRADO' | 'ESPECIAL' | 'LIBRE') => {
    setFormData(prev => {
      const tipoSinLibre: TipoFeriado = prev.tipo === 'ENTRADA_LIBRE' ? 'GIMNASIO' : prev.tipo;
      if (m === 'LIBRE') {
        return {
          ...prev,
          tipo: 'ENTRADA_LIBRE',
          cerrado: true,
          horas_habilitadas: [],
          hora_desde: prev.hora_desde || '09:00',
          hora_hasta: prev.hora_hasta || '11:00'
        };
      }
      if (m === 'CERRADO') return { ...prev, tipo: tipoSinLibre, cerrado: true };
      return { ...prev, tipo: tipoSinLibre, cerrado: false };
    });
  };

  // Toggle single hour in special schedule
  const toggleHoraHabilitada = (hora: string) => {
    setFormData(prev => {
      const exists = prev.horas_habilitadas.includes(hora);
      const nextHoras = exists 
        ? prev.horas_habilitadas.filter(h => h !== hora)
        : [...prev.horas_habilitadas, hora].sort();

      // Auto-suggest text if empty or was previously auto-generated
      let nextHorario = prev.horario_especial;
      if (nextHoras.length > 0) {
        if (!nextHorario || nextHorario.includes('hs')) {
          nextHorario = `${nextHoras[0]} a ${nextHoras[nextHoras.length - 1]} hs (${nextHoras.length} turnos)`;
        }
      }
      return {
        ...prev,
        horas_habilitadas: nextHoras,
        horario_especial: nextHorario
      };
    });
  };

  // Turnos reales existentes en el día de la semana correspondiente a la fecha elegida
  const horasDisponiblesDia = useMemo<string[]>(() => {
    const DIAS_MAP: Record<number, string> = {
      0: 'DOMINGO', 1: 'LUNES', 2: 'MARTES', 3: 'MIERCOLES', 4: 'JUEVES', 5: 'VIERNES', 6: 'SABADO'
    };
    if (formData.fecha && /^\d{4}-\d{2}-\d{2}$/.test(formData.fecha) && Array.isArray(turnos) && turnos.length > 0) {
      const [y, m, d] = formData.fecha.split('-').map(Number);
      const diaNombre = DIAS_MAP[new Date(y, m - 1, d).getDay()];
      const horasDelDia = Array.from(
        new Set(
          turnos
            .filter(t => t.dia === diaNombre)
            .map(t => t.hora.trim().substring(0, 5))
        )
      ).sort();
      if (horasDelDia.length > 0) return horasDelDia;
    }
    return [...HORAS_GIMNASIO_ESTANDAR];
  }, [formData.fecha, turnos]);

  // Preset hours applications (filtradas por los turnos reales de ese día)
  const aplicarPresetHoras = (preset: 'MANANA' | 'MANANA_REDUCIDA' | 'TARDE' | 'TARDE_REDUCIDA' | 'TODAS' | 'NINGUNA') => {
    const filtrar = (cand: string[]) => {
      const res = cand.filter(h => horasDisponiblesDia.includes(h));
      return res.length > 0 ? res : cand;
    };
    let horas: string[] = [];
    let texto = '';

    switch (preset) {
      case 'MANANA':
        horas = filtrar(['07:30', '08:30', '09:30', '10:30', '11:30', '12:00']);
        texto = `Turno Mañana (${horas[0]} a ${horas[horas.length - 1]} hs)`;
        break;
      case 'MANANA_REDUCIDA':
        horas = filtrar(['09:30', '10:30', '11:30', '12:00']);
        texto = `Mañana Reducida (${horas[0]} a ${horas[horas.length - 1]} hs)`;
        break;
      case 'TARDE':
        horas = filtrar(['15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00']);
        texto = `Turno Tarde (${horas[0]} a ${horas[horas.length - 1]} hs)`;
        break;
      case 'TARDE_REDUCIDA':
        horas = filtrar(['16:00', '17:00', '18:00', '19:00']);
        texto = `Tarde Reducida (${horas[0]} a ${horas[horas.length - 1]} hs)`;
        break;
      case 'TODAS':
        horas = [...horasDisponiblesDia];
        texto = 'Horario Normal Completo';
        break;
      case 'NINGUNA':
        horas = [];
        texto = '';
        break;
    }

    setFormData(prev => ({
      ...prev,
      horas_habilitadas: horas,
      horario_especial: texto
    }));
  };

  const notificarSociosPorEmail = async (f: {
    fecha: string;
    nombre: string;
    tipo?: TipoFeriado;
    hora_desde?: string;
    hora_hasta?: string;
    cerrado: boolean;
    horario_especial?: string;
    horas_habilitadas?: string[];
  }) => {
    const DIAS_SEMANA_MAP: { [key: number]: string } = {
      0: 'DOMINGO',
      1: 'LUNES',
      2: 'MARTES',
      3: 'MIERCOLES',
      4: 'JUEVES',
      5: 'VIERNES',
      6: 'SABADO'
    };
    const [year, month, day] = f.fecha.split('-').map(Number);
    const dateObj = new Date(year, month - 1, day);
    const diaNombre = DIAS_SEMANA_MAP[dateObj.getDay()];

    const horasHabilitadasSet = new Set(
      (f.horas_habilitadas || []).map(h => h.trim().substring(0, 5))
    );
    const turnoEstaCerrado = (horaTurno: string) => {
      if (f.cerrado) return true;
      if (horasHabilitadasSet.size === 0) return false;
      return !horasHabilitadasSet.has(horaTurno.trim().substring(0, 5));
    };

    const destinatariosMap = new Map<string, { nombre: string; email: string }>();

    // 1. Alumnos fijos de este día cuyo turno queda CERRADO (en cierre total, todos; en horario especial, solo los de turnos no habilitados)
    (clientes || []).forEach(c => {
      if (c.activo === false) return;
      if (c.estado !== 'ACTIVO' && (c.estado as any) !== 'PENDIENTE_PAGO' && (c.estado as any) !== 'CON_DEUDA') return;
      if (!Array.isArray(c.turnos_fijos)) return;
      const tieneTurnoCerradoEseDia = c.turnos_fijos.some(tf => {
        const [diaTf, horaTf] = String(tf).split('-');
        if (diaTf?.toUpperCase() !== diaNombre) return false;
        return turnoEstaCerrado(horaTf || '');
      });
      if (tieneTurnoCerradoEseDia) {
        if (c.email && !c.email.toLowerCase().startsWith('invitado-') && !c.email.endsWith('@kaha.com')) {
          destinatariosMap.set(c.id, {
            nombre: `${c.nombre} ${c.apellido || ''}`.trim(),
            email: c.email
          });
        }
      }
    });

    // 2. Alumnos con reserva individual en esta fecha en un turno cerrado
    (clientes || []).forEach(c => {
      if (c.activo === false) return;
      const tieneResCerrada = (c.reservas_individuales || []).some(r => {
        if (r.fecha !== f.fecha) return false;
        const horaRes = String(r.turno_id || '').split('-')[1] || '';
        return turnoEstaCerrado(horaRes);
      });
      if (tieneResCerrada && c.email && !c.email.toLowerCase().startsWith('invitado-') && !c.email.endsWith('@kaha.com')) {
        destinatariosMap.set(c.id, {
          nombre: `${c.nombre} ${c.apellido || ''}`.trim(),
          email: c.email
        });
      }
    });

    const destinatarios = Array.from(destinatariosMap.values());
    if (destinatarios.length === 0) {
      addToast('success', 'Feriado guardado. No hay socios afectados en turnos cerrados para este día.');
      return;
    }

    const listaHorasAbiertas = (f.horas_habilitadas || []).map(h => `${h} hs`).join(', ');
    const entradaLibre = esEntradaLibre(f);
    const detalleHorario = entradaLibre
      ? `${textoEntradaLibre(f)}. Viene quien quiera, no hace falta reservar.`
      : f.cerrado
      ? 'El gimnasio permanecerá CERRADO durante toda la jornada.'
      : `El gimnasio abrirá con HORARIO ESPECIAL (${f.horario_especial || listaHorasAbiertas}). Turnos habilitados: ${listaHorasAbiertas || 'consultar en la app'}.`;

    const mensajeHtml = entradaLibre
      ? `Hola {nombre}!<br><br>
Te contamos que el día <strong>${f.fecha}</strong> (<strong>${f.nombre}</strong>) no hay turnos.<br><br>
<strong>Estado del Gimnasio:</strong> ${detalleHorario}<br><br>
Tu turno de ese día no se dicta y el cupo vuelve a tu saldo del mes, así que podés usarlo cualquier otro día disponible desde la app.<br><br>
¡Felices fiestas y buen entrenamiento!<br>
— Equipo KAHA GYM`
      : f.cerrado
      ? `Hola {nombre}!<br><br>
Te informamos que el día <strong>${f.fecha}</strong> es feriado (<strong>${f.nombre}</strong>).<br><br>
<strong>Estado del Gimnasio:</strong> ${detalleHorario}<br><br>
Tu turno habitual correspondiente a ese día no se dicta y tu cupo queda liberado para que puedas reasignarlo cualquier otro día disponible del mes desde la app.<br><br>
¡Muchas gracias y buen entrenamiento!<br>
— Equipo KAHA GYM`
      : `Hola {nombre}!<br><br>
Te informamos que el día <strong>${f.fecha}</strong> (<strong>${f.nombre}</strong>) funcionaremos con horario especial.<br><br>
<strong>Estado del Gimnasio:</strong> ${detalleHorario}<br><br>
Tu turno habitual queda fuera del horario especial de ese día, por lo que tu cupo queda liberado para que puedas reservar en alguno de los turnos habilitados de esa jornada o cualquier otro día disponible del mes desde la app.<br><br>
¡Muchas gracias y buen entrenamiento!<br>
— Equipo KAHA GYM`;

    try {
      const res = await fetch('/api/send-class-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          asunto: `Aviso Feriado: ${f.nombre} (${f.fecha}) — KAHA GYM`,
          mensaje: mensajeHtml,
          claseTxt: `Feriado ${f.nombre} (${f.fecha})`,
          profesor: 'Administración KAHA',
          destinatarios
        })
      });
      if (res.ok) {
        addToast('success', `Se envió aviso por email a ${destinatarios.length} socio(s) de este día.`);
      } else {
        addToast('success', `Aviso preparado para ${destinatarios.length} socio(s).`);
      }
    } catch (err) {
      console.warn('Aviso de feriado preparado:', err);
      addToast('success', `Aviso registrado para ${destinatarios.length} socio(s).`);
    }
  };

  const handleSubmitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!formData.fecha) {
      setFormError('La fecha es obligatoria.');
      return;
    }
    if (!formData.nombre.trim()) {
      setFormError('El nombre o motivo del feriado es obligatorio.');
      return;
    }

    const esLibre = formData.tipo === 'ENTRADA_LIBRE';
    if (esLibre) {
      const desde = formData.hora_desde.trim().substring(0, 5);
      const hasta = formData.hora_hasta.trim().substring(0, 5);
      if (!/^\d{2}:\d{2}$/.test(desde) || !/^\d{2}:\d{2}$/.test(hasta) || desde >= hasta) {
        setFormError('En Entrada libre indicá desde y hasta qué hora abre el gimnasio (ej: 09:00 a 11:00).');
        return;
      }
    }

    // Validation for special schedule: exigir al menos 1 turno seleccionado para evitar abrir todo el día por error
    if (!esLibre && !formData.cerrado && formData.horas_habilitadas.length === 0) {
      setFormError('En Horario Especial debés seleccionar al menos un turno habilitado (o usar una plantilla rápida como "Solo Mañana").');
      return;
    }

    const cerradoFinal = esLibre || formData.cerrado;
    const horasFinales = cerradoFinal
      ? []
      : [...formData.horas_habilitadas].sort();
    const horarioEspecialFinal = esLibre
      ? `${formData.hora_desde.trim().substring(0, 5)} a ${formData.hora_hasta.trim().substring(0, 5)} hs, entrada libre sin turnos`
      : cerradoFinal
        ? ''
        : (formData.horario_especial.trim() || `${horasFinales[0]} a ${horasFinales[horasFinales.length - 1]} hs (${horasFinales.length} turnos)`);

    setIsSubmitting(true);
    try {
      const payload = {
        fecha: formData.fecha,
        nombre: formData.nombre.trim(),
        tipo: formData.tipo,
        cerrado: cerradoFinal,
        horario_especial: horarioEspecialFinal,
        horas_habilitadas: horasFinales,
        hora_desde: esLibre || !cerradoFinal ? formData.hora_desde : '',
        hora_hasta: esLibre || !cerradoFinal ? formData.hora_hasta : '',
        observaciones: formData.observaciones.trim(),
        activo: formData.activo
      };

      if (editingId) {
        const res = await editarFeriado(editingId, payload);
        if (!res.success) {
          setFormError(res.message);
          setIsSubmitting(false);
          return;
        }
      } else {
        const res = await agregarFeriado(payload);
        if (!res.success) {
          setFormError(res.message);
          setIsSubmitting(false);
          return;
        }
      }

      const savedYear = Number(formData.fecha.split('-')[0]);
      if (Number.isFinite(savedYear) && savedYear >= 2025 && savedYear <= 2027) {
        setSelectedYear(savedYear);
      }

      if (formData.notificarEmail) {
        await notificarSociosPorEmail(payload);
      }

      setShowForm(false);
      setEditingId(null);
    } catch (err: any) {
      setFormError(err.message || 'Ocurrió un error al guardar el feriado.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCargarOficiales = async () => {
    setIsSubmitting(true);
    try {
      await cargarFeriadosNacionales(selectedYear);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePublicarNovedad = async (id: string) => {
    const targetF = feriados.find(f => f.id === id);
    const res = await publicarFeriadoComoNovedad(id);
    if (res.success) {
      setNotifiedId(id);
      if (targetF) {
        await notificarSociosPorEmail(targetF);
      }
      setTimeout(() => setNotifiedId(null), 3000);
    }
  };

  // Filtered feriados
  const filteredFeriados = useMemo(() => {
    return feriados
      .filter(f => {
        const matchesYear = f.fecha.startsWith(String(selectedYear));
        const matchesQuery = f.nombre.toLowerCase().includes(searchQuery.toLowerCase()) || f.fecha.includes(searchQuery);
        const matchesType = filterType === 'TODOS' || f.tipo === filterType;
        return matchesYear && matchesQuery && matchesType;
      })
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
  }, [feriados, selectedYear, searchQuery, filterType]);

  const hoy = hoyArgentina();

  if (!isOpen) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-900/60 backdrop-blur-xs animate-fade-in font-sans text-xs">
      <div
        className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-3xl shadow-2xl max-w-4xl w-full h-[92dvh] sm:h-auto sm:max-h-[92dvh] flex flex-col overflow-hidden relative"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-feriados-title"
      >
        {/* HEADER */}
        <div className="px-4 py-3.5 sm:p-6 border-b border-slate-100 flex items-center sm:items-start justify-between gap-2 bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            {showForm ? (
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                  setFormError(null);
                }}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-white shrink-0 cursor-pointer transition-colors"
                title="Volver al listado"
                aria-label="Volver al listado de feriados"
              >
                <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5" />
              </button>
            ) : (
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 shadow-inner shrink-0">
                <CalendarOff className="w-4 h-4 sm:w-5 sm:h-5 text-indigo-300" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 id="modal-feriados-title" className="text-sm sm:text-lg font-extrabold text-white tracking-tight truncate">
                  {showForm
                    ? (editingId ? 'Editar Feriado / Horario' : 'Registrar Nuevo Feriado')
                    : 'Configuración de Feriados y Horarios'}
                </h2>
                {!showForm && (
                  <span className="hidden sm:inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500/30 text-indigo-200 border border-indigo-400/20 font-mono">
                    Argentina
                  </span>
                )}
              </div>
              <p className="hidden sm:block text-[11px] text-slate-300 mt-0.5">
                {showForm
                  ? 'Completá la fecha, el motivo y definí si el gimnasio cierra o abre con horario especial.'
                  : <>Definí feriados de cierre total o días con <strong>horarios especiales/reducidos</strong>. Los turnos fuera de horario quedan suspendidos y los habilitados permiten entrenar.</>}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer border-none bg-transparent shrink-0"
            title="Cerrar modal (Esc)"
            aria-label="Cerrar modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* TOOLBAR CONTROLS (solo en vista de listado) */}
        {!showForm && (
          <div className="p-3 sm:p-4 bg-slate-50 border-b border-slate-200/80 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 shrink-0">
            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 sm:flex-wrap">
              {/* Year Selector */}
              <div className="flex items-center bg-white border border-slate-200 rounded-xl px-2.5 py-2 sm:py-1.5 shadow-2xs">
                <Calendar className="w-3.5 h-3.5 text-slate-400 mr-1.5 shrink-0" />
                <label htmlFor="select-feriados-year" className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mr-1.5">Año:</label>
                <select
                  id="select-feriados-year"
                  value={selectedYear}
                  onChange={e => setSelectedYear(Number(e.target.value))}
                  className="bg-transparent font-bold text-xs text-slate-800 outline-none cursor-pointer border-none w-full"
                >
                  <option value={2025}>2025</option>
                  <option value={2026}>2026</option>
                  <option value={2027}>2027</option>
                </select>
              </div>

              {/* Type Filter */}
              <select
                value={filterType}
                onChange={e => setFilterType(e.target.value)}
                className="bg-white border border-slate-200 rounded-xl px-2.5 py-2 sm:py-1.5 text-xs text-slate-700 font-medium outline-none shadow-2xs cursor-pointer min-w-0"
              >
                <option value="TODOS">Todos los tipos</option>
                <option value="INAMOVIBLE">Inamovibles</option>
                <option value="TRASLADABLE">Trasladables</option>
                <option value="PUENTE">Puente Turístico</option>
                <option value="GIMNASIO">Propio del Gimnasio</option>
                <option value="ENTRADA_LIBRE">Entrada libre sin turnos</option>
              </select>

              {/* Search Input */}
              <div className="relative col-span-2 sm:min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Buscar feriado..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-2 sm:py-1.5 bg-white border border-slate-200 rounded-xl text-sm sm:text-xs text-slate-800 placeholder:text-slate-400 outline-none shadow-2xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 sm:ml-auto">
              {/* Sync National Holidays Button */}
              <button
                type="button"
                onClick={handleCargarOficiales}
                disabled={isSubmitting}
                className="px-3 py-2 sm:py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs border border-indigo-200 transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-2xs active:scale-95 disabled:opacity-50"
                title="Cargar o reponer los feriados oficiales de la República Argentina para el año seleccionado"
              >
                <Sparkles className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                <span className="truncate"><span className="hidden sm:inline">Cargar Feriados </span>Nacionales {selectedYear}</span>
              </button>

              {/* Add Holiday Button */}
              <button
                type="button"
                onClick={handleOpenNew}
                className="px-3.5 py-2 sm:py-1.5 rounded-xl bg-slate-900 hover:bg-black text-white font-bold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer shadow-xs active:scale-95 border-none"
                id="btn-agregar-feriado"
              >
                <Plus className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Nuevo Feriado</span>
              </button>
            </div>
          </div>
        )}

        {/* VISTA DEDICADA DEL FORMULARIO (100% scrolleable en celular + footer fijo) */}
        {showForm ? (
          <>
            <div className="flex-1 min-h-0 overflow-y-auto bg-indigo-50/50 px-4 py-4 sm:p-6">
              <div className="max-w-2xl mx-auto">
                {formError && (
                  <div className="mb-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}

                <form id="feriado-config-form" onSubmit={handleSubmitForm} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="min-w-0">
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Fecha del Feriado *
                      </label>
                      <input
                        type="date"
                        required
                        value={formData.fecha}
                        onChange={e => setFormData(prev => ({ ...prev, fecha: e.target.value }))}
                        className="w-full min-w-0 max-w-full box-border px-3 py-2.5 sm:py-2 bg-white border border-slate-200 rounded-xl text-sm sm:text-xs text-slate-800 outline-none focus:border-indigo-500 font-mono shadow-2xs"
                      />
                    </div>

                    <div className="min-w-0">
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">
                        Tipo de Feriado
                      </label>
                      <select
                        value={formData.tipo}
                        onChange={e => {
                          const nuevoTipo = e.target.value as TipoFeriado;
                          if (nuevoTipo === 'ENTRADA_LIBRE') {
                            elegirModalidad('LIBRE');
                          } else {
                            setFormData(prev => ({ ...prev, tipo: nuevoTipo, cerrado: prev.tipo === 'ENTRADA_LIBRE' ? true : prev.cerrado }));
                          }
                        }}
                        className="w-full min-w-0 px-3 py-2.5 sm:py-2 bg-white border border-slate-200 rounded-xl text-sm sm:text-xs text-slate-800 outline-none focus:border-indigo-500 shadow-2xs cursor-pointer"
                      >
                        <option value="INAMOVIBLE">Feriado Inamovible</option>
                        <option value="TRASLADABLE">Feriado Trasladable</option>
                        <option value="PUENTE">Feriado Puente Turístico</option>
                        <option value="GIMNASIO">Propio del Gimnasio / Cierre Extraordinario</option>
                        <option value="ENTRADA_LIBRE">Entrada libre sin turnos (ej: 24 y 31 de diciembre)</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Nombre o Motivo *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="Ej: Día de la Bandera, Aniversario KAHA..."
                      value={formData.nombre}
                      onChange={e => setFormData(prev => ({ ...prev, nombre: e.target.value }))}
                      className="w-full px-3 py-2.5 sm:py-2 bg-white border border-slate-200 rounded-xl text-sm sm:text-xs text-slate-800 outline-none focus:border-indigo-500 shadow-2xs"
                    />
                  </div>

                  {/* MODALIDAD DE ATENCIÓN */}
                  <div className="p-3.5 bg-white rounded-2xl border border-slate-200 space-y-3">
                    <span className="block text-[11px] font-bold text-slate-800">
                      Modalidad de Atención en este Feriado
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <label className={`flex items-start gap-2.5 p-3 sm:p-2.5 rounded-xl border cursor-pointer transition-all ${
                        modalidad === 'CERRADO'
                          ? 'bg-rose-50 border-rose-300 text-rose-950 font-bold shadow-2xs ring-1 ring-rose-400/30'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}>
                        <input
                          type="radio"
                          name="cerrado_toggle"
                          checked={modalidad === 'CERRADO'}
                          onChange={() => elegirModalidad('CERRADO')}
                          className="mt-0.5 text-rose-600 focus:ring-rose-500 shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="block text-xs font-bold text-rose-900">🛑 Gimnasio CERRADO</span>
                          <span className="block text-[11px] sm:text-[10px] text-slate-500 font-normal mt-0.5">
                            No se dictan clases en ningún horario durante todo el día.
                          </span>
                        </div>
                      </label>

                      <label className={`flex items-start gap-2.5 p-3 sm:p-2.5 rounded-xl border cursor-pointer transition-all ${
                        modalidad === 'ESPECIAL'
                          ? 'bg-amber-50 border-amber-300 text-amber-950 font-bold shadow-2xs ring-1 ring-amber-400/30'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}>
                        <input
                          type="radio"
                          name="cerrado_toggle"
                          checked={modalidad === 'ESPECIAL'}
                          onChange={() => elegirModalidad('ESPECIAL')}
                          className="mt-0.5 text-amber-600 focus:ring-amber-500 shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="block text-xs font-bold text-amber-900">⚡ Horario Especial / Reducido</span>
                          <span className="block text-[11px] sm:text-[10px] text-slate-500 font-normal mt-0.5">
                            Abre en turnos seleccionados; los turnos no elegidos quedan cerrados.
                          </span>
                        </div>
                      </label>

                      <label className={`flex items-start gap-2.5 p-3 sm:p-2.5 rounded-xl border cursor-pointer transition-all ${
                        modalidad === 'LIBRE'
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-bold shadow-2xs ring-1 ring-emerald-400/30'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}>
                        <input
                          type="radio"
                          name="cerrado_toggle"
                          checked={modalidad === 'LIBRE'}
                          onChange={() => elegirModalidad('LIBRE')}
                          className="mt-0.5 text-emerald-600 focus:ring-emerald-500 shrink-0"
                        />
                        <div className="min-w-0">
                          <span className="block text-xs font-bold text-emerald-900">🚪 Entrada libre, sin turnos</span>
                          <span className="block text-[11px] sm:text-[10px] text-slate-500 font-normal mt-0.5">
                            Abre una franja horaria y va el que quiere. No se dicta ningún turno y el cupo vuelve a los socios.
                          </span>
                        </div>
                      </label>
                    </div>

                    {/* FRANJA DE ENTRADA LIBRE */}
                    {modalidad === 'LIBRE' && (
                      <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-2.5 animate-fade-in">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">Abre desde</label>
                          <input
                            type="time"
                            value={formData.hora_desde}
                            onChange={e => setFormData(prev => ({ ...prev, hora_desde: e.target.value }))}
                            className="w-full px-3 py-2.5 sm:py-2 bg-white border border-slate-200 rounded-xl text-sm sm:text-xs text-slate-800 outline-none focus:border-emerald-500 shadow-2xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-700 mb-1">Hasta</label>
                          <input
                            type="time"
                            value={formData.hora_hasta}
                            onChange={e => setFormData(prev => ({ ...prev, hora_hasta: e.target.value }))}
                            className="w-full px-3 py-2.5 sm:py-2 bg-white border border-slate-200 rounded-xl text-sm sm:text-xs text-slate-800 outline-none focus:border-emerald-500 shadow-2xs"
                          />
                        </div>
                      </div>
                    )}

                    {/* SELECTOR DE TURNOS HABILITADOS (CUANDO NO ESTÁ CERRADO) */}
                    {modalidad === 'ESPECIAL' && (
                      <div className="pt-3 border-t border-slate-100 space-y-3 animate-fade-in">
                        {/* Presets Rápidos */}
                        <div>
                          <div className="flex items-center justify-between mb-1.5 gap-2">
                            <label className="text-[11px] sm:text-[10.5px] font-bold text-slate-700 flex items-center gap-1.5">
                              <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                              <span>Plantillas Rápidas:</span>
                            </label>
                            <span className="text-[10px] text-slate-500 font-mono shrink-0">
                              {formData.horas_habilitadas.length} / {horasDisponiblesDia.length} turnos
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => aplicarPresetHoras('MANANA')}
                              className="px-2.5 py-1.5 sm:px-2 sm:py-1 bg-amber-100/70 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded-lg text-[11px] sm:text-[10px] font-bold transition-all cursor-pointer"
                            >
                              🌅 Solo Mañana (07:30 a 12:00)
                            </button>
                            <button
                              type="button"
                              onClick={() => aplicarPresetHoras('MANANA_REDUCIDA')}
                              className="px-2.5 py-1.5 sm:px-2 sm:py-1 bg-amber-100/70 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded-lg text-[11px] sm:text-[10px] font-bold transition-all cursor-pointer"
                            >
                              ☀️ Mañana Reducida (09:30 a 12:00)
                            </button>
                            <button
                              type="button"
                              onClick={() => aplicarPresetHoras('TARDE')}
                              className="px-2.5 py-1.5 sm:px-2 sm:py-1 bg-indigo-100/70 hover:bg-indigo-200 text-indigo-900 border border-indigo-300 rounded-lg text-[11px] sm:text-[10px] font-bold transition-all cursor-pointer"
                            >
                              🌆 Solo Tarde (15:00 a 21:00)
                            </button>
                            <button
                              type="button"
                              onClick={() => aplicarPresetHoras('TARDE_REDUCIDA')}
                              className="px-2.5 py-1.5 sm:px-2 sm:py-1 bg-indigo-100/70 hover:bg-indigo-200 text-indigo-900 border border-indigo-300 rounded-lg text-[11px] sm:text-[10px] font-bold transition-all cursor-pointer"
                            >
                              🌆 Tarde Reducida (16:00 a 19:00)
                            </button>
                            <button
                              type="button"
                              onClick={() => aplicarPresetHoras('TODAS')}
                              className="px-2.5 py-1.5 sm:px-2 sm:py-1 bg-emerald-100/70 hover:bg-emerald-200 text-emerald-900 border border-emerald-300 rounded-lg text-[11px] sm:text-[10px] font-bold transition-all cursor-pointer"
                            >
                              ✓ Todas
                            </button>
                            <button
                              type="button"
                              onClick={() => aplicarPresetHoras('NINGUNA')}
                              className="px-2.5 py-1.5 sm:px-2 sm:py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 rounded-lg text-[11px] sm:text-[10px] font-bold transition-all cursor-pointer"
                            >
                              ✕ Limpiar
                            </button>
                          </div>
                        </div>

                        {/* Grilla interactiva de turnos */}
                        <div>
                          <label className="block text-[11px] sm:text-[10.5px] font-bold text-slate-700 mb-1.5">
                            Seleccioná qué turnos se dictan en este feriado:
                          </label>
                          <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-7 gap-2 sm:gap-1.5">
                            {horasDisponiblesDia.map(hora => {
                              const isChecked = formData.horas_habilitadas.includes(hora);
                              return (
                                <button
                                  key={hora}
                                  type="button"
                                  onClick={() => toggleHoraHabilitada(hora)}
                                  className={`py-2 px-1.5 sm:p-1.5 rounded-xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-0.5 select-none ${
                                    isChecked
                                      ? 'bg-emerald-600 text-white border-emerald-600 font-extrabold shadow-2xs'
                                      : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100 font-semibold'
                                  }`}
                                >
                                  <span className="font-mono text-xs sm:text-[11px]">{hora}</span>
                                  <span className={`text-[9px] sm:text-[8px] uppercase tracking-wider ${isChecked ? 'text-emerald-100' : 'text-slate-400'}`}>
                                    {isChecked ? 'ABRE' : 'CERRADO'}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Texto del Horario Especial */}
                        <div>
                          <label className="block text-[11px] sm:text-[10px] font-bold text-slate-700 mb-1">
                            Descripción o Frase del Horario (visible para los socios):
                          </label>
                          <input
                            type="text"
                            placeholder="Ej: Turno Mañana de 09:30 a 13:00 hs únicamente"
                            value={formData.horario_especial}
                            onChange={e => setFormData(prev => ({ ...prev, horario_especial: e.target.value }))}
                            className="w-full px-3 py-2.5 sm:py-1.5 bg-amber-50/50 border border-amber-200 rounded-xl text-sm sm:text-xs text-slate-800 outline-none focus:border-amber-400"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Observaciones / Nota adicional (opcional)
                    </label>
                    <input
                      type="text"
                      placeholder="Ej: No se computan inasistencias para este feriado."
                      value={formData.observaciones}
                      onChange={e => setFormData(prev => ({ ...prev, observaciones: e.target.value }))}
                      className="w-full px-3 py-2.5 sm:py-1.5 bg-white border border-slate-200 rounded-xl text-sm sm:text-xs text-slate-800 outline-none shadow-2xs"
                    />
                  </div>

                  <label
                    htmlFor="chk-notificar-email-feriado"
                    className="flex items-start gap-2.5 p-3 bg-indigo-50/70 border border-indigo-200 rounded-xl cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      id="chk-notificar-email-feriado"
                      checked={formData.notificarEmail}
                      onChange={e => setFormData(prev => ({ ...prev, notificarEmail: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 rounded text-indigo-600 focus:ring-indigo-500 border-indigo-300 cursor-pointer shrink-0"
                    />
                    <span className="text-xs font-semibold text-indigo-950 leading-snug">
                      Enviar mail a los socios registrados avisando baja del día y liberación de cupo para reasignar
                    </span>
                  </label>
                </form>
              </div>
            </div>

            {/* FOOTER FIJO DEL FORMULARIO (siempre visible y táctil en celular) */}
            <div className="px-4 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-3.5 bg-white border-t border-slate-200 flex items-center justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                  setFormError(null);
                }}
                className="flex-1 sm:flex-none px-4 py-2.5 sm:py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-xs cursor-pointer text-center"
              >
                Cancelar
              </button>
              <button
                type="submit"
                form="feriado-config-form"
                disabled={isSubmitting}
                className="flex-1 sm:flex-none px-5 py-2.5 sm:py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs transition-all shadow-xs cursor-pointer border-none disabled:opacity-50 flex items-center justify-center gap-1.5"
              >
                <Check className="w-4 h-4 shrink-0" />
                <span>{editingId ? 'Guardar Cambios' : 'Registrar Feriado'}</span>
              </button>
            </div>
          </>
        ) : (
          <>
            {/* HOLIDAYS LIST CONTENT */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-3">
              {filteredFeriados.length === 0 ? (
                <div className="text-center py-12 bg-slate-50 rounded-2xl border border-slate-200">
                  <CalendarOff className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                  <p className="text-slate-600 font-bold text-xs">
                    No se encontraron feriados para los filtros seleccionados ({selectedYear}).
                  </p>
                  <p className="text-slate-400 text-[11px] mt-1 max-w-sm mx-auto px-4">
                    Podés sincronizar los feriados nacionales oficiales de Argentina con un clic o crear uno personalizado.
                  </p>
                  <button
                    type="button"
                    onClick={handleCargarOficiales}
                    disabled={isSubmitting}
                    className="mt-3 px-3 py-2 sm:py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs transition-all cursor-pointer border-none shadow-2xs inline-flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Cargar Feriados Oficiales de {selectedYear}</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {filteredFeriados.map(f => {
                    const esPasado = f.fecha < hoy;
                    const esHoy = f.fecha === hoy;

                    let tipoBadge = 'bg-slate-100 text-slate-700 border-slate-200';
                    if (f.tipo === 'INAMOVIBLE') tipoBadge = 'bg-blue-50 text-blue-700 border-blue-200';
                    else if (f.tipo === 'TRASLADABLE') tipoBadge = 'bg-purple-50 text-purple-700 border-purple-200';
                    else if (f.tipo === 'PUENTE') tipoBadge = 'bg-teal-50 text-teal-700 border-teal-200';
                    else if (f.tipo === 'GIMNASIO') tipoBadge = 'bg-amber-50 text-amber-700 border-amber-200';
                    else if (f.tipo === 'ENTRADA_LIBRE') tipoBadge = 'bg-emerald-50 text-emerald-700 border-emerald-200';

                    const turnosHabilitados = Array.isArray(f.horas_habilitadas) ? f.horas_habilitadas : [];

                    return (
                      <div
                        key={f.id}
                        className={`rounded-2xl border p-4 transition-all relative flex flex-col justify-between ${
                          !f.activo
                            ? 'bg-slate-50/70 border-slate-200 opacity-60'
                            : esHoy
                              ? 'bg-indigo-50/50 border-indigo-300 shadow-md ring-2 ring-indigo-500/20'
                              : 'bg-white border-slate-200/90 shadow-2xs hover:shadow-xs'
                        }`}
                      >
                        <div>
                          {/* Top Badges */}
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold border uppercase tracking-wider ${tipoBadge}`}>
                              {f.tipo === 'ENTRADA_LIBRE' ? 'ENTRADA LIBRE' : (f.tipo || 'INAMOVIBLE')}
                            </span>

                            <div className="flex items-center gap-1.5">
                              {esHoy && (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-indigo-600 text-white animate-pulse">
                                  ¡HOY!
                                </span>
                              )}
                              {esPasado && (
                                <span className="text-[9px] text-slate-400 font-mono">
                                  Pasado
                                </span>
                              )}

                              {/* Toggle Active Switch */}
                              <button
                                type="button"
                                onClick={() => toggleFeriadoActivo(f.id)}
                                className={`px-2 py-0.5 rounded-lg text-[9px] font-bold border cursor-pointer transition-colors ${
                                  f.activo
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                    : 'bg-slate-100 text-slate-500 border-slate-200 hover:bg-slate-200'
                                }`}
                                title={f.activo ? 'Desactivar feriado' : 'Activar feriado'}
                              >
                                {f.activo ? 'Activo' : 'Inactivo'}
                              </button>
                            </div>
                          </div>

                          {/* Title & Date */}
                          <h4 className="font-extrabold text-sm text-slate-900 leading-snug">
                            {f.nombre}
                          </h4>
                          <p className="text-[11px] font-semibold text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{formatearFechaFeriado(f.fecha)}</span>
                            <span className="font-mono text-[10px] text-slate-400">({f.fecha})</span>
                          </p>

                          {/* Gym Status Indicator */}
                          <div className="mt-3 space-y-1.5">
                            {esEntradaLibre(f) ? (
                              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10.5px] font-bold">
                                <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                <span>{textoEntradaLibre(f)}</span>
                              </div>
                            ) : f.cerrado ? (
                              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-[10.5px] font-bold">
                                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                                <span>Gimnasio CERRADO (Sin clases)</span>
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[10.5px] font-bold">
                                  <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                  <span>Horario Especial: {f.horario_especial || `${turnosHabilitados.length} turnos habilitados`}</span>
                                </div>

                                {turnosHabilitados.length > 0 ? (
                                  <div className="flex flex-wrap gap-1 items-center pt-0.5">
                                    <span className="text-[9px] font-bold text-slate-400 mr-0.5">Abren:</span>
                                    {turnosHabilitados.map(hora => (
                                      <span key={hora} className="px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 text-[9px] font-mono font-bold">
                                        {hora}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  <p className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                                    ⚠️ Sin horarios seleccionados — tocá Editar (✏️) para elegir qué turnos abren este día.
                                  </p>
                                )}
                              </div>
                            )}
                          </div>

                          {f.observaciones && (
                            <p className="text-[10px] text-slate-500 mt-2 italic bg-slate-50 p-2 rounded-lg border border-slate-100">
                              "{f.observaciones}"
                            </p>
                          )}
                        </div>

                        {/* Bottom Actions */}
                        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => handlePublicarNovedad(f.id)}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all flex items-center gap-1 cursor-pointer border ${
                              notifiedId === f.id
                                ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                                : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                            }`}
                            title="Publicar un comunicado en la cartelera de Novedades de los socios con los horarios exactos"
                          >
                            {notifiedId === f.id ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-600" />
                                <span>¡Publicado!</span>
                              </>
                            ) : (
                              <>
                                <Megaphone className="w-3 h-3 text-indigo-600" />
                                <span>Avisar a Socios</span>
                              </>
                            )}
                          </button>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleOpenEdit(f)}
                              className="p-1.5 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer border-none bg-transparent"
                              title="Editar feriado / modificar horarios"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`¿Estás seguro de eliminar el feriado "${f.nombre}"?`)) {
                                  eliminarFeriado(f.id);
                                }
                              }}
                              className="p-1.5 text-rose-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer border-none bg-transparent"
                              title="Eliminar feriado"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* FOOTER DEL LISTADO */}
            <div className="px-4 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:p-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-2 text-[11px] text-slate-500 shrink-0">
              <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap min-w-0">
                <span className="font-semibold">{filteredFeriados.length} feriados ({selectedYear})</span>
                <span className="hidden sm:inline">•</span>
                <span className="text-emerald-700 font-bold">{filteredFeriados.filter(f => f.activo).length} activos</span>
                <span className="hidden sm:inline">•</span>
                <span className="hidden sm:inline text-amber-700 font-bold">{filteredFeriados.filter(f => f.activo && !f.cerrado).length} con horario especial</span>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 sm:py-1.5 rounded-xl bg-slate-900 hover:bg-black text-white font-bold text-xs transition-all cursor-pointer border-none shrink-0"
              >
                Listo
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
};
