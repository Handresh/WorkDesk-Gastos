import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { GastosSyncScope } from '@/domain/realtimeScopes';
import { SESSION_EXPIRED_MESSAGE } from '@/domain/sessionHelpers';
import {
  LOGISTICS_TARGET_ID,
  type AppEnvironment,
  type DataMode,
  type FieldExpenseInput,
  type FieldProject,
  type FieldSnapshot,
  type LogisticsPurchaseInput,
  type Profile,
  type RealtimeStatus,
} from '@/domain/types';
import type { GastosRepository } from '@/infrastructure/GastosRepository';
import {
  getCachedGastosRepository,
  loadGastosRepository,
} from '@/infrastructure/repositoryFactory';

export type GastosTab = 'summary' | 'expenses' | 'advances' | 'settings';

export interface ToastMessage {
  id: string;
  title: string;
  tone: 'info' | 'success' | 'error';
}

interface GastosContextValue {
  environment: AppEnvironment;
  mode: DataMode;
  loading: boolean;
  realtimeStatus: RealtimeStatus;
  currentUser: Profile | null;
  snapshot: FieldSnapshot | null;
  activeProjectId: string;
  setActiveProjectId: (projectId: string) => void;
  activeProject: FieldProject | null;
  isLogisticsMode: boolean;
  activeTab: GastosTab;
  setActiveTab: (tab: GastosTab) => void;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  notify: (title: string, tone?: ToastMessage['tone']) => void;
  refreshData: (silent?: boolean) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  authNotice: string | null;
  clearAuthNotice: () => void;
  switchDemoUser: (userId: string) => Promise<void>;
  resetDemoData: () => Promise<void>;
  addExpenses: (inputs: FieldExpenseInput[]) => Promise<void>;
  deleteExpense: (expenseId: string) => Promise<void>;
  addLogisticsPurchases: (inputs: LogisticsPurchaseInput[]) => Promise<void>;
  deleteLogisticsPurchase: (purchaseId: string) => Promise<void>;
  uploadReceiptImage: (dataUrl: string, prefix?: 'exp') => Promise<string>;
  deleteReceiptImage: (receiptPath: string) => Promise<void>;
  getReceiptImageUrl: (receiptPath: string) => Promise<string | null>;
}

const ACTIVE_PROJ_KEY = 'workdesk_gastos_active_project_v1';
const GastosContext = createContext<GastosContextValue | null>(null);

