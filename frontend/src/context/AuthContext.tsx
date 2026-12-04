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
  id?: string;
  name: string;
  email: string;
  password?: string;
  role: Role;
  assignedBranch: BranchName | 'All Branches' | 'Unassigned';
}

interface StoredAccountRecord extends UserAccount {
  password?: string;
}

interface PendingAccountOp {
  op: 'create' | 'update' | 'delete';
  accountId: string;
  payload?: Partial<AccountUpsertPayload>;
}

// Default staff & owner allocations matching LaundryLab's existing credentials
const DEFAULT_ACCOUNTS_WITH_PASSWORDS: StoredAccountRecord[] = [
  { id: 'usr-absa', name: 'Nokulunga', role: 'Operator', assignedBranch: 'Absa Towers', email: 'towers@laundrylab.com', password: 'Towers@2026' },
  { id: 'usr-encore', name: 'Smiso', role: 'Operator', assignedBranch: 'The Encore', email: 'encore@laundrylab.com', password: 'Encore@2026' },
  { id: 'usr-zuri', name: 'Ntombi', role: 'Operator', assignedBranch: 'Zuri', email: 'zuri@laundrylab.com', password: 'Zuri@2026' },
  { id: 'usr-nala', name: 'Nokulunga', role: 'Operator', assignedBranch: 'Nala', email: 'nala@laundrylab.com', password: 'Nala@2026' },
  { id: 'usr-anthem', name: 'Unassigned', role: 'Operator', assignedBranch: 'The Anthem', email: 'anthem@laundrylab.com', password: 'Anthem@2026' },
  { id: 'usr-benchmark', name: 'Olga', role: 'Operator', assignedBranch: 'The Benchmark', email: 'benchmark@laundrylab.com', password: 'Benchmark@2026' },
  { id: 'usr-admin', name: 'Mpho (Owner)', role: 'Owner', assignedBranch: 'All Branches', email: 'mpho@laundylab.com', password: 'Mpho@2026' },
];

const ACCOUNTS_CACHE_KEY = 'laundrylab_accounts_cache_v1';
const LOCAL_CREDENTIAL_STORE_KEY = 'laundrylab_staff_accounts_v2';
const PENDING_OPS_KEY = 'laundrylab_pending_account_ops_v1';

function stripPassword(acc: StoredAccountRecord): UserAccount {
  return {
    id: acc.id,
    name: acc.name,
    role: acc.role,
    assignedBranch: acc.assignedBranch,
    email: acc.email,
  };
}

function loadStoredCredentialRecords(): StoredAccountRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_CREDENTIAL_STORE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage read failure
  }
  return DEFAULT_ACCOUNTS_WITH_PASSWORDS.map(a => ({ ...a }));
}

function saveStoredCredentialRecords(records: StoredAccountRecord[]): void {
  try {
    localStorage.setItem(LOCAL_CREDENTIAL_STORE_KEY, JSON.stringify(records));
    localStorage.setItem(ACCOUNTS_CACHE_KEY, JSON.stringify(records.map(stripPassword)));
  } catch {
    // Ignore storage write failure
  }
}

function loadInitialAccounts(): UserAccount[] {
  const localRecords = loadStoredCredentialRecords();
  if (localRecords.length > 0) {
    return localRecords.map(stripPassword);
  }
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
  return DEFAULT_ACCOUNTS_WITH_PASSWORDS.map(stripPassword);
}

