import React, { useState } from 'react';
import { ShieldCheck, AlertCircle, Building2, Loader2 } from 'lucide-react';
import { apiRequest, setMemorySessionToken } from '../lib/api.ts';
import { signInWithGoogle } from '../lib/firebase.ts';
import type { AuthUser } from '../types/hms.ts';
import { Field, inputClassName, primaryBtnClassName } from './ui.tsx';

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser, notice?: string) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'register') {
      if (fullName.trim().length < 2) {
        setError('Please enter your full name.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setBusy(true);
    try {
      if (mode === 'login') {
        const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email: email.trim(), password }),
        });
        setMemorySessionToken(res.token);
        onAuthenticated(res.user);
      } else {
        const res = await apiRequest<{ token: string; user: AuthUser; isFirstAdmin?: boolean }>(
          '/api/auth/register',
          {
            method: 'POST',
            body: JSON.stringify({
              fullName: fullName.trim(),
              email: email.trim(),
              phone: phone.trim(),
              password,
            }),
          },
        );
        setMemorySessionToken(res.token);
        onAuthenticated(
          res.user,
          res.isFirstAdmin
            ? 'Welcome. Your account has been set up as the Hospital Administrator.'
            : 'Account registered successfully.',
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete sign-in.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleBusy(true);
    try {
      const cred = await signInWithGoogle();
      const idToken = await cred.user.getIdToken();
      setMemorySessionToken(null);
      const res = await apiRequest<{ user: AuthUser }>(
        '/api/auth/google-sync',
        { method: 'POST' },
        idToken,
      );
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.');
    } finally {
      setGoogleBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen w-full lg:grid-cols-12">
      {/* Left Brand & Architectural Photo Panel */}
      <div className="relative hidden overflow-hidden bg-slate-900 lg:col-span-5 lg:flex lg:flex-col lg:justify-between">
        <img
          src="/src/assets/images/hospital_atrium_hero_1798379602210.jpg"
          alt="MedCore Hospital sunlit glass atrium"
          referrerPolicy="no-referrer"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-blue-950/45 to-slate-950/35" />

        <div className="relative z-10 flex items-center gap-2.5 p-10">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white">
            <Building2 className="h-5 w-5" />
          </div>
          <span className="text-lg font-bold tracking-tight text-white">MedCore Hospital</span>
        </div>

        <div className="relative z-10 space-y-5 p-10">
          <h1 className="max-w-md text-3xl leading-tight font-bold tracking-tight text-balance text-white">
            Unified clinical operations and patient records.
          </h1>
          <p className="max-w-sm text-sm leading-relaxed text-slate-200">
            Coordinate departments, physician availability, conflict-checked appointments,
            medical records, and prescriptions from one role-protected portal.
          </p>
          <div className="flex items-center gap-2 pt-2 text-xs text-blue-100">
            <ShieldCheck className="h-4 w-4 text-blue-300" />
            <span>Admin, Doctor, and Receptionist role access</span>
          </div>
        </div>
      </div>

      {/* Right Auth Form Panel */}
      <div className="flex items-center justify-center bg-[#F7F9FC] px-6 py-12 lg:col-span-7">
        <div className="w-full max-w-md">
          {/* Mobile Brand Header */}
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-700 text-white">
              <Building2 className="h-5 w-5" />
            </div>
            <span className="text-lg font-bold tracking-tight text-slate-900">MedCore Hospital</span>
          </div>

          <div className="surface-card rounded-2xl p-8">
            <div className="mb-6">
              <h2 className="text-2xl font-bold tracking-tight text-slate-900">
                {mode === 'login' ? 'Sign in to portal' : 'Create staff account'}
              </h2>
              <p className="mt-1 text-sm text-slate-500">
                {mode === 'login'
                  ? 'Access patient records, schedules, and hospital workflows.'
                  : 'First registered account becomes Admin; subsequent accounts start as Receptionist.'}
              </p>
            </div>

            <div className="mb-6 grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                  mode === 'login'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`rounded-md py-2 text-xs font-semibold transition-colors ${
                  mode === 'register'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Register Account
              </button>
            </div>

            {error ? (
              <div className="mb-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' ? (
                <Field label="Full Name" required>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Dr. Sarah Ahmed"
                    className={inputClassName}
                    autoComplete="name"
                  />
                </Field>
              ) : null}

              <Field label="Email Address" required>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@hospital.org"
                  className={inputClassName}
                  autoComplete="email"
                />
              </Field>

              {mode === 'register' ? (
                <Field label="Phone Number">
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1 555 204 8810"
                    className={inputClassName}
                    autoComplete="tel"
                  />
                </Field>
              ) : null}

              <Field label="Password" required hint={mode === 'register' ? 'Minimum 8 characters' : undefined}>
                <input
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className={inputClassName}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                />
              </Field>

              {mode === 'register' ? (
                <Field label="Confirm Password" required>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className={inputClassName}
                    autoComplete="new-password"
                  />
                </Field>
              ) : null}

              <button type="submit" disabled={busy || googleBusy} className={`${primaryBtnClassName} w-full py-2.5`}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                <span>{mode === 'login' ? 'Sign In' : 'Create Account'}</span>
              </button>
            </form>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200" />
              <span className="text-xs font-medium text-slate-400">or continue with</span>
              <div className="h-px flex-1 bg-slate-200" />
            </div>

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={busy || googleBusy}
              className="flex w-full items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-55"
            >
              {googleBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
              )}
              <span>Continue with Google</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
