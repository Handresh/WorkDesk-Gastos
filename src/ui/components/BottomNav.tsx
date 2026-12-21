import React from 'react';
import { CreditCard, LayoutGrid, ReceiptText, SlidersHorizontal } from 'lucide-react';
import { useGastos, type GastosTab } from '@/state/GastosContext';

const ITEMS: { id: GastosTab; label: string; icon: React.ReactNode }[] = [
  { id: 'summary', label: 'Resumen', icon: <LayoutGrid className="h-4 w-4" /> },
  { id: 'expenses', label: 'Gastos', icon: <ReceiptText className="h-4 w-4" /> },
  { id: 'advances', label: 'Abonos', icon: <CreditCard className="h-4 w-4" /> },
  { id: 'settings', label: 'Ajustes', icon: <SlidersHorizontal className="h-4 w-4" /> },
];

export const BottomNav: React.FC = () => {
  const { activeTab, setActiveTab, isLogisticsMode } = useGastos();
  const visibleItems = ITEMS.filter((item) => !(isLogisticsMode && item.id === 'advances')).map(
    (item) =>
      isLogisticsMode && item.id === 'expenses' ? { ...item, label: 'Compras' } : item,
  );

  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-black/10 bg-white/90 px-2 py-1.5 backdrop-blur-lg">
      <div className="mx-auto flex max-w-2xl items-center justify-around">
        {visibleItems.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-1 flex-col items-center gap-0.5 rounded-xl py-1 text-[11px] transition ${
                active
                  ? 'font-semibold text-[#007AFF]'
                  : 'font-medium text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <span
                className={`flex items-center justify-center rounded-full px-3.5 py-1 transition ${
                  active ? 'bg-[#007AFF]/12 text-[#007AFF]' : ''
                }`}
              >
                {item.icon}
              </span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
