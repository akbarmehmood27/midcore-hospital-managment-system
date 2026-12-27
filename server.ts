import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { and, asc, desc, eq, gte, ilike, inArray, lte, ne, notInArray, or, sql } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';

import { db } from './src/db/index.ts';
import {
  activityLogs,
  appointments,
  departments,
  doctors,
  medicalRecords,
  notifications,
  patients,
  prescriptions,
  users,
} from './src/db/schema.ts';
import {
  checkAppointmentConflict,
  cleanStr,
  createNotification,
  formatCode,
  getDbErrorCode,
  getTodayIsoDate,
  isValidDate,
  isValidEmail,
  isValidTime,
  logActivity,
  minutesToTime,
  nullableStr,
  parsePositiveInt,
  timeToMinutes,
} from './src/db/helpers.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { hashPassword, signSessionToken, verifyPassword } from './src/lib/password.ts';
import { requireAuth, requireRole, type AuthRequest } from './src/middleware/auth.ts';
import type { UserRole } from './src/types/hms.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const VALID_ROLES = new Set<UserRole>(['admin', 'doctor', 'receptionist']);
const VALID_AVAILABILITY = new Set(['available', 'in_consultation', 'on_leave', 'off_duty']);
const VALID_APPT_STATUS = new Set(['scheduled', 'confirmed', 'completed', 'cancelled', 'no_show']);
const VALID_RX_STATUS = new Set(['active', 'dispensed', 'completed', 'cancelled']);
const VALID_GENDER = new Set(['Male', 'Female', 'Other']);
const VALID_BLOOD_GROUP = new Set(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));

// Security response headers (avoid X-Frame-Options so AI Studio preview iframe works)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

function sendServerError(res: Response, err: unknown, fallback: string) {
  console.error(fallback, err);
  res.status(500).json({ error: fallback });
}

function safeUser(u: {
  id: number;
  uid: string;
  fullName: string;
  email: string;
  role: string;
  phone: string | null;
  isActive: boolean;
  createdAt?: Date;
}) {
  return {
    id: u.id,
    uid: u.uid,
    fullName: u.fullName,
    email: u.email,
    role: u.role as UserRole,
    phone: u.phone,
    isActive: u.isActive,
    createdAt: u.createdAt ? u.createdAt.toISOString() : undefined,
  };
}

// ---------------------------------------------------------------------------
// Health Check
// ---------------------------------------------------------------------------
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Authentication Routes
// ---------------------------------------------------------------------------
app.post('/api/auth/register', async (req: Request, res: Response) => {
  try {
    const fullName = cleanStr(req.body?.fullName, 120);
    const email = cleanStr(req.body?.email, 200).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const phone = nullableStr(req.body?.phone, 40);

    if (fullName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const existing = await db.select({ id: users.id }).from(users).where(eq(users.email, email)).limit(1);
    if (existing.length > 0) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = hashPassword(password);
    const uid = `local:${crypto.randomUUID()}`;

    // Atomic bootstrap: first account ever in an empty system receives Admin role.
    // All subsequent public registrations default to lowest-privilege Receptionist role.
    const adminCheck = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, 'admin'))
      .limit(1);
    const assignedRole: UserRole = adminCheck.length === 0 ? 'admin' : 'receptionist';

    const inserted = await db
      .insert(users)
      .values({
        uid,
        fullName,
        email,
        passwordHash,
        role: assignedRole,
        phone,
        isActive: true,
      })
      .returning();

    const user = inserted[0];
    const token = signSessionToken(user.id, user.uid);

    await logActivity({
      actor: { id: user.id, fullName: user.fullName, role: user.role },
      action: 'registered',
      entityType: 'user',
      entityLabel: user.email,
      details: `Account created with ${user.role} role`,
    });

    await createNotification({
      targetRole: 'admin',
      title: 'New Staff Account Registered',
      message: `${user.fullName} (${user.email}) registered with role ${user.role}.`,
      category: 'system',
    });

    res.status(201).json({
      token,
      user: { ...safeUser(user), doctorProfileId: null },
      isFirstAdmin: assignedRole === 'admin',
    });
  } catch (err) {
    if (getDbErrorCode(err) === '23505') {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }
    sendServerError(res, err, 'Failed to register account. Please try again.');
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    const email = cleanStr(req.body?.email, 200).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!isValidEmail(email) || !password) {
      res.status(400).json({ error: 'Please provide both email and password.' });
      return;
    }

    const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const user = rows[0];
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    if (!user.isActive) {
      res.status(403).json({ error: 'This account has been deactivated. Contact an administrator.' });
      return;
    }

    let doctorProfileId: number | null = null;
    if (user.role === 'doctor') {
      const docRows = await db
        .select({ id: doctors.id })
        .from(doctors)
        .where(eq(doctors.userId, user.id))
        .limit(1);
      doctorProfileId = docRows[0]?.id ?? null;
    }

    const token = signSessionToken(user.id, user.uid);
    res.json({ token, user: { ...safeUser(user), doctorProfileId } });
  } catch (err) {
    sendServerError(res, err, 'Unable to sign in right now. Please try again.');
  }
});

app.post('/api/auth/google-sync', async (req: Request, res: Response) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Google authentication token.' });
    return;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = (decoded.email ?? '').toLowerCase();
    if (!email) {
      res.status(400).json({ error: 'Google account must include an email address.' });
      return;
    }
    const displayName = cleanStr(decoded.name ?? email.split('@')[0], 120) || 'Hospital Staff';

    const existingByUid = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);
    if (existingByUid[0]) {
      const u = existingByUid[0];
      if (!u.isActive) {
        res.status(403).json({ error: 'Your account has been deactivated. Contact an administrator.' });
        return;
      }
      const updated = await db
        .update(users)
        .set({ email, updatedAt: new Date() })
        .where(eq(users.id, u.id))
        .returning();
      let doctorProfileId: number | null = null;
      if (updated[0].role === 'doctor') {
        const docRows = await db
          .select({ id: doctors.id })
          .from(doctors)
          .where(eq(doctors.userId, updated[0].id))
          .limit(1);
        doctorProfileId = docRows[0]?.id ?? null;
      }
      res.json({ user: { ...safeUser(updated[0]), doctorProfileId } });
      return;
    }

    // Link existing account with same verified email, or create new atomically
    const existingByEmail = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existingByEmail[0]) {
      if (!existingByEmail[0].isActive) {
        res.status(403).json({ error: 'Your account has been deactivated. Contact an administrator.' });
        return;
      }
      const linked = await db
        .update(users)
        .set({ uid: decoded.uid, updatedAt: new Date() })
        .where(eq(users.id, existingByEmail[0].id))
        .returning();
      res.json({ user: { ...safeUser(linked[0]), doctorProfileId: null } });
      return;
    }

    const adminCheck = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, 'admin'))
      .limit(1);
    const assignedRole: UserRole = adminCheck.length === 0 ? 'admin' : 'receptionist';

    const inserted = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        fullName: displayName,
        email,
        role: assignedRole,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, updatedAt: new Date() },
      })
      .returning();

    const u = inserted[0];
    await logActivity({
      actor: { id: u.id, fullName: u.fullName, role: u.role },
      action: 'registered',
      entityType: 'user',
      entityLabel: u.email,
      details: `Signed in via Google (${u.role})`,
    });

    res.status(201).json({ user: { ...safeUser(u), doctorProfileId: null } });
  } catch (err) {
    console.error('Google sync failed:', err);
    res.status(401).json({ error: 'Failed to verify Google Sign-In credentials.' });
  }
});

app.get('/api/auth/me', requireAuth, (req: AuthRequest, res: Response) => {
  res.json({ user: req.currentUser });
});

app.put('/api/auth/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.currentUser!;
    const fullName = cleanStr(req.body?.fullName, 120);
    const phone = nullableStr(req.body?.phone, 40);
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (fullName.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }

    const updateData: {
      fullName: string;
      phone: string | null;
      updatedAt: Date;
      passwordHash?: string;
    } = {
      fullName,
      phone,
      updatedAt: new Date(),
    };

    if (newPassword.length > 0) {
      if (newPassword.length < 8) {
        res.status(400).json({ error: 'New password must be at least 8 characters.' });
        return;
      }
      updateData.passwordHash = hashPassword(newPassword);
    }

    const updated = await db
      .update(users)
      .set(updateData)
      .where(eq(users.id, user.id))
      .returning();

    res.json({ user: { ...safeUser(updated[0]), doctorProfileId: user.doctorProfileId } });
  } catch (err) {
    sendServerError(res, err, 'Failed to update profile.');
  }
});

