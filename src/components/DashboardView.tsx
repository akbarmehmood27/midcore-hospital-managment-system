import { useCallback, useEffect, useState } from 'react';
import {
  Users,
  Stethoscope,
  CalendarDays,
  CalendarCheck,
  Building2,
  Pill,
  FileText,
  RefreshCw,
  ArrowUpRight,
  Plus,
} from 'lucide-react';
import { apiRequest, formatDateShort, formatDateTimeShort, humanizeLabel } from '../lib/api.ts';
import type { AuthUser, DashboardData } from '../types/hms.ts';
import {
  AvatarInitials,
  EmptyState,
  StatusText,
  TableSkeleton,
} from './ui.tsx';

export type NavSection =
  | 'dashboard'
  | 'patients'
  | 'doctors'
  | 'departments'
  | 'appointments'
  | 'records'
  | 'prescriptions'
  | 'reports'
  | 'users'
  | 'notifications';

interface DashboardViewProps {
  user: AuthUser;
  onNavigate: (section: NavSection) => void;
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
  onUnreadChange: (count: number) => void;
}

const STATUS_COLORS: Record<string, string> = {
  completed: '#059669',
  confirmed: '#2563EB',
  scheduled: '#D97706',
  cancelled: '#DC2626',
  no_show: '#64748B',
};

