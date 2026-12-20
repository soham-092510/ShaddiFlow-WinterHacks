import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Lock, ShieldCheck, UsersThree } from '@phosphor-icons/react';
import { useAuth } from '@/lib/auth';
import { isStaticBrowserDemoMode } from '@/lib/api';
import { Button, Card, ShaadiLogo } from '@/components/ui/primitives';

export function LoginPage() {
  const { login, enterDemo, authMode } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState(authMode === 'cognito' ? '' : 'organizer@shaadiflow.example');
  const [password, setPassword] = useState(authMode === 'cognito' ? '' : 'ShaadiDemo!2026');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const formatAuthError = (err: unknown, fallback: string) => {
    const msg = err instanceof Error ? err.message : fallback;
    if (msg.includes('(404)') && authMode === 'local') {
      return 'Backend API is not connected to this deployment yet (404). Deploy aws/template.yaml via AWS SAM, then set VITE_API_BASE_URL and VITE_COGNITO_* in AWS Amplify Hosting.';
    }
    return msg;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const u = await login(email, password);
      navigate(u.role === 'coordinator' ? '/coordinator' : '/app');
    } catch (err) {
      setError(formatAuthError(err, 'Unable to sign in.'));
    } finally {
      setSubmitting(false);
    }
  };

  const quickDemo = async (role: 'organizer' | 'coordinator') => {
    setError('');
    setSubmitting(true);
    try {
      await enterDemo(role);
      navigate(role === 'coordinator' ? '/coordinator' : '/app');
    } catch (err) {
      setError(formatAuthError(err, 'Unable to start demo session.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF7F2] flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-[#4F4942] hover:text-[#0E4D3A]">
            <ArrowLeft size={16} />
            Back to home
          </Link>
          <ShaadiLogo compact />
        </div>

        <Card className="p-6 sm:p-8">
          <h1 className="heading-5 text-[#1C1917]">Sign in to ShaadiFlow</h1>
          <p className="body-6 text-[#7A7269] mt-1">Access the organizer command center or live coordinator check-in desk.</p>

          {isStaticBrowserDemoMode() && (
            <div className="mt-4 rounded-xl border border-[#DFC080] bg-[#FFFCF5] px-3.5 py-2.5 text-xs text-[#6B501B]">
              <strong>Interactive Browser Demo Mode:</strong> Running the real deterministic 400-guest seating & slot optimizer locally in your browser. Set <code className="font-mono">VITE_API_BASE_URL</code> and <code className="font-mono">VITE_COGNITO_*</code> in Amplify after deploying AWS SAM for live DynamoDB + Cognito sync.
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-xl border border-[#E5B8BC] bg-[#F8ECEE] px-3.5 py-2.5 text-sm text-[#9E4750]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="email" className="block text-xs font-semibold text-[#4F4942] mb-1.5">
                Email address
              </label>
              <input
                id="email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-[#DDD3C3] bg-white px-3.5 py-2 text-sm focus:outline-none focus:border-[#0E4D3A]"
              />
            </div>
            <div>
              <label htmlFor="password" className="block text-xs font-semibold text-[#4F4942] mb-1.5">
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-[#DDD3C3] bg-white px-3.5 py-2 text-sm focus:outline-none focus:border-[#0E4D3A]"
              />
            </div>
            <Button type="submit" className="w-full" disabled={submitting}>
              <Lock size={16} />
              {submitting ? 'Signing in...' : 'Sign in'}
            </Button>
          </form>

          {authMode === 'cognito' ? (
            <div className="mt-6 pt-6 border-t border-[#EFE8DC] text-center">
              <p className="caption-3 text-[#0E4D3A]">Protected by Amazon Cognito</p>
              <p className="caption-5 text-[#7A7269] mt-1">
                One-click demo sessions are disabled in cloud mode. Use your assigned Cognito account.
              </p>
            </div>
          ) : (
            <div className="mt-6 pt-6 border-t border-[#EFE8DC] space-y-2.5">
              <p className="caption-3 text-[#7A7269] text-center">One-click Hackathon Demo Access</p>
              <Button variant="secondary" className="w-full" onClick={() => quickDemo('organizer')} disabled={submitting}>
                <ShieldCheck size={17} />
                Organizer Demo (Full Control)
              </Button>
              <Button variant="outline" className="w-full" onClick={() => quickDemo('coordinator')} disabled={submitting}>
                <UsersThree size={17} />
                Coordinator Demo (Live Check-in)
              </Button>
              <p className="caption-5 text-[#7A7269] text-center pt-1">
                Organizer: <code className="font-mono">organizer@shaadiflow.example</code> / <code className="font-mono">ShaadiDemo!2026</code>
              </p>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