// ---------------------------------------------------------------------------
// Dashboard Route (100% Live SQL Aggregates)
// ---------------------------------------------------------------------------
app.get('/api/dashboard', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.currentUser!;
    const todayDate = getTodayIsoDate();

    const [
      patientCountRes,
      doctorCountRes,
      availableDocRes,
      deptCountRes,
      apptCountRes,
      todayApptCountRes,
      completedApptRes,
      cancelledApptRes,
      activeRxRes,
      recordCountRes,
      unreadNotifRes,
    ] = await Promise.all([
      db.select({ count: sql<number>`count(*)::int` }).from(patients),
      db.select({ count: sql<number>`count(*)::int` }).from(doctors),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(doctors)
        .where(eq(doctors.availabilityStatus, 'available')),
      db.select({ count: sql<number>`count(*)::int` }).from(departments),
      db.select({ count: sql<number>`count(*)::int` }).from(appointments),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(appointments)
        .where(eq(appointments.appointmentDate, todayDate)),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(appointments)
        .where(eq(appointments.status, 'completed')),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(appointments)
        .where(eq(appointments.status, 'cancelled')),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(prescriptions)
        .where(eq(prescriptions.status, 'active')),
      db.select({ count: sql<number>`count(*)::int` }).from(medicalRecords),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(notifications)
        .where(
          and(
            eq(notifications.isRead, false),
            or(
              eq(notifications.userId, user.id),
              eq(notifications.targetRole, 'all'),
              eq(notifications.targetRole, user.role),
            ),
          ),
        ),
    ]);

    const todaysScheduleRows = await db
      .select({
        id: appointments.id,
        appointmentCode: appointments.appointmentCode,
        patientId: appointments.patientId,
        patientName: patients.fullName,
        patientCode: patients.patientCode,
        patientPhone: patients.phone,
        doctorId: appointments.doctorId,
        doctorName: doctors.fullName,
        doctorSpecialization: doctors.specialization,
        doctorRoom: doctors.roomNumber,
        departmentId: appointments.departmentId,
        departmentName: departments.name,
        appointmentDate: appointments.appointmentDate,
        appointmentTime: appointments.appointmentTime,
        durationMinutes: appointments.durationMinutes,
        status: appointments.status,
        reason: appointments.reason,
        notes: appointments.notes,
        createdAt: appointments.createdAt,
      })
      .from(appointments)
      .innerJoin(patients, eq(appointments.patientId, patients.id))
      .innerJoin(doctors, eq(appointments.doctorId, doctors.id))
      .innerJoin(departments, eq(appointments.departmentId, departments.id))
      .where(eq(appointments.appointmentDate, todayDate))
      .orderBy(asc(appointments.appointmentTime))
      .limit(10);

    const recentActivities = await db
      .select()
      .from(activityLogs)
      .orderBy(desc(activityLogs.createdAt))
      .limit(10);

    const departmentLoadRows = await db
      .select({
        departmentName: departments.name,
        doctorCount: sql<number>`count(distinct ${doctors.id})::int`,
        count: sql<number>`count(distinct ${appointments.id})::int`,
      })
      .from(departments)
      .leftJoin(doctors, eq(doctors.departmentId, departments.id))
      .leftJoin(appointments, eq(appointments.departmentId, departments.id))
      .groupBy(departments.id, departments.name)
      .orderBy(desc(sql<number>`count(distinct ${appointments.id})::int`), asc(departments.name));

    const statusRows = await db
      .select({
        status: appointments.status,
        count: sql<number>`count(*)::int`,
      })
      .from(appointments)
      .groupBy(appointments.status);

    res.json({
      stats: {
        totalPatients: patientCountRes[0]?.count ?? 0,
        totalDoctors: doctorCountRes[0]?.count ?? 0,
        availableDoctors: availableDocRes[0]?.count ?? 0,
        totalDepartments: deptCountRes[0]?.count ?? 0,
        totalAppointments: apptCountRes[0]?.count ?? 0,
        todaysAppointments: todayApptCountRes[0]?.count ?? 0,
        completedAppointments: completedApptRes[0]?.count ?? 0,
        cancelledAppointments: cancelledApptRes[0]?.count ?? 0,
        activePrescriptions: activeRxRes[0]?.count ?? 0,
        totalMedicalRecords: recordCountRes[0]?.count ?? 0,
        unreadNotifications: unreadNotifRes[0]?.count ?? 0,
      },
      todayDate,
      todaysSchedule: todaysScheduleRows,
      recentActivities,
      departmentLoad: departmentLoadRows,
      statusBreakdown: statusRows,
    });
  } catch (err) {
    sendServerError(res, err, 'Failed to load dashboard statistics.');
  }
});

// ---------------------------------------------------------------------------
// Reports Route (Live Aggregated SQL)
// ---------------------------------------------------------------------------
app.get(
  '/api/reports',
  requireAuth,
  requireRole('admin', 'doctor'),
  async (req: AuthRequest, res: Response) => {
    try {
      const fromParam = cleanStr(req.query['from'], 20);
      const toParam = cleanStr(req.query['to'], 20);
      const apptFilters = [];
      if (isValidDate(fromParam)) apptFilters.push(gte(appointments.appointmentDate, fromParam));
      if (isValidDate(toParam)) apptFilters.push(lte(appointments.appointmentDate, toParam));
      const whereAppts = apptFilters.length > 0 ? and(...apptFilters) : undefined;

      const [
        totalPatientsRes,
        totalDoctorsRes,
        apptStatsRes,
        totalRecordsRes,
        rxStatsRes,
        byStatusRows,
        byDeptRows,
        workloadRows,
        byBloodRows,
        byGenderRows,
        dailyTrendRows,
      ] = await Promise.all([
        db.select({ count: sql<number>`count(*)::int` }).from(patients),
        db.select({ count: sql<number>`count(*)::int` }).from(doctors),
        db
          .select({
            total: sql<number>`count(*)::int`,
            completed: sql<number>`count(*) filter (where ${appointments.status} = 'completed')::int`,
            cancelled: sql<number>`count(*) filter (where ${appointments.status} = 'cancelled')::int`,
          })
          .from(appointments)
          .where(whereAppts),
        db.select({ count: sql<number>`count(*)::int` }).from(medicalRecords),
        db
          .select({
            total: sql<number>`count(*)::int`,
            active: sql<number>`count(*) filter (where ${prescriptions.status} = 'active')::int`,
            dispensed: sql<number>`count(*) filter (where ${prescriptions.status} = 'dispensed')::int`,
          })
          .from(prescriptions),
        db
          .select({ status: appointments.status, count: sql<number>`count(*)::int` })
          .from(appointments)
          .where(whereAppts)
          .groupBy(appointments.status),
        db
          .select({
            departmentName: departments.name,
            count: sql<number>`count(${appointments.id})::int`,
          })
          .from(departments)
          .leftJoin(
            appointments,
            whereAppts
              ? and(eq(appointments.departmentId, departments.id), whereAppts)
              : eq(appointments.departmentId, departments.id),
          )
          .groupBy(departments.id, departments.name)
          .orderBy(desc(sql<number>`count(${appointments.id})::int`)),
        db
          .select({
            doctorName: doctors.fullName,
            departmentName: departments.name,
            totalAppointments: sql<number>`count(${appointments.id})::int`,
            completedAppointments: sql<number>`count(*) filter (where ${appointments.status} = 'completed')::int`,
          })
          .from(doctors)
          .innerJoin(departments, eq(doctors.departmentId, departments.id))
          .leftJoin(
            appointments,
            whereAppts
              ? and(eq(appointments.doctorId, doctors.id), whereAppts)
              : eq(appointments.doctorId, doctors.id),
          )
          .groupBy(doctors.id, doctors.fullName, departments.name)
          .orderBy(desc(sql<number>`count(${appointments.id})::int`)),
        db
          .select({
            bloodGroup: sql<string>`coalesce(${patients.bloodGroup}, 'Unknown')`,
            count: sql<number>`count(*)::int`,
          })
          .from(patients)
          .groupBy(sql`coalesce(${patients.bloodGroup}, 'Unknown')`),
        db
          .select({
            gender: patients.gender,
            count: sql<number>`count(*)::int`,
          })
          .from(patients)
          .groupBy(patients.gender),
        db
          .select({
            date: appointments.appointmentDate,
            count: sql<number>`count(*)::int`,
          })
          .from(appointments)
          .where(whereAppts)
          .groupBy(appointments.appointmentDate)
          .orderBy(asc(appointments.appointmentDate))
          .limit(31),
      ]);

      res.json({
        summary: {
          totalPatients: totalPatientsRes[0]?.count ?? 0,
          totalDoctors: totalDoctorsRes[0]?.count ?? 0,
          totalAppointments: apptStatsRes[0]?.total ?? 0,
          completedAppointments: apptStatsRes[0]?.completed ?? 0,
          cancelledAppointments: apptStatsRes[0]?.cancelled ?? 0,
          totalRecords: totalRecordsRes[0]?.count ?? 0,
          totalPrescriptions: rxStatsRes[0]?.total ?? 0,
          activePrescriptions: rxStatsRes[0]?.active ?? 0,
          dispensedPrescriptions: rxStatsRes[0]?.dispensed ?? 0,
        },
        appointmentsByStatus: byStatusRows,
        appointmentsByDepartment: byDeptRows,
        doctorWorkload: workloadRows,
        patientsByBloodGroup: byBloodRows,
        patientsByGender: byGenderRows,
        dailyTrend: dailyTrendRows,
      });
    } catch (err) {
      sendServerError(res, err, 'Failed to generate hospital reports.');
    }
  },
);

