import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    fullName: text('full_name').notNull(),
    email: text('email').notNull().unique(),
    passwordHash: text('password_hash'),
    role: text('role').notNull().default('receptionist'), // admin | doctor | receptionist
    phone: text('phone'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('idx_users_role').on(table.role)],
);

export const departments = pgTable('departments', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  code: text('code').notNull().unique(),
  description: text('description'),
  floorWing: text('floor_wing'),
  phoneExt: text('phone_ext'),
  headDoctorName: text('head_doctor_name'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const doctors = pgTable(
  'doctors',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'set null' })
      .unique(),
    departmentId: integer('department_id')
      .references(() => departments.id, { onDelete: 'restrict' })
      .notNull(),
    fullName: text('full_name').notNull(),
    email: text('email').notNull().unique(),
    phone: text('phone'),
    specialization: text('specialization').notNull(),
    licenseNumber: text('license_number').notNull().unique(),
    consultationFee: integer('consultation_fee').notNull().default(0),
    roomNumber: text('room_number'),
    availabilityStatus: text('availability_status').notNull().default('available'), // available | in_consultation | on_leave | off_duty
    availableDays: text('available_days').notNull().default('Mon,Tue,Wed,Thu,Fri'),
    startTime: text('start_time').notNull().default('09:00'),
    endTime: text('end_time').notNull().default('17:00'),
    slotDurationMinutes: integer('slot_duration_minutes').notNull().default(30),
    bio: text('bio'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_doctors_department').on(table.departmentId),
    index('idx_doctors_status').on(table.availabilityStatus),
  ],
);

export const patients = pgTable(
  'patients',
  {
    id: serial('id').primaryKey(),
    patientCode: text('patient_code').notNull().unique(),
    fullName: text('full_name').notNull(),
    email: text('email'),
    phone: text('phone').notNull(),
    dateOfBirth: text('date_of_birth').notNull(),
    gender: text('gender').notNull(), // Male | Female | Other
    bloodGroup: text('blood_group'),
    address: text('address'),
    emergencyContactName: text('emergency_contact_name'),
    emergencyContactPhone: text('emergency_contact_phone'),
    allergies: text('allergies'),
    medicalNotes: text('medical_notes'),
    registeredById: integer('registered_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_patients_full_name').on(table.fullName),
    index('idx_patients_phone').on(table.phone),
  ],
);

export const appointments = pgTable(
  'appointments',
  {
    id: serial('id').primaryKey(),
    appointmentCode: text('appointment_code').notNull().unique(),
    patientId: integer('patient_id')
      .references(() => patients.id, { onDelete: 'cascade' })
      .notNull(),
    doctorId: integer('doctor_id')
      .references(() => doctors.id, { onDelete: 'restrict' })
      .notNull(),
    departmentId: integer('department_id')
      .references(() => departments.id, { onDelete: 'restrict' })
      .notNull(),
    appointmentDate: text('appointment_date').notNull(), // YYYY-MM-DD
    appointmentTime: text('appointment_time').notNull(), // HH:MM
    durationMinutes: integer('duration_minutes').notNull().default(30),
    status: text('status').notNull().default('scheduled'), // scheduled | confirmed | completed | cancelled | no_show
    reason: text('reason').notNull(),
    notes: text('notes'),
    createdById: integer('created_by_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_appointments_date').on(table.appointmentDate),
    index('idx_appointments_doctor_date').on(table.doctorId, table.appointmentDate),
    index('idx_appointments_patient_date').on(table.patientId, table.appointmentDate),
    index('idx_appointments_status').on(table.status),
  ],
);

