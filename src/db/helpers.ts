import { and, eq, ne, notInArray } from 'drizzle-orm';
import { db } from './index.ts';
import { activityLogs, appointments, notifications } from './schema.ts';
import type { AuthenticatedUser } from '../middleware/auth.ts';

export function cleanStr(value: unknown, maxLen = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export function nullableStr(value: unknown, maxLen = 500): string | null {
  const s = cleanStr(value, maxLen);
  return s.length > 0 ? s : null;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 200;
}

export function isValidDate(dateStr: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr) && !Number.isNaN(Date.parse(dateStr));
}

export function isValidTime(timeStr: string): boolean {
  if (!/^\d{2}:\d{2}$/.test(timeStr)) return false;
  const [h, m] = timeStr.split(':').map(Number);
  return Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59;
}

export function parsePositiveInt(value: unknown): number | null {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) return null;
  return n;
}

export function timeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatCode(prefix: string, id: number): string {
  return `${prefix}-${String(id).padStart(4, '0')}`;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDbErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const e = error as { code?: string; cause?: { code?: string } };
  return e.code ?? e.cause?.code;
}

export async function logActivity(params: {
  actor: AuthenticatedUser | { id: number | null; fullName: string; role: string };
  action: string;
  entityType: string;
  entityLabel: string;
  details?: string;
}): Promise<void> {
  try {
    await db.insert(activityLogs).values({
      actorUserId: params.actor.id,
      actorName: params.actor.fullName,
      actorRole: params.actor.role,
      action: params.action,
      entityType: params.entityType,
      entityLabel: params.entityLabel,
      details: params.details ?? null,
    });
  } catch (err) {
    console.error('Activity log write failed:', err);
  }
}

export async function createNotification(params: {
  userId?: number | null;
  targetRole?: 'all' | 'admin' | 'doctor' | 'receptionist';
  title: string;
  message: string;
  category: 'appointment' | 'patient' | 'prescription' | 'record' | 'system';
}): Promise<void> {
  try {
    await db.insert(notifications).values({
      userId: params.userId ?? null,
      targetRole: params.targetRole ?? 'all',
      title: params.title,
      message: params.message,
      category: params.category,
      isRead: false,
    });
  } catch (err) {
    console.error('Notification write failed:', err);
  }
}

export interface ConflictCheckResult {
  hasConflict: boolean;
  reason?: string;
}

export async function checkAppointmentConflict(params: {
  doctorId: number;
  patientId: number;
  appointmentDate: string;
  appointmentTime: string;
  durationMinutes: number;
  excludeAppointmentId?: number;
}): Promise<ConflictCheckResult> {
  const newStart = timeToMinutes(params.appointmentTime);
  const newEnd = newStart + params.durationMinutes;

  const docConditions = [
    eq(appointments.doctorId, params.doctorId),
    eq(appointments.appointmentDate, params.appointmentDate),
    notInArray(appointments.status, ['cancelled', 'no_show']),
  ];
  if (params.excludeAppointmentId) {
    docConditions.push(ne(appointments.id, params.excludeAppointmentId));
  }

  const docAppts = await db
    .select({
      id: appointments.id,
      appointmentCode: appointments.appointmentCode,
      appointmentTime: appointments.appointmentTime,
      durationMinutes: appointments.durationMinutes,
    })
    .from(appointments)
    .where(and(...docConditions));

  for (const existing of docAppts) {
    const exStart = timeToMinutes(existing.appointmentTime);
    const exEnd = exStart + existing.durationMinutes;
    if (newStart < exEnd && exStart < newEnd) {
      return {
        hasConflict: true,
        reason: `Doctor already has appointment ${existing.appointmentCode} from ${existing.appointmentTime} to ${minutesToTime(exEnd)}.`,
      };
    }
  }

  const patConditions = [
    eq(appointments.patientId, params.patientId),
    eq(appointments.appointmentDate, params.appointmentDate),
    notInArray(appointments.status, ['cancelled', 'no_show']),
  ];
  if (params.excludeAppointmentId) {
    patConditions.push(ne(appointments.id, params.excludeAppointmentId));
  }

  const patAppts = await db
    .select({
      id: appointments.id,
      appointmentCode: appointments.appointmentCode,
      appointmentTime: appointments.appointmentTime,
      durationMinutes: appointments.durationMinutes,
    })
    .from(appointments)
    .where(and(...patConditions));

  for (const existing of patAppts) {
    const exStart = timeToMinutes(existing.appointmentTime);
    const exEnd = exStart + existing.durationMinutes;
    if (newStart < exEnd && exStart < newEnd) {
      return {
        hasConflict: true,
        reason: `Patient already has appointment ${existing.appointmentCode} from ${existing.appointmentTime} to ${minutesToTime(exEnd)}.`,
      };
    }
  }

  return { hasConflict: false };
}
