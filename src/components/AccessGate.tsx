import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Moon, Sun } from 'lucide-react';
import type { ThemeMode } from '../types';

interface AccessGateProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  onVerifyPin: (pin: string) => Promise<{
    ok: boolean;
    message?: string;
    remainingAttempts?: number;
    lockoutSeconds?: number;
  }>;
}

export function AccessGate({ theme, onToggleTheme, onVerifyPin }: AccessGateProps) {
  const [pin, setPin] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [remainingAttempts, setRemainingAttempts] = useState<number | null>(null);
  const [lockoutSeconds, setLockoutSeconds] = useState<number | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const clean = pin.trim();
    if (!clean) {
      setErrorMsg('Masukkan PIN terlebih dahulu.');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    const result = await onVerifyPin(clean);
    setSubmitting(false);
    if (!result.ok) {
      setErrorMsg(result.message || 'PIN tidak sesuai.');
      if (typeof result.remainingAttempts === 'number') {
        setRemainingAttempts(result.remainingAttempts);
      }
      if (typeof result.lockoutSeconds === 'number') {
        setLockoutSeconds(result.lockoutSeconds);
      }
      setPin('');
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <div className="flex justify-end p-4 sm:p-6">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Aktifkan tema terang' : 'Aktifkan tema gelap'}
          className="inline-flex items-center justify-center w-10 h-10 rounded-xl border border-line bg-surface text-ink-muted hover:text-ink hover:bg-hover transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>

      <main className="flex-1 flex items-center justify-center px-4 pb-12 sm:pb-16">
        <div className="w-full max-w-xs sm:max-w-sm">
          <div className="text-center mb-5 sm:mb-7 md:mb-8">
            <img
              src="/icon/kmm-emblem.png"
              alt="Logo KMM Daerah Karanganyar Barat"
              className="w-14 h-14 sm:w-16 sm:h-16 md:w-20 md:h-20 object-contain mx-auto mb-3 sm:mb-4"
            />
            <h1 className="text-lg sm:text-xl md:text-2xl font-bold tracking-tight text-ink text-balance">
              Presensi Generus KMM
            </h1>
            <p className="text-xs sm:text-sm text-ink-muted mt-0.5 sm:mt-1">
              Daerah Karanganyar Barat
            </p>
          </div>

          <section className="rounded-xl md:rounded-2xl border border-line bg-surface p-5 sm:p-6 md:p-8 shadow-sm">
            <form onSubmit={handleSubmit} className="space-y-3.5 sm:space-y-4" autoComplete="off">
              <label
                htmlFor="pin-input"
                className="block text-xs sm:text-sm font-semibold text-ink"
              >
                Masukkan PIN
              </label>

              <div className="relative">
                <input
                  id="pin-input"
                  type={showPin ? 'text' : 'password'}
                  inputMode="text"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="PIN"
                  autoComplete="off"
                  disabled={submitting}
                  className="w-full rounded-xl border border-line bg-inset px-3.5 sm:px-4 py-2.5 sm:py-3 pr-11 text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent tracking-widest"
                  required
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setShowPin((v) => !v)}
                  aria-label={showPin ? 'Sembunyikan PIN' : 'Lihat PIN'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-faint hover:text-ink p-1"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {errorMsg && (
                <div role="alert" className="space-y-1">
                  <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{errorMsg}</p>
                  {remainingAttempts !== null && remainingAttempts > 0 && (
                    <p className="text-xs text-ink-muted font-mono-num">
                      Sisa percobaan: {remainingAttempts}
                    </p>
                  )}
                  {lockoutSeconds !== null && lockoutSeconds > 0 && (
                    <p className="text-xs text-amber-700 dark:text-amber-400 font-mono-num">
                      Diblokir sementara (
                      {lockoutSeconds >= 3600
                        ? `${Math.ceil(lockoutSeconds / 3600)} jam`
                        : `${Math.ceil(lockoutSeconds / 60)} menit`}
                      ).
                    </p>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-[#1c5280] hover:bg-[#153f64] dark:bg-sky-600 dark:hover:bg-sky-500 text-white font-semibold text-sm py-3 px-4 transition-colors disabled:opacity-50"
              >
                {submitting ? 'Memverifikasi...' : 'Masuk'}
              </button>
            </form>
          </section>
        </div>
      </main>
    </div>
  );
}
