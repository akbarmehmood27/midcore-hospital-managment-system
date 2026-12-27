import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  LayoutDashboard,
  Users,
  Stethoscope,
  Building2,
  CalendarDays,
  FileText,
  Pill,
  BarChart3,
  Shield,
  Bell,
  LogOut,
  Menu,
  X,
  UserCog,
  Plus,
  Cross,
} from 'lucide-react';
import { apiRequest, getMemorySessionToken, humanizeLabel, setMemorySessionToken } from './lib/api.ts';
import { auth, logOutFirebase } from './lib/firebase.ts';
import type { AuthUser } from './types/hms.ts';
import { AuthScreen } from './components/AuthScreen.tsx';
import { DashboardView, type NavSection } from './components/DashboardView.tsx';
import { PatientsView } from './components/PatientsView.tsx';
import { DoctorsView } from './components/DoctorsView.tsx';
import { DepartmentsView } from './components/DepartmentsView.tsx';
import { AppointmentsView } from './components/AppointmentsView.tsx';
import { MedicalRecordsView } from './components/MedicalRecordsView.tsx';
import { PrescriptionsView } from './components/PrescriptionsView.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { UsersView } from './components/UsersView.tsx';
import { NotificationsView } from './components/NotificationsView.tsx';
import {
  AvatarInitials,
  Field,
  Modal,
  ToastStack,
  inputClassName,
  primaryBtnClassName,
  secondaryBtnClassName,
  type ToastMessage,
} from './components/ui.tsx';

interface NavItem {
  id: NavSection;
  label: string;
  group: 'Overview' | 'Clinical Care' | 'Administration';
  icon: React.ComponentType<{ className?: string }>;
  roles?: AuthUser['role'][];
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', group: 'Overview', icon: LayoutDashboard },
  { id: 'appointments', label: 'Appointments', group: 'Overview', icon: CalendarDays },
  { id: 'patients', label: 'Patients', group: 'Clinical Care', icon: Users },
  { id: 'doctors', label: 'Doctors', group: 'Clinical Care', icon: Stethoscope },
  { id: 'departments', label: 'Departments', group: 'Clinical Care', icon: Building2 },
  { id: 'records', label: 'Medical Records', group: 'Clinical Care', icon: FileText },
  { id: 'prescriptions', label: 'Prescriptions', group: 'Clinical Care', icon: Pill },
  { id: 'reports', label: 'Reports', group: 'Administration', icon: BarChart3, roles: ['admin', 'doctor'] },
  { id: 'users', label: 'Users & Roles', group: 'Administration', icon: Shield, roles: ['admin'] },
  { id: 'notifications', label: 'Notifications', group: 'Administration', icon: Bell },
];

