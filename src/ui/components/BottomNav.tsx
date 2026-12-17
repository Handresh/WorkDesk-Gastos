import React from 'react';
import { Banknote, LayoutDashboard, Receipt, Settings2 } from 'lucide-react';
import { useGastos, type GastosTab } from '@/state/GastosContext';

const ITEMS: { id: GastosTab; label: string; icon: React.ReactNode }[] = [
  { id: 'summary', label: 'Resumen', icon: <LayoutDashboard className="h-4 w-4" /> },
  { id: 'expenses', label: 'Gastos', icon: <Receipt className="h-4 w-4" /> },
  { id: 'advances', label: 'Abonos', icon: <Banknote className="h-4 w-4" /> },
  { id: 'settings', label: 'Ajustes', icon: <Settings2 className="h-4 w-4" /> },
];

export const BottomNav: React.FC = () => {
  const { activeTab, setActiveTab } = useGastos();

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-black/10 bg-white/90 px-2 py-1.5 backdrop-blur-lg">
      <div className="mx-auto flex max-w-4xl items-center justify-around">
        {ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1 text-[11px] font-medium transition ${
                active ? 'text-[#0D9488]' : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
