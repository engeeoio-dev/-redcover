/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { useNavigate, useLocation, Navigate } from 'react-router-dom';
import { Shield, Sparkles, BookOpen, Lock, CheckCircle2, AlertTriangle, ArrowRight } from 'lucide-react';
import { useRedcover } from '../contexts/RedcoverContext';

export const StudioAuthPage: React.FC = () => {
  const { firebaseUser, authInitialized, loginWithGoogle, theme } = useRedcover();
  const isLight = theme === 'light' || theme === 'aurora-light';
  const navigate = useNavigate();
  const location = useLocation();

  const [targetAccountHint, setTargetAccountHint] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const hint = params.get('email') || params.get('account');
    if (hint) setTargetAccountHint(hint);
  }, [location.search]);

  if (!authInitialized) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-[#07070B] text-white">
        <div className="flex flex-col items-center gap-3">
          <span className="h-10 w-10 animate-spin rounded-full border-3 border-white/20 border-t-[#E43136]" />
          <span className="text-xs font-semibold tracking-wider text-white/80">Verifying Studio session...</span>
        </div>
      </div>
    );
  }

  // If already logged in, auto-verify account match and redirect to Studio dashboard
  if (firebaseUser) {
    if (targetAccountHint && firebaseUser.email && firebaseUser.email.toLowerCase() !== targetAccountHint.toLowerCase()) {
      // Account mismatch warning or auto-switch notification
    } else {
      return <Navigate to="/studio" replace />;
    }
  }

  const handleGoogleLogin = async () => {
    setFormError(null);
    setSubmitting(true);
    try {
      await loginWithGoogle();
      navigate('/studio', { replace: true });
    } catch (error: any) {
      setFormError(error?.message || 'Failed to authenticate with Google.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className={`relative flex min-h-[100dvh] w-full items-center justify-center p-4 sm:p-6 ${isLight ? 'bg-[#FAFAFB] text-[#1A1A1F]' : 'bg-[#09090D] text-white'}`}>
      <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-[#E43136]/15 blur-3xl" />
      <div className="pointer-events-none absolute -left-20 -bottom-20 h-72 w-72 rounded-full bg-rose-600/10 blur-3xl" />

      <div className="relative w-full max-w-md overflow-hidden rounded-3xl border border-[#E5E5EA] bg-white p-6 shadow-2xl dark:border-[#22222B] dark:bg-[#121217] sm:p-8">
        <div className="flex items-center justify-between border-b border-[#EEEEF2] pb-5 dark:border-[#22222B]">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#E43136] text-white shadow-md">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#E43136]">Redcover Studio</span>
              <h1 className="font-display text-xl font-bold">Creator Sign In</h1>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
            <Lock className="h-3 w-3" />
            Secure
          </span>
        </div>

        {targetAccountHint && (
          <div className="mt-5 rounded-2xl border border-sky-500/30 bg-sky-500/10 p-3.5 text-xs text-sky-700 dark:text-sky-300">
            <p className="font-semibold">Target Account Required:</p>
            <p className="mt-0.5 font-mono text-[11px] opacity-90">{targetAccountHint}</p>
          </div>
        )}

        {formError && (
          <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-red-500/30 bg-red-500/10 p-3.5 text-xs text-red-600 dark:text-red-400">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        <div className="mt-6 space-y-4">
          <p className="text-xs leading-relaxed text-[#70707B] dark:text-[#A4A4AE]">
            Redcover Studio requires authentic Google sign-in to verify manuscript authorship, manage publishing rights, and protect creator revenue.
          </p>

          <button
            type="button"
            disabled={submitting}
            onClick={handleGoogleLogin}
            className="w-full inline-flex items-center justify-center gap-3 rounded-2xl bg-[#E43136] px-5 py-3.5 text-xs font-semibold text-white shadow-md transition-all hover:bg-[#C9272D] active:scale-[0.98] disabled:opacity-50 cursor-pointer"
          >
            {submitting ? (
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>Sign in with Google to Studio</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-6 border-t border-[#EEEEF2] pt-4 text-center dark:border-[#22222B]">
          <a
            href="/"
            className="text-[11px] font-semibold text-[#70707B] hover:text-[#E43136] transition-colors dark:text-[#A4A4AE]"
          >
            ← Return to Redcover Reader
          </a>
        </div>
      </div>
    </div>
  );
};
