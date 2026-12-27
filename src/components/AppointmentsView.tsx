import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Plus, Search, Pencil, Ban, Trash2, AlertCircle } from 'lucide-react';
import { apiRequest, formatDateShort } from '../lib/api.ts';
import type {
  Appointment,
  AppointmentStatus,
  AuthUser,
  Department,
  Doctor,
  DoctorSlot,
  Patient,
} from '../types/hms.ts';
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

interface AppointmentsViewProps {
  user: AuthUser;
  preselectPatientId: number | null;
  onClearPreselect: () => void;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function AppointmentsView({
  user,
  preselectPatientId,
  onClearPreselect,
  onToast,
}: AppointmentsViewProps) {
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [deptFilter, setDeptFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Appointment | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    patientId: '',
    doctorId: '',
    appointmentDate: new Date().toISOString().slice(0, 10),
    appointmentTime: '09:00',
    durationMinutes: '30',
    status: 'scheduled' as AppointmentStatus,
    reason: '',
    notes: '',
  });

  const [slots, setSlots] = useState<DoctorSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Appointment | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (dateFilter) qs.set('date', dateFilter);
      if (statusFilter) qs.set('status', statusFilter);
      if (deptFilter) qs.set('departmentId', deptFilter);

      const [apptRes, patRes, docRes, deptRes] = await Promise.all([
        apiRequest<{ appointments: Appointment[] }>(`/api/appointments?${qs.toString()}`),
        apiRequest<{ patients: Patient[] }>('/api/patients'),
        apiRequest<{ doctors: Doctor[] }>('/api/doctors'),
        apiRequest<{ departments: Department[] }>('/api/departments'),
      ]);
      setAppointments(apptRes.appointments);
      setPatients(patRes.patients);
      setDoctors(docRes.doctors);
      setDepartments(deptRes.departments);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load appointments.');
    } finally {
      setLoading(false);
    }
  }, [search, dateFilter, statusFilter, deptFilter, onToast]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadAll(), 180);
    return () => window.clearTimeout(t);
  }, [loadAll]);

  useEffect(() => {
    if (preselectPatientId && !loading && doctors.length > 0) {
      setEditing(null);
      setFormError(null);
      setForm({
        patientId: String(preselectPatientId),
        doctorId: String(doctors[0].id),
        appointmentDate: new Date().toISOString().slice(0, 10),
        appointmentTime: doctors[0].startTime,
        durationMinutes: String(doctors[0].slotDurationMinutes),
        status: 'scheduled',
        reason: '',
        notes: '',
      });
      setFormOpen(true);
      onClearPreselect();
    }
  }, [preselectPatientId, loading, doctors, onClearPreselect]);

  // Live slot availability lookup whenever doctor or date changes in modal
  useEffect(() => {
    if (!formOpen || !form.doctorId || !form.appointmentDate) return;
    let cancelled = false;
    setSlotsLoading(true);
    const exclude = editing ? `&excludeAppointmentId=${editing.id}` : '';
    apiRequest<{ slots: DoctorSlot[] }>(
      `/api/doctors/${form.doctorId}/slots?date=${form.appointmentDate}${exclude}`,
    )
      .then((res) => {
        if (!cancelled) setSlots(res.slots);
      })
      .catch(() => {
        if (!cancelled) setSlots([]);
      })
      .finally(() => {
        if (!cancelled) setSlotsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [formOpen, form.doctorId, form.appointmentDate, editing]);

  const openCreate = () => {
    if (patients.length === 0) {
      onToast('info', 'Register a patient first before booking an appointment.');
      return;
    }
    if (doctors.length === 0) {
      onToast('info', 'Add a doctor first before booking an appointment.');
      return;
    }
    setEditing(null);
    setFormError(null);
    setForm({
      patientId: String(patients[0].id),
      doctorId: String(doctors[0].id),
      appointmentDate: new Date().toISOString().slice(0, 10),
      appointmentTime: doctors[0].startTime,
      durationMinutes: String(doctors[0].slotDurationMinutes),
      status: 'scheduled',
      reason: '',
      notes: '',
    });
    setFormOpen(true);
  };

  const openEdit = (a: Appointment) => {
    setEditing(a);
    setFormError(null);
    setForm({
      patientId: String(a.patientId),
      doctorId: String(a.doctorId),
      appointmentDate: a.appointmentDate,
      appointmentTime: a.appointmentTime,
      durationMinutes: String(a.durationMinutes),
      status: a.status,
      reason: a.reason,
      notes: a.notes ?? '',
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSaving(true);
    try {
      const payload = {
        patientId: Number(form.patientId),
        doctorId: Number(form.doctorId),
        appointmentDate: form.appointmentDate,
        appointmentTime: form.appointmentTime,
        durationMinutes: Number(form.durationMinutes) || 30,
        status: form.status,
        reason: form.reason,
        notes: form.notes,
      };
      if (editing) {
        await apiRequest(`/api/appointments/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onToast('success', 'Appointment updated.');
      } else {
        await apiRequest('/api/appointments', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast('success', 'Appointment booked with conflict check passed.');
      }
      setFormOpen(false);
      await loadAll();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save appointment.');
    } finally {
      setSaving(false);
    }
  };

  const handleCancelAppointment = async (a: Appointment) => {
    try {
      await apiRequest(`/api/appointments/${a.id}/cancel`, { method: 'PATCH' });
      onToast('success', `Appointment ${a.appointmentCode} cancelled.`);
      await loadAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to cancel appointment.');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/appointments/${deleteTarget.id}`, { method: 'DELETE' });
      onToast('success', 'Appointment deleted.');
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete appointment.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Appointments"
        subtitle="Schedule visits, manage consultation status, and prevent double-bookings automatically."
        action={
          <button type="button" onClick={openCreate} className={primaryBtnClassName}>
            <Plus className="h-4 w-4" />
            <span>Book Appointment</span>
          </button>
        }
      />

      <div className="surface-card grid gap-3 rounded-2xl p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Code, patient, doctor, reason..."
            className={`${inputClassName} pl-9`}
          />
        </div>
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className={inputClassName}
          aria-label="Filter by date"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={inputClassName}
        >
          <option value="">All Statuses</option>
          <option value="scheduled">Scheduled</option>
          <option value="confirmed">Confirmed</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
          <option value="no_show">No Show</option>
        </select>
        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className={inputClassName}
        >
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <TableSkeleton rows={6} cols={6} />
      ) : appointments.length === 0 ? (
        <EmptyState
          icon={<CalendarDays className="h-5 w-5" />}
          title="No appointments found"
          description={
            search || dateFilter || statusFilter || deptFilter
              ? 'Clear or adjust filters to inspect other appointment dates.'
              : 'Book your first appointment once you have registered a patient and added a doctor.'
          }
          actionLabel={!search && !dateFilter && !statusFilter && !deptFilter ? 'Book Appointment' : undefined}
          onAction={!search && !dateFilter && !statusFilter && !deptFilter ? openCreate : undefined}
        />
      ) : (
        <div className="surface-card overflow-x-auto rounded-2xl">
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-500">
              <tr>
                <th className="px-5 py-3.5">Date & Time</th>
                <th className="px-4 py-3.5">Patient</th>
                <th className="px-4 py-3.5">Doctor & Dept</th>
                <th className="px-4 py-3.5">Reason</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {appointments.map((a) => (
                <tr key={a.id} className="transition-colors hover:bg-blue-50/35">
                  <td className="px-5 py-3.5 font-mono text-xs tabular-nums whitespace-nowrap">
                    <div className="font-semibold text-slate-900">
                      {formatDateShort(a.appointmentDate)} · {a.appointmentTime}
                    </div>
                    <div className="text-slate-400">
                      {a.appointmentCode} · {a.durationMinutes} min
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-3">
                      <AvatarInitials name={a.patientName ?? 'Patient'} size="sm" />
                      <div>
                        <div className="font-semibold text-slate-900">{a.patientName}</div>
                        <div className="font-mono text-xs text-slate-400">{a.patientCode}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="font-medium text-slate-900">{a.doctorName}</div>
                    <div className="text-xs text-slate-500">
                      {a.departmentName}
                      {a.doctorRoom ? ` · Rm ${a.doctorRoom}` : ''}
                    </div>
                  </td>
                  <td className="max-w-[220px] truncate px-4 py-3.5 text-slate-700" title={a.reason}>
                    {a.reason}
                  </td>
                  <td className="px-4 py-3.5">
                    <StatusText value={a.status} />
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEdit(a)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>
                      {a.status !== 'cancelled' && a.status !== 'completed' ? (
                        <button
                          type="button"
                          onClick={() => void handleCancelAppointment(a)}
                          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-amber-700 hover:bg-amber-50"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                      ) : null}
                      {user.role === 'admin' ? (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(a)}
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

      {/* Book / Update Appointment Modal */}
      <Modal
        open={formOpen}
        title={editing ? `Update Appointment · ${editing.appointmentCode}` : 'Book Appointment'}
        subtitle="Conflicts for both the doctor and the patient are blocked automatically."
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError ? (
            <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{formError}</span>
            </div>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Patient" required>
              <select
                required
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
            <Field label="Doctor" required>
              <select
                required
                value={form.doctorId}
                onChange={(e) => setForm({ ...form, doctorId: e.target.value })}
                className={inputClassName}
              >
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fullName} — {d.departmentName}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Date" required>
              <input
                type="date"
                required
                value={form.appointmentDate}
                onChange={(e) => setForm({ ...form, appointmentDate: e.target.value })}
                className={inputClassName}
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Time" required>
                <input
                  type="time"
                  required
                  value={form.appointmentTime}
                  onChange={(e) => setForm({ ...form, appointmentTime: e.target.value })}
                  className={inputClassName}
                />
              </Field>
              <Field label="Duration">
                <select
                  value={form.durationMinutes}
                  onChange={(e) => setForm({ ...form, durationMinutes: e.target.value })}
                  className={inputClassName}
                >
                  <option value="15">15 min</option>
                  <option value="30">30 min</option>
                  <option value="45">45 min</option>
                  <option value="60">60 min</option>
                </select>
              </Field>
            </div>
          </div>

          {/* Live Slot Picker */}
          <div className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span>Live Slot Availability</span>
              {slotsLoading ? <span className="font-normal text-slate-400">Checking...</span> : null}
            </div>
            {slots.length === 0 ? (
              <p className="text-xs text-slate-500">Pick a doctor and date to preview open slots.</p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {slots.map((s) => {
                  const selected = form.appointmentTime === s.time;
                  return (
                    <button
                      key={s.time}
                      type="button"
                      disabled={!s.available}
                      title={s.reason ?? 'Available'}
                      onClick={() => setForm({ ...form, appointmentTime: s.time })}
                      className={`rounded-md border px-2.5 py-1 font-mono text-xs tabular-nums transition-colors ${
                        !s.available
                          ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 line-through'
                          : selected
                            ? 'border-blue-700 bg-blue-700 text-white'
                            : 'border-slate-300 bg-white text-slate-700 hover:border-blue-500 hover:text-blue-700'
                      }`}
                    >
                      {s.time}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {editing ? (
            <Field label="Status">
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as AppointmentStatus })}
                className={inputClassName}
              >
                <option value="scheduled">Scheduled</option>
                <option value="confirmed">Confirmed</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
                <option value="no_show">No Show</option>
              </select>
            </Field>
          ) : null}

          <Field label="Reason for Visit" required>
            <input
              type="text"
              required
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              className={inputClassName}
              placeholder="Annual checkup, chest pain follow-up..."
            />
          </Field>
          <Field label="Additional Notes">
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className={inputClassName}
              placeholder="Referral details, pre-visit prep..."
            />
          </Field>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button type="button" onClick={() => setFormOpen(false)} className={secondaryBtnClassName}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={primaryBtnClassName}>
              {saving ? 'Checking & Saving...' : editing ? 'Update Appointment' : 'Book Appointment'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Appointment"
        message={`Permanently delete appointment ${deleteTarget?.appointmentCode}?`}
        confirmLabel="Delete"
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
