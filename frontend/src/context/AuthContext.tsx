import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { BranchName, Role, StaffSessionInfo } from '../types/laundry';

export interface UserAccount {
  id: string;
  name: string;
  role: Role;
  assignedBranch: BranchName | 'All Branches' | 'Unassigned';
  email: string;
}

export interface AccountUpsertPayload {
  name: string;
  email: string;
  password?: string;
  role: Role;
  assignedBranch: BranchName | 'All Branches' | 'Unassigned';
}

interface OfflineAccountSeed extends UserAccount {
  password: string;
}

// Default staff & owner allocations matching LaundryLab's existing credentials
const DEFAULT_ACCOUNTS_WITH_PASSWORDS: OfflineAccountSeed[] = [
  { id: 'usr-absa', name: 'Nokulunga', role: 'Operator', assignedBranch: 'Absa Towers', email: 'towers@laundrylab.com', password: 'Towers@2026' },
  { id: 'usr-encore', name: 'Smiso', role: 'Operator', assignedBranch: 'The Encore', email: 'encore@laundrylab.com', password: 'Encore@2026' },
  { id: 'usr-zuri', name: 'Ntombi', role: 'Operator', assignedBranch: 'Zuri', email: 'zuri@laundrylab.com', password: 'Zuri@2026' },
  { id: 'usr-nala', name: 'Nokulunga', role: 'Operator', assignedBranch: 'Nala', email: 'nala@laundrylab.com', password: 'Nala@2026' },
  { id: 'usr-anthem', name: 'Unassigned', role: 'Operator', assignedBranch: 'The Anthem', email: 'anthem@laundrylab.com', password: 'Anthem@2026' },
  { id: 'usr-benchmark', name: 'Olga', role: 'Operator', assignedBranch: 'The Benchmark', email: 'benchmark@laundrylab.com', password: 'Benchmark@2026' },
  { id: 'usr-admin', name: 'Mpho (Owner)', role: 'Owner', assignedBranch: 'All Branches', email: 'mpho@laundylab.com', password: 'Mpho@2026' },
];

const DEFAULT_PUBLIC_ACCOUNTS: UserAccount[] = DEFAULT_ACCOUNTS_WITH_PASSWORDS.map(
  ({ password: _pw, ...acc }) => acc
);

const ACCOUNTS_CACHE_KEY = 'laundrylab_accounts_cache_v1';

