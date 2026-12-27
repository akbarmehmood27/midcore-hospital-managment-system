export type UserRole = 'admin' | 'doctor' | 'receptionist';

export type AvailabilityStatus = 'available' | 'in_consultation' | 'on_leave' | 'off_duty';

export type AppointmentStatus = 'scheduled' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';

export type PrescriptionStatus = 'active' | 'dispensed' | 'completed' | 'cancelled';

export interface AuthUser {
  id: number;
  uid: string;
  fullName: string;
  email: string;
  role: UserRole;
  phone: string | null;
  isActive: boolean;
  createdAt?: string;
  doctorProfileId?: number | null;
}

export interface Department {
  id: number;
  name: string;
  code: string;
  description: string | null;
  floorWing: string | null;
  phoneExt: string | null;
  headDoctorName: string | null;
  isActive: boolean;
  doctorCount?: number;
  appointmentCount?: number;
  createdAt: string;
}

export interface Doctor {
  id: number;
  userId: number | null;
  departmentId: number;
  departmentName?: string;
  departmentCode?: string;
  fullName: string;
  email: string;
  phone: string | null;
  specialization: string;
  licenseNumber: string;
  consultationFee: number;
  roomNumber: string | null;
  availabilityStatus: AvailabilityStatus;
  availableDays: string;
  startTime: string;
  endTime: string;
  slotDurationMinutes: number;
  bio: string | null;
  createdAt: string;
}

export interface Patient {
  id: number;
  patientCode: string;
  fullName: string;
  email: string | null;
  phone: string;
  dateOfBirth: string;
  gender: 'Male' | 'Female' | 'Other';
  bloodGroup: string | null;
  address: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  allergies: string | null;
  medicalNotes: string | null;
  registeredById: number | null;
  createdAt: string;
  updatedAt?: string;
}

export interface Appointment {
  id: number;
  appointmentCode: string;
  patientId: number;
  patientName?: string;
  patientCode?: string;
  patientPhone?: string;
  doctorId: number;
  doctorName?: string;
  doctorSpecialization?: string;
  doctorRoom?: string | null;
  departmentId: number;
  departmentName?: string;
  appointmentDate: string;
  appointmentTime: string;
  durationMinutes: number;
  status: AppointmentStatus;
  reason: string;
  notes: string | null;
  createdAt: string;
}

export interface MedicalRecord {
  id: number;
  recordCode: string;
  patientId: number;
  patientName?: string;
  patientCode?: string;
  doctorId: number;
  doctorName?: string;
  appointmentId: number | null;
  visitDate: string;
  chiefComplaint: string;
  diagnosis: string;
  treatmentPlan: string | null;
  vitalsBp: string | null;
  vitalsTemp: string | null;
  vitalsPulse: string | null;
  vitalsWeight: string | null;
  followUpDate: string | null;
  createdAt: string;
}

export interface Prescription {
  id: number;
  prescriptionCode: string;
  patientId: number;
  patientName?: string;
  patientCode?: string;
  doctorId: number;
  doctorName?: string;
  medicalRecordId: number | null;
  medication: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string | null;
  prescribedDate: string;
  status: PrescriptionStatus;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  userId: number | null;
  targetRole: string | null;
  title: string;
  message: string;
  category: 'appointment' | 'patient' | 'prescription' | 'record' | 'system';
  isRead: boolean;
  createdAt: string;
}

export interface ActivityLogItem {
  id: number;
  actorUserId: number | null;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityLabel: string;
  details: string | null;
  createdAt: string;
}

export interface DashboardData {
  stats: {
    totalPatients: number;
    totalDoctors: number;
    availableDoctors: number;
    totalDepartments: number;
    totalAppointments: number;
    todaysAppointments: number;
    completedAppointments: number;
    cancelledAppointments: number;
    activePrescriptions: number;
    totalMedicalRecords: number;
    unreadNotifications: number;
  };
  todayDate: string;
  todaysSchedule: Appointment[];
  recentActivities: ActivityLogItem[];
  departmentLoad: { departmentName: string; count: number; doctorCount: number }[];
  statusBreakdown: { status: string; count: number }[];
}

export interface ReportsData {
  summary: {
    totalPatients: number;
    totalDoctors: number;
    totalAppointments: number;
    completedAppointments: number;
    cancelledAppointments: number;
    totalRecords: number;
    totalPrescriptions: number;
    activePrescriptions: number;
    dispensedPrescriptions: number;
  };
  appointmentsByStatus: { status: string; count: number }[];
  appointmentsByDepartment: { departmentName: string; count: number }[];
  doctorWorkload: {
    doctorName: string;
    departmentName: string;
    totalAppointments: number;
    completedAppointments: number;
  }[];
  patientsByBloodGroup: { bloodGroup: string; count: number }[];
  patientsByGender: { gender: string; count: number }[];
  dailyTrend: { date: string; count: number }[];
}

export interface PatientDetailResponse {
  patient: Patient;
  appointments: Appointment[];
  medicalRecords: MedicalRecord[];
  prescriptions: Prescription[];
}

export interface DoctorSlot {
  time: string;
  available: boolean;
  reason?: string;
}