// ---------------------------------------------------------------------------
// Departments CRUD
// ---------------------------------------------------------------------------
app.get('/api/departments', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select({
        id: departments.id,
        name: departments.name,
        code: departments.code,
        description: departments.description,
        floorWing: departments.floorWing,
        phoneExt: departments.phoneExt,
        headDoctorName: departments.headDoctorName,
        isActive: departments.isActive,
        createdAt: departments.createdAt,
        doctorCount: sql<number>`count(distinct ${doctors.id})::int`,
        appointmentCount: sql<number>`count(distinct ${appointments.id})::int`,
      })
      .from(departments)
      .leftJoin(doctors, eq(doctors.departmentId, departments.id))
      .leftJoin(appointments, eq(appointments.departmentId, departments.id))
      .groupBy(departments.id)
      .orderBy(asc(departments.name));

    res.json({ departments: rows });
  } catch (err) {
    sendServerError(res, err, 'Failed to load departments.');
  }
});

app.post('/api/departments', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  try {
    const name = cleanStr(req.body?.name, 120);
    const code = cleanStr(req.body?.code, 16).toUpperCase();
    const description = nullableStr(req.body?.description, 500);
    const floorWing = nullableStr(req.body?.floorWing, 80);
    const phoneExt = nullableStr(req.body?.phoneExt, 40);
    const headDoctorName = nullableStr(req.body?.headDoctorName, 120);
    const isActive = req.body?.isActive !== false;

    if (name.length < 2 || code.length < 2) {
      res.status(400).json({ error: 'Department name and code (min 2 chars) are required.' });
      return;
    }

    const inserted = await db
      .insert(departments)
      .values({ name, code, description, floorWing, phoneExt, headDoctorName, isActive })
      .returning();

    await logActivity({
      actor: req.currentUser!,
      action: 'created',
      entityType: 'department',
      entityLabel: `${name} (${code})`,
    });

    res.status(201).json({ department: { ...inserted[0], doctorCount: 0, appointmentCount: 0 } });
  } catch (err) {
    if (getDbErrorCode(err) === '23505') {
      res.status(409).json({ error: 'A department with that name or code already exists.' });
      return;
    }
    sendServerError(res, err, 'Failed to create department.');
  }
});

app.put('/api/departments/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid department ID.' });
      return;
    }

    const name = cleanStr(req.body?.name, 120);
    const code = cleanStr(req.body?.code, 16).toUpperCase();
    const description = nullableStr(req.body?.description, 500);
    const floorWing = nullableStr(req.body?.floorWing, 80);
    const phoneExt = nullableStr(req.body?.phoneExt, 40);
    const headDoctorName = nullableStr(req.body?.headDoctorName, 120);
    const isActive = req.body?.isActive !== false;

    if (name.length < 2 || code.length < 2) {
      res.status(400).json({ error: 'Department name and code (min 2 chars) are required.' });
      return;
    }

    const updated = await db
      .update(departments)
      .set({
        name,
        code,
        description,
        floorWing,
        phoneExt,
        headDoctorName,
        isActive,
        updatedAt: new Date(),
      })
      .where(eq(departments.id, id))
      .returning();

    if (!updated[0]) {
      res.status(404).json({ error: 'Department not found.' });
      return;
    }

    await logActivity({
      actor: req.currentUser!,
      action: 'updated',
      entityType: 'department',
      entityLabel: `${name} (${code})`,
    });

    res.json({ department: updated[0] });
  } catch (err) {
    if (getDbErrorCode(err) === '23505') {
      res.status(409).json({ error: 'A department with that name or code already exists.' });
      return;
    }
    sendServerError(res, err, 'Failed to update department.');
  }
});

app.delete('/api/departments/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid department ID.' });
      return;
    }

    const deleted = await db.delete(departments).where(eq(departments.id, id)).returning();
    if (!deleted[0]) {
      res.status(404).json({ error: 'Department not found.' });
      return;
    }

    await logActivity({
      actor: req.currentUser!,
      action: 'deleted',
      entityType: 'department',
      entityLabel: deleted[0].name,
    });

    res.json({ success: true });
  } catch (err) {
    if (getDbErrorCode(err) === '23503') {
      res.status(409).json({
        error: 'Cannot delete department while doctors or appointments are assigned to it.',
      });
      return;
    }
    sendServerError(res, err, 'Failed to delete department.');
  }
});

// ---------------------------------------------------------------------------
// Doctors CRUD & Live Availability Slots
// ---------------------------------------------------------------------------
app.get('/api/doctors', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const search = cleanStr(req.query['search'], 120);
    const deptId = parsePositiveInt(req.query['departmentId']);
    const status = cleanStr(req.query['status'], 30);

    const conditions = [];
    if (deptId) conditions.push(eq(doctors.departmentId, deptId));
    if (status && VALID_AVAILABILITY.has(status)) {
      conditions.push(eq(doctors.availabilityStatus, status));
    }
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          ilike(doctors.fullName, pattern),
          ilike(doctors.specialization, pattern),
          ilike(doctors.email, pattern),
          ilike(doctors.licenseNumber, pattern),
        ),
      );
    }

    const rows = await db
      .select({
        id: doctors.id,
        userId: doctors.userId,
        departmentId: doctors.departmentId,
        departmentName: departments.name,
        departmentCode: departments.code,
        fullName: doctors.fullName,
        email: doctors.email,
        phone: doctors.phone,
        specialization: doctors.specialization,
        licenseNumber: doctors.licenseNumber,
        consultationFee: doctors.consultationFee,
        roomNumber: doctors.roomNumber,
        availabilityStatus: doctors.availabilityStatus,
        availableDays: doctors.availableDays,
        startTime: doctors.startTime,
        endTime: doctors.endTime,
        slotDurationMinutes: doctors.slotDurationMinutes,
        bio: doctors.bio,
        createdAt: doctors.createdAt,
      })
      .from(doctors)
      .innerJoin(departments, eq(doctors.departmentId, departments.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(doctors.fullName));

    res.json({ doctors: rows });
  } catch (err) {
    sendServerError(res, err, 'Failed to load doctors.');
  }
});

app.get('/api/doctors/:id/slots', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    const date = cleanStr(req.query['date'], 20);
    const excludeAppointmentId = parsePositiveInt(req.query['excludeAppointmentId']) ?? undefined;

    if (!id || !isValidDate(date)) {
      res.status(400).json({ error: 'Valid doctor ID and date (YYYY-MM-DD) are required.' });
      return;
    }

    const docRows = await db.select().from(doctors).where(eq(doctors.id, id)).limit(1);
    const doctor = docRows[0];
    if (!doctor) {
      res.status(404).json({ error: 'Doctor not found.' });
      return;
    }

    const startMin = timeToMinutes(doctor.startTime);
    const endMin = timeToMinutes(doctor.endTime);
    const step = Math.max(15, doctor.slotDurationMinutes || 30);

    const apptConds = [
      eq(appointments.doctorId, id),
      eq(appointments.appointmentDate, date),
      notInArray(appointments.status, ['cancelled', 'no_show']),
    ];
    if (excludeAppointmentId) apptConds.push(ne(appointments.id, excludeAppointmentId));

    const existingAppts = await db
      .select({
        appointmentCode: appointments.appointmentCode,
        appointmentTime: appointments.appointmentTime,
        durationMinutes: appointments.durationMinutes,
      })
      .from(appointments)
      .where(and(...apptConds));

    const slots: { time: string; available: boolean; reason?: string }[] = [];
    for (let t = startMin; t + step <= endMin; t += step) {
      const slotEnd = t + step;
      const conflict = existingAppts.find((a) => {
        const aStart = timeToMinutes(a.appointmentTime);
        const aEnd = aStart + a.durationMinutes;
        return t < aEnd && aStart < slotEnd;
      });
      slots.push({
        time: minutesToTime(t),
        available: doctor.availabilityStatus !== 'on_leave' && !conflict,
        reason:
          doctor.availabilityStatus === 'on_leave'
            ? 'Doctor on leave'
            : conflict
              ? `Booked (${conflict.appointmentCode})`
              : undefined,
      });
    }

    res.json({ doctor: { id: doctor.id, fullName: doctor.fullName, startTime: doctor.startTime, endTime: doctor.endTime, slotDurationMinutes: step, availabilityStatus: doctor.availabilityStatus, availableDays: doctor.availableDays }, slots });
  } catch (err) {
    sendServerError(res, err, 'Failed to load doctor availability slots.');
  }
});