const GROUP_ORDER: NavItem['group'][] = ['Overview', 'Clinical Care', 'Administration'];

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [section, setSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [preselectPatientId, setPreselectPatientId] = useState<number | null>(null);

  const [profileOpen, setProfileOpen] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileForm, setProfileForm] = useState({ fullName: '', phone: '', newPassword: '' });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (getMemorySessionToken()) {
        setAuthChecking(false);
        return;
      }
      if (!fbUser) {
        setUser(null);
        setAuthChecking(false);
        return;
      }
      try {
        const idToken = await fbUser.getIdToken();
        const res = await apiRequest<{ user: AuthUser }>(
          '/api/auth/google-sync',
          { method: 'POST' },
          idToken,
        );
        setUser(res.user);
      } catch {
        setUser(null);
      } finally {
        setAuthChecking(false);
      }
    });
    return () => unsubscribe();
  }, []);

  const handleAuthenticated = useCallback(
    (authUser: AuthUser, notice?: string) => {
      setUser(authUser);
      setSection('dashboard');
      if (notice) pushToast('success', notice);
    },
    [pushToast],
  );

  const handleLogout = async () => {
    setMemorySessionToken(null);
    if (auth.currentUser) {
      await logOutFirebase().catch(() => undefined);
    }
    setUser(null);
    setUnreadCount(0);
    setSection('dashboard');
    setMobileMenuOpen(false);
  };

  const openProfile = () => {
    if (!user) return;
    setProfileForm({
      fullName: user.fullName,
      phone: user.phone ?? '',
      newPassword: '',
    });
    setProfileOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    try {
      const res = await apiRequest<{ user: AuthUser }>('/api/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({
          fullName: profileForm.fullName,
          phone: profileForm.phone,
          newPassword: profileForm.newPassword || undefined,
        }),
      });
      setUser(res.user);
      setProfileOpen(false);
      pushToast('success', 'Profile updated.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to update profile.');
    } finally {
      setProfileSaving(false);
    }
  };

  const navigate = useCallback((next: NavSection) => {
    setSection(next);
    setMobileMenuOpen(false);
  }, []);

  const handleBookForPatient = useCallback((patientId: number) => {
    setPreselectPatientId(patientId);
    setSection('appointments');
  }, []);

  if (authChecking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F3F6FB]">
        <div className="text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#0B1F3A] text-white shadow-lg">
            <Cross className="h-5 w-5" />
          </div>
          <p className="text-sm font-semibold text-slate-700">Loading MedCore Hospital...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen onAuthenticated={handleAuthenticated} />
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const visibleNav = NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(user.role));
  const currentNav = visibleNav.find((n) => n.id === section) ?? visibleNav[0];
  const todayLabel = new Date().toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#0B1F3A] text-slate-200">
      {/* Brand Lockup */}
      <div className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 px-5">
        <button
          type="button"
          onClick={() => navigate('dashboard')}
          className="flex items-center gap-3 text-left"
        >
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-md shadow-blue-950/40">
            <Cross className="h-4 w-4 stroke-[2.5]" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="text-base font-bold tracking-tight text-white whitespace-nowrap">
              MedCore
            </div>
            <div className="text-[11px] font-medium text-sky-200/75 whitespace-nowrap">
              Medical Center
            </div>
          </div>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 lg:hidden"
          aria-label="Close navigation"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Grouped Navigation */}
      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5" aria-label="Primary navigation">
        {GROUP_ORDER.map((group) => {
          const groupItems = visibleNav.filter((i) => i.group === group);
          if (groupItems.length === 0) return null;
          return (
            <div key={group} className="space-y-1">
              <div className="px-3 pb-1 text-[11px] font-semibold tracking-wide text-slate-400">
                {group}
              </div>
              <ul className="space-y-1">
                {groupItems.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => navigate(item.id)}
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-all whitespace-nowrap ${
                          active
                            ? 'bg-blue-600 text-white shadow-sm shadow-blue-950/40'
                            : 'text-slate-300 hover:bg-white/8 hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-3">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              active ? 'text-white' : 'text-slate-400'
                            }`}
                          />
                          <span>{item.label}</span>
                        </span>
                        {item.id === 'notifications' && unreadCount > 0 ? (
                          <span
                            className={`font-mono text-xs font-semibold tabular-nums ${
                              active ? 'text-blue-100' : 'text-sky-300'
                            }`}
                          >
                            {unreadCount}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </nav>

      {/* Signed-in Profile Footer */}
      <div className="shrink-0 border-t border-white/10 p-4">
        <div className="mb-3 flex items-center gap-3">
          <AvatarInitials name={user.fullName} size="md" />
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-white">{user.fullName}</div>
            <div className="truncate text-xs text-sky-200/75">{humanizeLabel(user.role)}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={openProfile}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/8 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/14 hover:text-white"
          >
            <UserCog className="h-3.5 w-3.5" />
            Profile
          </button>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/8 px-3 py-2 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-500/20 hover:text-white"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full bg-[#F3F6FB] text-slate-900">
      {/* Desktop Deep Navy Sidebar */}
      <aside className="hidden w-[260px] shrink-0 lg:sticky lg:top-0 lg:block lg:h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Slide-out Drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 h-full w-[260px] shadow-2xl">{sidebarContent}</aside>
        </div>
      ) : null}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md sm:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="truncate text-sm text-slate-500">
              <span className="hidden sm:inline">MedCore Hospital</span>
              <span aria-hidden="true" className="mx-2 hidden text-slate-300 sm:inline">/</span>
              <span className="font-semibold text-slate-900">{currentNav.label}</span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-3">
            <span className="hidden text-xs font-medium text-slate-500 md:inline whitespace-nowrap">
              {todayLabel}
            </span>
            <button
              type="button"
              onClick={() => navigate('notifications')}
              className="relative rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700"
              aria-label="Open notifications"
            >
              <Bell className="h-4 w-4" />
              {unreadCount > 0 ? (
                <span className="ml-1 font-mono text-[11px] font-bold text-blue-700 tabular-nums">
                  {unreadCount}
                </span>
              ) : null}
            </button>
            {section !== 'appointments' ? (
              <button
                type="button"
                onClick={() => navigate('appointments')}
                className="hidden items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-900/15 transition-all hover:bg-blue-800 sm:inline-flex whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Book Visit</span>
              </button>
            ) : null}
          </div>
        </header>

        <main key={section} className="animate-fade-up mx-auto w-full max-w-[1380px] flex-1 px-4 py-6 sm:px-8 sm:py-8">
          {section === 'dashboard' ? (
            <DashboardView
              user={user}
              onNavigate={navigate}
              onToast={pushToast}
              onUnreadChange={setUnreadCount}
            />
          ) : null}
          {section === 'patients' ? (
            <PatientsView
              user={user}
              onToast={pushToast}
              onBookForPatient={handleBookForPatient}
            />
          ) : null}
          {section === 'doctors' ? (
            <DoctorsView
              user={user}
              onToast={pushToast}
              onGoToDepartments={() => navigate('departments')}
            />
          ) : null}
          {section === 'departments' ? (
            <DepartmentsView user={user} onToast={pushToast} />
          ) : null}
          {section === 'appointments' ? (
            <AppointmentsView
              user={user}
              preselectPatientId={preselectPatientId}
              onClearPreselect={() => setPreselectPatientId(null)}
              onToast={pushToast}
            />
          ) : null}
          {section === 'records' ? (
            <MedicalRecordsView user={user} onToast={pushToast} />
          ) : null}
          {section === 'prescriptions' ? (
            <PrescriptionsView user={user} onToast={pushToast} />
          ) : null}
          {section === 'reports' && (user.role === 'admin' || user.role === 'doctor') ? (
            <ReportsView onToast={pushToast} />
          ) : null}
          {section === 'users' && user.role === 'admin' ? (
            <UsersView currentUser={user} onToast={pushToast} />
          ) : null}
          {section === 'notifications' ? (
            <NotificationsView
              user={user}
              onToast={pushToast}
              onUnreadChange={setUnreadCount}
            />
          ) : null}
        </main>
      </div>

      {/* Profile Modal */}
      <Modal
        open={profileOpen}
        title="Account Profile"
        subtitle={`${user.email} · Role: ${humanizeLabel(user.role)}`}
        onClose={() => setProfileOpen(false)}
        size="sm"
      >
        <form onSubmit={handleSaveProfile} className="space-y-4">
          <Field label="Full Name" required>
            <input
              type="text"
              required
              value={profileForm.fullName}
              onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
              className={inputClassName}
            />
          </Field>
          <Field label="Phone">
            <input
              type="tel"
              value={profileForm.phone}
              onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
              className={inputClassName}
            />
          </Field>
          <Field label="New Password (optional)" hint="Leave blank to keep your current password.">
            <input
              type="password"
              minLength={profileForm.newPassword ? 8 : undefined}
              value={profileForm.newPassword}
              onChange={(e) => setProfileForm({ ...profileForm, newPassword: e.target.value })}
              className={inputClassName}
              placeholder="Minimum 8 characters"
            />
          </Field>
          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-4">
            <button type="button" onClick={() => setProfileOpen(false)} className={secondaryBtnClassName}>
              Cancel
            </button>
            <button type="submit" disabled={profileSaving} className={primaryBtnClassName}>
              {profileSaving ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </form>
      </Modal>

      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