function loadPendingOps(): PendingAccountOp[] {
  try {
    const raw = localStorage.getItem(PENDING_OPS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage read failure
  }
  return [];
}

function savePendingOps(ops: PendingAccountOp[]): void {
  try {
    localStorage.setItem(PENDING_OPS_KEY, JSON.stringify(ops));
  } catch {
    // Ignore storage write failure
  }
}

function mergeServerWithLocalPasswords(serverAccounts: UserAccount[]): StoredAccountRecord[] {
  const existingLocal = loadStoredCredentialRecords();
  const passwordById = new Map<string, string>();
  for (const rec of existingLocal) {
    if (rec.password) passwordById.set(rec.id, rec.password);
  }
  for (const seed of DEFAULT_ACCOUNTS_WITH_PASSWORDS) {
    if (seed.password && !passwordById.has(seed.id)) {
      passwordById.set(seed.id, seed.password);
    }
  }
  return serverAccounts.map(acc => ({
    ...acc,
    password: passwordById.get(acc.id),
  }));
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs = 8000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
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

  const flushPendingOps = useCallback(async (headers: Record<string, string>): Promise<boolean> => {
    const queue = loadPendingOps();
    if (queue.length === 0) return true;

    const remaining: PendingAccountOp[] = [];
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      try {
        let res: Response;
        if (item.op === 'create') {
          res = await fetchWithTimeout('/api/accounts', {
            method: 'POST',
            headers,
            body: JSON.stringify({ ...item.payload, id: item.accountId }),
          });
          // 409 means account already exists on server
          if (res.ok || res.status === 409) continue;
        } else if (item.op === 'update') {
          res = await fetchWithTimeout(`/api/accounts/${encodeURIComponent(item.accountId)}`, {
            method: 'PUT',
            headers,
            body: JSON.stringify(item.payload || {}),
          });
          if (res.ok) continue;
        } else {
          res = await fetchWithTimeout(`/api/accounts/${encodeURIComponent(item.accountId)}`, {
            method: 'DELETE',
            headers,
          });
          if (res.ok || res.status === 404) continue;
        }
        remaining.push(...queue.slice(i));
        break;
      } catch {
        remaining.push(...queue.slice(i));
        break;
      }
    }

    savePendingOps(remaining);
    return remaining.length === 0;
  }, []);

  const refreshAccounts = useCallback(async () => {
    if (!currentUser || currentUser.role !== 'Owner' || !sessionToken) return;
    setAccountsLoading(true);
    setAccountsError(null);
    try {
      const headers = getOwnerHeaders();
      const allFlushed = await flushPendingOps(headers);

      const [accRes, sessRes] = await Promise.all([
        fetchWithTimeout('/api/accounts', { headers }),
        fetchWithTimeout('/api/auth/sessions', { headers }).catch(() => null),
      ]);

      if (accRes.ok) {
        const accData = await accRes.json().catch(() => null);
        if (accData && Array.isArray(accData.accounts) && accData.accounts.length > 0) {
          if (allFlushed) {
            const merged = mergeServerWithLocalPasswords(accData.accounts);
            saveStoredCredentialRecords(merged);
            setAccounts(accData.accounts);
          }
        }
      }

      if (sessRes && sessRes.ok) {
        const sessData = await sessRes.json().catch(() => null);
        if (sessData && Array.isArray(sessData.sessions)) {
          setActiveSessions(sessData.sessions);
        }
      }
    } catch {
      // Silently keep built-in / cached branch allocations
    } finally {
      setAccounts(prev => (prev.length > 0 ? prev : loadInitialAccounts()));
      setAccountsLoading(false);
    }
  }, [currentUser, sessionToken, getOwnerHeaders, flushPendingOps]);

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
      const res = await fetchWithTimeout('/api/auth/login', {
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

      if (res.ok) {
        const data = await res.json();
        setCurrentUser(data.user);
        setSessionToken(data.sessionToken);
        return { success: true, user: data.user };
      }

      if (res.status === 401) {
        const errData = await res.json().catch(() => ({}));
        // Check local store in case staff was just added/updated while Render was waking up
        const localRecords = loadStoredCredentialRecords();
        const localMatch = localRecords.find(
          a => a.email.toLowerCase().trim() === cleanEmail && a.password === password
        );
        if (localMatch && loadPendingOps().length > 0) {
          const safeUser = stripPassword(localMatch);
          setCurrentUser(safeUser);
          setSessionToken('offline-local-token');
          return { success: true, user: safeUser };
        }
        return {
          success: false,
          error: errData.detail || 'Invalid username/email or password. Please try again.'
        };
      }
    } catch {
      // Backend unreachable; fall through to local credential store
    }

    const localRecords = loadStoredCredentialRecords();
    const found = localRecords.find(a => a.email.toLowerCase().trim() === cleanEmail);
    if (found && found.password === password) {
      const safeUser = stripPassword(found);
      setCurrentUser(safeUser);
      setSessionToken('offline-local-token');
      return { success: true, user: safeUser };
    }
    return { success: false, error: 'Invalid username/email or password. Please try again.' };
  };

  const logout = () => {
    if (currentUser && sessionToken && sessionToken !== 'offline-local-token') {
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
      const res = await fetchWithTimeout('/api/auth/admin-force-unlock', {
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

  const applyLocalCreate = (payload: AccountUpsertPayload, tempId: string): ActionResult => {
    const cleanEmail = payload.email.toLowerCase().trim();
    const currentRecords = loadStoredCredentialRecords();
    if (currentRecords.some(a => a.email.toLowerCase().trim() === cleanEmail)) {
      return { success: false, error: `An account with username/email '${cleanEmail}' already exists.` };
    }
    const newRecord: StoredAccountRecord = {
      id: tempId,
      name: payload.name.trim(),
      email: cleanEmail,
      role: payload.role,
      assignedBranch: payload.role === 'Owner' ? 'All Branches' : payload.assignedBranch,
      password: payload.password,
    };
    const nextRecords = [...currentRecords, newRecord];
    saveStoredCredentialRecords(nextRecords);
    const safeAccount = stripPassword(newRecord);
    setAccounts(nextRecords.map(stripPassword));

    const ops = loadPendingOps();
    const filtered = ops.filter(op => op.accountId !== tempId);
    filtered.push({ op: 'create', accountId: tempId, payload: { ...payload, id: tempId, email: cleanEmail } });
    savePendingOps(filtered);
    return { success: true, account: safeAccount };
  };

  const createAccount = async (payload: AccountUpsertPayload): Promise<ActionResult> => {
    const clientGeneratedId =
      payload.id && payload.id.startsWith('usr-')
        ? payload.id
        : `usr-${Math.random().toString(36).slice(2, 10)}`;
    const cleanPayload: AccountUpsertPayload = {
      ...payload,
      id: clientGeneratedId,
      name: payload.name.trim(),
      email: payload.email.toLowerCase().trim(),
      assignedBranch: payload.role === 'Owner' ? 'All Branches' : payload.assignedBranch,
    };

    try {
      const res = await fetchWithTimeout('/api/accounts', {
        method: 'POST',
        headers: getOwnerHeaders(),
        body: JSON.stringify(cleanPayload),
      });
      const data = await res.json().catch(() => null);

      if (res.ok && data?.account) {
        savePendingOps(loadPendingOps().filter(op => op.accountId !== data.account.id));
        const currentRecords = loadStoredCredentialRecords();
        const withoutDup = currentRecords.filter(a => a.id !== data.account.id);
        const nextRecords: StoredAccountRecord[] = [
          ...withoutDup,
          { ...data.account, password: cleanPayload.password },
        ];
        saveStoredCredentialRecords(nextRecords);
        setAccounts(nextRecords.map(stripPassword));
        return { success: true, account: data.account };
      }

      if (data?.detail && data.detail !== 'Not Found' && (res.status === 400 || res.status === 403 || res.status === 409)) {
        return { success: false, error: data.detail };
      }
    } catch {
      // Server unreachable / Render cold start -> save locally and queue sync
    }

    return applyLocalCreate(cleanPayload, clientGeneratedId);
  };

  const applyLocalUpdate = (
    accountId: string,
    payload: Partial<AccountUpsertPayload>
  ): ActionResult => {
    const currentRecords = loadStoredCredentialRecords();
    const targetIdx = currentRecords.findIndex(a => a.id === accountId);
    if (targetIdx === -1) {
      return { success: false, error: 'Staff member not found.' };
    }

    const existing = currentRecords[targetIdx];
    const nextEmail = (payload.email !== undefined ? payload.email : existing.email)
      .toLowerCase()
      .trim();

    if (
      currentRecords.some(
        a => a.id !== accountId && a.email.toLowerCase().trim() === nextEmail
      )
    ) {
      return { success: false, error: `Username/email '${nextEmail}' is already used by another account.` };
    }

    const nextRole = payload.role ?? existing.role;
    const nextBranch =
      nextRole === 'Owner'
        ? 'All Branches'
        : payload.assignedBranch ?? existing.assignedBranch;

    const updatedRecord: StoredAccountRecord = {
      ...existing,
      name: (payload.name !== undefined ? payload.name : existing.name).trim(),
      email: nextEmail,
      role: nextRole,
      assignedBranch: nextBranch,
      password: payload.password ? payload.password.trim() : existing.password,
    };

    const nextRecords = currentRecords.map((a, idx) => (idx === targetIdx ? updatedRecord : a));
    saveStoredCredentialRecords(nextRecords);
    const safeAccount = stripPassword(updatedRecord);
    setAccounts(nextRecords.map(stripPassword));
    if (currentUser && currentUser.id === accountId) {
      setCurrentUser(safeAccount);
    }

    const ops = loadPendingOps();
    const mergedOps = ops.filter(op => op.accountId !== accountId);
    const prevCreate = ops.find(op => op.accountId === accountId && op.op === 'create');
    if (prevCreate) {
      mergedOps.push({
        op: 'create',
        accountId,
        payload: { ...prevCreate.payload, ...payload, email: nextEmail, role: nextRole, assignedBranch: nextBranch },
      });
    } else {
      mergedOps.push({
        op: 'update',
        accountId,
        payload: { ...payload, email: nextEmail, role: nextRole, assignedBranch: nextBranch },
      });
    }
    savePendingOps(mergedOps);

    return { success: true, account: safeAccount };
  };

  const updateAccount = async (
    accountId: string,
    payload: Partial<AccountUpsertPayload>
  ): Promise<ActionResult> => {
    try {
      const res = await fetchWithTimeout(`/api/accounts/${encodeURIComponent(accountId)}`, {
        method: 'PUT',
        headers: getOwnerHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);

      if (res.ok && data?.account) {
        savePendingOps(loadPendingOps().filter(op => op.accountId !== accountId));
        const currentRecords = loadStoredCredentialRecords();
        const nextRecords = currentRecords.map(a =>
          a.id === accountId
            ? { ...data.account, password: payload.password || a.password }
            : a
        );
        saveStoredCredentialRecords(nextRecords);
        setAccounts(nextRecords.map(stripPassword));
        if (currentUser && currentUser.id === accountId) {
          setCurrentUser(data.account);
        }
        return { success: true, account: data.account };
      }

      if (data?.detail && data.detail !== 'Not Found' && (res.status === 400 || res.status === 403 || res.status === 404 || res.status === 409)) {
        return { success: false, error: data.detail };
      }
    } catch {
      // Server unreachable / Render cold start -> save locally and queue sync
    }

    return applyLocalUpdate(accountId, payload);
  };

  const applyLocalDelete = (accountId: string): { success: boolean; error?: string } => {
    const currentRecords = loadStoredCredentialRecords();
    const target = currentRecords.find(a => a.id === accountId);
    if (!target) {
      return { success: false, error: 'Staff member not found.' };
    }
    if (currentUser && currentUser.id === accountId) {
      return { success: false, error: 'You cannot remove your own signed-in Owner account.' };
    }
    if (target.role === 'Owner' && currentRecords.filter(a => a.role === 'Owner').length <= 1) {
      return { success: false, error: 'Cannot remove the last remaining Owner account.' };
    }

    const nextRecords = currentRecords.filter(a => a.id !== accountId);
    saveStoredCredentialRecords(nextRecords);
    setAccounts(nextRecords.map(stripPassword));

    const ops = loadPendingOps();
    const hadPendingCreate = ops.some(op => op.accountId === accountId && op.op === 'create');
    const filtered = ops.filter(op => op.accountId !== accountId);
    if (!hadPendingCreate) {
      filtered.push({ op: 'delete', accountId });
    }
    savePendingOps(filtered);

    return { success: true };
  };

  const deleteAccount = async (accountId: string): Promise<{ success: boolean; error?: string }> => {
    try {
      const res = await fetchWithTimeout(`/api/accounts/${encodeURIComponent(accountId)}`, {
        method: 'DELETE',
        headers: getOwnerHeaders(),
      });
      const data = await res.json().catch(() => null);

      if (res.ok) {
        savePendingOps(loadPendingOps().filter(op => op.accountId !== accountId));
        const nextRecords = loadStoredCredentialRecords().filter(a => a.id !== accountId);
        saveStoredCredentialRecords(nextRecords);
        setAccounts(nextRecords.map(stripPassword));
        return { success: true };
      }

      if (data?.detail && data.detail !== 'Not Found' && (res.status === 400 || res.status === 403 || res.status === 404)) {
        return { success: false, error: data.detail };
      }
    } catch {
      // Server unreachable / Render cold start -> save locally and queue sync
    }

    return applyLocalDelete(accountId);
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
