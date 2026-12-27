import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  Plus,
  Users,
  Eye,
  Pencil,
  Trash2,
  CalendarDays,
  FileText,
  Pill,
} from 'lucide-react';
import { apiRequest, formatDateShort } from '../lib/api.ts';
import type { AuthUser, Patient, PatientDetailResponse } from '../types/hms.ts';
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

interface PatientsViewProps {
  user: AuthUser;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
  onBookForPatient: (patientId: number) => void;
}

const EMPTY_FORM = {
  fullName: '',
  email: '',
  phone: '',
  dateOfBirth: '',
  gender: 'Male' as 'Male' | 'Female' | 'Other',
  bloodGroup: '',
  address: '',
  emergencyContactName: '',
  emergencyContactPhone: '',
  allergies: '',
  medicalNotes: '',
};

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];

export function PatientsView({ user, onToast, onBookForPatient }: PatientsViewProps) {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [bloodFilter, setBloodFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Patient | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [history, setHistory] = useState<PatientDetailResponse | null>(null);
  const [historyTab, setHistoryTab] = useState<'appointments' | 'records' | 'prescriptions'>('appointments');

  const [deleteTarget, setDeleteTarget] = useState<Patient | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadPatients = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (genderFilter) qs.set('gender', genderFilter);
      if (bloodFilter) qs.set('bloodGroup', bloodFilter);
      const res = await apiRequest<{ patients: Patient[] }>(`/api/patients?${qs.toString()}`);
      setPatients(res.patients);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load patients.');
    } finally {
      setLoading(false);
    }
  }, [search, genderFilter, bloodFilter, onToast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPatients();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [loadPatients]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
  };

  const openEdit = (p: Patient) => {
    setEditing(p);
    setForm({
      fullName: p.fullName,
      email: p.email ?? '',
      phone: p.phone,
      dateOfBirth: p.dateOfBirth,
      gender: p.gender,
      bloodGroup: p.bloodGroup ?? '',
      address: p.address ?? '',
      emergencyContactName: p.emergencyContactName ?? '',
      emergencyContactPhone: p.emergencyContactPhone ?? '',
      allergies: p.allergies ?? '',
      medicalNotes: p.medicalNotes ?? '',
    });
    setFormOpen(true);
  };

  const openHistory = async (p: Patient) => {
    setHistoryOpen(true);
    setHistoryLoading(true);
    setHistoryTab('appointments');
    setHistory(null);
    try {
      const res = await apiRequest<PatientDetailResponse>(`/api/patients/${p.id}`);
      setHistory(res);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load patient history.');
      setHistoryOpen(false);
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await apiRequest(`/api/patients/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        onToast('success', 'Patient record updated.');
      } else {
        await apiRequest('/api/patients', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        onToast('success', 'New patient registered.');
      }
      setFormOpen(false);
      await loadPatients();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save patient.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/patients/${deleteTarget.id}`, { method: 'DELETE' });
      onToast('success', 'Patient record deleted.');
      setDeleteTarget(null);
      await loadPatients();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete patient.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Patients"
        subtitle="Register patients, maintain demographics and allergies, and inspect complete clinical history."
        action={
          <button type="button" onClick={openCreate} className={primaryBtnClassName}>
            <Plus className="h-4 w-4" />
            <span>Register Patient</span>
          </button>
        }
      />

      {/* Search & Filter Toolbar */}
      <div className="surface-card flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name, patient ID, phone, or email..."
            className={`${inputClassName} pl-9`}
          />
        </div>
        <select
          value={genderFilter}
          onChange={(e) => setGenderFilter(e.target.value)}
          className={`${inputClassName} sm:w-40`}
          aria-label="Filter by gender"
        >
          <option value="">All Genders</option>
          <option value="Male">Male</option>
          <option value="Female">Female</option>
          <option value="Other">Other</option>
        </select>
        <select
          value={bloodFilter}
          onChange={(e) => setBloodFilter(e.target.value)}
          className={`${inputClassName} sm:w-40`}
          aria-label="Filter by blood group"
        >
          <option value="">All Blood Types</option>
          {BLOOD_GROUPS.map((bg) => (
            <option key={bg} value={bg}>
              {bg}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : patients.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title="No patient records found"
          description={
            search || genderFilter || bloodFilter
              ? 'Adjust your search or filters to view matching patient records.'
              : 'Register your first patient to start booking appointments and tracking clinical history.'
          }
          actionLabel={!search && !genderFilter && !bloodFilter ? 'Register Patient' : undefined}
          onAction={!search && !genderFilter && !bloodFilter ? openCreate : undefined}
        />
      ) : (
        <div className="surface-card overflow-x-auto rounded-2xl">
          <table className="w-full min-w-[780px] border-collapse text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Patient</th>
                <th className="px-4 py-3.5">Contact</th>
                <th className="px-4 py-3.5">Demographics</th>
                <th className="px-4 py-3.5">Allergies</th>
                <th className="px-4 py-3.5">Registered</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {patients.map((p) => (
                <tr key={p.id} className="transition-colors hover:bg-blue-50/35">
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-3">
                      <AvatarInitials name={p.fullName} size="md" />
                      <div>
                        <div className="font-semibold text-slate-900">{p.fullName}</div>
                        <div className="font-mono text-xs text-blue-700 tabular-nums">
                          {p.patientCode}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="font-mono text-xs text-slate-800 tabular-nums">{p.phone}</div>
                    <div className="text-xs text-slate-500">{p.email ?? '—'}</div>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                    {p.gender} · {p.bloodGroup ?? 'Blood N/A'} · DOB {formatDateShort(p.dateOfBirth)}
                  </td>
                  <td className="px-4 py-3.5 text-xs">
                    {p.allergies ? (
                      <span className="font-semibold text-red-700">{p.allergies}</span>
                    ) : (
                      <span className="text-slate-400">None recorded</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                    {formatDateShort(p.createdAt)}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void openHistory(p)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        History
                      </button>
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      {user.role === 'admin' ? (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(p)}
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

      {/* Register / Edit Patient Modal */}
      <Modal
        open={formOpen}
        title={editing ? `Edit Patient · ${editing.patientCode}` : 'Register New Patient'}
        subtitle="All records are stored directly in PostgreSQL."
        onClose={() => setFormOpen(false)}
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
                placeholder="John Carter"
              />
            </Field>
            <Field label="Phone Number" required>
              <input
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={inputClassName}
                placeholder="+1 555 019 2834"
              />
            </Field>
            <Field label="Email Address">
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputClassName}
                placeholder="patient@example.com"
              />
            </Field>
            <Field label="Date of Birth" required>
              <input
                type="date"
                required
                value={form.dateOfBirth}
                onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
                className={inputClassName}
              />
            </Field>
            <Field label="Gender" required>
              <select
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value as 'Male' | 'Female' | 'Other' })}
                className={inputClassName}
              >
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </Field>
            <Field label="Blood Group">
              <select
                value={form.bloodGroup}
                onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
                className={inputClassName}
              >
                <option value="">Not specified</option>
                {BLOOD_GROUPS.map((bg) => (
                  <option key={bg} value={bg}>
                    {bg}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Emergency Contact Name">
              <input
                type="text"
                value={form.emergencyContactName}
                onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })}
                className={inputClassName}
              />
            </Field>
            <Field label="Emergency Contact Phone">
              <input
                type="tel"
                value={form.emergencyContactPhone}
                onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })}
                className={inputClassName}
              />
            </Field>
          </div>

          <Field label="Address">
            <input
              type="text"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              className={inputClassName}
              placeholder="Street, City, State"
            />
          </Field>

          <Field label="Known Allergies">
            <input
              type="text"
              value={form.allergies}
              onChange={(e) => setForm({ ...form, allergies: e.target.value })}
              className={inputClassName}
              placeholder="Penicillin, Peanuts, Latex..."
            />
          </Field>

          <Field label="General Medical Notes">
            <textarea
              rows={3}
              value={form.medicalNotes}
              onChange={(e) => setForm({ ...form, medicalNotes: e.target.value })}
              className={inputClassName}
              placeholder="Chronic conditions, prior surgeries, relevant notes..."
            />
          </Field>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button type="button" onClick={() => setFormOpen(false)} className={secondaryBtnClassName}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={primaryBtnClassName}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Register Patient'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Patient Full Clinical History Modal */}
      <Modal
        open={historyOpen}
        title={history ? `${history.patient.fullName} · ${history.patient.patientCode}` : 'Patient History'}
        subtitle={
          history
            ? `${history.patient.gender} · ${history.patient.bloodGroup ?? 'Blood N/A'} · DOB ${formatDateShort(history.patient.dateOfBirth)} · ${history.patient.phone}`
            : 'Loading clinical history...'
        }
        onClose={() => setHistoryOpen(false)}
        size="xl"
      >
        {historyLoading || !history ? (
          <TableSkeleton rows={4} cols={4} />
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-4 py-3 text-xs text-slate-600">
              <div className="space-y-0.5">
                <div>
                  <strong className="text-slate-800">Allergies:</strong>{' '}
                  {history.patient.allergies || 'None recorded'}
                </div>
                <div>
                  <strong className="text-slate-800">Emergency Contact:</strong>{' '}
                  {history.patient.emergencyContactName || '—'}
                  {history.patient.emergencyContactPhone ? ` (${history.patient.emergencyContactPhone})` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  const id = history.patient.id;
                  setHistoryOpen(false);
                  onBookForPatient(id);
                }}
                className={primaryBtnClassName}
              >
                <CalendarDays className="h-4 w-4" />
                Book Appointment
              </button>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setHistoryTab('appointments')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  historyTab === 'appointments' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <CalendarDays className="h-3.5 w-3.5" />
                Appointments ({history.appointments.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('records')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  historyTab === 'records' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                Medical Records ({history.medicalRecords.length})
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('prescriptions')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  historyTab === 'prescriptions' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <Pill className="h-3.5 w-3.5" />
                Prescriptions ({history.prescriptions.length})
              </button>
            </div>

            {historyTab === 'appointments' ? (
              history.appointments.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No appointments recorded for this patient.</p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {history.appointments.map((a) => (
                    <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                      <div>
                        <div className="font-medium text-slate-900">
                          {a.reason}{' '}
                          <span className="font-mono text-xs text-slate-400">({a.appointmentCode})</span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {a.doctorName} · {a.departmentName} · {formatDateShort(a.appointmentDate)} at {a.appointmentTime}
                        </div>
                      </div>
                      <StatusText value={a.status} />
                    </div>
                  ))}
                </div>
              )
            ) : null}

            {historyTab === 'records' ? (
              history.medicalRecords.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No medical records entered for this patient.</p>
              ) : (
                <div className="space-y-3">
                  {history.medicalRecords.map((r) => (
                    <div key={r.id} className="rounded-lg border border-slate-200 p-4 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-slate-900">{r.diagnosis}</div>
                          <div className="text-xs text-slate-500">
                            {r.recordCode} · {formatDateShort(r.visitDate)} · {r.doctorName}
                          </div>
                        </div>
                        {r.followUpDate ? (
                          <span className="text-xs text-blue-700">Follow-up {formatDateShort(r.followUpDate)}</span>
                        ) : null}
                      </div>
                      <p className="mt-2 text-slate-700">
                        <span className="font-medium">Complaint:</span> {r.chiefComplaint}
                      </p>
                      {r.treatmentPlan ? (
                        <p className="mt-1 text-slate-600">
                          <span className="font-medium">Treatment:</span> {r.treatmentPlan}
                        </p>
                      ) : null}
                      {r.vitalsBp || r.vitalsTemp || r.vitalsPulse || r.vitalsWeight ? (
                        <p className="mt-2 font-mono text-xs text-slate-500 tabular-nums">
                          BP: {r.vitalsBp || '—'} · Temp: {r.vitalsTemp || '—'} · Pulse: {r.vitalsPulse || '—'} · Weight: {r.vitalsWeight || '—'}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              )
            ) : null}

            {historyTab === 'prescriptions' ? (
              history.prescriptions.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500">No prescriptions recorded for this patient.</p>
              ) : (
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {history.prescriptions.map((rx) => (
                    <div key={rx.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                      <div>
                        <div className="font-semibold text-slate-900">
                          {rx.medication} · {rx.dosage}
                        </div>
                        <div className="text-xs text-slate-500">
                          {rx.frequency} for {rx.duration} · {rx.doctorName} · {formatDateShort(rx.prescribedDate)}
                        </div>
                      </div>
                      <StatusText value={rx.status} />
                    </div>
                  ))}
                </div>
              )
            ) : null}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Patient Record"
        message={`Are you sure you want to permanently delete ${deleteTarget?.fullName} (${deleteTarget?.patientCode}) and their associated appointments, records, and prescriptions?`}
        confirmLabel="Delete Patient"
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