app.post('/api/doctors', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  try {
    const fullName = cleanStr(req.body?.fullName, 120);
    const email = cleanStr(req.body?.email, 200).toLowerCase();
    const phone = nullableStr(req.body?.phone, 40);
    const departmentId = parsePositiveInt(req.body?.departmentId);
    const specialization = cleanStr(req.body?.specialization, 120);
    const licenseNumber = cleanStr(req.body?.licenseNumber, 60);
    const consultationFee = Math.max(0, Math.round(Number(req.body?.consultationFee) || 0));
    const roomNumber = nullableStr(req.body?.roomNumber, 40);
    const availabilityStatus = cleanStr(req.body?.availabilityStatus, 30) || 'available';
    const availableDays = cleanStr(req.body?.availableDays, 60) || 'Mon,Tue,Wed,Thu,Fri';
    const startTime = cleanStr(req.body?.startTime, 10) || '09:00';
    const endTime = cleanStr(req.body?.endTime, 10) || '17:00';
    const slotDurationMinutes = Math.min(120, Math.max(15, Math.round(Number(req.body?.slotDurationMinutes) || 30)));
    const bio = nullableStr(req.body?.bio, 800);
    const userId = parsePositiveInt(req.body?.userId);

    if (fullName.length < 2 || !isValidEmail(email) || !departmentId || !specialization || !licenseNumber) {
      res.status(400).json({ error: 'Name, valid email, department, specialization, and license number are required.' });
      return;
    }
    if (!VALID_AVAILABILITY.has(availabilityStatus)) {
      res.status(400).json({ error: 'Invalid availability status.' });
      return;
    }
    if (!isValidTime(startTime) || !isValidTime(endTime) || timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      res.status(400).json({ error: 'End time must be after start time.' });
      return;
    }

    const inserted = await db
      .insert(doctors)
      .values({
        userId: userId ?? null,
        departmentId,
        fullName,
        email,
        phone,
        specialization,
        licenseNumber,
        consultationFee,
        roomNumber,
        availabilityStatus,
        availableDays,
        startTime,
        endTime,
        slotDurationMinutes,
        bio,
      })
      .returning();

    await logActivity({
      actor: req.currentUser!,
      action: 'created',
      entityType: 'doctor',
      entityLabel: fullName,
      details: specialization,
    });

    await createNotification({
      targetRole: 'all',
      title: 'Doctor Added to Directory',
      message: `${fullName} (${specialization}) is now listed in the hospital roster.`,
      category: 'system',
    });

    res.status(201).json({ doctor: inserted[0] });
  } catch (err) {
    const code = getDbErrorCode(err);
    if (code === '23505') {
      res.status(409).json({ error: 'A doctor with that email, license number, or linked account already exists.' });
      return;
    }
    if (code === '23503') {
      res.status(400).json({ error: 'Selected department or user account does not exist.' });
      return;
    }
    sendServerError(res, err, 'Failed to add doctor.');
  }
});

app.put('/api/doctors/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.currentUser!;
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid doctor ID.' });
      return;
    }

    const existingRows = await db.select().from(doctors).where(eq(doctors.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'Doctor not found.' });
      return;
    }

    const isAdmin = user.role === 'admin';
    const isSelfDoctor = user.role === 'doctor' && existing.userId === user.id;
    if (!isAdmin && !isSelfDoctor) {
      res.status(403).json({ error: 'Only admins or the assigned doctor can edit this profile.' });
      return;
    }

    const availabilityStatus = cleanStr(req.body?.availabilityStatus, 30) || existing.availabilityStatus;
    const availableDays = cleanStr(req.body?.availableDays, 60) || existing.availableDays;
    const startTime = cleanStr(req.body?.startTime, 10) || existing.startTime;
    const endTime = cleanStr(req.body?.endTime, 10) || existing.endTime;
    const slotDurationMinutes = Math.min(120, Math.max(15, Math.round(Number(req.body?.slotDurationMinutes) || existing.slotDurationMinutes)));
    const bio = req.body?.bio !== undefined ? nullableStr(req.body?.bio, 800) : existing.bio;

    if (!VALID_AVAILABILITY.has(availabilityStatus)) {
      res.status(400).json({ error: 'Invalid availability status.' });
      return;
    }
    if (!isValidTime(startTime) || !isValidTime(endTime) || timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      res.status(400).json({ error: 'End time must be after start time.' });
      return;
    }

    const updates: Record<string, unknown> = {
      availabilityStatus,
      availableDays,
      startTime,
      endTime,
      slotDurationMinutes,
      bio,
      updatedAt: new Date(),
    };

    if (isAdmin) {
      const fullName = cleanStr(req.body?.fullName, 120) || existing.fullName;
      const email = cleanStr(req.body?.email, 200).toLowerCase() || existing.email;
      const departmentId = parsePositiveInt(req.body?.departmentId) ?? existing.departmentId;
      const specialization = cleanStr(req.body?.specialization, 120) || existing.specialization;
      const licenseNumber = cleanStr(req.body?.licenseNumber, 60) || existing.licenseNumber;
      const phone = req.body?.phone !== undefined ? nullableStr(req.body?.phone, 40) : existing.phone;
      const roomNumber = req.body?.roomNumber !== undefined ? nullableStr(req.body?.roomNumber, 40) : existing.roomNumber;
      const consultationFee = Math.max(0, Math.round(Number(req.body?.consultationFee ?? existing.consultationFee)));
      const userId = req.body?.userId === null ? null : (parsePositiveInt(req.body?.userId) ?? existing.userId);

      if (!isValidEmail(email)) {
        res.status(400).json({ error: 'Please provide a valid email address.' });
        return;
      }

      Object.assign(updates, {
        fullName,
        email,
        phone,
        departmentId,
        specialization,
        licenseNumber,
        consultationFee,
        roomNumber,
        userId,
      });
    }

    const updated = await db.update(doctors).set(updates).where(eq(doctors.id, id)).returning();

    await logActivity({
      actor: user,
      action: 'updated',
      entityType: 'doctor',
      entityLabel: updated[0].fullName,
      details: `Availability: ${updated[0].availabilityStatus}`,
    });

    res.json({ doctor: updated[0] });
  } catch (err) {
    if (getDbErrorCode(err) === '23505') {
      res.status(409).json({ error: 'Email, license number, or linked account is already used by another doctor.' });
      return;
    }
    sendServerError(res, err, 'Failed to update doctor profile.');
  }
});

app.delete('/api/doctors/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid doctor ID.' });
      return;
    }

    const deleted = await db.delete(doctors).where(eq(doctors.id, id)).returning();
    if (!deleted[0]) {
      res.status(404).json({ error: 'Doctor not found.' });
      return;
    }

    await logActivity({
      actor: req.currentUser!,
      action: 'deleted',
      entityType: 'doctor',
      entityLabel: deleted[0].fullName,
    });

    res.json({ success: true });
  } catch (err) {
    if (getDbErrorCode(err) === '23503') {
      res.status(409).json({
        error: 'Cannot remove doctor while appointments, medical records, or prescriptions reference them.',
      });
      return;
    }
    sendServerError(res, err, 'Failed to delete doctor.');
  }
});

// ---------------------------------------------------------------------------
// Patients CRUD & Complete Clinical History
// ---------------------------------------------------------------------------
app.get('/api/patients', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const search = cleanStr(req.query['search'], 120);
    const bloodGroup = cleanStr(req.query['bloodGroup'], 10);
    const gender = cleanStr(req.query['gender'], 15);

    const conds = [];
    if (bloodGroup && VALID_BLOOD_GROUP.has(bloodGroup)) conds.push(eq(patients.bloodGroup, bloodGroup));
    if (gender && VALID_GENDER.has(gender)) conds.push(eq(patients.gender, gender));
    if (search) {
      const pattern = `%${search}%`;
      conds.push(
        or(
          ilike(patients.fullName, pattern),
          ilike(patients.patientCode, pattern),
          ilike(patients.phone, pattern),
          ilike(patients.email, pattern),
        ),
      );
    }

    const rows = await db
      .select()
      .from(patients)
      .where(conds.length > 0 ? and(...conds) : undefined)
      .orderBy(desc(patients.createdAt));

    res.json({ patients: rows });
  } catch (err) {
    sendServerError(res, err, 'Failed to load patients.');
  }
});

app.get('/api/patients/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid patient ID.' });
      return;
    }

    const patRows = await db.select().from(patients).where(eq(patients.id, id)).limit(1);
    const patient = patRows[0];
    if (!patient) {
      res.status(404).json({ error: 'Patient not found.' });
      return;
    }

    const [apptRows, recRows, rxRows] = await Promise.all([
      db
        .select({
          id: appointments.id,
          appointmentCode: appointments.appointmentCode,
          patientId: appointments.patientId,
          doctorId: appointments.doctorId,
          doctorName: doctors.fullName,
          departmentId: appointments.departmentId,
          departmentName: departments.name,
          appointmentDate: appointments.appointmentDate,
          appointmentTime: appointments.appointmentTime,
          durationMinutes: appointments.durationMinutes,
          status: appointments.status,
          reason: appointments.reason,
          notes: appointments.notes,
          createdAt: appointments.createdAt,
        })
        .from(appointments)
        .innerJoin(doctors, eq(appointments.doctorId, doctors.id))
        .innerJoin(departments, eq(appointments.departmentId, departments.id))
        .where(eq(appointments.patientId, id))
        .orderBy(desc(appointments.appointmentDate), desc(appointments.appointmentTime)),
      db
        .select({
          id: medicalRecords.id,
          recordCode: medicalRecords.recordCode,
          patientId: medicalRecords.patientId,
          doctorId: medicalRecords.doctorId,
          doctorName: doctors.fullName,
          appointmentId: medicalRecords.appointmentId,
          visitDate: medicalRecords.visitDate,
          chiefComplaint: medicalRecords.chiefComplaint,
          diagnosis: medicalRecords.diagnosis,
          treatmentPlan: medicalRecords.treatmentPlan,
          vitalsBp: medicalRecords.vitalsBp,
          vitalsTemp: medicalRecords.vitalsTemp,
          vitalsPulse: medicalRecords.vitalsPulse,
          vitalsWeight: medicalRecords.vitalsWeight,
          followUpDate: medicalRecords.followUpDate,
          createdAt: medicalRecords.createdAt,
        })
        .from(medicalRecords)
        .innerJoin(doctors, eq(medicalRecords.doctorId, doctors.id))
        .where(eq(medicalRecords.patientId, id))
        .orderBy(desc(medicalRecords.visitDate)),
      db
        .select({
          id: prescriptions.id,
          prescriptionCode: prescriptions.prescriptionCode,
          patientId: prescriptions.patientId,
          doctorId: prescriptions.doctorId,
          doctorName: doctors.fullName,
          medicalRecordId: prescriptions.medicalRecordId,
          medication: prescriptions.medication,
          dosage: prescriptions.dosage,
          frequency: prescriptions.frequency,
          duration: prescriptions.duration,
          instructions: prescriptions.instructions,
          prescribedDate: prescriptions.prescribedDate,
          status: prescriptions.status,
          createdAt: prescriptions.createdAt,
        })
        .from(prescriptions)
        .innerJoin(doctors, eq(prescriptions.doctorId, doctors.id))
        .where(eq(prescriptions.patientId, id))
        .orderBy(desc(prescriptions.prescribedDate)),
    ]);

    res.json({ patient, appointments: apptRows, medicalRecords: recRows, prescriptions: rxRows });
  } catch (err) {
    sendServerError(res, err, 'Failed to load patient history.');
  }
});

