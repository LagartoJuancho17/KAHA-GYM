import React from 'react';
import { Novedad } from '../../types';
import { Megaphone, Calendar, User, Star, Edit3, Trash2, Mail } from 'lucide-react';

interface NovedadesListProps {
  filteredNovedades: Novedad[];
  onEdit: (nov: Novedad) => void;
  onDelete: (id: string) => void;
  onToggleDestacada: (nov: Novedad) => void;
  onSendEmail: (nov: Novedad) => void;
  filterCategory: string;
}

export const NovedadesList: React.FC<NovedadesListProps> = ({
  filteredNovedades,
  onEdit,
  onDelete,
  onToggleDestacada,
  onSendEmail,
  filterCategory
}) => {

  const getCategoryTheme = (category: Novedad['categoria']) => {
    switch (category) {
      case 'ARANCELES':
        return {
          bg: 'bg-[#edf7f2] text-[#0d3324] border-[#165239]/25',
          dot: 'bg-[#165239]',
          label: 'Aranceles y Pagos'
        };
      case 'TURNOS':
        return {
          bg: 'bg-[#e8f4ee] text-[#124430] border-[#165239]/25',
          dot: 'bg-[#1f7a55]',
          label: 'Horarios y Turnos'
        };
      case 'EVENTOS':
        return {
          bg: 'bg-[#fbf6ea] text-[#7c5611] border-[#d4a23e]/40',
          dot: 'bg-[#d4a23e]',
          label: 'Talleres y Eventos'
        };
      default:
        return {
          bg: 'bg-[#fdf2f3] text-[#8f1320] border-[#b81d2c]/25',
          dot: 'bg-[#b81d2c]',
          label: 'Información General'
        };
    }
  };

  if (filteredNovedades.length === 0) {
    return (
      <div className="text-center py-16 bg-white border border-[#e6e3d8] rounded-3xl p-8 max-w-md mx-auto font-sans">
        <div className="mx-auto w-12 h-12 bg-[#fbf9f3] border border-[#e6e3d8] text-[#165239] rounded-xl flex items-center justify-center mb-3">
          <Megaphone className="w-6 h-6" />
        </div>
        <h3 className="text-[#0d3324] font-sans font-bold text-sm">No hay novedades registradas</h3>
        <p className="text-slate-400 font-sans text-xs mt-1">
          {filterCategory === 'TODAS' 
            ? 'Publica una novedad para mantener informados a tus socios del gimnasio.' 
            : `No existen novedades publicadas bajo la categoría "${filterCategory}".`}
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 font-sans">
      {filteredNovedades.map((nov) => {
        const theme = getCategoryTheme(nov.categoria);
        return (
          <div 
            key={nov.id} 
            className={`bg-white border rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-sm relative overflow-hidden transition-all hover:shadow-md ${
              nov.destacado ? 'border-[#d4a23e]/60 ring-2 ring-[#d4a23e]/15' : 'border-[#e6e3d8]'
            }`}
          >
            {nov.destacado && (
              <div className="absolute top-0 right-0 bg-[#b81d2c] text-[#f8e6b0] px-2.5 py-0.5 rounded-bl-xl text-[9px] font-black uppercase tracking-widest flex items-center gap-1 font-mono">
                <Star className="w-2.5 h-2.5 fill-[#f3c65f] text-[#f3c65f]" />
                Destacado
              </div>
            )}

            {/* TOP CARTELES */}
            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <span className={`px-2 py-0.5 border rounded-md text-[9px] font-black uppercase tracking-wider font-mono ${theme.bg}`}>
                  {theme.label}
                </span>
                <span className="text-[10px] text-slate-400 font-mono flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  {nov.fecha}
                </span>
              </div>

              <h3 className="font-display font-bold text-[#0d3324] leading-snug tracking-tight text-sm md:text-base">
                {nov.titulo}
              </h3>

              <p className="text-slate-600 text-xs font-sans whitespace-pre-line leading-relaxed">
                {nov.contenido}
              </p>
            </div>

            {/* BOTTOM ACCIONES */}
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between mt-auto">
              <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-sans">
                <User className="w-3.5 h-3.5" />
                <span className="font-medium truncate max-w-[110px]">{nov.creado_por.split('@')[0]}</span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => onToggleDestacada(nov)}
                  title={nov.destacado ? 'Quitar destacado' : 'Marcar destaque importante'}
                  className={`p-1.5 rounded-lg border transition-all cursor-pointer bg-transparent ${
                    nov.destacado 
                      ? 'bg-amber-50 border-amber-200 text-amber-600 hover:bg-amber-100' 
                      : 'bg-white border-slate-200 text-slate-400 hover:text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Star className={`w-4 h-4 ${nov.destacado ? 'fill-amber-500' : ''}`} />
                </button>

                <button
                  onClick={() => onSendEmail(nov)}
                  title="Enviar por correo electrónico a los socios"
                  className="p-1.5 bg-white border border-slate-200 rounded-lg text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 hover:border-emerald-300 transition-all cursor-pointer"
                >
                  <Mail className="w-4 h-4 text-emerald-600" />
                </button>

                <button
                  onClick={() => onEdit(nov)}
                  title="Editar contenido"
                  className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-50 hover:border-slate-300 transition-all cursor-pointer"
                >
                  <Edit3 className="w-4 h-4" />
                </button>

                <button
                  onClick={() => onDelete(nov.id)}
                  title="Remover circular"
                  className="p-1.5 bg-white border border-slate-200 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 hover:border-rose-300 transition-all cursor-pointer"
                >
                  <Trash2 className="w-4 h-4 text-rose-500" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
