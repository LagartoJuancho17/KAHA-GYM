import React, { useState, useMemo } from 'react';
import { useGym } from '../../GymContext';
import { Novedad } from '../../types';
import { Megaphone, Plus, Check, Search } from 'lucide-react';
import { NovedadFormModal } from './NovedadFormModal';
import { NovedadesList } from './NovedadesList';
import { NovedadEmailModal } from './NovedadEmailModal';

export const NovedadesCRUD: React.FC = () => {
  const { novedades, updateNovedad, deleteNovedad } = useGym();
  
  // States
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingNovedad, setEditingNovedad] = useState<Novedad | null>(null);
  const [emailNovedad, setEmailNovedad] = useState<Novedad | null>(null);
  const [filterCategory, setFilterCategory] = useState<string>('TODAS');

  const [buscarText, setBuscarText] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const openAddModal = () => {
    setEditingNovedad(null);
    setIsModalOpen(true);
  };

  const openEditModal = (nov: Novedad) => {
    setEditingNovedad(nov);
    setIsModalOpen(true);
  };

  const handleShowSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  const handleDelete = (id: string) => {
    if (confirm('¿Estás seguro de que deseas eliminar esta novedad? Los socios ya no podrán verla.')) {
      deleteNovedad(id);
      handleShowSuccess('Novedad eliminada de la cartelera.');
    }
  };

  const handleToggleDestacada = (nov: Novedad) => {
    updateNovedad(nov.id, { destacado: !nov.destacado });
  };

  // Category counts
  // Category counts (solo novedades públicas del gimnasio)
  const novedadesPublicas = useMemo(() => {
    return novedades.filter(n => !n.socio_id && !n.titulo.includes('Gracias por tu pago'));
  }, [novedades]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { TODAS: novedadesPublicas.length };
    novedadesPublicas.forEach(n => {
      counts[n.categoria] = (counts[n.categoria] || 0) + 1;
    });
    return counts;
  }, [novedadesPublicas]);

  const filteredNovedades = useMemo(() => {
    return novedadesPublicas
      .filter(n => {
        if (filterCategory !== 'TODAS' && n.categoria !== filterCategory) return false;
        if (buscarText.trim()) {
          const q = buscarText.toLowerCase();
          return n.titulo.toLowerCase().includes(q) || n.contenido.toLowerCase().includes(q);
        }
        return true;
      })
      .sort((a, b) => {
        if (a.destacado && !b.destacado) return -1;
        if (!a.destacado && b.destacado) return 1;
        return b.fecha.localeCompare(a.fecha);
      });
  }, [novedades, filterCategory, buscarText]);

  return (
    <div className="space-y-6 p-3 sm:p-6 max-w-7xl mx-auto overflow-x-hidden" id="novedades-crud-tab-panel">
      
      {/* HEADER */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold tracking-tight text-[#0d3324] flex items-center gap-2">
            <Megaphone className="w-6 h-6 text-[#b81d2c]" />
            Cartelera de Novedades y Circulares
          </h2>
          <p className="text-slate-500 font-sans text-sm">
            Publica avisos urgentes, actualizaciones tarifarias y comunicados generales · <span className="text-[#b81d2c] font-semibold">Edición Fiestas 🎄</span>
          </p>
        </div>

        <button
          onClick={openAddModal}
          className="bg-[#0d3324] hover:bg-[#165239] text-white px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all shadow-sm cursor-pointer hover:scale-101 border border-[#d4a23e]/35"
        >
          <Plus className="w-4.5 h-4.5 text-[#f3c65f]" />
          Publicar Novedad
        </button>
      </div>

      {/* SUCCESS NOTIFICATION */}
      {successMsg && (
        <div className="p-3.5 bg-[#edf7f2] text-[#0d3324] border border-[#165239]/25 rounded-xl text-xs flex items-center gap-2 font-sans">
          <Check className="w-4 h-4 text-[#165239]" />
          {successMsg}
        </div>
      )}

      {/* FILTER & SEARCH BAR */}
      <div className="flex flex-col md:flex-row gap-3 justify-between items-start md:items-center pb-2 border-b border-[#e6e3d8]">
        <div className="flex flex-wrap gap-2">
          {(['TODAS', 'ARANCELES', 'TURNOS', 'INFORMACION', 'EVENTOS'] as const).map((cat) => (
            <button
              key={cat}
              onClick={() => setFilterCategory(cat)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
                filterCategory === cat 
                  ? 'bg-[#0d3324] text-[#f8e6b0] font-bold border border-[#0d3324] shadow-2xs' 
                  : 'bg-white hover:bg-[#fbf9f3] text-[#0d3324] border border-[#e6e3d8]'
              }`}
            >
              <span>{cat === 'TODAS' ? 'Todas' : cat}</span>
              <span className={`text-[10px] font-mono px-1.5 py-0.2 rounded-full ${
                filterCategory === cat ? 'bg-[#f3c65f]/25 text-[#f3c65f]' : 'bg-[#f4f1e6] text-[#165239]'
              }`}>
                {categoryCounts[cat] || 0}
              </span>
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-4 h-4 text-[#165239]/60 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Buscar avisos..."
            value={buscarText}
            onChange={(e) => setBuscarText(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 bg-white border border-[#e6e3d8] rounded-xl text-xs font-sans focus:outline-none focus:border-[#165239] transition-all"
          />
        </div>
      </div>

      {/* NOVEDADES CARTELERA GRID */}
      <NovedadesList
        filteredNovedades={filteredNovedades}
        onEdit={openEditModal}
        onDelete={handleDelete}
        onToggleDestacada={handleToggleDestacada}
        onSendEmail={(nov) => setEmailNovedad(nov)}
        filterCategory={filterCategory}
      />

      {/* FORM MODAL PANEL */}
      <NovedadFormModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        editingNovedad={editingNovedad}
        onSuccess={handleShowSuccess}
      />

      {/* EMAIL MODAL PANEL */}
      <NovedadEmailModal
        isOpen={!!emailNovedad}
        onClose={() => setEmailNovedad(null)}
        novedad={emailNovedad}
        onSuccess={handleShowSuccess}
      />

    </div>
  );
};