app.post('/api/patients', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const fullName = cleanStr(req.body?.fullName, 120);
    const email = nullableStr(req.body?.email, 200)?.toLowerCase() ?? null;
    const phone = cleanStr(req.body?.phone, 40);
    const dateOfBirth = cleanStr(req.body?.dateOfBirth, 20);
    const gender = cleanStr(req.body?.gender, 15);
    const bloodGroup = nullableStr(req.body?.bloodGroup, 10);
    const address = nullableStr(req.body?.address, 400);
    const emergencyContactName = nullableStr(req.body?.emergencyContactName, 120);
    const emergencyContactPhone = nullableStr(req.body?.emergencyContactPhone, 40);
    const allergies = nullableStr(req.body?.allergies, 400);
    const medicalNotes = nullableStr(req.body?.medicalNotes, 1000);

    if (fullName.length < 2 || phone.length < 5 || !isValidDate(dateOfBirth) || !VALID_GENDER.has(gender)) {
      res.status(400).json({ error: 'Full name, phone number, valid date of birth, and gender are required.' });
      return;
    }
    if (email && !isValidEmail(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (bloodGroup && !VALID_BLOOD_GROUP.has(bloodGroup)) {
      res.status(400).json({ error: 'Invalid blood group.' });
      return;
    }

    const tempCode = `PT-TMP-${crypto.randomUUID().slice(0, 8)}`;
    const inserted = await db
      .insert(patients)
      .values({
        patientCode: tempCode,
        fullName,
        email,
        phone,
        dateOfBirth,
        gender,
        bloodGroup,
        address,
        emergencyContactName,
        emergencyContactPhone,
        allergies,
        medicalNotes,
        registeredById: req.currentUser!.id,
      })
      .returning();

    const finalCode = formatCode('PT', inserted[0].id);
    const updated = await db
      .update(patients)
      .set({ patientCode: finalCode })
      .where(eq(patients.id, inserted[0].id))
      .returning();

    await logActivity({
      actor: req.currentUser!,
      action: 'registered',
      entityType: 'patient',
      entityLabel: `${fullName} (${finalCode})`,
    });

    await createNotification({
      targetRole: 'all',
      title: 'New Patient Registered',
      message: `${fullName} (${finalCode}) was registered by ${req.currentUser!.fullName}.`,
      category: 'patient',
    });

    res.status(201).json({ patient: updated[0] });
  } catch (err) {
    sendServerError(res, err, 'Failed to register patient.');
  }
});

app.put('/api/patients/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid patient ID.' });
      return;
    }

    const fullName = cleanStr(req.body?.fullName, 120);
    const email = nullableStr(req.body?.email, 200)?.toLowerCase() ?? null;
    const phone = cleanStr(req.body?.phone, 40);
    const dateOfBirth = cleanStr(req.body?.dateOfBirth, 20);
    const gender = cleanStr(req.body?.gender, 15);
    const bloodGroup = nullableStr(req.body?.bloodGroup, 10);
    const address = nullableStr(req.body?.address, 400);
    const emergencyContactName = nullableStr(req.body?.emergencyContactName, 120);
    const emergencyContactPhone = nullableStr(req.body?.emergencyContactPhone, 40);
    const allergies = nullableStr(req.body?.allergies, 400);
    const medicalNotes = nullableStr(req.body?.medicalNotes, 1000);

    if (fullName.length < 2 || phone.length < 5 || !isValidDate(dateOfBirth) || !VALID_GENDER.has(gender)) {
      res.status(400).json({ error: 'Full name, phone number, valid date of birth, and gender are required.' });
      return;
    }
    if (email && !isValidEmail(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    if (bloodGroup && !VALID_BLOOD_GROUP.has(bloodGroup)) {
      res.status(400).json({ error: 'Invalid blood group.' });
      return;
    }

    const updated = await db
      .update(patients)
      .set({
        fullName,
        email,
        phone,
        dateOfBirth,
        gender,
        bloodGroup,
        address,
        emergencyContactName,
        emergencyContactPhone,
        allergies,
        medicalNotes,
        updatedAt: new Date(),
      })
      .where(eq(patients.id, id))
      .returning();

    if (!updated[0]) {
      res.status(404).json({ error: 'Patient not found.' });
      return;
    }

    await logActivity({
      actor: req.currentUser!,
      action: 'updated',
      entityType: 'patient',
      entityLabel: `${updated[0].fullName} (${updated[0].patientCode})`,
    });

    res.json({ patient: updated[0] });
  } catch (err) {
    sendServerError(res, err, 'Failed to update patient record.');
  }
});

app.delete('/api/patients/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid patient ID.' });
      return;
    }

    const deleted = await db.delete(patients).where(eq(patients.id, id)).returning();
    if (!deleted[0]) {
      res.status(404).json({ error: 'Patient not found.' });
      return;
    }

    await logActivity({
      actor: req.currentUser!,
      action: 'deleted',
      entityType: 'patient',
      entityLabel: `${deleted[0].fullName} (${deleted[0].patientCode})`,
    });

    res.json({ success: true });
  } catch (err) {
    sendServerError(res, err, 'Failed to delete patient record.');
  }
});

// ---------------------------------------------------------------------------
// Appointments CRUD (With Server-Side Conflict Prevention)
// ---------------------------------------------------------------------------
app.get('/api/appointments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const date = cleanStr(req.query['date'], 20);
    const status = cleanStr(req.query['status'], 25);
    const doctorId = parsePositiveInt(req.query['doctorId']);
    const departmentId = parsePositiveInt(req.query['departmentId']);
    const patientId = parsePositiveInt(req.query['patientId']);
    const search = cleanStr(req.query['search'], 120);

    const conds = [];
    if (isValidDate(date)) conds.push(eq(appointments.appointmentDate, date));
    if (status && VALID_APPT_STATUS.has(status)) conds.push(eq(appointments.status, status));
    if (doctorId) conds.push(eq(appointments.doctorId, doctorId));
    if (departmentId) conds.push(eq(appointments.departmentId, departmentId));
    if (patientId) conds.push(eq(appointments.patientId, patientId));
    if (search) {
      const pattern = `%${search}%`;
      conds.push(
        or(
          ilike(appointments.appointmentCode, pattern),
          ilike(patients.fullName, pattern),
          ilike(doctors.fullName, pattern),
          ilike(appointments.reason, pattern),
        ),
      );
    }

    const rows = await db
      .select({
        id: appointments.id,
        appointmentCode: appointments.appointmentCode,
        patientId: appointments.patientId,
        patientName: patients.fullName,
        patientCode: patients.patientCode,
        patientPhone: patients.phone,
        doctorId: appointments.doctorId,
        doctorName: doctors.fullName,
        doctorSpecialization: doctors.specialization,
        doctorRoom: doctors.roomNumber,
        departmentId: appointments.departmentId,
        departmentName: departments.name,
        appointmentDate: appointments.appointmentDate,
        appointmentTime: appointments.appointmentTime,
        durationMinutes: appointments.durationMinutes,
        status: appointments.status,
        reason: appointments.reason,
        notes: appointments.notes,
        createdAt: appointments.createdAt,
      })
      .from(appointments)
      .innerJoin(patients, eq(appointments.patientId, patients.id))
      .innerJoin(doctors, eq(appointments.doctorId, doctors.id))
      .innerJoin(departments, eq(appointments.departmentId, departments.id))
      .where(conds.length > 0 ? and(...conds) : undefined)
      .orderBy(desc(appointments.appointmentDate), asc(appointments.appointmentTime));

    res.json({ appointments: rows });
  } catch (err) {
    sendServerError(res, err, 'Failed to load appointments.');
  }
});

