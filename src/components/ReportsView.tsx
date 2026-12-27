import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Download, RefreshCw } from 'lucide-react';
import { apiRequest, downloadCsv, formatDateShort, humanizeLabel } from '../lib/api.ts';
import type { ReportsData } from '../types/hms.ts';
import {
  EmptyState,
  PageHeader,
  TableSkeleton,
  inputClassName,
  primaryBtnClassName,
  secondaryBtnClassName,
} from './ui.tsx';

interface ReportsViewProps {
  onToast: (type: 'success' | 'error' | 'info', text: string) => void;
}

export function ReportsView({ onToast }: ReportsViewProps) {
  const [data, setData] = useState<ReportsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const res = await apiRequest<ReportsData>(`/api/reports?${qs.toString()}`);
      setData(res);
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load reports.');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, onToast]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const handleExportCsv = () => {
    if (!data) return;
    downloadCsv(
      `medcore-hospital-report-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Doctor', 'Department', 'Total Appointments', 'Completed Appointments'],
      data.doctorWorkload.map((w) => [
        w.doctorName,
        w.departmentName,
        w.totalAppointments,
        w.completedAppointments,
      ]),
    );
    onToast('success', 'CSV report downloaded.');
  };

  const maxDept = Math.max(1, ...(data?.appointmentsByDepartment.map((d) => d.count) ?? [1]));
  const maxTrend = Math.max(1, ...(data?.dailyTrend.map((d) => d.count) ?? [1]));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Analytics"
        subtitle="Real-time hospital utilization, doctor workload, and patient demographic summaries from PostgreSQL."
        action={
          <>
            <button type="button" onClick={() => void loadReports()} className={secondaryBtnClassName}>
              <RefreshCw className="h-4 w-4" />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!data || data.doctorWorkload.length === 0}
              className={primaryBtnClassName}
            >
              <Download className="h-4 w-4" />
              <span>Export CSV</span>
            </button>
          </>
        }
      />

      {/* Date Range Filter */}
      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="space-y-1">
          <label className="block text-xs font-semibold text-slate-600">From Date</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className={`${inputClassName} w-44`}
          />
        </div>
        <div className="space-y-1">
          <label className="block text-xs font-semibold text-slate-600">To Date</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className={`${inputClassName} w-44`}
          />
        </div>
        {fromDate || toDate ? (
          <button
            type="button"
            onClick={() => {
              setFromDate('');
              setToDate('');
            }}
            className={secondaryBtnClassName}
          >
            Clear Range
          </button>
        ) : null}
      </div>

      {loading ? (
        <TableSkeleton rows={5} cols={4} />
      ) : !data ? (
        <EmptyState
          icon={<BarChart3 className="h-5 w-5" />}
          title="Report unavailable"
          description="Could not load report aggregates. Try refreshing."
          actionLabel="Retry"
          onAction={() => void loadReports()}
        />
      ) : (
        <div className="space-y-6">
          {/* Summary KPI Strip */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="surface-card rounded-2xl p-5">
              <div className="text-xs font-semibold text-slate-500">Total Appointments</div>
              <div className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                {data.summary.totalAppointments}
              </div>
              <div className="mt-1 text-xs text-slate-500 tabular-nums">
                {data.summary.completedAppointments} completed · {data.summary.cancelledAppointments} cancelled
              </div>
            </div>
            <div className="surface-card rounded-2xl p-5">
              <div className="text-xs font-semibold text-slate-500">Registered Patients</div>
              <div className="mt-2 font-mono text-3xl font-bold text-blue-700 tabular-nums">
                {data.summary.totalPatients}
              </div>
              <div className="mt-1 text-xs text-slate-500 tabular-nums">
                Across {data.summary.totalDoctors} listed doctors
              </div>
            </div>
            <div className="surface-card rounded-2xl p-5">
              <div className="text-xs font-semibold text-slate-500">Medical Records</div>
              <div className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                {data.summary.totalRecords}
              </div>
              <div className="mt-1 text-xs text-slate-500">Recorded consultations</div>
            </div>
            <div className="surface-card rounded-2xl p-5">
              <div className="text-xs font-semibold text-slate-500">Prescriptions</div>
              <div className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                {data.summary.totalPrescriptions}
              </div>
              <div className="mt-1 text-xs text-slate-500 tabular-nums">
                {data.summary.activePrescriptions} active · {data.summary.dispensedPrescriptions} dispensed
              </div>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Department Volume */}
            <div className="surface-card rounded-2xl p-6">
              <h2 className="mb-5 text-base font-bold text-slate-900">Appointments by Department</h2>
              {data.appointmentsByDepartment.length === 0 ? (
                <p className="text-sm text-slate-500">No department data available yet.</p>
              ) : (
                <div className="space-y-4">
                  {data.appointmentsByDepartment.map((d) => (
                    <div key={d.departmentName} className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-slate-800">{d.departmentName}</span>
                        <span className="font-mono font-semibold text-slate-600 tabular-nums">{d.count}</span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-blue-700 to-sky-500"
                          style={{ width: `${Math.max(d.count > 0 ? 6 : 0, (d.count / maxDept) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Status & Demographics */}
            <div className="surface-card rounded-2xl p-6">
              <h2 className="mb-5 text-base font-bold text-slate-900">Status & Patient Breakdown</h2>
              <div className="grid gap-6 sm:grid-cols-2">
                <div>
                  <h3 className="mb-2 text-xs font-semibold text-slate-500">Appointments by Status</h3>
                  {data.appointmentsByStatus.length === 0 ? (
                    <p className="text-xs text-slate-400">No bookings recorded.</p>
                  ) : (
                    <ul className="space-y-1.5 text-sm">
                      {data.appointmentsByStatus.map((row) => (
                        <li key={row.status} className="flex items-center justify-between">
                          <span className="text-slate-700">{humanizeLabel(row.status)}</span>
                          <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                            {row.count}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <h3 className="mb-2 text-xs font-semibold text-slate-500">Patients by Blood Group</h3>
                  {data.patientsByBloodGroup.length === 0 ? (
                    <p className="text-xs text-slate-400">No patients registered.</p>
                  ) : (
                    <ul className="space-y-1.5 text-sm">
                      {data.patientsByBloodGroup.map((row) => (
                        <li key={row.bloodGroup} className="flex items-center justify-between">
                          <span className="text-slate-700">{row.bloodGroup}</span>
                          <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                            {row.count}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Daily Volume Trend */}
          <div className="surface-card rounded-2xl p-6">
            <h2 className="mb-5 text-base font-bold text-slate-900">Daily Appointment Volume</h2>
            {data.dailyTrend.length === 0 ? (
              <p className="text-sm text-slate-500">No appointment trend data in the selected range.</p>
            ) : (
              <div className="flex h-48 items-end gap-3 overflow-x-auto pb-2">
                {data.dailyTrend.map((d) => (
                  <div key={d.date} className="flex min-w-[52px] flex-1 flex-col items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-800 tabular-nums">
                      {d.count}
                    </span>
                    <div className="flex h-28 w-full items-end rounded-lg bg-slate-50/70 px-1.5">
                      <div
                        className="w-full rounded-t-lg bg-gradient-to-t from-blue-800 to-sky-500 transition-all"
                        style={{ height: `${Math.max(12, (d.count / maxTrend) * 100)}%` }}
                      />
                    </div>
                    <span className="text-[11px] font-medium text-slate-500 whitespace-nowrap">
                      {formatDateShort(d.date).replace(/, \d{4}$/, '')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Doctor Workload Table */}
          <div className="surface-card overflow-x-auto rounded-2xl">
            <div className="border-b border-slate-100 px-6 py-4">
              <h2 className="text-base font-bold text-slate-900">Doctor Workload Summary</h2>
            </div>
            {data.doctorWorkload.length === 0 ? (
              <p className="p-5 text-sm text-slate-500">No doctors available in the report.</p>
            ) : (
              <table className="w-full min-w-[540px] border-collapse text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Doctor</th>
                    <th className="px-5 py-3">Department</th>
                    <th className="px-5 py-3 text-right">Total Appointments</th>
                    <th className="px-5 py-3 text-right">Completed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.doctorWorkload.map((w) => (
                    <tr key={`${w.doctorName}-${w.departmentName}`} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-medium text-slate-900">{w.doctorName}</td>
                      <td className="px-5 py-3 text-slate-600">{w.departmentName}</td>
                      <td className="px-5 py-3 text-right font-mono text-xs tabular-nums">
                        {w.totalAppointments}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                        {w.completedAppointments}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
