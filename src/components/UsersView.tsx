import React, { useCallback, useEffect, useState } from 'react';
import { Shield, Plus, Pencil, Trash2 } from 'lucide-react';
import { apiRequest, formatDateShort, humanizeLabel } from '../lib/api.ts';
import type { AuthUser, UserRole } from '../types/hms.ts';
import {
  AvatarInitials,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  StatusText,
  TableSkeleton,
  inputClassName,
  primaryBtnClassName,
  secondaryBtnClassName,
} from './ui.tsx';

interface UsersViewProps {
  currentUser: AuthUser;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function UsersView({ currentUser, onToast }: UsersViewProps) {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AuthUser | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AuthUser | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    role: 'receptionist' as UserRole,
    password: '',
    isActive: true,
  });

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ users: AuthUser[] }>('/api/users');
      setUsers(res.users);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load staff users.');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      fullName: '',
      email: '',
      phone: '',
      role: 'doctor',
      password: '',
      isActive: true,
    });
    setFormOpen(true);
  };

  const openEdit = (u: AuthUser) => {
    setEditing(u);
    setForm({
      fullName: u.fullName,
      email: u.email,
      phone: u.phone ?? '',
      role: u.role,
      password: '',
      isActive: u.isActive,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiRequest(`/api/users/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify({
            fullName: form.fullName,
            phone: form.phone,
            role: form.role,
            isActive: form.isActive,
            newPassword: form.password || undefined,
          }),
        });
        onToast('success', 'User account updated.');
      } else {
        await apiRequest('/api/users', {
          method: 'POST',
          body: JSON.stringify({
            fullName: form.fullName,
            email: form.email,
            phone: form.phone,
            role: form.role,
            password: form.password,
          }),
        });
        onToast('success', 'Staff account created.');
      }
      setFormOpen(false);
      await loadUsers();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save staff account.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/users/${deleteTarget.id}`, { method: 'DELETE' });
      onToast('success', 'User account deleted.');
      setDeleteTarget(null);
      await loadUsers();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete user.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users & Roles"
        subtitle="Manage Admin, Doctor, and Receptionist accounts and control system access."
        action={
          <button type="button" onClick={openCreate} className={primaryBtnClassName}>
            <Plus className="h-4 w-4" />
            <span>Add Staff Account</span>
          </button>
        }
      />

      {loading ? (
        <TableSkeleton rows={4} cols={5} />
      ) : users.length === 0 ? (
        <EmptyState
          icon={<Shield className="h-5 w-5" />}
          title="No staff accounts found"
          description="Add accounts for doctors and receptionists with role-based permissions."
          actionLabel="Add Staff Account"
          onAction={openCreate}
        />
      ) : (
        <div className="surface-card overflow-x-auto rounded-2xl">
          <table className="w-full min-w-[700px] border-collapse text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Staff Member</th>
                <th className="px-4 py-3.5">Role</th>
                <th className="px-4 py-3.5">Phone</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5">Joined</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => {
                const isSelf = u.id === currentUser.id;
                return (
                  <tr key={u.id} className="transition-colors hover:bg-blue-50/35">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <AvatarInitials name={u.fullName} size="sm" />
                        <div>
                          <div className="font-semibold text-slate-900">
                            {u.fullName} {isSelf ? <span className="text-xs font-normal text-blue-700">(You)</span> : null}
                          </div>
                          <div className="text-xs text-slate-500">{u.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs font-semibold text-slate-800">
                      {humanizeLabel(u.role)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                      {u.phone || '—'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusText value={u.isActive ? 'active' : 'inactive'} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateShort(u.createdAt)}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        {!isSelf ? (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(u)}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={formOpen}
        title={editing ? `Edit Account · ${editing.email}` : 'Add Staff Account'}
        onClose={() => setFormOpen(false)}
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full Name" required>
              <input
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className={inputClassName}
              />
            </Field>
            <Field label="Role" required>
              <select
                value={form.role}
                disabled={editing?.id === currentUser.id}
                onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}
                className={inputClassName}
              >
                <option value="admin">Admin</option>
                <option value="doctor">Doctor</option>
                <option value="receptionist">Receptionist</option>
              </select>
            </Field>
          </div>
          <Field label="Email Address" required>
            <input
              type="email"
              required
              disabled={Boolean(editing)}
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className={inputClassName}
            />
          </Field>
          <Field label="Phone">
            <input
              type="tel"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              className={inputClassName}
            />
          </Field>
          <Field
            label={editing ? 'Reset Password (optional)' : 'Password'}
            required={!editing}
            hint="Minimum 8 characters. Stored securely hashed with scrypt."
          >
            <input
              type="password"
              required={!editing}
              minLength={editing ? undefined : 8}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              className={inputClassName}
              placeholder={editing ? 'Leave blank to keep current password' : '••••••••'}
            />
          </Field>
          {editing && editing.id !== currentUser.id ? (
            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-blue-700"
              />
              Account is active and permitted to sign in
            </label>
          ) : null}
          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button type="button" onClick={() => setFormOpen(false)} className={secondaryBtnClassName}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={primaryBtnClassName}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Account'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Staff Account"
        message={`Permanently delete ${deleteTarget?.fullName} (${deleteTarget?.email})?`}
        confirmLabel="Delete Account"
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