function loadInitialAccounts(): UserAccount[] {
  try {
    const raw = localStorage.getItem(ACCOUNTS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage read failure
  }
  return DEFAULT_PUBLIC_ACCOUNTS;
}

export interface LoginResult {
  success: boolean;
  user?: UserAccount;
  error?: string;
  isLocked?: boolean;
}

export interface ActionResult<T = UserAccount> {
  success: boolean;
  error?: string;
  account?: T;
}

interface AuthContextType {
  currentUser: UserAccount | null;
  sessionToken: string | null;
  accounts: UserAccount[];
  activeSessions: StaffSessionInfo[];
  accountsLoading: boolean;
  accountsError: string | null;
  login: (email: string, password?: string) => Promise<LoginResult>;
  logout: () => void;
  forceUnlockBranch: (email: string) => Promise<boolean>;
  refreshAccounts: () => Promise<void>;
  createAccount: (payload: AccountUpsertPayload) => Promise<ActionResult>;
  updateAccount: (accountId: string, payload: Partial<AccountUpsertPayload>) => Promise<ActionResult>;
  deleteAccount: (accountId: string) => Promise<{ success: boolean; error?: string }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function getDeviceDescription(): string {
  const ua = navigator.userAgent;
  let device = "Browser Client";
  if (/iPad|iPhone|iPod/.test(ua)) device = "Apple iOS Device";
  else if (/Android/.test(ua)) device = "Android Device";
  else if (/Macintosh/.test(ua)) device = "macOS Workstation";
  else if (/Windows/.test(ua)) device = "Windows Counter PC";
  return device;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(() => {
    const saved = localStorage.getItem('laundrylab_auth_user_v4');
    return saved ? JSON.parse(saved) : null;
  });

  const [sessionToken, setSessionToken] = useState<string | null>(() => {
    return localStorage.getItem('laundrylab_session_token_v4') || null;
  });

  const [accounts, setAccounts] = useState<UserAccount[]>(loadInitialAccounts);
  const [activeSessions, setActiveSessions] = useState<StaffSessionInfo[]>([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountsError, setAccountsError] = useState<string | null>(null);

  const persistAccountsCache = useCallback((nextAccounts: UserAccount[]) => {
    try {
      localStorage.setItem(ACCOUNTS_CACHE_KEY, JSON.stringify(nextAccounts));
    } catch {
      // Ignore storage write failure
    }
  }, []);

  const getOwnerHeaders = useCallback((): Record<string, string> => ({
    'Content-Type': 'application/json',
    'X-User-Email': currentUser?.email || '',
    'X-Session-Token': sessionToken || '',
  }), [currentUser?.email, sessionToken]);

  useEffect(() => {
    if (currentUser && sessionToken) {
      localStorage.setItem('laundrylab_auth_user_v4', JSON.stringify(currentUser));
      localStorage.setItem('laundrylab_session_token_v4', sessionToken);
    } else {
      localStorage.removeItem('laundrylab_auth_user_v4');
      localStorage.removeItem('laundrylab_session_token_v4');
      setActiveSessions([]);
      setAccountsError(null);
    }
  }, [currentUser, sessionToken]);

  const refreshAccounts = useCallback(async () => {
    if (!currentUser || currentUser.role !== 'Owner' || !sessionToken) return;
    setAccountsLoading(true);
    setAccountsError(null);
    try {
      const headers = getOwnerHeaders();
      const [accRes, sessRes] = await Promise.all([
        fetch('/api/accounts', { headers }),
        fetch('/api/auth/sessions', { headers }),
      ]);

      if (!accRes.ok) {
        const errData = await accRes.json().catch(() => ({}));
        setAccounts(prev => (prev.length > 0 ? prev : loadInitialAccounts()));
        setAccountsError(
          errData.detail
            ? `${errData.detail} (Showing saved branch allocations.)`
            : 'Showing default branch allocations — server sync unavailable right now.'
        );
        return;
      }

      const accData = await accRes.json();
      if (accData && Array.isArray(accData.accounts) && accData.accounts.length > 0) {
        setAccounts(accData.accounts);
        persistAccountsCache(accData.accounts);
      }

      if (sessRes.ok) {
        const sessData = await sessRes.json();
        if (sessData && Array.isArray(sessData.sessions)) {
          setActiveSessions(sessData.sessions);
        }
      }
    } catch {
      setAccounts(prev => (prev.length > 0 ? prev : loadInitialAccounts()));
      setAccountsError('Offline mode: showing saved branch allocations.');
    } finally {
      setAccountsLoading(false);
    }
  }, [currentUser, sessionToken, getOwnerHeaders, persistAccountsCache]);

  useEffect(() => {
    if (currentUser?.role === 'Owner' && sessionToken) {
      refreshAccounts();
    }
  }, [currentUser?.role, sessionToken, refreshAccounts]);

  // Periodic Heartbeat to maintain active session lock on this device (every 25 seconds)
  useEffect(() => {
    if (!currentUser || !sessionToken || sessionToken === 'offline-local-token') return;

    const interval = setInterval(async () => {
      try {
        const res = await fetch('/api/auth/heartbeat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: currentUser.email, sessionToken })
        });
        if (res.ok) {
          const data = await res.json();
          if (data && data.valid === false) {
            alert('Your session on this device has expired or was unlocked by management.');
            setCurrentUser(null);
            setSessionToken(null);
          }
        }
      } catch {
        // Network blip, will retry next tick
      }
    }, 25000);

    return () => clearInterval(interval);
  }, [currentUser, sessionToken]);

  const login = async (email: string, password?: string): Promise<LoginResult> => {
    const cleanEmail = email.toLowerCase().trim();
    const deviceName = getDeviceDescription();

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password, deviceName })
      });

      if (res.status === 409) {
        const errData = await res.json();
        return {
          success: false,
          isLocked: true,
          error: errData.message || 'This account is currently active on another device.'
        };
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        return {
          success: false,
          error: errData.detail || 'Invalid username/email or password. Please try again.'
        };
      }

      const data = await res.json();
      setCurrentUser(data.user);
      setSessionToken(data.sessionToken);
      return { success: true, user: data.user };
    } catch {
      // Offline fallback check against static seeds only when backend is unreachable
      const found = DEFAULT_ACCOUNTS_WITH_PASSWORDS.find(a => a.email.toLowerCase() === cleanEmail);
      if (found && found.password === password) {
        const { password: _pw, ...safeUser } = found;
        setCurrentUser(safeUser);
        setSessionToken('offline-local-token');
        return { success: true, user: safeUser };
      }
      return { success: false, error: 'Connection failed and invalid credentials.' };
    }
  };

  const logout = () => {
    if (currentUser && sessionToken) {
      fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: currentUser.email, sessionToken })
      }).catch(() => {});
    }
    setCurrentUser(null);
    setSessionToken(null);
  };

  const forceUnlockBranch = async (email: string): Promise<boolean> => {
    try {
      const res = await fetch('/api/auth/admin-force-unlock', {
        method: 'POST',
        headers: getOwnerHeaders(),
        body: JSON.stringify({ email })
      });
      if (res.ok) {
        await refreshAccounts();
      }
      return res.ok;
    } catch {
      return false;
    }
  };

  const createAccount = async (payload: AccountUpsertPayload): Promise<ActionResult> => {
    try {
      const res = await fetch('/api/accounts', {
        method: 'POST',
        headers: getOwnerHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, error: data.detail || 'Failed to create account.' };
      }
      if (data.account) {
        setAccounts(prev => {
          const next = [...prev, data.account];
          persistAccountsCache(next);
          return next;
        });
      } else {
        await refreshAccounts();
      }
      return { success: true, account: data.account };
    } catch {
      return { success: false, error: 'Network error while creating account.' };
    }
  };

  const updateAccount = async (
    accountId: string,
    payload: Partial<AccountUpsertPayload>
  ): Promise<ActionResult> => {
    try {
      const res = await fetch(`/api/accounts/${encodeURIComponent(accountId)}`, {
        method: 'PUT',
        headers: getOwnerHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, error: data.detail || 'Failed to update account.' };
      }
      if (data.account) {
        setAccounts(prev => {
          const next = prev.map(a => (a.id === accountId ? data.account : a));
          persistAccountsCache(next);
          return next;
        });
        if (currentUser && currentUser.id === accountId) {
          setCurrentUser(data.account);
        }
      } else {
        await refreshAccounts();
      }
      return { success: true, account: data.account };
    } catch {
      return { success: false, error: 'Network error while updating account.' };
    }
  };

  const deleteAccount = async (accountId: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await fetch(`/api/accounts/${encodeURIComponent(accountId)}`, {
        method: 'DELETE',
        headers: getOwnerHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return { success: false, error: data.detail || 'Failed to delete account.' };
      }
      setAccounts(prev => {
        const next = prev.filter(a => a.id !== accountId);
        persistAccountsCache(next);
        return next;
      });
      return { success: true };
    } catch {
      return { success: false, error: 'Network error while deleting account.' };
    }
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        sessionToken,
        accounts,
        activeSessions,
        accountsLoading,
        accountsError,
        login,
        logout,
        forceUnlockBranch,
        refreshAccounts,
        createAccount,
        updateAccount,
        deleteAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