export const medicalRecords = pgTable(
  'medical_records',
  {
    id: serial('id').primaryKey(),
    recordCode: text('record_code').notNull().unique(),
    patientId: integer('patient_id')
      .references(() => patients.id, { onDelete: 'cascade' })
      .notNull(),
    doctorId: integer('doctor_id')
      .references(() => doctors.id, { onDelete: 'restrict' })
      .notNull(),
    appointmentId: integer('appointment_id').references(() => appointments.id, {
      onDelete: 'set null',
    }),
    visitDate: text('visit_date').notNull(), // YYYY-MM-DD
    chiefComplaint: text('chief_complaint').notNull(),
    diagnosis: text('diagnosis').notNull(),
    treatmentPlan: text('treatment_plan'),
    vitalsBp: text('vitals_bp'),
    vitalsTemp: text('vitals_temp'),
    vitalsPulse: text('vitals_pulse'),
    vitalsWeight: text('vitals_weight'),
    followUpDate: text('follow_up_date'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_medical_records_patient').on(table.patientId),
    index('idx_medical_records_doctor').on(table.doctorId),
  ],
);

export const prescriptions = pgTable(
  'prescriptions',
  {
    id: serial('id').primaryKey(),
    prescriptionCode: text('prescription_code').notNull().unique(),
    patientId: integer('patient_id')
      .references(() => patients.id, { onDelete: 'cascade' })
      .notNull(),
    doctorId: integer('doctor_id')
      .references(() => doctors.id, { onDelete: 'restrict' })
      .notNull(),
    medicalRecordId: integer('medical_record_id').references(
      () => medicalRecords.id,
      { onDelete: 'set null' },
    ),
    medication: text('medication').notNull(),
    dosage: text('dosage').notNull(),
    frequency: text('frequency').notNull(),
    duration: text('duration').notNull(),
    instructions: text('instructions'),
    prescribedDate: text('prescribed_date').notNull(), // YYYY-MM-DD
    status: text('status').notNull().default('active'), // active | dispensed | completed | cancelled
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_prescriptions_patient').on(table.patientId),
    index('idx_prescriptions_status').on(table.status),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }),
    targetRole: text('target_role').default('all'), // all | admin | doctor | receptionist
    title: text('title').notNull(),
    message: text('message').notNull(),
    category: text('category').notNull().default('system'), // appointment | patient | prescription | record | system
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('idx_notifications_user').on(table.userId),
    index('idx_notifications_read').on(table.isRead),
  ],
);

export const activityLogs = pgTable(
  'activity_logs',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    actorName: text('actor_name').notNull(),
    actorRole: text('actor_role').notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityLabel: text('entity_label').notNull(),
    details: text('details'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('idx_activity_logs_created').on(table.createdAt)],
);

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  doctorProfile: one(doctors, {
    fields: [users.id],
    references: [doctors.userId],
  }),
  registeredPatients: many(patients),
  createdAppointments: many(appointments),
  notifications: many(notifications),
  activityLogs: many(activityLogs),
}));

export const departmentsRelations = relations(departments, ({ many }) => ({
  doctors: many(doctors),
  appointments: many(appointments),
}));

export const doctorsRelations = relations(doctors, ({ one, many }) => ({
  user: one(users, {
    fields: [doctors.userId],
    references: [users.id],
  }),
  department: one(departments, {
    fields: [doctors.departmentId],
    references: [departments.id],
  }),
  appointments: many(appointments),
  medicalRecords: many(medicalRecords),
  prescriptions: many(prescriptions),
}));

export const patientsRelations = relations(patients, ({ one, many }) => ({
  registeredBy: one(users, {
    fields: [patients.registeredById],
    references: [users.id],
  }),
  appointments: many(appointments),
  medicalRecords: many(medicalRecords),
  prescriptions: many(prescriptions),
}));

export const appointmentsRelations = relations(appointments, ({ one, many }) => ({
  patient: one(patients, {
    fields: [appointments.patientId],
    references: [patients.id],
  }),
  doctor: one(doctors, {
    fields: [appointments.doctorId],
    references: [doctors.id],
  }),
  department: one(departments, {
    fields: [appointments.departmentId],
    references: [departments.id],
  }),
  medicalRecords: many(medicalRecords),
}));

export const medicalRecordsRelations = relations(medicalRecords, ({ one, many }) => ({
  patient: one(patients, {
    fields: [medicalRecords.patientId],
    references: [patients.id],
  }),
  doctor: one(doctors, {
    fields: [medicalRecords.doctorId],
    references: [doctors.id],
  }),
  appointment: one(appointments, {
    fields: [medicalRecords.appointmentId],
    references: [appointments.id],
  }),
  prescriptions: many(prescriptions),
}));

export const prescriptionsRelations = relations(prescriptions, ({ one }) => ({
  patient: one(patients, {
    fields: [prescriptions.patientId],
    references: [patients.id],
  }),
  doctor: one(doctors, {
    fields: [prescriptions.doctorId],
    references: [doctors.id],
  }),
  medicalRecord: one(medicalRecords, {
    fields: [prescriptions.medicalRecordId],
    references: [medicalRecords.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, {
    fields: [notifications.userId],
    references: [users.id],
  }),
}));

export const activityLogsRelations = relations(activityLogs, ({ one }) => ({
  actor: one(users, {
    fields: [activityLogs.actorUserId],
    references: [users.id],
  }),
}));
