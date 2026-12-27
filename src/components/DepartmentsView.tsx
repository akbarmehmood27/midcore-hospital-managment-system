import React, { useCallback, useEffect, useState } from 'react';
import { Building2, Plus, Pencil, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { AuthUser, Department } from '../types/hms.ts';
import {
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

interface DepartmentsViewProps {
  user: AuthUser;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

const EMPTY_FORM = {
  name: '',
  code: '',
  description: '',
  floorWing: '',
  phoneExt: '',
  headDoctorName: '',
  isActive: true,
};

export function DepartmentsView({ user, onToast }: DepartmentsViewProps) {
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Department | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Department | null>(null);
  const [deleting, setDeleting] = useState(false);

  const isAdmin = user.role === 'admin';

  const loadDepartments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ departments: Department[] }>('/api/departments');
      setDepartments(res.departments);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load departments.');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadDepartments();
  }, [loadDepartments]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
  };

  const openEdit = (d: Department) => {
    setEditing(d);
    setForm({
      name: d.name,
      code: d.code,
      description: d.description ?? '',
      floorWing: d.floorWing ?? '',
      phoneExt: d.phoneExt ?? '',
      headDoctorName: d.headDoctorName ?? '',
      isActive: d.isActive,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiRequest(`/api/departments/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        onToast('success', 'Department updated.');
      } else {
        await apiRequest('/api/departments', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        onToast('success', 'Department created.');
      }
      setFormOpen(false);
      await loadDepartments();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save department.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/departments/${deleteTarget.id}`, { method: 'DELETE' });
      onToast('success', 'Department deleted.');
      setDeleteTarget(null);
      await loadDepartments();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete department.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Departments"
        subtitle="Manage clinical specialties, hospital wings, assigned doctors, and live appointment totals."
        action={
          isAdmin ? (
            <button type="button" onClick={openCreate} className={primaryBtnClassName}>
              <Plus className="h-4 w-4" />
              <span>Add Department</span>
            </button>
          ) : undefined
        }
      />

      {loading ? (
        <TableSkeleton rows={4} cols={5} />
      ) : departments.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-5 w-5" />}
          title="No departments configured"
          description="Create clinical departments (such as Cardiology, Pediatrics, or Neurology) before adding doctors."
          actionLabel={isAdmin ? 'Add Department' : undefined}
          onAction={isAdmin ? openCreate : undefined}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {departments.map((d) => (
            <div
              key={d.id}
              className="surface-card surface-card-hover flex flex-col justify-between rounded-2xl p-5"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 font-mono text-xs font-bold text-blue-800">
                      {d.code.slice(0, 4)}
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate text-base font-bold text-slate-900">{d.name}</h3>
                      <p className="truncate text-xs text-slate-500">
                        {d.floorWing || 'Wing not assigned'}
                        {d.phoneExt ? ` · Ext. ${d.phoneExt}` : ''}
                      </p>
                    </div>
                  </div>
                  <StatusText value={d.isActive ? 'active' : 'inactive'} />
                </div>

                {d.description ? (
                  <p className="line-clamp-2 text-sm leading-relaxed text-slate-600">
                    {d.description}
                  </p>
                ) : null}

                {d.headDoctorName ? (
                  <p className="text-xs text-slate-500">
                    Department Head: <strong className="text-slate-800">{d.headDoctorName}</strong>
                  </p>
                ) : null}
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-3.5">
                <div className="font-mono text-xs text-slate-600 tabular-nums">
                  <strong className="text-slate-900">{d.doctorCount ?? 0}</strong> doctors ·{' '}
                  <strong className="text-slate-900">{d.appointmentCount ?? 0}</strong> visits
                </div>
                {isAdmin ? (
                  <div className="inline-flex items-center gap-1 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEdit(d)}
                      className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100"
                      aria-label={`Edit ${d.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(d)}
                      className="rounded-lg p-1.5 text-red-600 hover:bg-red-50"
                      aria-label={`Delete ${d.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={formOpen}
        title={editing ? `Edit Department · ${editing.code}` : 'Add Department'}
        onClose={() => setFormOpen(false)}
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Field label="Department Name" required>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={inputClassName}
                  placeholder="Cardiology"
                />
              </Field>
            </div>
            <Field label="Short Code" required>
              <input
                type="text"
                required
                maxLength={12}
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                className={inputClassName}
                placeholder="CARD"
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Floor / Wing">
              <input
                type="text"
                value={form.floorWing}
                onChange={(e) => setForm({ ...form, floorWing: e.target.value })}
                className={inputClassName}
                placeholder="Floor 3, East Wing"
              />
            </Field>
            <Field label="Phone Extension">
              <input
                type="text"
                value={form.phoneExt}
                onChange={(e) => setForm({ ...form, phoneExt: e.target.value })}
                className={inputClassName}
                placeholder="3200"
              />
            </Field>
          </div>
          <Field label="Department Head">
            <input
              type="text"
              value={form.headDoctorName}
              onChange={(e) => setForm({ ...form, headDoctorName: e.target.value })}
              className={inputClassName}
              placeholder="Dr. James Patel"
            />
          </Field>
          <Field label="Description">
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className={inputClassName}
              placeholder="Scope of care and specialty services..."
            />
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-blue-700"
            />
            Department is active for scheduling
          </label>
          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button type="button" onClick={() => setFormOpen(false)} className={secondaryBtnClassName}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={primaryBtnClassName}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Department'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Department"
        message={`Delete "${deleteTarget?.name}"? Departments with assigned doctors or appointments cannot be deleted until reassigned.`}
        confirmLabel="Delete Department"
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
