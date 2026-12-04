import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { UserAccount, useAuth } from '../../context/AuthContext';
import { BRANCHES, useLaundry } from '../../context/LaundryContext';
import { BranchName, Role, StaffSessionInfo } from '../../types/laundry';

type BranchAssignment = BranchName | 'All Branches' | 'Unassigned';
type RoleFilter = 'All' | Role | 'Unassigned';

interface AccountFormState {
  name: string;
  email: string;
  password: string;
  role: Role;
  assignedBranch: BranchAssignment;
}

const EMPTY_FORM: AccountFormState = {
  name: '',
  email: '',
  password: '',
  role: 'Operator',
  assignedBranch: 'Absa Towers',
};

export const RoleManagementPanel: React.FC = () => {
  const {
    currentUser,
    accounts,
    activeSessions,
    accountsLoading,
    accountsError,
    refreshAccounts,
    createAccount,
    updateAccount,
    deleteAccount,
    forceUnlockBranch,
  } = useAuth();
  const { showToast } = useLaundry();

  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('All');
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Add / Edit Modal State
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingAccount, setEditingAccount] = useState<UserAccount | null>(null);
  const [formState, setFormState] = useState<AccountFormState>(EMPTY_FORM);
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSavingForm, setIsSavingForm] = useState(false);

  // Delete Confirmation Modal State
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<UserAccount | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const ownerCount = useMemo(
    () => accounts.filter(acc => acc.role === 'Owner').length,
    [accounts]
  );

  const staffAccounts = useMemo(
    () => accounts.filter(acc => acc.role !== 'Owner'),
    [accounts]
  );

  const assignedStaffCount = useMemo(
    () => staffAccounts.filter(acc => acc.assignedBranch !== 'Unassigned').length,
    [staffAccounts]
  );

  const unassignedStaffCount = useMemo(
    () => staffAccounts.filter(acc => acc.assignedBranch === 'Unassigned').length,
    [staffAccounts]
  );

  const sessionByEmail = useMemo(() => {
    const map = new Map<string, StaffSessionInfo>();
    for (const session of activeSessions) {
      if (session.isActive) {
        map.set(session.email.toLowerCase().trim(), session);
      }
    }
    return map;
  }, [activeSessions]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return accounts.filter(acc => {
      if (roleFilter === 'Unassigned') {
        if (acc.role === 'Owner' || acc.assignedBranch !== 'Unassigned') return false;
      } else if (roleFilter !== 'All' && acc.role !== roleFilter) {
        return false;
      }

      if (!q) return true;
      return (
        acc.name.toLowerCase().includes(q) ||
        acc.email.toLowerCase().includes(q) ||
        acc.role.toLowerCase().includes(q) ||
        acc.assignedBranch.toLowerCase().includes(q)
      );
    });
  }, [accounts, roleFilter, searchQuery]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await refreshAccounts();
    setIsRefreshing(false);
  };

  const openCreateModal = (presetBranch?: BranchName) => {
    setEditingAccount(null);
    setModalMode('create');
    setShowPassword(false);
    setFormError(null);
    setFormState({
      name: '',
      email: '',
      password: '',
      role: 'Operator',
      assignedBranch: presetBranch ?? 'Absa Towers',
    });
  };

  const openEditModal = (account: UserAccount) => {
    setEditingAccount(account);
    setModalMode('edit');
    setShowPassword(false);
    setFormError(null);
    setFormState({
      name: account.name,
      email: account.email,
      password: '',
      role: account.role,
      assignedBranch: account.assignedBranch,
    });
  };

  const closeModal = () => {
    if (isSavingForm) return;
    setModalMode(null);
    setEditingAccount(null);
    setFormError(null);
  };

  const handleRoleChangeInForm = (nextRole: Role) => {
    setFormState(prev => {
      if (nextRole === 'Owner') {
        return { ...prev, role: nextRole, assignedBranch: 'All Branches' };
      }
      const nextBranch: BranchAssignment =
        prev.assignedBranch === 'All Branches' ? 'Unassigned' : prev.assignedBranch;
      return { ...prev, role: nextRole, assignedBranch: nextBranch };
    });
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const trimmedName = formState.name.trim();
    const trimmedEmail = formState.email.trim();
    const trimmedPassword = formState.password.trim();

    if (!trimmedName) {
      setFormError('Display name is required.');
      return;
    }
    if (!trimmedEmail || /\s/.test(trimmedEmail)) {
      setFormError('Username or email is required and cannot contain spaces.');
      return;
    }
    if (modalMode === 'create' && trimmedPassword.length < 4) {
      setFormError('Please provide an initial password (at least 4 characters).');
      return;
    }
    if (modalMode === 'edit' && trimmedPassword.length > 0 && trimmedPassword.length < 4) {
      setFormError('New password must be at least 4 characters (or leave blank to keep current password).');
      return;
    }

    const normalizedBranch: BranchAssignment =
      formState.role === 'Owner' ? 'All Branches' : formState.assignedBranch;

    if (
      modalMode === 'edit' &&
      editingAccount &&
      editingAccount.id === currentUser?.id &&
      formState.role !== 'Owner'
    ) {
      setFormError('You cannot remove your own Owner role while signed in.');
      return;
    }

    if (
      modalMode === 'edit' &&
      editingAccount &&
      editingAccount.role === 'Owner' &&
      formState.role !== 'Owner' &&
      ownerCount <= 1
    ) {
      setFormError('At least one Owner account must remain active.');
      return;
    }

    setIsSavingForm(true);
    try {
      if (modalMode === 'create') {
        const res = await createAccount({
          name: trimmedName,
          email: trimmedEmail,
          password: trimmedPassword,
          role: formState.role,
          assignedBranch: normalizedBranch,
        });
        if (!res.success) {
          setFormError(res.error || 'Could not create account.');
          return;
        }
        showToast(`Created account for ${trimmedName}.`);
        setModalMode(null);
      } else if (modalMode === 'edit' && editingAccount) {
        const payload: Partial<AccountFormState> = {
          name: trimmedName,
          email: trimmedEmail,
          role: formState.role,
          assignedBranch: normalizedBranch,
        };
        if (trimmedPassword.length > 0) {
          payload.password = trimmedPassword;
        }
        const res = await updateAccount(editingAccount.id, payload);
        if (!res.success) {
          setFormError(res.error || 'Could not update account.');
          return;
        }
        showToast(`Updated credentials & role for ${trimmedName}.`);
        setModalMode(null);
        setEditingAccount(null);
      }
    } finally {
      setIsSavingForm(false);
    }
  };

  const handleAssignBranch = async (account: UserAccount, nextBranch: BranchAssignment) => {
    if (account.role === 'Owner') return;
    if (account.assignedBranch === nextBranch) return;

    setBusyAccountId(account.id);
    const res = await updateAccount(account.id, { assignedBranch: nextBranch });
    setBusyAccountId(null);

    if (!res.success) {
      showToast(res.error || 'Failed to update branch assignment.', 'error');
      return;
    }

    if (nextBranch === 'Unassigned') {
      showToast(`${account.name} removed from ${account.assignedBranch}.`);
    } else {
      showToast(`${account.name} assigned to ${nextBranch}.`);
    }
  };

  const handleForceUnlock = async (account: UserAccount) => {
    setBusyAccountId(account.id);
    const ok = await forceUnlockBranch(account.email);
    if (ok) {
      await refreshAccounts();
      showToast(`Cleared active counter lock for ${account.name}.`);
    } else {
      showToast(`Could not unlock session for ${account.name}.`, 'error');
    }
    setBusyAccountId(null);
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteTarget) return;
    setIsDeleting(true);
    const res = await deleteAccount(confirmDeleteTarget.id);
    setIsDeleting(false);

    if (!res.success) {
      showToast(res.error || 'Failed to delete account.', 'error');
      return;
    }
    showToast(`Deleted account for ${confirmDeleteTarget.name}.`);
    setConfirmDeleteTarget(null);
  };

  const canDeleteAccount = (acc: UserAccount): { allowed: boolean; reason?: string } => {
    if (currentUser && acc.id === currentUser.id) {
      return { allowed: false, reason: 'Cannot delete currently signed-in account' };
    }
    if (acc.role === 'Owner' && ownerCount <= 1) {
      return { allowed: false, reason: 'Cannot delete the last Owner account' };
    }
    return { allowed: true };
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header & Actions */}
      <div
        className="glass-card"
        style={{
          padding: '22px 24px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div>
          <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '10px', fontSize: '18px', fontWeight: 700, color: 'var(--text-main)' }}>
            <ShieldCheck size={22} style={{ color: 'var(--brand-primary)' }} />
            Role &amp; Staff Access Management
          </h3>
          <p style={{ margin: '6px 0 0 0', fontSize: '13.5px', color: 'var(--text-muted)' }}>
            Assign or remove staff across all 6 laundromats, edit usernames, emails &amp; passwords, and manage active station locks.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-outline"
            onClick={handleRefresh}
            disabled={isRefreshing || accountsLoading}
            style={{ padding: '9px 14px', fontSize: '13px' }}
          >
            <RefreshCw
              size={15}
              style={{
                animation: isRefreshing || accountsLoading ? 'spin 1s linear infinite' : undefined,
              }}
            />
            Refresh
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={() => openCreateModal()}
            style={{ padding: '9px 16px', fontSize: '13px' }}
          >
            <UserPlus size={16} /> Add Staff / Owner
          </button>
        </div>
      </div>

      {/* Sync / Server Error Notice */}
      {accountsError && (
        <div
          style={{
            background: 'var(--danger-light)',
            border: '1px solid #fecaca',
            color: '#991b1b',
            borderRadius: 'var(--radius-md)',
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            fontSize: '13.5px',
            fontWeight: 500,
          }}
        >
          <AlertCircle size={18} style={{ color: 'var(--danger)', flexShrink: 0 }} />
          <span>{accountsError}</span>
        </div>
      )}

      {/* Summary KPIs */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: '14px',
        }}
      >
        <div className="glass-card" style={{ padding: '16px 18px' }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
            Total Accounts
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--text-main)', marginTop: '4px' }}>
            {accounts.length}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
            {ownerCount} Owner &middot; {staffAccounts.length} Staff
          </div>
        </div>

        <div className="glass-card" style={{ padding: '16px 18px' }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
            Assigned to Branches
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--brand-primary)', marginTop: '4px' }}>
            {assignedStaffCount}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
            Across {BRANCHES.length} laundromats
          </div>
        </div>

        <div className="glass-card" style={{ padding: '16px 18px' }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
            Unassigned Staff
          </div>
          <div
            style={{
              fontSize: '24px',
              fontWeight: 800,
              color: unassignedStaffCount > 0 ? '#b45309' : 'var(--text-main)',
              marginTop: '4px',
            }}
          >
            {unassignedStaffCount}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
            Ready to assign to a counter
          </div>
        </div>

        <div className="glass-card" style={{ padding: '16px 18px' }}>
          <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
            Active Sessions
          </div>
          <div style={{ fontSize: '24px', fontWeight: 800, color: 'var(--brand-accent)', marginTop: '4px' }}>
            {sessionByEmail.size}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
            Currently logged in counters
          </div>
        </div>
      </div>

      {/* Laundromat Branch Staffing Matrix */}
      <div className="glass-card" style={{ padding: '22px 24px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
          <div>
            <h4 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', fontSize: '16px', fontWeight: 700, color: 'var(--text-main)' }}>
              <Building2 size={18} style={{ color: 'var(--brand-primary)' }} />
              Laundromat Staffing Assignments (6 Branches)
            </h4>
            <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: 'var(--text-muted)' }}>
              Quickly assign any staff member to a laundromat or remove them from their current station.
            </p>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(310px, 1fr))',
            gap: '16px',
          }}
        >
          {BRANCHES.map(branch => {
            const assignedToBranch = staffAccounts.filter(
              acc => acc.assignedBranch === branch.name
            );
            const assignableCandidates = staffAccounts.filter(
              acc => acc.assignedBranch !== branch.name
            );
            const unassignedCandidates = assignableCandidates.filter(
              acc => acc.assignedBranch === 'Unassigned'
            );
            const transferCandidates = assignableCandidates.filter(
              acc => acc.assignedBranch !== 'Unassigned'
            );

            return (
              <div
                key={branch.name}
                style={{
                  background: 'var(--bg-input)',
                  border: `1px solid ${assignedToBranch.length === 0 ? '#fde68a' : 'var(--border-subtle)'}`,
                  borderRadius: 'var(--radius-md)',
                  padding: '16px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '12px',
                }}
              >
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '15px', color: 'var(--text-main)' }}>
                        {branch.name}
                      </div>
                      <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
                        {branch.address}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 700,
                        padding: '4px 10px',
                        borderRadius: '999px',
                        background: assignedToBranch.length > 0 ? 'var(--success-light)' : 'var(--warning-light)',
                        color: assignedToBranch.length > 0 ? '#065f46' : '#92400e',
                        border: `1px solid ${assignedToBranch.length > 0 ? '#a7f3d0' : '#fde68a'}`,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {assignedToBranch.length > 0 ? `${assignedToBranch.length} Assigned` : 'Unstaffed'}
                    </span>
                  </div>

                  {/* Assigned Staff List */}
                  <div style={{ marginTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    {assignedToBranch.length === 0 ? (
                      <div
                        style={{
                          padding: '10px 12px',
                          borderRadius: '8px',
                          border: '1px dashed var(--border-subtle)',
                          background: '#ffffff',
                          fontSize: '12.5px',
                          color: 'var(--text-muted)',
                        }}
                      >
                        No staff currently assigned to {branch.name}.
                      </div>
                    ) : (
                      assignedToBranch.map(member => {
                        const isBusy = busyAccountId === member.id;
                        const activeSession = sessionByEmail.get(member.email.toLowerCase().trim());
                        return (
                          <div
                            key={member.id}
                            style={{
                              background: '#ffffff',
                              border: '1px solid var(--border-subtle)',
                              borderRadius: '8px',
                              padding: '8px 10px',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: '8px',
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                                <span style={{ fontWeight: 700, fontSize: '13px', color: 'var(--text-main)' }}>
                                  {member.name}
                                </span>
                                <span
                                  style={{
                                    fontSize: '10.5px',
                                    fontWeight: 600,
                                    padding: '2px 7px',
                                    borderRadius: '999px',
                                    background: 'var(--mint-surface)',
                                    color: 'var(--brand-primary)',
                                  }}
                                >
                                  {member.role}
                                </span>
                                {activeSession && (
                                  <span
                                    title={`Active on ${activeSession.deviceName}`}
                                    style={{
                                      width: '7px',
                                      height: '7px',
                                      borderRadius: '50%',
                                      background: 'var(--success)',
                                      display: 'inline-block',
                                    }}
                                  />
                                )}
                              </div>
                              <div style={{ fontSize: '11.5px', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                {member.email}
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0 }}>
                              <button
                                type="button"
                                className="btn btn-outline"
                                title={`Edit credentials for ${member.name}`}
                                onClick={() => openEditModal(member)}
                                disabled={isBusy}
                                style={{ padding: '5px 8px', fontSize: '12px', borderRadius: '6px' }}
                              >
                                <Edit3 size={13} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline"
                                title={`Remove ${member.name} from ${branch.name}`}
                                onClick={() => handleAssignBranch(member, 'Unassigned')}
                                disabled={isBusy}
                                style={{
                                  padding: '5px 8px',
                                  fontSize: '11.5px',
                                  borderRadius: '6px',
                                  color: '#b91c1c',
                                  borderColor: '#fecaca',
                                  background: '#fff5f5',
                                }}
                              >
                                <UserMinus size={13} /> Remove
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Quick Assign Dropdown + New Staff Shortcut */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingTop: '6px', borderTop: '1px solid var(--border-subtle)' }}>
                  <select
                    aria-label={`Assign staff member to ${branch.name}`}
                    className="custom-select"
                    value=""
                    disabled={assignableCandidates.length === 0 || busyAccountId !== null}
                    onChange={e => {
                      const targetId = e.target.value;
                      const found = staffAccounts.find(a => a.id === targetId);
                      if (found) {
                        void handleAssignBranch(found, branch.name);
                      }
                    }}
                    style={{ fontSize: '12.5px', padding: '7px 10px', background: '#ffffff' }}
                  >
                    <option value="">
                      {assignableCandidates.length === 0
                        ? 'All staff already on this branch'
                        : `+ Assign existing staff to ${branch.name}...`}
                    </option>
                    {unassignedCandidates.length > 0 && (
                      <optgroup label="Unassigned Staff">
                        {unassignedCandidates.map(acc => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name} ({acc.email})
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {transferCandidates.length > 0 && (
                      <optgroup label="Move From Another Laundromat">
                        {transferCandidates.map(acc => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name} — currently at {acc.assignedBranch}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>

                  <button
                    type="button"
                    className="btn btn-outline"
                    title={`Create new account assigned to ${branch.name}`}
                    onClick={() => openCreateModal(branch.name)}
                    style={{ padding: '7px 10px', fontSize: '12px', whiteSpace: 'nowrap' }}
                  >
                    <UserPlus size={14} /> New
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Full Accounts & Credentials Directory */}
      <div className="glass-card" style={{ padding: '22px 24px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
            marginBottom: '16px',
          }}
        >
          <div>
            <h4 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', fontSize: '16px', fontWeight: 700, color: 'var(--text-main)' }}>
              <Users size={18} style={{ color: 'var(--brand-primary)' }} />
              Staff &amp; Owner Credentials Directory
            </h4>
            <p style={{ margin: '4px 0 0 0', fontSize: '12.5px', color: 'var(--text-muted)' }}>
              Update display names, login usernames/emails, passwords, roles, and branch locks.
            </p>
          </div>

          {/* Search & Role Filters */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: '11px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                  pointerEvents: 'none',
                }}
              />
              <input
                type="text"
                className="custom-input"
                placeholder="Search name, username, branch..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                style={{ paddingLeft: '34px', width: '240px', fontSize: '13px', paddingTop: '8px', paddingBottom: '8px' }}
              />
            </div>

            <select
              aria-label="Filter accounts by role"
              className="custom-select"
              value={roleFilter}
              onChange={e => setRoleFilter(e.target.value as RoleFilter)}
              style={{ width: 'auto', fontSize: '13px', padding: '8px 12px' }}
            >
              <option value="All">All Roles ({accounts.length})</option>
              <option value="Operator">Operators</option>
              <option value="Supervisor">Supervisors</option>
              <option value="Owner">Owners</option>
              <option value="Unassigned">Unassigned ({unassignedStaffCount})</option>
            </select>
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-subtle)', textAlign: 'left', color: 'var(--text-muted)', fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.4px' }}>
                <th style={{ padding: '10px 12px' }}>Name</th>
                <th style={{ padding: '10px 12px' }}>Username / Email</th>
                <th style={{ padding: '10px 12px' }}>Role</th>
                <th style={{ padding: '10px 12px' }}>Assigned Laundromat</th>
                <th style={{ padding: '10px 12px' }}>Active Device Lock</th>
                <th style={{ padding: '10px 12px', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredAccounts.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
                    No accounts match your search or filter.
                  </td>
                </tr>
              ) : (
                filteredAccounts.map(acc => {
                  const isSelf = currentUser?.id === acc.id;
                  const isBusy = busyAccountId === acc.id;
                  const activeSession = sessionByEmail.get(acc.email.toLowerCase().trim());
                  const deleteCheck = canDeleteAccount(acc);

                  return (
                    <tr key={acc.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: '12px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>{acc.name}</span>
                          {isSelf && (
                            <span
                              style={{
                                fontSize: '11px',
                                fontWeight: 700,
                                padding: '2px 7px',
                                borderRadius: '999px',
                                background: '#dbeafe',
                                color: '#1d4ed8',
                              }}
                            >
                              You
                            </span>
                          )}
                        </div>
                      </td>

                      <td style={{ padding: '12px' }}>
                        <code
                          style={{
                            fontSize: '12.5px',
                            background: 'var(--bg-input)',
                            border: '1px solid var(--border-subtle)',
                            padding: '3px 8px',
                            borderRadius: '6px',
                            color: 'var(--text-secondary)',
                          }}
                        >
                          {acc.email}
                        </code>
                      </td>

                      <td style={{ padding: '12px' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            padding: '4px 10px',
                            borderRadius: '999px',
                            background:
                              acc.role === 'Owner'
                                ? '#ede9fe'
                                : acc.role === 'Supervisor'
                                ? '#dbeafe'
                                : 'var(--mint-surface)',
                            color:
                              acc.role === 'Owner'
                                ? '#6d28d9'
                                : acc.role === 'Supervisor'
                                ? '#1d4ed8'
                                : 'var(--brand-primary)',
                          }}
                        >
                          {acc.role}
                        </span>
                      </td>

                      <td style={{ padding: '12px', minWidth: '185px' }}>
                        {acc.role === 'Owner' ? (
                          <span style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text-secondary)' }}>
                            All Branches (Owner)
                          </span>
                        ) : (
                          <select
                            aria-label={`Laundromat assignment for ${acc.name}`}
                            className="custom-select"
                            value={acc.assignedBranch}
                            disabled={isBusy}
                            onChange={e =>
                              void handleAssignBranch(acc, e.target.value as BranchAssignment)
                            }
                            style={{
                              padding: '6px 10px',
                              fontSize: '12.5px',
                              background:
                                acc.assignedBranch === 'Unassigned'
                                  ? 'var(--warning-light)'
                                  : '#ffffff',
                              borderColor:
                                acc.assignedBranch === 'Unassigned'
                                  ? '#fcd34d'
                                  : 'var(--border-subtle)',
                            }}
                          >
                            <option value="Unassigned">Unassigned (No Access)</option>
                            {BRANCHES.map(b => (
                              <option key={b.name} value={b.name}>
                                {b.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>

                      <td style={{ padding: '12px' }}>
                        {activeSession ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                fontSize: '12px',
                                fontWeight: 600,
                                color: '#065f46',
                                background: 'var(--success-light)',
                                border: '1px solid #a7f3d0',
                                padding: '3px 9px',
                                borderRadius: '999px',
                              }}
                            >
                              <CheckCircle2 size={12} /> {activeSession.deviceName || 'Active'}
                            </span>
                            {!isSelf && (
                              <button
                                type="button"
                                className="btn btn-outline"
                                onClick={() => void handleForceUnlock(acc)}
                                disabled={isBusy}
                                style={{
                                  padding: '4px 9px',
                                  fontSize: '11.5px',
                                  borderRadius: '6px',
                                  color: '#b45309',
                                  borderColor: '#fde68a',
                                  background: '#fffbeb',
                                }}
                              >
                                <Unlock size={12} /> Force Unlock
                              </button>
                            )}
                          </div>
                        ) : (
                          <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Offline / Unlocked</span>
                        )}
                      </td>

                      <td style={{ padding: '12px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => openEditModal(acc)}
                            disabled={isBusy}
                            style={{ padding: '6px 10px', fontSize: '12px' }}
                          >
                            <KeyRound size={13} /> Edit Credentials
                          </button>

                          {acc.role !== 'Owner' && acc.assignedBranch !== 'Unassigned' && (
                            <button
                              type="button"
                              className="btn btn-outline"
                              title={`Remove ${acc.name} from ${acc.assignedBranch}`}
                              onClick={() => void handleAssignBranch(acc, 'Unassigned')}
                              disabled={isBusy}
                              style={{ padding: '6px 9px', fontSize: '12px', color: '#92400e' }}
                            >
                              <UserMinus size={13} />
                            </button>
                          )}

                          <button
                            type="button"
                            className="btn btn-outline"
                            title={deleteCheck.reason || `Delete ${acc.name}`}
                            onClick={() => setConfirmDeleteTarget(acc)}
                            disabled={!deleteCheck.allowed || isBusy}
                            style={{
                              padding: '6px 9px',
                              fontSize: '12px',
                              color: deleteCheck.allowed ? '#b91c1c' : 'var(--text-muted)',
                              borderColor: deleteCheck.allowed ? '#fecaca' : 'var(--border-subtle)',
                              opacity: deleteCheck.allowed ? 1 : 0.45,
                              cursor: deleteCheck.allowed ? 'pointer' : 'not-allowed',
                            }}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Account Modal */}
      {modalMode && (
        <div className="modal-overlay" onClick={closeModal}>
          <div
            className="modal-content"
            style={{ maxWidth: '480px' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', fontSize: '18px' }}>
                {modalMode === 'create' ? <UserPlus size={20} style={{ color: 'var(--brand-primary)' }} /> : <KeyRound size={20} style={{ color: 'var(--brand-primary)' }} />}
                {modalMode === 'create' ? 'Create Staff / Owner Account' : `Edit Account: ${editingAccount?.name}`}
              </h3>
              <button type="button" className="close-btn" onClick={closeModal} aria-label="Close modal">
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleSaveForm}>
              {formError && (
                <div
                  style={{
                    background: 'var(--danger-light)',
                    border: '1px solid #fecaca',
                    color: '#991b1b',
                    borderRadius: '8px',
                    padding: '10px 12px',
                    marginBottom: '16px',
                    fontSize: '13px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                  }}
                >
                  <AlertCircle size={16} style={{ color: 'var(--danger)', flexShrink: 0 }} />
                  <span>{formError}</span>
                </div>
              )}

              <div className="form-group">
                <label htmlFor="rm-name">Staff / Owner Display Name</label>
                <input
                  id="rm-name"
                  type="text"
                  className="custom-input"
                  placeholder="e.g. Thabo Mokoena"
                  value={formState.name}
                  onChange={e => setFormState(prev => ({ ...prev, name: e.target.value }))}
                  required
                />
              </div>

              <div className="form-group">
                <label htmlFor="rm-username">Login Username or Email Address</label>
                <input
                  id="rm-username"
                  type="text"
                  className="custom-input"
                  placeholder="e.g. encore@laundrylab.com or thabo.encore"
                  value={formState.email}
                  onChange={e => setFormState(prev => ({ ...prev, email: e.target.value }))}
                  required
                />
                <span style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>
                  Staff can sign in with either an email address or a short username.
                </span>
              </div>

              <div className="form-group">
                <label htmlFor="rm-password">
                  {modalMode === 'create' ? 'Password' : 'New Password (optional)'}
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    id="rm-password"
                    type={showPassword ? 'text' : 'password'}
                    className="custom-input"
                    placeholder={
                      modalMode === 'create'
                        ? 'Minimum 4 characters'
                        : 'Leave blank to keep existing password'
                    }
                    value={formState.password}
                    onChange={e => setFormState(prev => ({ ...prev, password: e.target.value }))}
                    required={modalMode === 'create'}
                    style={{ paddingRight: '42px' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(s => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      color: 'var(--text-muted)',
                      display: 'flex',
                      alignItems: 'center',
                      padding: '4px',
                    }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="rm-role">Role</label>
                  <select
                    id="rm-role"
                    className="custom-select"
                    value={formState.role}
                    onChange={e => handleRoleChangeInForm(e.target.value as Role)}
                  >
                    <option value="Operator">Operator</option>
                    <option value="Supervisor">Supervisor</option>
                    <option value="Owner">Owner</option>
                  </select>
                </div>

                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label htmlFor="rm-branch">Assigned Laundromat</label>
                  <select
                    id="rm-branch"
                    className="custom-select"
                    value={formState.role === 'Owner' ? 'All Branches' : formState.assignedBranch}
                    disabled={formState.role === 'Owner'}
                    onChange={e =>
                      setFormState(prev => ({
                        ...prev,
                        assignedBranch: e.target.value as BranchAssignment,
                      }))
                    }
                  >
                    {formState.role === 'Owner' ? (
                      <option value="All Branches">All Branches</option>
                    ) : (
                      <>
                        <option value="Unassigned">Unassigned</option>
                        {BRANCHES.map(b => (
                          <option key={b.name} value={b.name}>
                            {b.name}
                          </option>
                        ))}
                      </>
                    )}
                  </select>
                </div>
              </div>

              {modalMode === 'edit' && editingAccount?.id === currentUser?.id && (
                <p style={{ marginTop: '12px', marginBottom: 0, fontSize: '12px', color: 'var(--brand-primary)', fontWeight: 500 }}>
                  Updating your own Owner username or password keeps your current session signed in.
                </p>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '22px' }}>
                <button type="button" className="btn btn-outline" onClick={closeModal} disabled={isSavingForm}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={isSavingForm}>
                  {isSavingForm
                    ? 'Saving...'
                    : modalMode === 'create'
                    ? 'Create Account'
                    : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteTarget && (
        <div className="modal-overlay" onClick={() => !isDeleting && setConfirmDeleteTarget(null)}>
          <div
            className="modal-content"
            style={{ maxWidth: '420px' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '8px', fontSize: '18px', color: '#991b1b' }}>
                <Trash2 size={19} style={{ color: 'var(--danger)' }} />
                Delete Account
              </h3>
              <button
                type="button"
                className="close-btn"
                onClick={() => !isDeleting && setConfirmDeleteTarget(null)}
                aria-label="Close delete modal"
              >
                <X size={20} />
              </button>
            </div>

            <p style={{ margin: '0 0 12px 0', fontSize: '14px', color: 'var(--text-main)', lineHeight: 1.5 }}>
              Are you sure you want to permanently remove <strong>{confirmDeleteTarget.name}</strong> (
              <code>{confirmDeleteTarget.email}</code>)?
            </p>
            <p style={{ margin: '0 0 20px 0', fontSize: '12.5px', color: 'var(--text-muted)' }}>
              They will immediately lose access to LaundryLab. Past orders created under their name remain in the ledger.
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => setConfirmDeleteTarget(null)}
                disabled={isDeleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => void handleConfirmDelete()}
                disabled={isDeleting}
                style={{ background: 'var(--danger)', color: '#ffffff' }}
              >
                {isDeleting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