function StatusDonutChart({
  items,
  total,
}: {
  items: { status: string; count: number }[];
  total: number;
}) {
  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  const completed = items.find((i) => i.status === 'completed')?.count ?? 0;
  const completionPct = total > 0 ? Math.round((completed / total) * 100) : 0;

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <div className="relative h-32 w-32 shrink-0">
        <svg viewBox="0 0 128 128" className="h-32 w-32 -rotate-90" role="img" aria-label="Appointment status chart">
          <circle cx="64" cy="64" r={radius} fill="none" stroke="#EEF2F7" strokeWidth="14" />
          {total > 0
            ? items.map((item) => {
                const segLen = (item.count / total) * circumference;
                const currentOffset = offset;
                offset += segLen;
                return (
                  <circle
                    key={item.status}
                    cx="64"
                    cy="64"
                    r={radius}
                    fill="none"
                    stroke={STATUS_COLORS[item.status] ?? '#1D4ED8'}
                    strokeWidth="14"
                    strokeDasharray={`${segLen} ${circumference - segLen}`}
                    strokeDashoffset={-currentOffset}
                    strokeLinecap="butt"
                  />
                );
              })
            : null}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="font-mono text-xl font-bold text-slate-900 tabular-nums">
            {completionPct}%
          </span>
          <span className="text-[11px] font-medium text-slate-500">completed</span>
        </div>
      </div>

      <ul className="w-full flex-1 space-y-2.5 text-sm">
        {items.length === 0 ? (
          <li className="text-xs text-slate-500">No appointment records yet.</li>
        ) : (
          items.map((item) => (
            <li key={item.status} className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-slate-700">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-sm"
                  style={{ backgroundColor: STATUS_COLORS[item.status] ?? '#1D4ED8' }}
                />
                <span>{humanizeLabel(item.status)}</span>
              </span>
              <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                {item.count}
              </span>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

export function DashboardView({
  user,
  onNavigate,
  onToast,
  onUnreadChange,
}: DashboardViewProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<DashboardData>('/api/dashboard');
      setData(res);
      onUnreadChange(res.stats.unreadNotifications);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  }, [onToast, onUnreadChange]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const handleQuickStatus = async (
    appointmentId: number,
    status: 'confirmed' | 'completed' | 'cancelled',
  ) => {
    setUpdatingId(appointmentId);
    try {
      await apiRequest(`/api/appointments/${appointmentId}`, {
        method: 'PUT',
        body: JSON.stringify({ status }),
      });
      onToast('success', `Appointment marked as ${humanizeLabel(status)}.`);
      await loadDashboard();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to update appointment.');
    } finally {
      setUpdatingId(null);
    }
  };

  const s = data?.stats;
  const maxDeptCount = Math.max(1, ...(data?.departmentLoad.map((d) => d.count) ?? [1]));

  return (
    <div className="space-y-6">
      {/* Executive Clinical Hero Banner */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0B295E] via-[#13479E] to-[#1D4ED8] px-6 py-7 text-white shadow-lg shadow-blue-950/15 sm:px-8">
        {/* Subtle Architectural Grid Accent */}
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute right-0 bottom-0 h-full w-1/2 opacity-[0.09]"
          viewBox="0 0 400 220"
          fill="none"
        >
          <path d="M40 0v220M100 0v220M160 0v220M220 0v220M280 0v220M340 0v220" stroke="#fff" strokeWidth="1" />
          <path d="M0 44h400M0 88h400M0 132h400M0 176h400" stroke="#fff" strokeWidth="1" />
          <circle cx="310" cy="110" r="88" stroke="#fff" strokeWidth="1.5" />
          <circle cx="310" cy="110" r="52" stroke="#fff" strokeWidth="1" />
        </svg>

        <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2">
            <p className="text-xs font-medium text-sky-200">
              {data ? formatDateShort(data.todayDate) : 'Today'} · {humanizeLabel(user.role)} Workspace
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-balance sm:text-3xl">
              Welcome back, {user.fullName}
            </h1>
            <p className="max-w-xl text-sm text-blue-100">
              {s
                ? `${s.todaysAppointments} appointments scheduled today · ${s.availableDoctors} doctors available · ${s.activePrescriptions} active prescriptions awaiting completion.`
                : 'Loading live hospital operations summary...'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('appointments')}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-blue-900 shadow-sm transition-all hover:bg-blue-50 whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Book Appointment
            </button>
            <button
              type="button"
              onClick={() => onNavigate('patients')}
              className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition-all hover:bg-white/20 whitespace-nowrap"
            >
              <Users className="h-4 w-4" />
              Patients
            </button>
            <button
              type="button"
              onClick={() => void loadDashboard()}
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/8 px-3 py-2.5 text-sm font-medium text-blue-50 transition-all hover:bg-white/18 whitespace-nowrap"
              aria-label="Refresh dashboard"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Primary KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate('patients')}
          className="surface-card surface-card-hover group rounded-2xl p-5 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <Users className="h-5 w-5" />
            </span>
            <ArrowUpRight className="h-4 w-4 text-slate-300 transition-colors group-hover:text-blue-700" />
          </div>
          <p className="mt-4 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {s ? s.totalPatients : '—'}
          </p>
          <div className="mt-1 text-sm font-semibold text-slate-700">Total Patients</div>
          <p className="mt-0.5 text-xs text-slate-500">View profiles and history</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('doctors')}
          className="surface-card surface-card-hover group rounded-2xl p-5 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <Stethoscope className="h-5 w-5" />
            </span>
            <ArrowUpRight className="h-4 w-4 text-slate-300 transition-colors group-hover:text-sky-700" />
          </div>
          <p className="mt-4 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {s ? s.totalDoctors : '—'}
          </p>
          <div className="mt-1 text-sm font-semibold text-slate-700">Total Doctors</div>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {s ? `${s.availableDoctors} available right now` : '—'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('appointments')}
          className="surface-card surface-card-hover group rounded-2xl p-5 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
              <CalendarDays className="h-5 w-5" />
            </span>
            <ArrowUpRight className="h-4 w-4 text-slate-300 transition-colors group-hover:text-indigo-700" />
          </div>
          <p className="mt-4 font-mono text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {s ? s.totalAppointments : '—'}
          </p>
          <div className="mt-1 text-sm font-semibold text-slate-700">Total Appointments</div>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {s ? `${s.completedAppointments} completed · ${s.cancelledAppointments} cancelled` : '—'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('appointments')}
          className="surface-card surface-card-hover group rounded-2xl p-5 text-left"
        >
          <div className="flex items-center justify-between">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <CalendarCheck className="h-5 w-5" />
            </span>
            <ArrowUpRight className="h-4 w-4 text-slate-300 transition-colors group-hover:text-emerald-700" />
          </div>
          <p className="mt-4 font-mono text-3xl font-bold tracking-tight text-blue-700 tabular-nums">
            {s ? s.todaysAppointments : '—'}
          </p>
          <div className="mt-1 text-sm font-semibold text-slate-700">Today&apos;s Appointments</div>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {s ? `${s.activePrescriptions} active prescriptions` : '—'}
          </p>
        </button>
      </div>

      {/* Quick Operational Bar */}
      {s ? (
        <div className="surface-card flex flex-wrap items-center justify-between gap-4 rounded-2xl px-6 py-4 text-sm text-slate-600">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <button
              type="button"
              onClick={() => onNavigate('departments')}
              className="flex items-center gap-2 transition-colors hover:text-blue-700"
            >
              <Building2 className="h-4 w-4 text-blue-600" />
              <span>Departments</span>
              <strong className="font-mono text-slate-900 tabular-nums">{s.totalDepartments}</strong>
            </button>
            <span aria-hidden="true" className="text-slate-200">|</span>
            <button
              type="button"
              onClick={() => onNavigate('records')}
              className="flex items-center gap-2 transition-colors hover:text-blue-700"
            >
              <FileText className="h-4 w-4 text-indigo-600" />
              <span>Medical Records</span>
              <strong className="font-mono text-slate-900 tabular-nums">{s.totalMedicalRecords}</strong>
            </button>
            <span aria-hidden="true" className="text-slate-200">|</span>
            <button
              type="button"
              onClick={() => onNavigate('prescriptions')}
              className="flex items-center gap-2 transition-colors hover:text-blue-700"
            >
              <Pill className="h-4 w-4 text-emerald-600" />
              <span>Active Prescriptions</span>
              <strong className="font-mono text-slate-900 tabular-nums">{s.activePrescriptions}</strong>
            </button>
          </div>
          {(user.role === 'admin' || user.role === 'doctor') ? (
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap"
            >
              Open full analytics report →
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Main Split Workspace */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Left: Today's Schedule + Activity Timeline */}
        <div className="space-y-6 xl:col-span-8">
          <section className="surface-card overflow-hidden rounded-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Today&apos;s Appointment Schedule</h2>
                <p className="text-xs text-slate-500">Live consultations and check-in actions</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('appointments')}
                className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap"
              >
                Full schedule →
              </button>
            </div>

            {loading ? (
              <div className="p-4">
                <TableSkeleton rows={4} cols={5} />
              </div>
            ) : !data || data.todaysSchedule.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<CalendarDays className="h-5 w-5" />}
                  title="No appointments scheduled for today"
                  description="Book a patient appointment to populate today's live clinical schedule."
                  actionLabel="Book Appointment"
                  onAction={() => onNavigate('appointments')}
                />
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[660px] border-collapse text-left text-sm">
                  <thead className="border-b border-slate-100 bg-slate-50/60 text-xs font-semibold text-slate-500">
                    <tr>
                      <th className="px-6 py-3">Time</th>
                      <th className="px-4 py-3">Patient</th>
                      <th className="px-4 py-3">Physician</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-6 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.todaysSchedule.map((appt) => (
                      <tr key={appt.id} className="transition-colors hover:bg-blue-50/35">
                        <td className="px-6 py-3.5 font-mono text-xs tabular-nums whitespace-nowrap">
                          <div className="font-semibold text-slate-900">{appt.appointmentTime}</div>
                          <div className="text-[11px] text-slate-400">{appt.appointmentCode}</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-3">
                            <AvatarInitials name={appt.patientName ?? 'Patient'} size="sm" />
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-slate-900">
                                {appt.patientName}
                              </div>
                              <div className="max-w-[210px] truncate text-xs text-slate-500">
                                {appt.reason}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-medium text-slate-900">{appt.doctorName}</div>
                          <div className="text-xs text-slate-500">
                            {appt.departmentName}
                            {appt.doctorRoom ? ` · Rm ${appt.doctorRoom}` : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusText value={appt.status} />
                        </td>
                        <td className="px-6 py-3.5 text-right">
                          <div className="inline-flex items-center gap-2 whitespace-nowrap">
                            {appt.status === 'scheduled' ? (
                              <button
                                type="button"
                                disabled={updatingId === appt.id}
                                onClick={() => void handleQuickStatus(appt.id, 'confirmed')}
                                className="rounded-lg bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-100 disabled:opacity-50"
                              >
                                Confirm
                              </button>
                            ) : null}
                            {appt.status === 'scheduled' || appt.status === 'confirmed' ? (
                              <>
                                <button
                                  type="button"
                                  disabled={updatingId === appt.id}
                                  onClick={() => void handleQuickStatus(appt.id, 'completed')}
                                  className="rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-50"
                                >
                                  Complete
                                </button>
                                <button
                                  type="button"
                                  disabled={updatingId === appt.id}
                                  onClick={() => void handleQuickStatus(appt.id, 'cancelled')}
                                  className="rounded-lg bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <span className="text-xs text-slate-400">Done</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="surface-card rounded-2xl p-6">
            <h2 className="mb-4 text-base font-bold text-slate-900">Recent Activities</h2>
            {!data || data.recentActivities.length === 0 ? (
              <p className="text-sm text-slate-500">
                Activity entries appear automatically as staff manage hospital records.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.recentActivities.map((act) => (
                  <li key={act.id} className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0">
                    <div className="flex min-w-0 items-start gap-3">
                      <AvatarInitials name={act.actorName} size="sm" />
                      <div className="min-w-0">
                        <p className="text-sm text-slate-700">
                          <span className="font-semibold text-slate-900">{act.actorName}</span>{' '}
                          {act.action}{' '}
                          <span className="font-medium text-slate-900">{act.entityLabel}</span>
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {humanizeLabel(act.entityType)}
                          {act.details ? ` · ${act.details}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                      {formatDateTimeShort(act.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Right: Appointment Status Donut + Department Utilization */}
        <aside className="space-y-6 xl:col-span-4">
          <div className="surface-card rounded-2xl p-6">
            <h2 className="mb-5 text-base font-bold text-slate-900">Appointment Outcomes</h2>
            <StatusDonutChart
              items={data?.statusBreakdown ?? []}
              total={s?.totalAppointments ?? 0}
            />
          </div>

          <div className="surface-card rounded-2xl p-6">
            <div className="mb-5 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">Department Load</h2>
              <button
                type="button"
                onClick={() => onNavigate('departments')}
                className="text-xs font-semibold text-blue-700 hover:underline"
              >
                Manage
              </button>
            </div>
            {!data || data.departmentLoad.length === 0 ? (
              <p className="text-sm text-slate-500">
                No departments created yet. Add hospital departments to organize doctors.
              </p>
            ) : (
              <div className="space-y-4">
                {data.departmentLoad.map((dept) => (
                  <div key={dept.departmentName} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-semibold text-slate-800">{dept.departmentName}</span>
                      <span className="shrink-0 font-mono text-slate-500 tabular-nums">
                        {dept.count} appts · {dept.doctorCount} dr
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-blue-700 to-sky-500 transition-all"
                        style={{
                          width: `${Math.max(dept.count > 0 ? 8 : 0, (dept.count / maxDeptCount) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
