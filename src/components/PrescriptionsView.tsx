import React, { useCallback, useEffect, useState } from 'react';
import { Pill, Plus, Search, Pencil, Trash2, Printer, Check } from 'lucide-react';
import { apiRequest, formatDateShort } from '../lib/api.ts';
import type { AuthUser, Doctor, Patient, Prescription, PrescriptionStatus } from '../types/hms.ts';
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

interface PrescriptionsViewProps {
  user: AuthUser;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function PrescriptionsView({ user, onToast }: PrescriptionsViewProps) {
  const [items, setItems] = useState<Prescription[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Prescription | null>(null);
  const [saving, setSaving] = useState(false);
  const [printItem, setPrintItem] = useState<Prescription | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Prescription | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canWrite = user.role === 'admin' || user.role === 'doctor';

  const [form, setForm] = useState({
    patientId: '',
    doctorId: '',
    medication: '',
    dosage: '',
    frequency: '',
    duration: '',
    instructions: '',
    prescribedDate: new Date().toISOString().slice(0, 10),
    status: 'active' as PrescriptionStatus,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter) qs.set('status', statusFilter);

      const [rxRes, patRes, docRes] = await Promise.all([
        apiRequest<{ prescriptions: Prescription[] }>(`/api/prescriptions?${qs.toString()}`),
        apiRequest<{ patients: Patient[] }>('/api/patients'),
        apiRequest<{ doctors: Doctor[] }>('/api/doctors'),
      ]);
      setItems(rxRes.prescriptions);
      setPatients(patRes.patients);
      setDoctors(docRes.doctors);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load prescriptions.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, onToast]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadAll(), 180);
    return () => window.clearTimeout(t);
  }, [loadAll]);

  const openCreate = () => {
    if (patients.length === 0 || doctors.length === 0) {
      onToast('info', 'Register a patient and add a doctor before issuing a prescription.');
      return;
    }
    setEditing(null);
    setForm({
      patientId: String(patients[0].id),
      doctorId: String(user.doctorProfileId ?? doctors[0].id),
      medication: '',
      dosage: '',
      frequency: '',
      duration: '',
      instructions: '',
      prescribedDate: new Date().toISOString().slice(0, 10),
      status: 'active',
    });
    setFormOpen(true);
  };

  const openEdit = (rx: Prescription) => {
    setEditing(rx);
    setForm({
      patientId: String(rx.patientId),
      doctorId: String(rx.doctorId),
      medication: rx.medication,
      dosage: rx.dosage,
      frequency: rx.frequency,
      duration: rx.duration,
      instructions: rx.instructions ?? '',
      prescribedDate: rx.prescribedDate,
      status: rx.status,
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        patientId: Number(form.patientId),
        doctorId: Number(form.doctorId),
      };
      if (editing) {
        await apiRequest(`/api/prescriptions/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onToast('success', 'Prescription updated.');
      } else {
        await apiRequest('/api/prescriptions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast('success', 'Prescription issued.');
      }
      setFormOpen(false);
      await loadAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save prescription.');
    } finally {
      setSaving(false);
    }
  };

  const handleDispense = async (rx: Prescription) => {
    try {
      await apiRequest(`/api/prescriptions/${rx.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: 'dispensed' }),
      });
      onToast('success', `${rx.prescriptionCode} marked as dispensed.`);
      await loadAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update prescription.');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/prescriptions/${deleteTarget.id}`, { method: 'DELETE' });
      onToast('success', 'Prescription deleted.');
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete prescription.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Prescriptions"
        subtitle="Issue medication orders, track dispensing status, and print patient prescription sheets."
        action={
          canWrite ? (
            <button type="button" onClick={openCreate} className={primaryBtnClassName}>
              <Plus className="h-4 w-4" />
              <span>Issue Prescription</span>
            </button>
          ) : undefined
        }
      />

      <div className="surface-card flex flex-col gap-3 rounded-2xl p-4 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by code, medication, patient, or doctor..."
            className={`${inputClassName} pl-9`}
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={`${inputClassName} sm:w-44`}
        >
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="dispensed">Dispensed</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={6} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Pill className="h-5 w-5" />}
          title="No prescriptions found"
          description="Prescriptions issued by doctors appear here for tracking and dispensing."
          actionLabel={canWrite && !search && !statusFilter ? 'Issue Prescription' : undefined}
          onAction={canWrite && !search && !statusFilter ? openCreate : undefined}
        />
      ) : (
        <div className="surface-card overflow-x-auto rounded-2xl">
          <table className="w-full min-w-[780px] border-collapse text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Code / Date</th>
                <th className="px-4 py-3.5">Patient</th>
                <th className="px-4 py-3.5">Medication & Regimen</th>
                <th className="px-4 py-3.5">Doctor</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((rx) => (
                <tr key={rx.id} className="transition-colors hover:bg-blue-50/35">
                  <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                    <div className="font-semibold text-blue-700">{rx.prescriptionCode}</div>
                    <div className="text-slate-500">{formatDateShort(rx.prescribedDate)}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{rx.patientName}</div>
                    <div className="text-xs text-slate-500">{rx.patientCode}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">
                      {rx.medication} · {rx.dosage}
                    </div>
                    <div className="text-xs text-slate-500">
                      {rx.frequency} · {rx.duration}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-800">{rx.doctorName}</td>
                  <td className="px-4 py-3">
                    <StatusText value={rx.status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      {rx.status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => void handleDispense(rx)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Dispense
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setPrintItem(rx)}
                        className="rounded-md px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
                      >
                        Print
                      </button>
                      {canWrite ? (
                        <button
                          type="button"
                          onClick={() => openEdit(rx)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      ) : null}
                      {user.role === 'admin' ? (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(rx)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={formOpen}
        title={editing ? `Edit Prescription · ${editing.prescriptionCode}` : 'Issue Prescription'}
        onClose={() => setFormOpen(false)}
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Patient" required>
              <select
                required
                disabled={Boolean(editing)}
                value={form.patientId}
                onChange={(e) => setForm({ ...form, patientId: e.target.value })}
                className={inputClassName}
              >
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.patientCode})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Prescribing Doctor" required>
              <select
                required
                disabled={Boolean(editing)}
                value={form.doctorId}
                onChange={(e) => setForm({ ...form, doctorId: e.target.value })}
                className={inputClassName}
              >
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Medication Name" required>
              <input
                type="text"
                required
                value={form.medication}
                onChange={(e) => setForm({ ...form, medication: e.target.value })}
                className={inputClassName}
                placeholder="Amoxicillin"
              />
            </Field>
            <Field label="Dosage" required>
              <input
                type="text"
                required
                value={form.dosage}
                onChange={(e) => setForm({ ...form, dosage: e.target.value })}
                className={inputClassName}
                placeholder="500 mg"
              />
            </Field>
            <Field label="Frequency" required>
              <input
                type="text"
                required
                value={form.frequency}
                onChange={(e) => setForm({ ...form, frequency: e.target.value })}
                className={inputClassName}
                placeholder="Twice daily after meals"
              />
            </Field>
            <Field label="Duration" required>
              <input
                type="text"
                required
                value={form.duration}
                onChange={(e) => setForm({ ...form, duration: e.target.value })}
                className={inputClassName}
                placeholder="7 days"
              />
            </Field>
            <Field label="Prescribed Date" required>
              <input
                type="date"
                required
                value={form.prescribedDate}
                onChange={(e) => setForm({ ...form, prescribedDate: e.target.value })}
                className={inputClassName}
              />
            </Field>
            {editing ? (
              <Field label="Status">
                <select
                  value={form.status}
                  onChange={(e) => setForm({ ...form, status: e.target.value as PrescriptionStatus })}
                  className={inputClassName}
                >
                  <option value="active">Active</option>
                  <option value="dispensed">Dispensed</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </Field>
            ) : null}
          </div>
          <Field label="Pharmacy / Patient Instructions">
            <textarea
              rows={2}
              value={form.instructions}
              onChange={(e) => setForm({ ...form, instructions: e.target.value })}
              className={inputClassName}
              placeholder="Take with full glass of water. Complete entire course."
            />
          </Field>
          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button type="button" onClick={() => setFormOpen(false)} className={secondaryBtnClassName}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={primaryBtnClassName}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Issue Prescription'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(printItem)}
        title={printItem ? `Prescription · ${printItem.prescriptionCode}` : ''}
        subtitle={printItem ? `MedCore Hospital · ${formatDateShort(printItem.prescribedDate)}` : undefined}
        onClose={() => setPrintItem(null)}
        size="sm"
      >
        {printItem ? (
          <div className="space-y-4 text-sm">
            <div className="border-b border-slate-200 pb-3">
              <div className="font-semibold text-slate-900">{printItem.patientName}</div>
              <div className="text-xs text-slate-500">Patient ID: {printItem.patientCode}</div>
            </div>
            <div className="space-y-1.5">
              <div className="text-base font-bold text-slate-900">
                {printItem.medication} — {printItem.dosage}
              </div>
              <p className="text-slate-700">Frequency: {printItem.frequency}</p>
              <p className="text-slate-700">Duration: {printItem.duration}</p>
              {printItem.instructions ? (
                <p className="mt-2 text-xs text-slate-600">{printItem.instructions}</p>
              ) : null}
            </div>
            <div className="border-t border-slate-200 pt-3 text-xs text-slate-500">
              Prescribed by <strong className="text-slate-800">{printItem.doctorName}</strong>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => window.print()} className={secondaryBtnClassName}>
                <Printer className="h-4 w-4" />
                Print
              </button>
              <button type="button" onClick={() => setPrintItem(null)} className={primaryBtnClassName}>
                Done
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Prescription"
        message={`Permanently delete prescription ${deleteTarget?.prescriptionCode}?`}
        confirmLabel="Delete"
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