const GastosProviderInner: React.FC<{
  repo: GastosRepository;
  children: React.ReactNode;
}> = ({ repo, children }) => {

  const [loading, setLoading] = useState(true);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'live',
  );
  const [currentUser, setCurrentUser] = useState<Profile | null>(null);
  const [snapshot, setSnapshot] = useState<FieldSnapshot | null>(null);
  const [activeProjectId, setActiveProjectIdState] = useState<string>(() =>
    typeof localStorage !== 'undefined' ? localStorage.getItem(ACTIVE_PROJ_KEY) ?? '' : '',
  );
  const [activeTab, setActiveTab] = useState<GastosTab>('summary');
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const currentUserRef = useRef<Profile | null>(null);
  currentUserRef.current = currentUser;
  const syncInFlightRef = useRef(false);
  const pendingFullRef = useRef(false);
  const pendingAuthRef = useRef(false);
  const pendingScopesRef = useRef<Set<GastosSyncScope>>(new Set());

  const clearAuthNotice = useCallback(() => {
    setAuthNotice(null);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback(
    (title: string, tone: ToastMessage['tone'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, tone }]);
      setTimeout(() => dismissToast(id), 4000);
    },
    [dismissToast],
  );

  const setActiveProjectId = useCallback((projectId: string) => {
    setActiveProjectIdState(projectId);
    if (projectId === LOGISTICS_TARGET_ID) {
      setActiveTab((prev) => (prev === 'advances' ? 'summary' : prev));
    }
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(ACTIVE_PROJ_KEY, projectId);
    }
  }, []);

  const syncForUser = useCallback(
    async (user: Profile | null, scopes?: GastosSyncScope[]) => {
      if (!user) {
        setSnapshot(null);
        return;
      }
      const next =
        scopes && scopes.length > 0 && repo.getPartialSnapshot
          ? await repo.getPartialSnapshot(scopes, user)
          : await repo.getSnapshot(user);
      setSnapshot(next);
      setActiveProjectIdState((prev) => {
        if (prev === LOGISTICS_TARGET_ID) return prev;
        if (prev && next.projects.some((p) => p.id === prev)) return prev;
        const firstId = next.projects[0]?.id ?? LOGISTICS_TARGET_ID;
        if (firstId && typeof localStorage !== 'undefined') {
          localStorage.setItem(ACTIVE_PROJ_KEY, firstId);
        }
        return firstId;
      });
    },
    [repo],
  );

  const refreshData = useCallback(
    async (
      silent = false,
      options?: { scopes?: GastosSyncScope[]; checkAuth?: boolean },
    ) => {
      const requestedScopes = options?.scopes;
      const requestedAuth = options?.checkAuth ?? true;

      if (syncInFlightRef.current) {
        if (requestedAuth) pendingAuthRef.current = true;
        if (!requestedScopes || requestedScopes.length === 0) {
          pendingFullRef.current = true;
        } else {
          for (const s of requestedScopes) {
            pendingScopesRef.current.add(s);
          }
        }
        return;
      }

      syncInFlightRef.current = true;
      let currentScopes = requestedScopes;
      let currentCheckAuth = requestedAuth;

      try {
        while (true) {
          if (!silent) setRealtimeStatus('syncing');

          let user = currentUserRef.current;
          if (currentCheckAuth || !user) {
            user = await repo.getCurrentUser();
            currentUserRef.current = user;
            setCurrentUser(user);
            if (!user) {
              const notice = repo.consumeAuthNotice?.();
              if (notice) {
                setAuthNotice(notice);
                notify(notice, 'info');
              }
            }
          }

          await syncForUser(user, currentScopes);
          setRealtimeStatus('live');

          const hasPending =
            pendingFullRef.current ||
            pendingAuthRef.current ||
            pendingScopesRef.current.size > 0;
          if (!hasPending) break;

          currentCheckAuth = pendingAuthRef.current;
          currentScopes = pendingFullRef.current
            ? undefined
            : Array.from(pendingScopesRef.current);
          pendingFullRef.current = false;
          pendingAuthRef.current = false;
          pendingScopesRef.current.clear();
        }
      } catch (err) {
        setRealtimeStatus('offline');
        if (!silent) {
          notify(err instanceof Error ? err.message : 'Error sincronizando datos', 'error');
        }
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [notify, repo, syncForUser],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const user = await repo.getCurrentUser();
        if (!active) return;
        setCurrentUser(user);
        if (!user) {
          const notice = repo.consumeAuthNotice?.();
          if (notice) {
            setAuthNotice(notice);
          }
        }
        await syncForUser(user);
      } catch (err) {
        if (active) {
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setRealtimeStatus('offline');
          }
          notify(err instanceof Error ? err.message : 'Error cargando la app', 'error');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [notify, repo, syncForUser]);

  const currentUserId = currentUser?.id;

  useEffect(() => {
    if (!currentUserId) return;

    const unsubscribe = repo.subscribe((event) => {
      void refreshData(true, {
        scopes: event.scopes,
        checkAuth: Boolean(event.requiresAuthCheck),
      });
    });

    const handleSessionInvalidated = () => {
      if (!currentUserRef.current) return;
      currentUserRef.current = null;
      setCurrentUser(null);
      setSnapshot(null);
      const notice = repo.consumeAuthNotice?.() ?? SESSION_EXPIRED_MESSAGE;
      setAuthNotice(notice);
      notify(notice, 'info');
    };

    const checkInactivity = async (): Promise<boolean> => {
      if (repo.mode !== 'supabase' || !repo.checkSessionInactivity) return true;
      const stillActive = await repo.checkSessionInactivity();
      if (!stillActive) {
        handleSessionInvalidated();
      }
      return stillActive;
    };

    const handleActivity = () => {
      repo.recordUserActivity?.(handleSessionInvalidated);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void (async () => {
          const active = await checkInactivity();
          if (!active) return;
          if (typeof navigator !== 'undefined' && !navigator.onLine) {
            setRealtimeStatus('offline');
            return;
          }
          void refreshData(true);
        })();
      }
    };
    const handleFocus = () => {
      void checkInactivity();
    };
    const handleOnline = () => {
      void refreshData(true);
    };
    const handleOffline = () => {
      setRealtimeStatus('offline');
    };

    const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const;
    if (repo.mode === 'supabase') {
      for (const evt of activityEvents) {
        window.addEventListener(evt, handleActivity, { passive: true });
      }
    }
    const inactivityTimer =
      repo.mode === 'supabase'
        ? window.setInterval(() => {
            void checkInactivity();
          }, 60_000)
        : undefined;

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      unsubscribe();
      if (inactivityTimer !== undefined) {
        window.clearInterval(inactivityTimer);
      }
      if (repo.mode === 'supabase') {
        for (const evt of activityEvents) {
          window.removeEventListener(evt, handleActivity);
        }
      }
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [currentUserId, refreshData, repo]);

  const runAction = useCallback(
    async (
      action: () => Promise<void>,
      successMessage?: string,
      scopes?: GastosSyncScope[],
    ) => {
      try {
        setRealtimeStatus('syncing');
        await action();
        if (scopes && scopes.length > 0 && currentUserRef.current) {
          await syncForUser(currentUserRef.current, scopes);
        } else {
          const user = await repo.getCurrentUser();
          currentUserRef.current = user;
          setCurrentUser(user);
          if (!user) {
            const notice = repo.consumeAuthNotice?.();
            if (notice) {
              setAuthNotice(notice);
              notify(notice, 'info');
            }
          }
          await syncForUser(user);
        }
        setRealtimeStatus('live');
        if (successMessage) notify(successMessage, 'success');
      } catch (err) {
        setRealtimeStatus(
          typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'live',
        );
        notify(err instanceof Error ? err.message : 'No se pudo completar la acción.', 'error');
        throw err;
      }
    },
    [notify, repo, syncForUser],
  );

  const isLogisticsMode = activeProjectId === LOGISTICS_TARGET_ID;

  const activeProject = useMemo(() => {
    if (!snapshot || isLogisticsMode) return null;
    return snapshot.projects.find((p) => p.id === activeProjectId) ?? snapshot.projects[0] ?? null;
  }, [activeProjectId, isLogisticsMode, snapshot]);

  const value: GastosContextValue = {
    environment: repo.environment,
    mode: repo.mode,
    loading,
    realtimeStatus,
    currentUser,
    snapshot,
    activeProjectId: isLogisticsMode ? LOGISTICS_TARGET_ID : activeProject?.id ?? LOGISTICS_TARGET_ID,
    setActiveProjectId,
    activeProject,
    isLogisticsMode,
    activeTab,
    setActiveTab,
    toasts,
    dismissToast,
    notify,
    refreshData,
    signIn: (email, password) => {
      setAuthNotice(null);
      return runAction(async () => {
        const user = await repo.signIn(email, password);
        setCurrentUser(user);
      }, 'Sesión iniciada');
    },
    signOut: async () => {
      await repo.signOut();
      setCurrentUser(null);
      setSnapshot(null);
      setActiveTab('summary');
    },
    authNotice,
    clearAuthNotice,
    switchDemoUser: async (userId) => {
      if (!repo.switchDemoUser) return;
      await runAction(async () => {
        const nextUser = await repo.switchDemoUser!(userId);
        setCurrentUser(nextUser);
      }, 'Cuenta de prueba cambiada');
    },
    resetDemoData: async () => {
      if (!repo.resetDemoData) return;
      await runAction(async () => {
        await repo.resetDemoData!();
      }, 'Datos de prueba restablecidos');
    },
    addExpenses: (inputs) =>
      runAction(async () => {
        await repo.addExpenses(inputs);
      }, `${inputs.length} gasto(s) guardado(s)`, ['expenses']),
    deleteExpense: (expenseId) =>
      runAction(async () => {
        await repo.deleteExpense(expenseId);
      }, 'Gasto eliminado', ['expenses']),
    addLogisticsPurchases: (inputs) =>
      runAction(async () => {
        await repo.addLogisticsPurchases(inputs);
      }, `${inputs.length} compra(s) ingresada(s) a Logística`, ['logistics']),
    deleteLogisticsPurchase: (purchaseId) =>
      runAction(async () => {
        await repo.deleteLogisticsPurchase(purchaseId);
      }, 'Compra eliminada y descontada del stock', ['logistics']),
    uploadReceiptImage: (dataUrl, prefix) => repo.uploadReceiptImage(dataUrl, prefix),
    deleteReceiptImage: (receiptPath) =>
      repo.deleteReceiptImage ? repo.deleteReceiptImage(receiptPath) : Promise.resolve(),
    getReceiptImageUrl: (receiptPath) => repo.getReceiptImageUrl(receiptPath),
  };

  return <GastosContext.Provider value={value}>{children}</GastosContext.Provider>;
};

export const GastosProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [repo, setRepo] = useState<GastosRepository | null>(() => getCachedGastosRepository());
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    if (repo) return;
    let active = true;
    loadGastosRepository()
      .then((loaded) => {
        if (active) setRepo(loaded);
      })
      .catch((err) => {
        if (active) {
          setInitError(err instanceof Error ? err.message : 'Error inicializando la app.');
        }
      });
    return () => {
      active = false;
    };
  }, [repo]);

  if (initError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F5F7] p-4">
        <div className="mac-surface px-6 py-4 text-sm font-medium text-[#C92A22]">
          {initError}
        </div>
      </div>
    );
  }

  if (!repo) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F5F5F7]">
        <div className="mac-surface px-6 py-4 text-sm font-medium text-[#6E6E73]">
          Cargando WorkDesk Gastos…
        </div>
      </div>
    );
  }

  return <GastosProviderInner repo={repo}>{children}</GastosProviderInner>;
};

export function useGastos(): GastosContextValue {
  const ctx = useContext(GastosContext);
  if (!ctx) throw new Error('useGastos debe usarse dentro de GastosProvider');
  return ctx;
}
