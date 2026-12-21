import React, { useState } from 'react';
import { GastosProvider, useGastos } from '@/state/GastosContext';
import { AdvanceModal } from '@/ui/components/AdvanceModal';
import { AppHeader } from '@/ui/components/AppHeader';
import { BottomNav } from '@/ui/components/BottomNav';
import { ManualExpenseModal } from '@/ui/components/ManualExpenseModal';
import { ReceiptScannerModal } from '@/ui/components/ReceiptScannerModal';
import { ToastContainer } from '@/ui/components/ToastContainer';
import { UpdateBanner } from '@/ui/components/UpdateBanner';
import { AdvancesTab } from '@/ui/pages/AdvancesTab';
import { ExpensesTab } from '@/ui/pages/ExpensesTab';
import { LoginPage } from '@/ui/pages/LoginPage';
import { SettingsTab } from '@/ui/pages/SettingsTab';
import { SummaryTab } from '@/ui/pages/SummaryTab';

const GastosShell: React.FC = () => {
  const { loading, currentUser, activeTab, isLogisticsMode } = useGastos();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [advanceOpen, setAdvanceOpen] = useState(false);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F5F7]">
        <div className="mac-surface px-6 py-4 text-sm font-medium text-[#6E6E73]">
          Cargando WorkDesk Gastos…
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <>
        <LoginPage />
        <ToastContainer />
        <UpdateBanner />
      </>
    );
  }

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#F5F5F7] pb-20">
      <AppHeader />
      <main className="mx-auto w-full max-w-2xl px-4 pt-4 pb-24 sm:px-6">
        {activeTab === 'summary' && (
          <SummaryTab
            onOpenScanner={() => setScannerOpen(true)}
            onOpenManual={() => setManualOpen(true)}
            onOpenAdvance={() => setAdvanceOpen(true)}
          />
        )}
        {activeTab === 'expenses' && (
          <ExpensesTab
            onOpenScanner={() => setScannerOpen(true)}
            onOpenManual={() => setManualOpen(true)}
          />
        )}
        {activeTab === 'advances' &&
          (isLogisticsMode ? (
            <SummaryTab
              onOpenScanner={() => setScannerOpen(true)}
              onOpenManual={() => setManualOpen(true)}
              onOpenAdvance={() => setAdvanceOpen(true)}
            />
          ) : (
            <AdvancesTab onOpenAdvance={() => setAdvanceOpen(true)} />
          ))}
        {activeTab === 'settings' && <SettingsTab />}
      </main>
      <BottomNav />
      <ReceiptScannerModal open={scannerOpen} onClose={() => setScannerOpen(false)} />
      <ManualExpenseModal open={manualOpen} onClose={() => setManualOpen(false)} />
      {!isLogisticsMode && (
        <AdvanceModal open={advanceOpen} onClose={() => setAdvanceOpen(false)} />
      )}
      <ToastContainer />
      <UpdateBanner />
    </div>
  );
};

export function App() {
  return (
    <GastosProvider>
      <GastosShell />
    </GastosProvider>
  );
}

export default App;
