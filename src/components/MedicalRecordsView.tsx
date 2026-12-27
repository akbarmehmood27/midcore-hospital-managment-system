import React, { useCallback, useEffect, useState } from 'react';
import { FileText, Plus, Search, Pencil, Trash2, Printer } from 'lucide-react';
import { apiRequest, formatDateShort } from '../lib/api.ts';
import type { AuthUser, Doctor, MedicalRecord, Patient } from '../types/hms.ts';
import {
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  PageHeader,
  TableSkeleton,
  inputClassName,
  primaryBtnClassName,
  secondaryBtnClassName,
} from './ui.tsx';

interface MedicalRecordsViewProps {
  user: AuthUser;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function MedicalRecordsView({ user, onToast }: MedicalRecordsViewProps) {
  const [records, setRecords] = useState<MedicalRecord[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<MedicalRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [viewRecord, setViewRecord] = useState<MedicalRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MedicalRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canWrite = user.role === 'admin' || user.role === 'doctor';

  const [form, setForm] = useState({
    patientId: '',
    doctorId: '',
    visitDate: new Date().toISOString().slice(0, 10),
    chiefComplaint: '',
    diagnosis: '',
    treatmentPlan: '',
    vitalsBp: '',
    vitalsTemp: '',
    vitalsPulse: '',
    vitalsWeight: '',
    followUpDate: '',
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      const [recRes, patRes, docRes] = await Promise.all([
        apiRequest<{ medicalRecords: MedicalRecord[] }>(`/api/medical-records?${qs.toString()}`),
        apiRequest<{ patients: Patient[] }>('/api/patients'),
        apiRequest<{ doctors: Doctor[] }>('/api/doctors'),
      ]);
      setRecords(recRes.medicalRecords);
      setPatients(patRes.patients);
      setDoctors(docRes.doctors);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load medical records.');
    } finally {
      setLoading(false);
    }
  }, [search, onToast]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadAll(), 180);
    return () => window.clearTimeout(t);
  }, [loadAll]);

  const openCreate = () => {
    if (patients.length === 0 || doctors.length === 0) {
      onToast('info', 'Register a patient and add a doctor before creating a medical record.');
      return;
    }
    setEditing(null);
    setForm({
      patientId: String(patients[0].id),
      doctorId: String(user.doctorProfileId ?? doctors[0].id),
      visitDate: new Date().toISOString().slice(0, 10),
      chiefComplaint: '',
      diagnosis: '',
      treatmentPlan: '',
      vitalsBp: '',
      vitalsTemp: '',
      vitalsPulse: '',
      vitalsWeight: '',
      followUpDate: '',
    });
    setFormOpen(true);
  };

  const openEdit = (r: MedicalRecord) => {
    setEditing(r);
    setForm({
      patientId: String(r.patientId),
      doctorId: String(r.doctorId),
      visitDate: r.visitDate,
      chiefComplaint: r.chiefComplaint,
      diagnosis: r.diagnosis,
      treatmentPlan: r.treatmentPlan ?? '',
      vitalsBp: r.vitalsBp ?? '',
      vitalsTemp: r.vitalsTemp ?? '',
      vitalsPulse: r.vitalsPulse ?? '',
      vitalsWeight: r.vitalsWeight ?? '',
      followUpDate: r.followUpDate ?? '',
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
        await apiRequest(`/api/medical-records/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onToast('success', 'Medical record updated.');
      } else {
        await apiRequest('/api/medical-records', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast('success', 'Medical record added.');
      }
      setFormOpen(false);
      await loadAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save medical record.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/medical-records/${deleteTarget.id}`, { method: 'DELETE' });
      onToast('success', 'Medical record deleted.');
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete record.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Medical Records"
        subtitle="Document diagnoses, vital signs, complaints, treatment plans, and follow-up dates."
        action={
          canWrite ? (
            <button type="button" onClick={openCreate} className={primaryBtnClassName}>
              <Plus className="h-4 w-4" />
              <span>Add Record</span>
            </button>
          ) : undefined
        }
      />

      <div className="surface-card rounded-2xl p-4">
        <div className="relative max-w-lg">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by record code, patient, doctor, or diagnosis..."
            className={`${inputClassName} pl-9`}
          />
        </div>
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={5} />
      ) : records.length === 0 ? (
        <EmptyState
          icon={<FileText className="h-5 w-5" />}
          title="No medical records found"
          description="Add consultation notes, vitals, and diagnoses for patient visits."
          actionLabel={canWrite && !search ? 'Add Record' : undefined}
          onAction={canWrite && !search ? openCreate : undefined}
        />
      ) : (
        <div className="surface-card overflow-x-auto rounded-2xl">
          <table className="w-full min-w-[780px] border-collapse text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Record / Date</th>
                <th className="px-4 py-3.5">Patient</th>
                <th className="px-4 py-3.5">Doctor</th>
                <th className="px-4 py-3.5">Diagnosis</th>
                <th className="px-4 py-3.5">Vitals</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.map((r) => (
                <tr key={r.id} className="transition-colors hover:bg-blue-50/35">
                  <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                    <div className="font-semibold text-blue-700">{r.recordCode}</div>
                    <div className="text-slate-500">{formatDateShort(r.visitDate)}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{r.patientName}</div>
                    <div className="text-xs text-slate-500">{r.patientCode}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-800">{r.doctorName}</td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{r.diagnosis}</div>
                    <div className="max-w-[240px] truncate text-xs text-slate-500">
                      {r.chiefComplaint}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                    {r.vitalsBp || '—'} · {r.vitalsTemp || '—'} · {r.vitalsPulse || '—'}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setViewRecord(r)}
                        className="rounded-md px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
                      >
                        View
                      </button>
                      {canWrite ? (
                        <button
                          type="button"
                          onClick={() => openEdit(r)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      ) : null}
                      {user.role === 'admin' ? (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(r)}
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

      {/* Create / Edit Modal */}
      <Modal
        open={formOpen}
        title={editing ? `Edit Medical Record · ${editing.recordCode}` : 'New Medical Record'}
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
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
            <Field label="Attending Doctor" required>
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
            <Field label="Visit Date" required>
              <input
                type="date"
                required
                value={form.visitDate}
                onChange={(e) => setForm({ ...form, visitDate: e.target.value })}
                className={inputClassName}
              />
            </Field>
          </div>

          <div className="grid gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 sm:grid-cols-4">
            <Field label="Blood Pressure">
              <input
                type="text"
                placeholder="120/80 mmHg"
                value={form.vitalsBp}
                onChange={(e) => setForm({ ...form, vitalsBp: e.target.value })}
                className={inputClassName}
              />
            </Field>
            <Field label="Temperature">
              <input
                type="text"
                placeholder="98.6 °F"
                value={form.vitalsTemp}
                onChange={(e) => setForm({ ...form, vitalsTemp: e.target.value })}
                className={inputClassName}
              />
            </Field>
            <Field label="Pulse">
              <input
                type="text"
                placeholder="72 bpm"
                value={form.vitalsPulse}
                onChange={(e) => setForm({ ...form, vitalsPulse: e.target.value })}
                className={inputClassName}
              />
            </Field>
            <Field label="Weight">
              <input
                type="text"
                placeholder="70 kg"
                value={form.vitalsWeight}
                onChange={(e) => setForm({ ...form, vitalsWeight: e.target.value })}
                className={inputClassName}
              />
            </Field>
          </div>

          <Field label="Chief Complaint" required>
            <input
              type="text"
              required
              value={form.chiefComplaint}
              onChange={(e) => setForm({ ...form, chiefComplaint: e.target.value })}
              className={inputClassName}
              placeholder="Persistent dry cough for 5 days"
            />
          </Field>
          <Field label="Diagnosis" required>
            <input
              type="text"
              required
              value={form.diagnosis}
              onChange={(e) => setForm({ ...form, diagnosis: e.target.value })}
              className={inputClassName}
              placeholder="Acute upper respiratory tract infection"
            />
          </Field>
          <Field label="Treatment Plan & Notes">
            <textarea
              rows={3}
              value={form.treatmentPlan}
              onChange={(e) => setForm({ ...form, treatmentPlan: e.target.value })}
              className={inputClassName}
              placeholder="Recommended rest, hydration, medications, lab orders..."
            />
          </Field>
          <Field label="Follow-Up Date">
            <input
              type="date"
              value={form.followUpDate}
              onChange={(e) => setForm({ ...form, followUpDate: e.target.value })}
              className={`${inputClassName} sm:max-w-xs`}
            />
          </Field>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button type="button" onClick={() => setFormOpen(false)} className={secondaryBtnClassName}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={primaryBtnClassName}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Save Record'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Printable Record Detail Modal */}
      <Modal
        open={Boolean(viewRecord)}
        title={viewRecord ? `Clinical Record · ${viewRecord.recordCode}` : ''}
        subtitle={
          viewRecord
            ? `${viewRecord.patientName} (${viewRecord.patientCode}) · ${formatDateShort(viewRecord.visitDate)}`
            : undefined
        }
        onClose={() => setViewRecord(null)}
        size="md"
      >
        {viewRecord ? (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-4 font-mono text-xs tabular-nums">
              <div>BP: <strong className="text-slate-900">{viewRecord.vitalsBp || '—'}</strong></div>
              <div>Temp: <strong className="text-slate-900">{viewRecord.vitalsTemp || '—'}</strong></div>
              <div>Pulse: <strong className="text-slate-900">{viewRecord.vitalsPulse || '—'}</strong></div>
              <div>Weight: <strong className="text-slate-900">{viewRecord.vitalsWeight || '—'}</strong></div>
            </div>
            <div>
              <span className="text-xs font-semibold text-slate-500">Attending Physician</span>
              <p className="font-medium text-slate-900">{viewRecord.doctorName}</p>
            </div>
            <div>
              <span className="text-xs font-semibold text-slate-500">Chief Complaint</span>
              <p className="text-slate-800">{viewRecord.chiefComplaint}</p>
            </div>
            <div>
              <span className="text-xs font-semibold text-slate-500">Diagnosis</span>
              <p className="font-semibold text-slate-900">{viewRecord.diagnosis}</p>
            </div>
            <div>
              <span className="text-xs font-semibold text-slate-500">Treatment Plan</span>
              <p className="whitespace-pre-wrap text-slate-700">{viewRecord.treatmentPlan || '—'}</p>
            </div>
            {viewRecord.followUpDate ? (
              <div>
                <span className="text-xs font-semibold text-slate-500">Follow-Up Date</span>
                <p className="font-mono text-xs text-blue-700">{formatDateShort(viewRecord.followUpDate)}</p>
              </div>
            ) : null}
            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <button type="button" onClick={() => window.print()} className={secondaryBtnClassName}>
                <Printer className="h-4 w-4" />
                Print Record
              </button>
              <button type="button" onClick={() => setViewRecord(null)} className={primaryBtnClassName}>
                Close
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Medical Record"
        message={`Permanently delete medical record ${deleteTarget?.recordCode}?`}
        confirmLabel="Delete"
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
