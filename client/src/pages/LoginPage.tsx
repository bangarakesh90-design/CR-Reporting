import { useState, type FormEvent } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import * as api from '../api';

export default function LoginPage() {
  const { login, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: { pathname: string } })?.from?.pathname || '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [mustChange, setMustChange] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { mustChangePassword } = await login(email, password);
      if (mustChangePassword) setMustChange(true);
      else navigate(from, { replace: true });
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(msg || 'Login failed. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (newPassword !== confirmPassword) { setError('The new passwords do not match.'); return; }
    setLoading(true);
    try {
      await api.changePassword(password, newPassword);
      logout();
      setMustChange(false);
      setPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setError('Password changed. Please sign in with your new password.');
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(msg || 'Could not change the password.');
    } finally {
      setLoading(false);
    }
  }

  const fieldStyle = { minHeight: '48px', border: 'none', borderBottom: '1px solid #8d8d8d', background: '#f4f4f4', color: '#161616', borderRadius: 0, outline: 'none' } as const;

  return (
    <div className="min-h-screen flex flex-col" style={{ background: '#f4f4f4' }}>
      {/* Header */}
      <header className="flex items-center px-8 py-4" style={{ background: '#161616', borderBottom: '1px solid #393939' }}>
        <div className="w-8 h-8 flex items-center justify-center mr-3" style={{ background: 'var(--interactive)' }}>
          <span className="material-symbols-outlined text-white text-base">bar_chart</span>
        </div>
        <span className="text-base font-semibold tracking-tight" style={{ color: '#f4f4f4' }}>CR-Reporting</span>
      </header>

      {/* Main */}
      <div className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-[400px]">
          {/* Card */}
          <div style={{ background: '#ffffff', border: '1px solid #e0e0e0', borderRadius: 0, boxShadow: '0 4px 12px rgba(0,0,0,0.12)' }} className="p-8">
            {/* Title */}
            <div className="mb-7">
              <h1 className="text-xl font-normal" style={{ color: '#161616' }}>Sign in to your account</h1>
              <p className="text-sm mt-1" style={{ color: '#525252' }}>Enter your credentials to continue</p>
            </div>

            {/* Error */}
            {error && (
              <div className="mb-5 px-4 py-3 flex items-start gap-2" style={{ background: '#fff1f1', borderLeft: '4px solid #da1e28' }}>
                <span className="material-symbols-outlined text-base mt-0.5" style={{ color: '#da1e28' }}>error</span>
                <p className="text-sm" style={{ color: '#da1e28' }}>{error}</p>
              </div>
            )}

            {mustChange ? (
              <form onSubmit={handleChangePassword} className="space-y-0">
                <p className="text-sm mb-5" style={{ color: '#525252' }}>You must choose a new password before continuing (12+ characters, with upper-case, lower-case and a digit).</p>
                <div className="mb-6">
                  <label className="block text-xs font-semibold uppercase mb-2" style={{ color: '#525252', letterSpacing: '0.08em' }}>New password</label>
                  <input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} required minLength={12} autoComplete="new-password" className="w-full px-4 text-sm" style={fieldStyle} />
                </div>
                <div className="mb-6">
                  <label className="block text-xs font-semibold uppercase mb-2" style={{ color: '#525252', letterSpacing: '0.08em' }}>Confirm new password</label>
                  <input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} required minLength={12} autoComplete="new-password" className="w-full px-4 text-sm" style={fieldStyle} />
                </div>
                <button type="submit" disabled={loading} className="w-full text-white text-sm" style={{ background: 'var(--interactive)', minHeight: '48px', border: 'none', borderRadius: 0, cursor: loading ? 'not-allowed' : 'pointer' }}>
                  {loading ? 'Saving…' : 'Change password'}
                </button>
              </form>
            ) : (
            <form onSubmit={handleSubmit} className="space-y-0">
              {/* Email */}
              <div className="mb-6">
                <label className="block text-xs font-semibold uppercase mb-2" style={{ color: '#525252', letterSpacing: '0.08em' }}>
                  Email address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  required
                  className="w-full px-4 text-sm font-normal transition-all"
                  style={{ minHeight: '48px', border: 'none', borderBottom: '1px solid #8d8d8d', background: '#f4f4f4', color: '#161616', borderRadius: 0, outline: 'none' }}
                  onFocus={e => { e.target.style.borderBottomColor = 'var(--interactive)'; e.target.style.outline = '2px solid var(--interactive)'; e.target.style.outlineOffset = '0px'; }}
                  onBlur={e => { e.target.style.borderBottomColor = '#8d8d8d'; e.target.style.outline = 'none'; }}
                />
              </div>

              {/* Password */}
              <div className="mb-6">
                <label className="block text-xs font-semibold uppercase mb-2" style={{ color: '#525252', letterSpacing: '0.08em' }}>
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    required
                    className="w-full px-4 pr-12 text-sm font-normal transition-all"
                    style={{ minHeight: '48px', border: 'none', borderBottom: '1px solid #8d8d8d', background: '#f4f4f4', color: '#161616', borderRadius: 0, outline: 'none' }}
                    onFocus={e => { e.target.style.borderBottomColor = 'var(--interactive)'; e.target.style.outline = '2px solid var(--interactive)'; e.target.style.outlineOffset = '0px'; }}
                    onBlur={e => { e.target.style.borderBottomColor = '#8d8d8d'; e.target.style.outline = 'none'; }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 transition-colors"
                    style={{ color: '#6f6f6f' }}
                    tabIndex={-1}
                  >
                    <span className="material-symbols-outlined text-base">
                      {showPassword ? 'visibility_off' : 'visibility'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Submit */}
              <button
                type="submit"
                disabled={loading}
                className="w-full text-white text-sm font-normal flex items-center justify-center gap-2 mt-2 transition-colors"
                style={{ background: loading ? 'rgba(15,98,254,0.5)' : 'var(--interactive)', minHeight: '48px', borderRadius: 0, border: 'none', cursor: loading ? 'not-allowed' : 'pointer' }}
                onMouseEnter={e => { if (!loading) e.currentTarget.style.background = 'var(--interactive-hover)'; }}
                onMouseLeave={e => { if (!loading) e.currentTarget.style.background = 'var(--interactive)'; }}
              >
                {loading ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z" />
                    </svg>
                    Signing in…
                  </>
                ) : (
                  'Sign in'
                )}
              </button>
            </form>
            )}
          </div>

        </div>
      </div>
    </div>
  );
}
