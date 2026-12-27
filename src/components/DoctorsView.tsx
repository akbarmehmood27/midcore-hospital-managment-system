import React, { useCallback, useEffect, useState } from 'react';
import { Stethoscope, Plus, Search, Pencil, Trash2, Clock } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type { AuthUser, AvailabilityStatus, Department, Doctor, DoctorSlot } from '../types/hms.ts';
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

interface DoctorsViewProps {
  user: AuthUser;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
  onGoToDepartments: () => void;
}

const ALL_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const EMPTY_FORM = {
  fullName: '',
  email: '',
  phone: '',
  departmentId: '',
  specialization: '',
  licenseNumber: '',
  consultationFee: '0',
  roomNumber: '',
  availabilityStatus: 'available' as AvailabilityStatus,
  availableDays: 'Mon,Tue,Wed,Thu,Fri',
  startTime: '09:00',
  endTime: '17:00',
  slotDurationMinutes: '30',
  bio: '',
};

export function DoctorsView({ user, onToast, onGoToDepartments }: DoctorsViewProps) {
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Doctor | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  const [slotsOpen, setSlotsOpen] = useState(false);
  const [slotDoctor, setSlotDoctor] = useState<Doctor | null>(null);
  const [slotDate, setSlotDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [slots, setSlots] = useState<DoctorSlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Doctor | null>(null);
  const [deleting, setDeleting] = useState(false);

  const isAdmin = user.role === 'admin';

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (deptFilter) qs.set('departmentId', deptFilter);
      if (statusFilter) qs.set('status', statusFilter);

      const [docRes, deptRes] = await Promise.all([
        apiRequest<{ doctors: Doctor[] }>(`/api/doctors?${qs.toString()}`),
        apiRequest<{ departments: Department[] }>('/api/departments'),
      ]);
      setDoctors(docRes.doctors);
      setDepartments(deptRes.departments);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load doctors.');
    } finally {
      setLoading(false);
    }
  }, [search, deptFilter, statusFilter, onToast]);

  useEffect(() => {
    const t = window.setTimeout(() => void loadData(), 180);
    return () => window.clearTimeout(t);
  }, [loadData]);

  const loadSlots = useCallback(
    async (docId: number, date: string) => {
      setSlotsLoading(true);
      try {
        const res = await apiRequest<{ slots: DoctorSlot[] }>(`/api/doctors/${docId}/slots?date=${date}`);
        setSlots(res.slots);
      } catch (err) {
        onToast('error', err instanceof Error ? err.message : 'Failed to load schedule slots.');
      } finally {
        setSlotsLoading(false);
      }
    },
    [onToast],
  );

  useEffect(() => {
    if (slotsOpen && slotDoctor) {
      void loadSlots(slotDoctor.id, slotDate);
    }
  }, [slotsOpen, slotDoctor, slotDate, loadSlots]);

  const openCreate = () => {
    if (departments.length === 0) {
      onToast('info', 'Please create at least one department before adding a doctor.');
      onGoToDepartments();
      return;
    }
    setEditing(null);
    setForm({ ...EMPTY_FORM, departmentId: String(departments[0].id) });
    setFormOpen(true);
  };

  const openEdit = (d: Doctor) => {
    setEditing(d);
    setForm({
      fullName: d.fullName,
      email: d.email,
      phone: d.phone ?? '',
      departmentId: String(d.departmentId),
      specialization: d.specialization,
      licenseNumber: d.licenseNumber,
      consultationFee: String(d.consultationFee),
      roomNumber: d.roomNumber ?? '',
      availabilityStatus: d.availabilityStatus,
      availableDays: d.availableDays,
      startTime: d.startTime,
      endTime: d.endTime,
      slotDurationMinutes: String(d.slotDurationMinutes),
      bio: d.bio ?? '',
    });
    setFormOpen(true);
  };

  const toggleDay = (day: string) => {
    const current = form.availableDays
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const next = current.includes(day) ? current.filter((d) => d !== day) : [...current, day];
    setForm({ ...form, availableDays: next.join(',') });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        ...form,
        departmentId: Number(form.departmentId),
        consultationFee: Number(form.consultationFee) || 0,
        slotDurationMinutes: Number(form.slotDurationMinutes) || 30,
      };
      if (editing) {
        await apiRequest(`/api/doctors/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onToast('success', 'Doctor profile updated.');
      } else {
        await apiRequest('/api/doctors', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onToast('success', 'Doctor added to directory.');
      }
      setFormOpen(false);
      await loadData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save doctor profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/doctors/${deleteTarget.id}`, { method: 'DELETE' });
      onToast('success', 'Doctor removed.');
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to delete doctor.');
    } finally {
      setDeleting(false);
    }
  };

  const selectedDays = form.availableDays.split(',').map((d) => d.trim());

  return (
    <div className="space-y-6">
      <PageHeader
        title="Doctors & Availability"
        subtitle="Manage physician profiles, assigned departments, clinic hours, and live booking slots."
        action={
          isAdmin ? (
            <button type="button" onClick={openCreate} className={primaryBtnClassName}>
              <Plus className="h-4 w-4" />
              <span>Add Doctor</span>
            </button>
          ) : undefined
        }
      />

      <div className="surface-card flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by doctor name, specialization, or license..."
            className={`${inputClassName} pl-9`}
          />
        </div>
        <select
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className={`${inputClassName} sm:w-48`}
        >
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className={`${inputClassName} sm:w-48`}
        >
          <option value="">All Statuses</option>
          <option value="available">Available</option>
          <option value="in_consultation">In Consultation</option>
          <option value="on_leave">On Leave</option>
          <option value="off_duty">Off Duty</option>
        </select>
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={6} />
      ) : doctors.length === 0 ? (
        <EmptyState
          icon={<Stethoscope className="h-5 w-5" />}
          title="No doctors in directory"
          description={
            search || deptFilter || statusFilter
              ? 'No doctors match the active filters.'
              : 'Add physicians with their departments and working hours to enable appointment booking.'
          }
          actionLabel={isAdmin && !search && !deptFilter && !statusFilter ? 'Add Doctor' : undefined}
          onAction={isAdmin && !search && !deptFilter && !statusFilter ? openCreate : undefined}
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {doctors.map((d) => {
            const canEdit = isAdmin || (user.role === 'doctor' && d.userId === user.id);
            return (
              <div
                key={d.id}
                className="surface-card surface-card-hover flex flex-col justify-between rounded-2xl p-5"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <AvatarInitials name={d.fullName} size="lg" />
                      <div className="min-w-0">
                        <div className="truncate text-base font-bold text-slate-900">{d.fullName}</div>
                        <div className="truncate text-xs font-medium text-blue-700">
                          {d.specialization}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-slate-100 pt-3.5 text-xs text-slate-600">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Department</span>
                      <span className="font-semibold text-slate-800">{d.departmentName}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Hours</span>
                      <span className="font-mono text-slate-800 tabular-nums">
                        {d.startTime} – {d.endTime} ({d.slotDurationMinutes}m)
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Room / Fee</span>
                      <span className="font-mono text-slate-800 tabular-nums">
                        {d.roomNumber ? `Rm ${d.roomNumber}` : '—'} · ${d.consultationFee}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-400">Days</span>
                      <span className="truncate text-slate-700">{d.availableDays}</span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between gap-2 border-t border-slate-100 pt-3.5">
                  <StatusText value={d.availabilityStatus} />
                  <div className="inline-flex items-center gap-1 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => {
                        setSlotDoctor(d);
                        setSlotsOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100"
                    >
                      <Clock className="h-3.5 w-3.5" />
                      Slots
                    </button>
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => openEdit(d)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
                        aria-label={`Edit ${d.fullName}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                    {isAdmin ? (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(d)}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50"
                        aria-label={`Delete ${d.fullName}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Doctor Modal */}
      <Modal
        open={formOpen}
        title={editing ? `Edit Doctor · ${editing.fullName}` : 'Add Doctor'}
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full Name" required>
              <input
                type="text"
                required
                disabled={!isAdmin}
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className={inputClassName}
                placeholder="Dr. Elena Brooks"
              />
            </Field>
            <Field label="Department" required>
              <select
                required
                disabled={!isAdmin}
                value={form.departmentId}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                className={inputClassName}
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Email Address" required>
              <input
                type="email"
                required
                disabled={!isAdmin}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className={inputClassName}
              />
            </Field>
            <Field label="Phone">
              <input
                type="tel"
                disabled={!isAdmin}
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={inputClassName}
              />
            </Field>
            <Field label="Specialization" required>
              <input
                type="text"
                required
                disabled={!isAdmin}
                value={form.specialization}
                onChange={(e) => setForm({ ...form, specialization: e.target.value })}
                className={inputClassName}
                placeholder="Interventional Cardiology"
              />
            </Field>
            <Field label="License Number" required>
              <input
                type="text"
                required
                disabled={!isAdmin}
                value={form.licenseNumber}
                onChange={(e) => setForm({ ...form, licenseNumber: e.target.value })}
                className={inputClassName}
                placeholder="MD-84920"
              />
            </Field>
            <Field label="Consultation Fee ($)">
              <input
                type="number"
                min={0}
                disabled={!isAdmin}
                value={form.consultationFee}
                onChange={(e) => setForm({ ...form, consultationFee: e.target.value })}
                className={inputClassName}
              />
            </Field>
            <Field label="Room Number">
              <input
                type="text"
                disabled={!isAdmin}
                value={form.roomNumber}
                onChange={(e) => setForm({ ...form, roomNumber: e.target.value })}
                className={inputClassName}
                placeholder="304B"
              />
            </Field>
          </div>

          <div className="grid gap-4 border-t border-slate-100 pt-4 sm:grid-cols-4">
            <Field label="Status">
              <select
                value={form.availabilityStatus}
                onChange={(e) =>
                  setForm({ ...form, availabilityStatus: e.target.value as AvailabilityStatus })
                }
                className={inputClassName}
              >
                <option value="available">Available</option>
                <option value="in_consultation">In Consultation</option>
                <option value="on_leave">On Leave</option>
                <option value="off_duty">Off Duty</option>
              </select>
            </Field>
            <Field label="Start Time" required>
              <input
                type="time"
                required
                value={form.startTime}
                onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                className={inputClassName}
              />
            </Field>
            <Field label="End Time" required>
              <input
                type="time"
                required
                value={form.endTime}
                onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                className={inputClassName}
              />
            </Field>
            <Field label="Slot (min)">
              <select
                value={form.slotDurationMinutes}
                onChange={(e) => setForm({ ...form, slotDurationMinutes: e.target.value })}
                className={inputClassName}
              >
                <option value="15">15 min</option>
                <option value="20">20 min</option>
                <option value="30">30 min</option>
                <option value="45">45 min</option>
                <option value="60">60 min</option>
              </select>
            </Field>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-700">Available Days</span>
            <div className="flex flex-wrap gap-1.5">
              {ALL_DAYS.map((day) => {
                const active = selectedDays.includes(day);
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => toggleDay(day)}
                    className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          <Field label="Profile Summary">
            <textarea
              rows={2}
              value={form.bio}
              onChange={(e) => setForm({ ...form, bio: e.target.value })}
              className={inputClassName}
              placeholder="Clinical background and focus areas..."
            />
          </Field>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button type="button" onClick={() => setFormOpen(false)} className={secondaryBtnClassName}>
              Cancel
            </button>
            <button type="submit" disabled={saving} className={primaryBtnClassName}>
              {saving ? 'Saving...' : editing ? 'Save Changes' : 'Add Doctor'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Live Availability Slots Modal */}
      <Modal
        open={slotsOpen}
        title={slotDoctor ? `Availability · ${slotDoctor.fullName}` : 'Availability Slots'}
        subtitle={
          slotDoctor
            ? `${slotDoctor.departmentName} · ${slotDoctor.startTime} – ${slotDoctor.endTime} · ${slotDoctor.slotDurationMinutes} min intervals`
            : undefined
        }
        onClose={() => setSlotsOpen(false)}
        size="md"
      >
        <div className="space-y-4">
          <Field label="Select Date">
            <input
              type="date"
              value={slotDate}
              onChange={(e) => setSlotDate(e.target.value)}
              className={inputClassName}
            />
          </Field>
          {slotsLoading ? (
            <p className="py-6 text-center text-sm text-slate-500">Checking live bookings...</p>
          ) : slots.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">No slots configured for this physician.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {slots.map((s) => (
                <div
                  key={s.time}
                  title={s.reason ?? 'Available'}
                  className={`rounded-lg border px-2.5 py-2 text-center font-mono text-xs tabular-nums ${
                    s.available
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-slate-200 bg-slate-100 text-slate-400 line-through'
                  }`}
                >
                  <div>{s.time}</div>
                  <div className="mt-0.5 font-sans text-[10px] font-medium no-underline">
                    {s.available ? 'Open' : 'Booked'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Doctor"
        message={`Remove ${deleteTarget?.fullName} from the directory? Doctors with existing appointments or medical records cannot be deleted.`}
        confirmLabel="Remove Doctor"
        busy={deleting}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