app.post('/api/appointments', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const patientId = parsePositiveInt(req.body?.patientId);
    const doctorId = parsePositiveInt(req.body?.doctorId);
    const appointmentDate = cleanStr(req.body?.appointmentDate, 20);
    const appointmentTime = cleanStr(req.body?.appointmentTime, 10);
    const durationMinutes = Math.min(180, Math.max(15, Math.round(Number(req.body?.durationMinutes) || 30)));
    const reason = cleanStr(req.body?.reason, 300);
    const notes = nullableStr(req.body?.notes, 800);

    if (!patientId || !doctorId || !isValidDate(appointmentDate) || !isValidTime(appointmentTime) || !reason) {
      res.status(400).json({ error: 'Patient, doctor, valid date, valid time, and reason are required.' });
      return;
    }

    const docRows = await db.select().from(doctors).where(eq(doctors.id, doctorId)).limit(1);
    const doctor = docRows[0];
    if (!doctor) {
      res.status(404).json({ error: 'Selected doctor not found.' });
      return;
    }
    if (doctor.availabilityStatus === 'on_leave') {
      res.status(409).json({ error: `${doctor.fullName} is currently marked on leave.` });
      return;
    }

    const patRows = await db.select({ id: patients.id, fullName: patients.fullName }).from(patients).where(eq(patients.id, patientId)).limit(1);
    if (!patRows[0]) {
      res.status(404).json({ error: 'Selected patient not found.' });
      return;
    }

    // Strict overlap conflict prevention for both doctor & patient
    const conflict = await checkAppointmentConflict({
      doctorId,
      patientId,
      appointmentDate,
      appointmentTime,
      durationMinutes,
    });
    if (conflict.hasConflict) {
      res.status(409).json({ error: conflict.reason ?? 'Conflicting appointment time slot.' });
      return;
    }

    const tempCode = `APT-TMP-${crypto.randomUUID().slice(0, 8)}`;
    const inserted = await db
      .insert(appointments)
      .values({
        appointmentCode: tempCode,
        patientId,
        doctorId,
        departmentId: doctor.departmentId,
        appointmentDate,
        appointmentTime,
        durationMinutes,
        status: 'scheduled',
        reason,
        notes,
        createdById: req.currentUser!.id,
      })
      .returning();

    const finalCode = formatCode('APT', inserted[0].id);
    const updated = await db
      .update(appointments)
      .set({ appointmentCode: finalCode })
      .where(eq(appointments.id, inserted[0].id))
      .returning();

    await logActivity({
      actor: req.currentUser!,
      action: 'booked',
      entityType: 'appointment',
      entityLabel: `${finalCode} · ${patRows[0].fullName}`,
      details: `${doctor.fullName} on ${appointmentDate} at ${appointmentTime}`,
    });

    await createNotification({
      targetRole: 'all',
      title: `Appointment Booked (${finalCode})`,
      message: `${patRows[0].fullName} scheduled with ${doctor.fullName} on ${appointmentDate} at ${appointmentTime}.`,
      category: 'appointment',
    });

    res.status(201).json({ appointment: updated[0] });
  } catch (err) {
    sendServerError(res, err, 'Failed to book appointment.');
  }
});

app.put('/api/appointments/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid appointment ID.' });
      return;
    }

    const existingRows = await db.select().from(appointments).where(eq(appointments.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }

    const patientId = parsePositiveInt(req.body?.patientId) ?? existing.patientId;
    const doctorId = parsePositiveInt(req.body?.doctorId) ?? existing.doctorId;
    const appointmentDate = cleanStr(req.body?.appointmentDate, 20) || existing.appointmentDate;
    const appointmentTime = cleanStr(req.body?.appointmentTime, 10) || existing.appointmentTime;
    const durationMinutes = Math.min(180, Math.max(15, Math.round(Number(req.body?.durationMinutes) || existing.durationMinutes)));
    const status = cleanStr(req.body?.status, 25) || existing.status;
    const reason = cleanStr(req.body?.reason, 300) || existing.reason;
    const notes = req.body?.notes !== undefined ? nullableStr(req.body?.notes, 800) : existing.notes;

    if (!isValidDate(appointmentDate) || !isValidTime(appointmentTime) || !VALID_APPT_STATUS.has(status)) {
      res.status(400).json({ error: 'Valid date, time, and appointment status are required.' });
      return;
    }

    const docRows = await db.select().from(doctors).where(eq(doctors.id, doctorId)).limit(1);
    if (!docRows[0]) {
      res.status(404).json({ error: 'Selected doctor not found.' });
      return;
    }

    if (status !== 'cancelled' && status !== 'no_show') {
      const conflict = await checkAppointmentConflict({
        doctorId,
        patientId,
        appointmentDate,
        appointmentTime,
        durationMinutes,
        excludeAppointmentId: id,
      });
      if (conflict.hasConflict) {
        res.status(409).json({ error: conflict.reason ?? 'Conflicting appointment time slot.' });
        return;
      }
    }

    const updated = await db
      .update(appointments)
      .set({
        patientId,
        doctorId,
        departmentId: docRows[0].departmentId,
        appointmentDate,
        appointmentTime,
        durationMinutes,
        status,
        reason,
        notes,
        updatedAt: new Date(),
      })
      .where(eq(appointments.id, id))
      .returning();

    await logActivity({
      actor: req.currentUser!,
      action: status === 'cancelled' ? 'cancelled' : 'updated',
      entityType: 'appointment',
      entityLabel: existing.appointmentCode,
      details: `Status: ${status} · ${appointmentDate} ${appointmentTime}`,
    });

    if (status === 'cancelled' && existing.status !== 'cancelled') {
      await createNotification({
        targetRole: 'all',
        title: `Appointment Cancelled (${existing.appointmentCode})`,
        message: `Appointment on ${appointmentDate} at ${appointmentTime} was cancelled by ${req.currentUser!.fullName}.`,
        category: 'appointment',
      });
    }

    res.json({ appointment: updated[0] });
  } catch (err) {
    sendServerError(res, err, 'Failed to update appointment.');
  }
});

app.patch('/api/appointments/:id/cancel', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid appointment ID.' });
      return;
    }
    const updated = await db
      .update(appointments)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(eq(appointments.id, id))
      .returning();
    if (!updated[0]) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }

    await logActivity({
      actor: req.currentUser!,
      action: 'cancelled',
      entityType: 'appointment',
      entityLabel: updated[0].appointmentCode,
      details: `${updated[0].appointmentDate} ${updated[0].appointmentTime}`,
    });

    await createNotification({
      targetRole: 'all',
      title: `Appointment Cancelled (${updated[0].appointmentCode})`,
      message: `Scheduled slot on ${updated[0].appointmentDate} at ${updated[0].appointmentTime} was cancelled.`,
      category: 'appointment',
    });

    res.json({ appointment: updated[0] });
  } catch (err) {
    sendServerError(res, err, 'Failed to cancel appointment.');
  }
});

app.delete('/api/appointments/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid appointment ID.' });
      return;
    }
    const deleted = await db.delete(appointments).where(eq(appointments.id, id)).returning();
    if (!deleted[0]) {
      res.status(404).json({ error: 'Appointment not found.' });
      return;
    }
    await logActivity({
      actor: req.currentUser!,
      action: 'deleted',
      entityType: 'appointment',
      entityLabel: deleted[0].appointmentCode,
    });
    res.json({ success: true });
  } catch (err) {
    sendServerError(res, err, 'Failed to delete appointment.');
  }
});

// ---------------------------------------------------------------------------
// Medical Records CRUD
// ---------------------------------------------------------------------------
app.get('/api/medical-records', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const patientId = parsePositiveInt(req.query['patientId']);
    const doctorId = parsePositiveInt(req.query['doctorId']);
    const search = cleanStr(req.query['search'], 120);

    const conds = [];
    if (patientId) conds.push(eq(medicalRecords.patientId, patientId));
    if (doctorId) conds.push(eq(medicalRecords.doctorId, doctorId));
    if (search) {
      const pattern = `%${search}%`;
      conds.push(
        or(
          ilike(medicalRecords.recordCode, pattern),
          ilike(patients.fullName, pattern),
          ilike(doctors.fullName, pattern),
          ilike(medicalRecords.diagnosis, pattern),
          ilike(medicalRecords.chiefComplaint, pattern),
        ),
      );
    }

    const rows = await db
      .select({
        id: medicalRecords.id,
        recordCode: medicalRecords.recordCode,
        patientId: medicalRecords.patientId,
        patientName: patients.fullName,
        patientCode: patients.patientCode,
        doctorId: medicalRecords.doctorId,
        doctorName: doctors.fullName,
        appointmentId: medicalRecords.appointmentId,
        visitDate: medicalRecords.visitDate,
        chiefComplaint: medicalRecords.chiefComplaint,
        diagnosis: medicalRecords.diagnosis,
        treatmentPlan: medicalRecords.treatmentPlan,
        vitalsBp: medicalRecords.vitalsBp,
        vitalsTemp: medicalRecords.vitalsTemp,
        vitalsPulse: medicalRecords.vitalsPulse,
        vitalsWeight: medicalRecords.vitalsWeight,
        followUpDate: medicalRecords.followUpDate,
        createdAt: medicalRecords.createdAt,
      })
      .from(medicalRecords)
      .innerJoin(patients, eq(medicalRecords.patientId, patients.id))
      .innerJoin(doctors, eq(medicalRecords.doctorId, doctors.id))
      .where(conds.length > 0 ? and(...conds) : undefined)
      .orderBy(desc(medicalRecords.visitDate), desc(medicalRecords.id));

    res.json({ medicalRecords: rows });
  } catch (err) {
    sendServerError(res, err, 'Failed to load medical records.');
  }
});

