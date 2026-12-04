import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Edit3,
  Eye,
  EyeOff,
  RefreshCw,
  Search,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { UserAccount, useAuth } from '../../context/AuthContext';
import { BRANCHES, useLaundry } from '../../context/LaundryContext';
import { BranchName, Role, StaffSessionInfo } from '../../types/laundry';

type BranchAssignment = BranchName | 'All Branches' | 'Unassigned';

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

const ROLES_LIST: Role[] = ['Operator', 'Supervisor', 'Owner'];

export const RoleManagementPanel: React.FC = () => {
  const {
    currentUser,
    accounts,
    activeSessions,
    accountsLoading,
    refreshAccounts,
    createAccount,
    updateAccount,
    deleteAccount,
    forceUnlockBranch,
  } = useAuth();
  const { showToast } = useLaundry();

  const [searchQuery, setSearchQuery] = useState('');
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Add / Edit Modal State
  const [modalMode, setModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingAccount, setEditingAccount] = useState<UserAccount | null>(null);
  const [formState, setFormState] = useState<AccountFormState>(EMPTY_FORM);
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSavingForm, setIsSavingForm] = useState(false);

  // Remove Confirmation Modal State
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<UserAccount | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const ownerCount = useMemo(
    () => accounts.filter(acc => acc.role === 'Owner').length,
    [accounts]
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
    if (!q) return accounts;
    return accounts.filter(
      acc =>
        acc.name.toLowerCase().includes(q) ||
        acc.email.toLowerCase().includes(q) ||
        acc.role.toLowerCase().includes(q) ||
        acc.assignedBranch.toLowerCase().includes(q)
    );
  }, [accounts, searchQuery]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await refreshAccounts();
    setIsRefreshing(false);
  };

  const openCreateModal = () => {
    setEditingAccount(null);
    setModalMode('create');
    setShowPassword(false);
    setFormError(null);
    setFormState(EMPTY_FORM);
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
        prev.assignedBranch === 'All Branches' ? 'Absa Towers' : prev.assignedBranch;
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
      setFormError('Staff name is required.');
      return;
    }
    if (!trimmedEmail || /\s/.test(trimmedEmail)) {
      setFormError('Username or email is required and cannot contain spaces.');
      return;
    }
    if (modalMode === 'create' && trimmedPassword.length < 4) {
      setFormError('Please enter a password (at least 4 characters).');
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
      setFormError('You cannot remove the Owner role from your own signed-in account.');
      return;
    }

    if (
      modalMode === 'edit' &&
      editingAccount &&
      editingAccount.role === 'Owner' &&
      formState.role !== 'Owner' &&
      ownerCount <= 1
    ) {
      setFormError('At least one Owner account must remain.');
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
          setFormError(res.error || 'Could not add staff member.');
          return;
        }
        showToast(`Added ${trimmedName} (${normalizedBranch}).`);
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
          setFormError(res.error || 'Could not update staff member.');
          return;
        }
        showToast(`Updated ${trimmedName}.`);
        setModalMode(null);
        setEditingAccount(null);
      }
    } finally {
      setIsSavingForm(false);
    }
  };

  const handleForceUnlock = async (account: UserAccount) => {
    setBusyAccountId(account.id);
    const ok = await forceUnlockBranch(account.email);
    setBusyAccountId(null);
    if (ok) {
      showToast(`Unlocked session for ${account.name}.`);
    } else {
      showToast(`Could not unlock session for ${account.name}.`, 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteTarget) return;
    setIsDeleting(true);
    const res = await deleteAccount(confirmDeleteTarget.id);
    setIsDeleting(false);

    if (!res.success) {
      showToast(res.error || 'Failed to remove staff account.', 'error');
      return;
    }
    showToast(`Removed ${confirmDeleteTarget.name}.`);
    setConfirmDeleteTarget(null);
  };

  const canDeleteAccount = (acc: UserAccount): { allowed: boolean; reason?: string } => {
    if (currentUser && acc.id === currentUser.id) {
      return { allowed: false, reason: 'Cannot remove your own signed-in account' };
    }
    if (acc.role === 'Owner' && ownerCount <= 1) {
      return { allowed: false, reason: 'Cannot remove the last Owner account' };
    }
    return { allowed: true };
  };

  const branchOptions: BranchAssignment[] = [
    ...BRANCHES.map(b => b.name),
    'Unassigned',
  ];

  return (
    <div className="glass-card" style={{ padding: '22px 24px' }}>
      {/* Header Row */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '14px',
          marginBottom: '18px',
        }}
      >
        <div>
          <h3
            style={{
              margin: 0,
              display: 'flex',
              alignItems: 'center',
              gap: '9px',
              fontSize: '18px',
              fontWeight: 700,
              color: 'var(--text-main)',
            }}
          >
            <Users size={20} style={{ color: 'var(--brand-primary)' }} />
            Staff &amp; Branch Allocations
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '13.5px', color: 'var(--text-muted)' }}>
            View where each staff member is allocated, add or remove staff, and edit usernames or passwords.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative' }}>
            <Search
              size={14}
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
              placeholder="Search name, branch, username..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              style={{
                paddingLeft: '32px',
                width: '230px',
                fontSize: '13px',
                paddingTop: '8px',
                paddingBottom: '8px',
              }}
            />
          </div>

          <button
            type="button"
            className="btn btn-outline"
            onClick={handleRefresh}
            disabled={isRefreshing || accountsLoading}
            title="Refresh staff list"
            style={{ padding: '8px 12px', fontSize: '13px' }}
          >
            <RefreshCw
              size={14}
              style={{
                animation: isRefreshing || accountsLoading ? 'spin 1s linear infinite' : undefined,
              }}
            />
          </button>

          <button
            type="button"
            className="btn btn-primary"
            onClick={openCreateModal}
            style={{ padding: '8px 16px', fontSize: '13px' }}
          >
            <UserPlus size={15} /> Add Staff
          </button>
        </div>
      </div>

      {/* Staff Allocation Table */}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px' }}>
          <thead>
            <tr
              style={{
                borderBottom: '1px solid var(--border-subtle)',
                textAlign: 'left',
                color: 'var(--text-muted)',
                fontSize: '11.5px',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
              }}
            >
              <th style={{ padding: '10px 12px' }}>Staff Name</th>
              <th style={{ padding: '10px 12px' }}>Allocated Laundromat</th>
              <th style={{ padding: '10px 12px' }}>Username / Email</th>
              <th style={{ padding: '10px 12px' }}>Role</th>
              <th style={{ padding: '10px 12px', textAlign: 'right' }}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredAccounts.length === 0 ? (
              <tr>
                <td colSpan={5} style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
                  No staff matched your search.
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
                        <span
                          style={{
                            fontWeight: 700,
                            color: acc.name === 'Unassigned' ? 'var(--text-muted)' : 'var(--text-main)',
                          }}
                        >
                          {acc.name}
                        </span>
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
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          fontSize: '13px',
                          fontWeight: 600,
                          padding: acc.assignedBranch === 'Unassigned' ? '3px 10px' : '0',
                          borderRadius: acc.assignedBranch === 'Unassigned' ? '999px' : undefined,
                          background: acc.assignedBranch === 'Unassigned' ? 'var(--warning-light)' : 'transparent',
                          color:
                            acc.assignedBranch === 'Unassigned'
                              ? '#92400e'
                              : acc.assignedBranch === 'All Branches'
                              ? 'var(--text-secondary)'
                              : 'var(--text-main)',
                        }}
                      >
                        {acc.assignedBranch !== 'All Branches' && acc.assignedBranch !== 'Unassigned' && (
                          <Building2 size={14} style={{ color: 'var(--brand-primary)' }} />
                        )}
                        {acc.assignedBranch}
                      </span>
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
                          padding: '3px 9px',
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

                    <td style={{ padding: '12px', textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        {activeSession && !isSelf && (
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => void handleForceUnlock(acc)}
                            disabled={isBusy}
                            title={`Active on ${activeSession.deviceName}. Click to unlock.`}
                            style={{
                              padding: '6px 10px',
                              fontSize: '12px',
                              color: '#b45309',
                              borderColor: '#fde68a',
                              background: '#fffbeb',
                            }}
                          >
                            <Unlock size={13} /> Unlock
                          </button>
                        )}

                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => openEditModal(acc)}
                          disabled={isBusy}
                          style={{ padding: '6px 11px', fontSize: '12px' }}
                        >
                          <Edit3 size={13} /> Edit
                        </button>

                        <button
                          type="button"
                          className="btn btn-outline"
                          title={deleteCheck.reason || `Remove ${acc.name}`}
                          onClick={() => setConfirmDeleteTarget(acc)}
                          disabled={!deleteCheck.allowed || isBusy}
                          style={{
                            padding: '6px 10px',
                            fontSize: '12px',
                            color: deleteCheck.allowed ? '#b91c1c' : 'var(--text-muted)',
                            borderColor: deleteCheck.allowed ? '#fecaca' : 'var(--border-subtle)',
                            opacity: deleteCheck.allowed ? 1 : 0.45,
                            cursor: deleteCheck.allowed ? 'pointer' : 'not-allowed',
                          }}
                        >
                          <Trash2 size={13} /> Remove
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

      {/* Add / Edit Staff Modal */}
      {modalMode && (
        <div
          className="modal-overlay"
          onMouseDown={e => {
            if (e.target === e.currentTarget) closeModal();
          }}
        >
          <div
            className="modal-content glass-card"
            style={{ maxWidth: '520px', padding: '26px' }}
            onMouseDown={e => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3 style={{ margin: 0, fontSize: '18px' }}>
                {modalMode === 'create' ? 'Add Staff Member' : `Edit ${editingAccount?.name}`}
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
                <label htmlFor="rm-name">Staff Name</label>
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
                <label htmlFor="rm-username">Username / Email</label>
                <input
                  id="rm-username"
                  type="text"
                  className="custom-input"
                  placeholder="e.g. towers@laundrylab.com or username"
                  value={formState.email}
                  onChange={e => setFormState(prev => ({ ...prev, email: e.target.value }))}
                  required
                />
              </div>

              <div className="form-group">
                <label htmlFor="rm-password">
                  {modalMode === 'create' ? 'Password' : 'New Password'}
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    id="rm-password"
                    type={showPassword ? 'text' : 'password'}
                    className="custom-input"
                    placeholder={
                      modalMode === 'create'
                        ? 'Minimum 4 characters'
                        : 'Leave blank to keep current password'
                    }
                    value={formState.password}
                    onChange={e => setFormState(prev => ({ ...prev, password: e.target.value }))}
                    required={modalMode === 'create'}
                    style={{ paddingRight: '40px' }}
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

              {/* Role Selector Buttons */}
              <div className="form-group">
                <label>Role</label>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {ROLES_LIST.map(roleOption => {
                    const selected = formState.role === roleOption;
                    return (
                      <button
                        key={roleOption}
                        type="button"
                        onClick={() => handleRoleChangeInForm(roleOption)}
                        style={{
                          padding: '7px 14px',
                          borderRadius: '8px',
                          fontSize: '13px',
                          fontWeight: 600,
                          cursor: 'pointer',
                          border: selected ? '1.5px solid var(--brand-primary)' : '1px solid var(--border-subtle)',
                          background: selected ? 'var(--mint-surface)' : '#ffffff',
                          color: selected ? 'var(--brand-primary)' : 'var(--text-secondary)',
                        }}
                      >
                        {roleOption}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Allocated Laundromat Buttons (No Dropdown) */}
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Allocated Laundromat</label>
                {formState.role === 'Owner' ? (
                  <div
                    style={{
                      padding: '9px 12px',
                      borderRadius: '8px',
                      background: 'var(--bg-input)',
                      border: '1px solid var(--border-subtle)',
                      fontSize: '13px',
                      fontWeight: 600,
                      color: 'var(--text-secondary)',
                    }}
                  >
                    All Branches (Owner)
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(135px, 1fr))', gap: '8px' }}>
                    {branchOptions.map(branchOption => {
                      const selected = formState.assignedBranch === branchOption;
                      return (
                        <button
                          key={branchOption}
                          type="button"
                          onClick={() =>
                            setFormState(prev => ({
                              ...prev,
                              assignedBranch: branchOption,
                            }))
                          }
                          style={{
                            padding: '8px 10px',
                            borderRadius: '8px',
                            fontSize: '12.5px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            textAlign: 'left',
                            border: selected ? '1.5px solid var(--brand-primary)' : '1px solid var(--border-subtle)',
                            background: selected
                              ? branchOption === 'Unassigned'
                                ? 'var(--warning-light)'
                                : 'var(--mint-surface)'
                              : '#ffffff',
                            color: selected
                              ? branchOption === 'Unassigned'
                                ? '#92400e'
                                : 'var(--brand-primary)'
                              : 'var(--text-secondary)',
                          }}
                        >
                          {branchOption}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '22px' }}>
                <button type="button" className="btn btn-outline" onClick={closeModal} disabled={isSavingForm}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary" disabled={isSavingForm}>
                  {isSavingForm
                    ? 'Saving...'
                    : modalMode === 'create'
                    ? 'Add Staff'
                    : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Remove Staff Confirmation Modal */}
      {confirmDeleteTarget && (
        <div
          className="modal-overlay"
          onMouseDown={e => {
            if (e.target === e.currentTarget && !isDeleting) setConfirmDeleteTarget(null);
          }}
        >
          <div
            className="modal-content glass-card"
            style={{ maxWidth: '420px', padding: '26px' }}
            onMouseDown={e => e.stopPropagation()}
          >
            <div className="modal-header">
              <h3 style={{ margin: 0, fontSize: '17px', color: '#991b1b' }}>
                Remove {confirmDeleteTarget.name}?
              </h3>
              <button
                type="button"
                className="close-btn"
                onClick={() => !isDeleting && setConfirmDeleteTarget(null)}
                aria-label="Close modal"
              >
                <X size={20} />
              </button>
            </div>

            <p style={{ margin: '0 0 20px 0', fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Are you sure you want to remove <strong>{confirmDeleteTarget.name}</strong> (
              <code>{confirmDeleteTarget.email}</code>) from staff access?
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
                {isDeleting ? 'Removing...' : 'Remove Staff'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
