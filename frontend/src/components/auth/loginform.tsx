'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/contexts/authcontext';
import { ArrowLeft, Mail, Lock, Eye, EyeOff } from 'lucide-react';

interface LoginFormProps {
  onBack?: () => void;
  onSwitchToSignup?: () => void;
}

export default function LoginForm({ onBack, onSwitchToSignup }: LoginFormProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);

  const { login, demoLogin } = useAuth();
  const router = useRouter();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      await login(email, password);
      router.push('/app/board');
    } catch (err: any) {
      console.error('Login error:', err);
      setError(err.body?.error || err.response?.data?.error || 'Could not sign in. Check your email and password.');
    } finally {
      setLoading(false);
    }
  };

  const handleTryDemo = async () => {
    setDemoLoading(true);
    setError('');
    try {
      await demoLogin();
      router.push('/app/board');
    } catch {
      setError('Demo is unavailable right now. Please try again.');
    } finally {
      setDemoLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-page1-bg flex items-center justify-center p-6">
      <div className="w-full max-w-md">
        {onBack && (
          <button
            onClick={onBack}
            className="flex items-center gap-2 mb-8 text-page1-muted hover:text-page1-ink duration transition-colors ease-smooth"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to home
          </button>
        )}

        <div className="bg-surface p-8 rounded-card border border-line shadow-[0_20px_40px_rgba(0,0,0,0.45)]">
          <div className="text-center mb-8">
            <h1 className="font-heading font-extrabold text-2xl text-ink mb-2">Welcome back</h1>
            <p className="text-muted text-sm">Sign in to access your workspace</p>
          </div>

          {error && (
            <div className="mb-6 p-3 rounded-btn border border-line bg-pastel-peach/40 text-ink text-sm">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div className="space-y-1.5">
              <label htmlFor="email" className="text-sm font-medium text-ink">Email address</label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-btn border border-line bg-bg text-ink placeholder-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent duration transition-colors ease-smooth"
                  placeholder="you@example.com"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="password" className="text-sm font-medium text-ink">Password</label>
              <div className="relative">
                <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-12 py-2.5 rounded-btn border border-line bg-bg text-ink placeholder-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-accent duration transition-colors ease-smooth"
                  placeholder="Enter your password"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted hover:text-ink"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-btn bg-cta py-2.5 px-4 text-sm font-semibold text-white duration transition-opacity ease-smooth hover:opacity-90 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {loading ? 'Signing in...' : 'Sign in'}
            </button>

            <button
              type="button"
              onClick={handleTryDemo}
              disabled={demoLoading}
              className="w-full rounded-btn border border-line bg-bg py-2.5 px-4 text-sm font-semibold text-ink duration transition-colors ease-smooth hover:bg-surface disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              {demoLoading ? 'Loading demo...' : 'Try the demo instead'}
            </button>

            <div className="text-center mt-2">
              <p className="text-muted text-sm">
                Don&apos;t have an account?{' '}
                <button
                  type="button"
                  onClick={onSwitchToSignup}
                  className="text-ink font-medium underline-offset-2 hover:underline"
                >
                  Create one
                </button>
              </p>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