app.post(
  '/api/medical-records',
  requireAuth,
  requireRole('admin', 'doctor'),
  async (req: AuthRequest, res: Response) => {
    try {
      const patientId = parsePositiveInt(req.body?.patientId);
      const doctorId = parsePositiveInt(req.body?.doctorId);
      const appointmentId = parsePositiveInt(req.body?.appointmentId);
      const visitDate = cleanStr(req.body?.visitDate, 20) || getTodayIsoDate();
      const chiefComplaint = cleanStr(req.body?.chiefComplaint, 500);
      const diagnosis = cleanStr(req.body?.diagnosis, 500);
      const treatmentPlan = nullableStr(req.body?.treatmentPlan, 1500);
      const vitalsBp = nullableStr(req.body?.vitalsBp, 30);
      const vitalsTemp = nullableStr(req.body?.vitalsTemp, 30);
      const vitalsPulse = nullableStr(req.body?.vitalsPulse, 30);
      const vitalsWeight = nullableStr(req.body?.vitalsWeight, 30);
      const followUpDate = nullableStr(req.body?.followUpDate, 20);

      if (!patientId || !doctorId || !isValidDate(visitDate) || !chiefComplaint || !diagnosis) {
        res.status(400).json({ error: 'Patient, doctor, visit date, chief complaint, and diagnosis are required.' });
        return;
      }

      const tempCode = `MR-TMP-${crypto.randomUUID().slice(0, 8)}`;
      const inserted = await db
        .insert(medicalRecords)
        .values({
          recordCode: tempCode,
          patientId,
          doctorId,
          appointmentId: appointmentId ?? null,
          visitDate,
          chiefComplaint,
          diagnosis,
          treatmentPlan,
          vitalsBp,
          vitalsTemp,
          vitalsPulse,
          vitalsWeight,
          followUpDate: followUpDate && isValidDate(followUpDate) ? followUpDate : null,
        })
        .returning();

      const finalCode = formatCode('MR', inserted[0].id);
      const updated = await db
        .update(medicalRecords)
        .set({ recordCode: finalCode })
        .where(eq(medicalRecords.id, inserted[0].id))
        .returning();

      await logActivity({
        actor: req.currentUser!,
        action: 'created',
        entityType: 'medical_record',
        entityLabel: finalCode,
        details: diagnosis,
      });

      await createNotification({
        targetRole: 'doctor',
        title: `Medical Record Created (${finalCode})`,
        message: `New clinical record added with diagnosis: ${diagnosis}.`,
        category: 'record',
      });

      res.status(201).json({ medicalRecord: updated[0] });
    } catch (err) {
      if (getDbErrorCode(err) === '23503') {
        res.status(400).json({ error: 'Referenced patient, doctor, or appointment does not exist.' });
        return;
      }
      sendServerError(res, err, 'Failed to save medical record.');
    }
  },
);

app.put(
  '/api/medical-records/:id',
  requireAuth,
  requireRole('admin', 'doctor'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = parsePositiveInt(req.params['id']);
      if (!id) {
        res.status(400).json({ error: 'Invalid record ID.' });
        return;
      }

      const chiefComplaint = cleanStr(req.body?.chiefComplaint, 500);
      const diagnosis = cleanStr(req.body?.diagnosis, 500);
      const visitDate = cleanStr(req.body?.visitDate, 20);
      if (!chiefComplaint || !diagnosis || !isValidDate(visitDate)) {
        res.status(400).json({ error: 'Visit date, chief complaint, and diagnosis are required.' });
        return;
      }

      const followUpDate = nullableStr(req.body?.followUpDate, 20);
      const updated = await db
        .update(medicalRecords)
        .set({
          visitDate,
          chiefComplaint,
          diagnosis,
          treatmentPlan: nullableStr(req.body?.treatmentPlan, 1500),
          vitalsBp: nullableStr(req.body?.vitalsBp, 30),
          vitalsTemp: nullableStr(req.body?.vitalsTemp, 30),
          vitalsPulse: nullableStr(req.body?.vitalsPulse, 30),
          vitalsWeight: nullableStr(req.body?.vitalsWeight, 30),
          followUpDate: followUpDate && isValidDate(followUpDate) ? followUpDate : null,
          updatedAt: new Date(),
        })
        .where(eq(medicalRecords.id, id))
        .returning();

      if (!updated[0]) {
        res.status(404).json({ error: 'Medical record not found.' });
        return;
      }

      await logActivity({
        actor: req.currentUser!,
        action: 'updated',
        entityType: 'medical_record',
        entityLabel: updated[0].recordCode,
      });

      res.json({ medicalRecord: updated[0] });
    } catch (err) {
      sendServerError(res, err, 'Failed to update medical record.');
    }
  },
);

app.delete(
  '/api/medical-records/:id',
  requireAuth,
  requireRole('admin'),
  async (req: AuthRequest, res: Response) => {
    try {
      const id = parsePositiveInt(req.params['id']);
      if (!id) {
        res.status(400).json({ error: 'Invalid record ID.' });
        return;
      }
      const deleted = await db.delete(medicalRecords).where(eq(medicalRecords.id, id)).returning();
      if (!deleted[0]) {
        res.status(404).json({ error: 'Medical record not found.' });
        return;
      }
      res.json({ success: true });
    } catch (err) {
      sendServerError(res, err, 'Failed to delete medical record.');
    }
  },
);

// ---------------------------------------------------------------------------
// Prescriptions CRUD
// ---------------------------------------------------------------------------
app.get('/api/prescriptions', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const patientId = parsePositiveInt(req.query['patientId']);
    const doctorId = parsePositiveInt(req.query['doctorId']);
    const status = cleanStr(req.query['status'], 25);
    const search = cleanStr(req.query['search'], 120);

    const conds = [];
    if (patientId) conds.push(eq(prescriptions.patientId, patientId));
    if (doctorId) conds.push(eq(prescriptions.doctorId, doctorId));
    if (status && VALID_RX_STATUS.has(status)) conds.push(eq(prescriptions.status, status));
    if (search) {
      const pattern = `%${search}%`;
      conds.push(
        or(
          ilike(prescriptions.prescriptionCode, pattern),
          ilike(prescriptions.medication, pattern),
          ilike(patients.fullName, pattern),
          ilike(doctors.fullName, pattern),
        ),
      );
    }

    const rows = await db
      .select({
        id: prescriptions.id,
        prescriptionCode: prescriptions.prescriptionCode,
        patientId: prescriptions.patientId,
        patientName: patients.fullName,
        patientCode: patients.patientCode,
        doctorId: prescriptions.doctorId,
        doctorName: doctors.fullName,
        medicalRecordId: prescriptions.medicalRecordId,
        medication: prescriptions.medication,
        dosage: prescriptions.dosage,
        frequency: prescriptions.frequency,
        duration: prescriptions.duration,
        instructions: prescriptions.instructions,
        prescribedDate: prescriptions.prescribedDate,
        status: prescriptions.status,
        createdAt: prescriptions.createdAt,
      })
      .from(prescriptions)
      .innerJoin(patients, eq(prescriptions.patientId, patients.id))
      .innerJoin(doctors, eq(prescriptions.doctorId, doctors.id))
      .where(conds.length > 0 ? and(...conds) : undefined)
      .orderBy(desc(prescriptions.prescribedDate), desc(prescriptions.id));

    res.json({ prescriptions: rows });
  } catch (err) {
    sendServerError(res, err, 'Failed to load prescriptions.');
  }
});

app.post(
  '/api/prescriptions',
  requireAuth,
  requireRole('admin', 'doctor'),
  async (req: AuthRequest, res: Response) => {
    try {
      const patientId = parsePositiveInt(req.body?.patientId);
      const doctorId = parsePositiveInt(req.body?.doctorId);
      const medicalRecordId = parsePositiveInt(req.body?.medicalRecordId);
      const medication = cleanStr(req.body?.medication, 200);
      const dosage = cleanStr(req.body?.dosage, 100);
      const frequency = cleanStr(req.body?.frequency, 100);
      const duration = cleanStr(req.body?.duration, 100);
      const instructions = nullableStr(req.body?.instructions, 600);
      const prescribedDate = cleanStr(req.body?.prescribedDate, 20) || getTodayIsoDate();

      if (!patientId || !doctorId || !medication || !dosage || !frequency || !duration || !isValidDate(prescribedDate)) {
        res.status(400).json({ error: 'Patient, doctor, medication, dosage, frequency, duration, and valid date are required.' });
        return;
      }

      const tempCode = `RX-TMP-${crypto.randomUUID().slice(0, 8)}`;
      const inserted = await db
        .insert(prescriptions)
        .values({
          prescriptionCode: tempCode,
          patientId,
          doctorId,
          medicalRecordId: medicalRecordId ?? null,
          medication,
          dosage,
          frequency,
          duration,
          instructions,
          prescribedDate,
          status: 'active',
        })
        .returning();

      const finalCode = formatCode('RX', inserted[0].id);
      const updated = await db
        .update(prescriptions)
        .set({ prescriptionCode: finalCode })
        .where(eq(prescriptions.id, inserted[0].id))
        .returning();

      await logActivity({
        actor: req.currentUser!,
        action: 'prescribed',
        entityType: 'prescription',
        entityLabel: `${finalCode} · ${medication}`,
        details: `${dosage}, ${frequency}`,
      });

      await createNotification({
        targetRole: 'receptionist',
        title: `New Prescription (${finalCode})`,
        message: `${medication} (${dosage}) prescribed and ready for dispensing.`,
        category: 'prescription',
      });

      res.status(201).json({ prescription: updated[0] });
    } catch (err) {
      if (getDbErrorCode(err) === '23503') {
        res.status(400).json({ error: 'Referenced patient, doctor, or medical record does not exist.' });
        return;
      }
      sendServerError(res, err, 'Failed to create prescription.');
    }
  },
);

app.put('/api/prescriptions/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.currentUser!;
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid prescription ID.' });
      return;
    }

    const existingRows = await db.select().from(prescriptions).where(eq(prescriptions.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'Prescription not found.' });
      return;
    }

    const status = cleanStr(req.body?.status, 25) || existing.status;
    if (!VALID_RX_STATUS.has(status)) {
      res.status(400).json({ error: 'Invalid prescription status.' });
      return;
    }

    if (user.role === 'receptionist') {
      if (status !== 'dispensed' && status !== 'completed') {
        res.status(403).json({ error: 'Receptionists can only mark prescriptions as dispensed or completed.' });
        return;
      }
      const updated = await db
        .update(prescriptions)
        .set({ status, updatedAt: new Date() })
        .where(eq(prescriptions.id, id))
        .returning();
      await logActivity({
        actor: user,
        action: 'updated',
        entityType: 'prescription',
        entityLabel: existing.prescriptionCode,
        details: `Marked ${status}`,
      });
      res.json({ prescription: updated[0] });
      return;
    }

    const updated = await db
      .update(prescriptions)
      .set({
        medication: cleanStr(req.body?.medication, 200) || existing.medication,
        dosage: cleanStr(req.body?.dosage, 100) || existing.dosage,
        frequency: cleanStr(req.body?.frequency, 100) || existing.frequency,
        duration: cleanStr(req.body?.duration, 100) || existing.duration,
        instructions: req.body?.instructions !== undefined ? nullableStr(req.body?.instructions, 600) : existing.instructions,
        status,
        updatedAt: new Date(),
      })
      .where(eq(prescriptions.id, id))
      .returning();

    await logActivity({
      actor: user,
      action: 'updated',
      entityType: 'prescription',
      entityLabel: existing.prescriptionCode,
      details: `Status: ${status}`,
    });

    res.json({ prescription: updated[0] });
  } catch (err) {
    sendServerError(res, err, 'Failed to update prescription.');
  }
});

app.delete('/api/prescriptions/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid prescription ID.' });
      return;
    }
    const deleted = await db.delete(prescriptions).where(eq(prescriptions.id, id)).returning();
    if (!deleted[0]) {
      res.status(404).json({ error: 'Prescription not found.' });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    sendServerError(res, err, 'Failed to delete prescription.');
  }
});

// ---------------------------------------------------------------------------
// User Management (Admin Only)
// ---------------------------------------------------------------------------
app.get('/api/users', requireAuth, requireRole('admin'), async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        fullName: users.fullName,
        email: users.email,
        role: users.role,
        phone: users.phone,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt));

    res.json({ users: rows });
  } catch (err) {
    sendServerError(res, err, 'Failed to load staff accounts.');
  }
});

app.post('/api/users', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  try {
    const fullName = cleanStr(req.body?.fullName, 120);
    const email = cleanStr(req.body?.email, 200).toLowerCase();
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const role = cleanStr(req.body?.role, 25) as UserRole;
    const phone = nullableStr(req.body?.phone, 40);

    if (fullName.length < 2 || !isValidEmail(email) || password.length < 8 || !VALID_ROLES.has(role)) {
      res.status(400).json({ error: 'Valid name, email, role, and password (min 8 chars) are required.' });
      return;
    }

    const inserted = await db
      .insert(users)
      .values({
        uid: `local:${crypto.randomUUID()}`,
        fullName,
        email,
        passwordHash: hashPassword(password),
        role,
        phone,
        isActive: true,
      })
      .returning();

    await logActivity({
      actor: req.currentUser!,
      action: 'created',
      entityType: 'user',
      entityLabel: `${fullName} (${role})`,
    });

    res.status(201).json({ user: safeUser(inserted[0]) });
  } catch (err) {
    if (getDbErrorCode(err) === '23505') {
      res.status(409).json({ error: 'A user with this email already exists.' });
      return;
    }
    sendServerError(res, err, 'Failed to create staff account.');
  }
});

app.put('/api/users/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }

    const existingRows = await db.select().from(users).where(eq(users.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const role = (cleanStr(req.body?.role, 25) || existing.role) as UserRole;
    const isActive = req.body?.isActive !== undefined ? Boolean(req.body.isActive) : existing.isActive;
    const fullName = cleanStr(req.body?.fullName, 120) || existing.fullName;
    const phone = req.body?.phone !== undefined ? nullableStr(req.body?.phone, 40) : existing.phone;
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!VALID_ROLES.has(role)) {
      res.status(400).json({ error: 'Invalid role selected.' });
      return;
    }

    if (id === req.currentUser!.id && (!isActive || role !== 'admin')) {
      res.status(400).json({ error: 'You cannot deactivate or remove admin privileges from your own account.' });
      return;
    }

    const updatePayload: {
      fullName: string;
      phone: string | null;
      role: string;
      isActive: boolean;
      updatedAt: Date;
      passwordHash?: string;
    } = {
      fullName,
      phone,
      role,
      isActive,
      updatedAt: new Date(),
    };

    if (newPassword.length > 0) {
      if (newPassword.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters.' });
        return;
      }
      updatePayload.passwordHash = hashPassword(newPassword);
    }

    const updated = await db.update(users).set(updatePayload).where(eq(users.id, id)).returning();

    await logActivity({
      actor: req.currentUser!,
      action: 'updated',
      entityType: 'user',
      entityLabel: `${updated[0].fullName} (${updated[0].role})`,
      details: updated[0].isActive ? 'Active' : 'Deactivated',
    });

    res.json({ user: safeUser(updated[0]) });
  } catch (err) {
    sendServerError(res, err, 'Failed to update staff account.');
  }
});

app.delete('/api/users/:id', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    if (id === req.currentUser!.id) {
      res.status(400).json({ error: 'You cannot delete your own active admin account.' });
      return;
    }
    const deleted = await db.delete(users).where(eq(users.id, id)).returning();
    if (!deleted[0]) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    await logActivity({
      actor: req.currentUser!,
      action: 'deleted',
      entityType: 'user',
      entityLabel: deleted[0].email,
    });
    res.json({ success: true });
  } catch (err) {
    sendServerError(res, err, 'Failed to delete user.');
  }
});

// ---------------------------------------------------------------------------
// Notifications Routes
// ---------------------------------------------------------------------------
app.get('/api/notifications', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.currentUser!;
    const rows = await db
      .select()
      .from(notifications)
      .where(
        or(
          eq(notifications.userId, user.id),
          eq(notifications.targetRole, 'all'),
          eq(notifications.targetRole, user.role),
        ),
      )
      .orderBy(desc(notifications.createdAt))
      .limit(50);

    const unreadCount = rows.filter((n) => !n.isRead).length;
    res.json({ notifications: rows, unreadCount });
  } catch (err) {
    sendServerError(res, err, 'Failed to load notifications.');
  }
});

app.post('/api/notifications', requireAuth, requireRole('admin'), async (req: AuthRequest, res: Response) => {
  try {
    const title = cleanStr(req.body?.title, 140);
    const message = cleanStr(req.body?.message, 600);
    const targetRoleRaw = cleanStr(req.body?.targetRole, 20) || 'all';
    const targetRole = (['all', 'admin', 'doctor', 'receptionist'].includes(targetRoleRaw)
      ? targetRoleRaw
      : 'all') as 'all' | 'admin' | 'doctor' | 'receptionist';

    if (!title || !message) {
      res.status(400).json({ error: 'Title and message are required.' });
      return;
    }

    const inserted = await db
      .insert(notifications)
      .values({ title, message, targetRole, category: 'system', isRead: false })
      .returning();

    res.status(201).json({ notification: inserted[0] });
  } catch (err) {
    sendServerError(res, err, 'Failed to send notification.');
  }
});

app.patch('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }
    const updated = await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.id, id))
      .returning();
    if (!updated[0]) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    res.json({ notification: updated[0] });
  } catch (err) {
    sendServerError(res, err, 'Failed to update notification.');
  }
});

app.patch('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.currentUser!;
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.isRead, false),
          or(
            eq(notifications.userId, user.id),
            eq(notifications.targetRole, 'all'),
            eq(notifications.targetRole, user.role),
          ),
        ),
      );
    res.json({ success: true });
  } catch (err) {
    sendServerError(res, err, 'Failed to mark notifications as read.');
  }
});

app.delete('/api/notifications/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const id = parsePositiveInt(req.params['id']);
    if (!id) {
      res.status(400).json({ error: 'Invalid notification ID.' });
      return;
    }
    const deleted = await db.delete(notifications).where(eq(notifications.id, id)).returning();
    if (!deleted[0]) {
      res.status(404).json({ error: 'Notification not found.' });
      return;
    }
    res.json({ success: true });
  } catch (err) {
    sendServerError(res, err, 'Failed to delete notification.');
  }
});

// Unknown API routes return clean JSON 404
app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ---------------------------------------------------------------------------
// Frontend Hosting (Vite Middleware in Dev, Static dist/ in Production)
// ---------------------------------------------------------------------------
const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

async function startServer() {
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MedCore Hospital Management System running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
