import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Sun,
  Moon,
  LogOut,
  Eye,
  EyeOff,
  X,
  ClipboardCheck,
  MessageSquarePlus,
  Users,
  CalendarDays,
  BarChart3,
} from 'lucide-react';
import { api } from './lib/api';
import {
  activityAppliesToJenjang,
  formatTanggalIndonesiaClient,
  makeGenerusKey,
  makeMarkedKey,
  normalizeGenderCanonical,
  normalizeHHmmClient,
  normalizeJenjangCanonical,
  normalizeKeyPart,
  normalizeMarkedKey,
  parseJenjangTargetList,
  type ActivityRecord,
  type ActivitySummaryCount,
  type GenerusRecord,
  type JenisKelamin,
  type Jenjang,
  type KelompokSummaryCount,
  type MasterWilayahMap,
  type PresensiDetailRecord,
  type PresensiStatus,
  type SaranUsulRecord,
  type SystemDiagnostics,
  type ThemeMode,
} from './types';
import { AccessGate } from './components/AccessGate';
import { BerandaPresensi } from './components/BerandaPresensi';
import { SaranUsulView } from './components/SaranUsulView';
import { AdminGenerusView } from './components/AdminGenerusView';
import { AdminKegiatanView } from './components/AdminKegiatanView';
import { AdminEvaluasiView } from './components/AdminEvaluasiView';
import { ToastContainer, type ToastItem, type ToastType } from './components/Toast';

type TabKey = 'beranda' | 'saran' | 'generus' | 'kegiatan' | 'evaluasi';

export default function App() {
  // ===== Dual Theme (persisted preference, non-sensitive) =====
  const [theme, setTheme] = useState<ThemeMode>(() => {
    if (typeof document !== 'undefined' && document.documentElement.classList.contains('dark')) {
      return 'dark';
    }
    return 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('kmm_theme', theme);
    } catch {
      // ignore storage failure
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // ===== In-App Toast Notifications =====
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const toastIdRef = useRef(1);
  const pushToast = useCallback((type: ToastType, message: string) => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev, { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3800);
  }, []);
  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // ===== Auth State (tokens strictly in JS memory) =====
  const [accessToken, setAccessToken] = useState('');
  const [adminToken, setAdminToken] = useState('');

  // ===== Hidden Entry State (no hints anywhere in DOM) =====
  const logoClicksRef = useRef(0);
  const logoTimerRef = useRef<number | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authPinInput, setAuthPinInput] = useState('');
  const [showAuthPin, setShowAuthPin] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  // ===== Navigation & Wilayah Preference (non-sensitive) =====
  const [activeTab, setActiveTab] = useState<TabKey>('beranda');
  const [selectedDesa, setSelectedDesa] = useState(() => {
    try {
      return localStorage.getItem('kmm_selected_desa') || '';
    } catch {
      return '';
    }
  });
  const [selectedKelompok, setSelectedKelompok] = useState(() => {
    try {
      return localStorage.getItem('kmm_selected_kelompok') || '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('kmm_selected_desa', selectedDesa);
      localStorage.setItem('kmm_selected_kelompok', selectedKelompok);
    } catch {
      // ignore
    }
  }, [selectedDesa, selectedKelompok]);

  // ===== Operational Data (Access level) =====
  const [loadingData, setLoadingData] = useState(false);
  const [activities, setActivities] = useState<ActivityRecord[]>([]);
  const [masterWilayah, setMasterWilayah] = useState<MasterWilayahMap>({});
  const [generus, setGenerus] = useState<GenerusRecord[]>([]);
  const [markedKeysArr, setMarkedKeysArr] = useState<string[]>([]);
  const [alfaKeysArr, setAlfaKeysArr] = useState<string[]>([]);
  const [summaryCounts, setSummaryCounts] = useState<ActivitySummaryCount[]>([]);
  const [kelompokCounts, setKelompokCounts] = useState<KelompokSummaryCount[]>([]);

  // ===== Sensitive Data (Admin token required) =====
  const [loadingAdminData, setLoadingAdminData] = useState(false);
  const [riwayatAdmin, setRiwayatAdmin] = useState<PresensiDetailRecord[]>([]);
  const [saranAdmin, setSaranAdmin] = useState<SaranUsulRecord[]>([]);
  const [diagnostics, setDiagnostics] = useState<SystemDiagnostics | null>(null);

  const markedKeysSet = useMemo(() => new Set(markedKeysArr), [markedKeysArr]);
  const alfaKeysSet = useMemo(() => new Set(alfaKeysArr), [alfaKeysArr]);
  const hasAdmin = Boolean(adminToken);

  const clearAdminState = useCallback(() => {
    setAdminToken('');
    setRiwayatAdmin([]);
    setSaranAdmin([]);
    setDiagnostics(null);
    setActiveTab((prev) =>
      prev === 'generus' || prev === 'kegiatan' || prev === 'evaluasi' ? 'beranda' : prev
    );
  }, []);

  const clearAllState = useCallback(() => {
    setAccessToken('');
    clearAdminState();
    setActivities([]);
    setMasterWilayah({});
    setGenerus([]);
    setMarkedKeysArr([]);
    setAlfaKeysArr([]);
    setSummaryCounts([]);
    setKelompokCounts([]);
    setActiveTab('beranda');
    setAuthModalOpen(false);
  }, [clearAdminState]);

  const handleAuthCode = useCallback(
    (code?: string, message?: string) => {
      if (code === 'ACCESS_REQUIRED') {
        clearAllState();
        pushToast('error', message || 'Sesi berakhir. Silakan masukkan PIN kembali.');
        return true;
      }
      if (code === 'UNAUTHORIZED') {
        clearAdminState();
        pushToast('error', message || 'Sesi tidak valid atau kedaluwarsa.');
        return true;
      }
      return false;
    },
    [clearAllState, clearAdminState, pushToast]
  );



  // Hidden keyboard shortcut (Ctrl+Alt+M) active only after Access session is unlocked
  useEffect(() => {
    if (!accessToken) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey && e.altKey && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        setAuthError('');
        setAuthPinInput('');
        setAuthModalOpen(true);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [accessToken]);

  const loadAllData = useCallback(
    async (tok: string) => {
      if (!tok) return;
      setLoadingData(true);
      const res = await api.getAllData(tok);
      setLoadingData(false);
      if (res.success && res.data) {
        const rawActivities = Array.isArray(res.data.activities) ? res.data.activities : [];
        const normActivities: ActivityRecord[] = rawActivities.map((act) => {
          const tanggal = String(act.tanggal || '').trim();
          const tanggalLabel = String(act.tanggalLabel || '').trim() || formatTanggalIndonesiaClient(tanggal);
          return {
            ...act,
            id: String(act.id || '').trim(),
            tanggal,
            tanggalLabel,
            mulai: normalizeHHmmClient(act.mulai) || String(act.mulai || '').trim(),
            selesai: normalizeHHmmClient(act.selesai) || String(act.selesai || '').trim(),
            jenjangTarget: parseJenjangTargetList(act.jenjangTarget),
          };
        });

        const rawGenerus = Array.isArray(res.data.generus) ? res.data.generus : [];
        const normGenerus: GenerusRecord[] = rawGenerus.map((g) => {
          const namaLengkap = String(g.namaLengkap || '').trim().replace(/\s+/g, ' ');
          const kelompok = String(g.kelompok || '').trim().replace(/\s+/g, ' ');
          const desa = String(g.desa || '').trim().replace(/\s+/g, ' ');
          const canonJenjang = normalizeJenjangCanonical(g.jenjang);
          const canonGender = normalizeGenderCanonical(g.jenisKelamin);
          return {
            ...g,
            key: makeGenerusKey(namaLengkap, kelompok, desa),
            namaLengkap,
            kelompok,
            desa,
            jenjang: canonJenjang || (String(g.jenjang || '').trim() as Jenjang),
            jenisKelamin: canonGender || (String(g.jenisKelamin || '').trim() as JenisKelamin),
          };
        });

        const rawMarked = Array.isArray(res.data.markedKeys) ? res.data.markedKeys : [];
        const normMarked = Array.from(new Set(rawMarked.map((k) => normalizeMarkedKey(k)).filter(Boolean)));
        const rawAlfa = Array.isArray(res.data.alfaKeys) ? res.data.alfaKeys : [];
        const normAlfa = Array.from(new Set(rawAlfa.map((k) => normalizeMarkedKey(k)).filter(Boolean)));

        setActivities(normActivities);
        setMasterWilayah(res.data.masterWilayah || {});
        setGenerus(normGenerus);
        setMarkedKeysArr(normMarked);
        setAlfaKeysArr(normAlfa);
        setSummaryCounts(Array.isArray(res.data.summaryCounts) ? res.data.summaryCounts : []);
        setKelompokCounts(Array.isArray(res.data.kelompokCounts) ? res.data.kelompokCounts : []);
      } else {
        handleAuthCode(res.code, res.message);
      }
    },
    [handleAuthCode]
  );

  const loadAdminDetails = useCallback(
    async (aTok: string, mTok: string) => {
      if (!aTok || !mTok) return;
      setLoadingAdminData(true);
      const [riwRes, diagRes] = await Promise.all([
        api.getRiwayatAdmin({ accessToken: aTok, adminToken: mTok }),
        api.getDiagnostics({ accessToken: aTok, adminToken: mTok }),
      ]);
      setLoadingAdminData(false);
      if (riwRes.success && riwRes.data) {
        const rawRiwayat = Array.isArray(riwRes.data.riwayat) ? riwRes.data.riwayat : [];
        const normRiwayat: PresensiDetailRecord[] = rawRiwayat.map((r) => ({
          ...r,
          kegiatanId: String(r.kegiatanId || '').trim(),
          namaLengkap: String(r.namaLengkap || '').trim().replace(/\s+/g, ' '),
          kelompok: String(r.kelompok || '').trim().replace(/\s+/g, ' '),
          desa: String(r.desa || '').trim().replace(/\s+/g, ' '),
          jenjang: normalizeJenjangCanonical(r.jenjang) || (String(r.jenjang || '').trim() as Jenjang),
          jenisKelamin:
            normalizeGenderCanonical(r.jenisKelamin) || (String(r.jenisKelamin || '').trim() as JenisKelamin),
        }));
        setRiwayatAdmin(normRiwayat);
        setSaranAdmin(Array.isArray(riwRes.data.saranUsul) ? riwRes.data.saranUsul : []);
      } else {
        handleAuthCode(riwRes.code, riwRes.message);
      }
      if (diagRes.success && diagRes.data) {
        setDiagnostics(diagRes.data);
      }
    },
    [handleAuthCode]
  );

  // Coalesce rapid background refreshes so fast attendance clicks stay responsive
  const bgRefreshTimerRef = useRef<number | null>(null);
  const scheduleAdminRefresh = useCallback(
    (aTok: string, mTok: string) => {
      if (!aTok || !mTok) return;
      if (bgRefreshTimerRef.current) window.clearTimeout(bgRefreshTimerRef.current);
      bgRefreshTimerRef.current = window.setTimeout(() => {
        bgRefreshTimerRef.current = null;
        void loadAdminDetails(aTok, mTok);
      }, 450);
    },
    [loadAdminDetails]
  );

  // ===== Auth Handlers =====
  async function handleVerifyAccess(pin: string) {
    const res = await api.verifyAccess(pin);
    if (res.success && res.isValid && res.token) {
      const tok = res.token;
      setAccessToken(tok);
      await loadAllData(tok);
      return { ok: true };
    }
    return {
      ok: false,
      message: res.message || 'PIN tidak sesuai.',
      remainingAttempts: res.remainingAttempts,
      lockoutSeconds: res.lockoutSeconds,
    };
  }

  async function handleLogoutAccess() {
    if (accessToken) {
      await api.logoutAccess({ accessToken, adminToken });
    }
    clearAllState();
  }

  async function handleLogoutAdmin() {
    if (accessToken && adminToken) {
      await api.logoutAdmin({ accessToken, adminToken });
    }
    clearAdminState();
    pushToast('info', 'Sesi ditutup.');
  }

  function handleLogoTap() {
    if (!accessToken) return;
    logoClicksRef.current += 1;
    if (logoTimerRef.current) window.clearTimeout(logoTimerRef.current);
    if (logoClicksRef.current >= 5) {
      logoClicksRef.current = 0;
      setAuthError('');
      setAuthPinInput('');
      setAuthModalOpen(true);
    } else {
      logoTimerRef.current = window.setTimeout(() => {
        logoClicksRef.current = 0;
      }, 2000);
    }
  }

  async function handleSubmitSecondaryPin(e: FormEvent) {
    e.preventDefault();
    if (authBusy || !accessToken) return;
    const clean = authPinInput.trim();
    if (!clean) {
      setAuthError('Masukkan PIN terlebih dahulu.');
      return;
    }
    setAuthBusy(true);
    setAuthError('');
    const res = await api.verifyAdmin(clean, accessToken);
    setAuthBusy(false);

    if (res.success && res.isValid && res.token) {
      const mTok = res.token;
      setAdminToken(mTok);
      setAuthModalOpen(false);
      setAuthPinInput('');
      await loadAdminDetails(accessToken, mTok);
      setActiveTab('evaluasi');
      pushToast('success', 'Akses pengelolaan aktif.');
    } else if (res.code === 'ACCESS_REQUIRED') {
      handleAuthCode(res.code, res.message);
    } else {
      setAuthError(res.message || 'PIN tidak sesuai.');
      setAuthPinInput('');
    }
  }

  // ===== Operational Actions =====
  async function handleMarkPresensi(input: {
    kegiatanId: string;
    generus: GenerusRecord;
    status: PresensiStatus;
    alasan?: string;
  }): Promise<boolean> {
    if (!accessToken) return false;
    const canonicalKey = makeMarkedKey(
      input.kegiatanId,
      input.generus.namaLengkap,
      input.generus.kelompok,
      input.generus.desa
    );
    const wasMarked = markedKeysSet.has(canonicalKey);
    const wasAlfa = alfaKeysSet.has(canonicalKey);
    const wasFilled = wasMarked || wasAlfa;
    const isAlfa = input.status === 'Alfa';

    const prevSummaryCounts = summaryCounts;
    const prevKelompokCounts = kelompokCounts;
    const desaNorm = normalizeKeyPart(input.generus.desa);
    const kelNorm = normalizeKeyPart(input.generus.kelompok);

    // Optimistic update: instant visual response (Alfa stays visible; Hadir/Izin disappear)
    if (isAlfa) {
      if (!wasAlfa) setAlfaKeysArr((prev) => (prev.includes(canonicalKey) ? prev : [...prev, canonicalKey]));
      if (wasMarked) setMarkedKeysArr((prev) => prev.filter((k) => k !== canonicalKey));
    } else {
      if (wasAlfa) setAlfaKeysArr((prev) => prev.filter((k) => k !== canonicalKey));
      if (!wasMarked) setMarkedKeysArr((prev) => (prev.includes(canonicalKey) ? prev : [...prev, canonicalKey]));
    }

    const applyAggregateDelta = (
      deltaHadir: number,
      deltaIzin: number,
      deltaAlfa: number,
      deltaFilled: number
    ) => {
      setSummaryCounts((prev) =>
        prev.map((s) =>
          s.kegiatanId === input.kegiatanId
            ? {
                ...s,
                sudahDiisi: Math.max(0, Math.min(s.totalGenerus, s.sudahDiisi + deltaFilled)),
                belumDiisi: Math.max(0, Math.min(s.totalGenerus, s.belumDiisi - deltaFilled)),
                hadir: typeof s.hadir === 'number' ? Math.max(0, s.hadir + deltaHadir) : s.hadir,
                izin: typeof s.izin === 'number' ? Math.max(0, s.izin + deltaIzin) : s.izin,
                alfa: typeof s.alfa === 'number' ? Math.max(0, s.alfa + deltaAlfa) : s.alfa,
              }
            : s
        )
      );
      setKelompokCounts((prev) => {
        const idx = prev.findIndex(
          (kc) =>
            kc.kegiatanId === input.kegiatanId &&
            normalizeKeyPart(kc.desa) === desaNorm &&
            normalizeKeyPart(kc.kelompok) === kelNorm
        );
        if (idx !== -1) {
          return prev.map((kc, i) =>
            i === idx
              ? {
                  ...kc,
                  hadir: Math.max(0, kc.hadir + deltaHadir),
                  izin: Math.max(0, kc.izin + deltaIzin),
                  alfa: Math.max(0, kc.alfa + deltaAlfa),
                  belumDiisi: Math.max(0, Math.min(kc.totalGenerus, kc.belumDiisi - deltaFilled)),
                }
              : kc
          );
        }
        const targetActivity = activities.find((a) => a.id === input.kegiatanId);
        const kelEligible = generus.filter(
          (g) =>
            normalizeKeyPart(g.desa) === desaNorm &&
            normalizeKeyPart(g.kelompok) === kelNorm &&
            (!targetActivity || activityAppliesToJenjang(targetActivity, g.jenjang))
        );
        const hasPriorMarked = kelEligible.some((g) =>
          markedKeysSet.has(makeMarkedKey(input.kegiatanId, g.namaLengkap, g.kelompok, g.desa))
        );
        if (prev.length === 0 && hasPriorMarked) {
          return prev;
        }
        const priorAlfaCount = kelEligible.filter((g) =>
          alfaKeysSet.has(makeMarkedKey(input.kegiatanId, g.namaLengkap, g.kelompok, g.desa))
        ).length;
        const matchingTotal = kelEligible.length;
        return [
          ...prev,
          {
            kegiatanId: input.kegiatanId,
            desa: input.generus.desa,
            kelompok: input.generus.kelompok,
            totalGenerus: Math.max(1, matchingTotal),
            hadir: Math.max(0, deltaHadir),
            izin: Math.max(0, deltaIzin),
            alfa: Math.max(0, priorAlfaCount + deltaAlfa),
            belumDiisi: Math.max(0, matchingTotal - priorAlfaCount - Math.max(0, deltaFilled)),
          },
        ];
      });
    };

    if (!wasFilled) {
      applyAggregateDelta(
        input.status === 'Hadir' ? 1 : 0,
        input.status === 'Izin' ? 1 : 0,
        input.status === 'Alfa' ? 1 : 0,
        1
      );
    } else if (wasAlfa && !isAlfa) {
      applyAggregateDelta(
        input.status === 'Hadir' ? 1 : 0,
        input.status === 'Izin' ? 1 : 0,
        -1,
        0
      );
    }

    const res = await api.savePresensi(
      {
        kegiatanId: input.kegiatanId,
        namaLengkap: input.generus.namaLengkap,
        desa: input.generus.desa,
        kelompok: input.generus.kelompok,
        status: input.status,
        alasan: input.alasan,
      },
      { accessToken, adminToken }
    );
    if (res.success) {
      const serverKey = res.key ? normalizeMarkedKey(res.key) : '';
      if (serverKey && serverKey !== canonicalKey) {
        if (isAlfa) {
          setAlfaKeysArr((prev) => (prev.includes(serverKey) ? prev : [...prev, serverKey]));
        } else {
          setMarkedKeysArr((prev) => (prev.includes(serverKey) ? prev : [...prev, serverKey]));
        }
      }
      pushToast(
        'success',
        isAlfa
          ? `${input.generus.namaLengkap} disimpan sebagai Alfa.`
          : `${input.generus.namaLengkap} ditandai ${input.status}.`
      );
      if (adminToken) {
        scheduleAdminRefresh(accessToken, adminToken);
      }
      return true;
    }

    // Roll back optimistic state if server rejected the write
    if (wasMarked) {
      setMarkedKeysArr((prev) => (prev.includes(canonicalKey) ? prev : [...prev, canonicalKey]));
    } else {
      setMarkedKeysArr((prev) => prev.filter((k) => k !== canonicalKey));
    }
    if (wasAlfa) {
      setAlfaKeysArr((prev) => (prev.includes(canonicalKey) ? prev : [...prev, canonicalKey]));
    } else {
      setAlfaKeysArr((prev) => prev.filter((k) => k !== canonicalKey));
    }
    setSummaryCounts(prevSummaryCounts);
    setKelompokCounts(prevKelompokCounts);
    if (!handleAuthCode(res.code, res.message)) {
      pushToast('error', res.message || 'Gagal menyimpan presensi.');
    }
    return false;
  }

  async function handleRestoreAlfa(input: {
    kegiatanId: string;
    generus: GenerusRecord;
  }): Promise<boolean> {
    if (!accessToken) return false;
    const canonicalKey = makeMarkedKey(
      input.kegiatanId,
      input.generus.namaLengkap,
      input.generus.kelompok,
      input.generus.desa
    );
    const wasAlfa = alfaKeysSet.has(canonicalKey);

    const prevSummaryCounts = summaryCounts;
    const prevKelompokCounts = kelompokCounts;
    const desaNorm = normalizeKeyPart(input.generus.desa);
    const kelNorm = normalizeKeyPart(input.generus.kelompok);

    // Optimistic restore
    if (wasAlfa) {
      setAlfaKeysArr((prev) => prev.filter((k) => k !== canonicalKey));
      setSummaryCounts((prev) =>
        prev.map((s) =>
          s.kegiatanId === input.kegiatanId
            ? {
                ...s,
                sudahDiisi: Math.max(0, s.sudahDiisi - 1),
                belumDiisi: Math.min(s.totalGenerus, s.belumDiisi + 1),
                alfa: typeof s.alfa === 'number' ? Math.max(0, s.alfa - 1) : s.alfa,
              }
            : s
        )
      );
      setKelompokCounts((prev) =>
        prev.map((kc) =>
          kc.kegiatanId === input.kegiatanId &&
          normalizeKeyPart(kc.desa) === desaNorm &&
          normalizeKeyPart(kc.kelompok) === kelNorm
            ? {
                ...kc,
                alfa: Math.max(0, kc.alfa - 1),
                belumDiisi: Math.min(kc.totalGenerus, kc.belumDiisi + 1),
              }
            : kc
        )
      );
    }

    const res = await api.restorePresensi(
      {
        kegiatanId: input.kegiatanId,
        namaLengkap: input.generus.namaLengkap,
        desa: input.generus.desa,
        kelompok: input.generus.kelompok,
      },
      { accessToken, adminToken }
    );
    if (res.success) {
      pushToast('info', `${input.generus.namaLengkap} dipulihkan ke daftar belum diisi.`);
      if (adminToken) {
        scheduleAdminRefresh(accessToken, adminToken);
      }
      return true;
    }

    // Roll back on failure
    if (wasAlfa) {
      setAlfaKeysArr((prev) => (prev.includes(canonicalKey) ? prev : [...prev, canonicalKey]));
    }
    setSummaryCounts(prevSummaryCounts);
    setKelompokCounts(prevKelompokCounts);
    if (!handleAuthCode(res.code, res.message)) {
      pushToast('error', res.message || 'Gagal memulihkan status Alfa.');
    }
    return false;
  }

  async function handleSubmitSaran(payload: {
    pengirim: string;
    desa: string;
    kelompok: string;
    kategori: string;
    pesan: string;
  }): Promise<boolean> {
    if (!accessToken) return false;
    const res = await api.saveSaran(payload, accessToken);
    if (res.success) {
      pushToast('success', 'Saran dan usul berhasil dikirim.');
      if (adminToken) loadAdminDetails(accessToken, adminToken);
      return true;
    }
    if (!handleAuthCode(res.code, res.message)) {
      pushToast('error', res.message || 'Gagal mengirim saran.');
    }
    return false;
  }

  // ===== Admin Actions =====
  async function handleAddGenerus(payload: {
    namaLengkap: string;
    jenisKelamin: JenisKelamin;
    jenjang: Jenjang;
    kelompok: string;
    desa: string;
  }): Promise<boolean> {
    if (!accessToken || !adminToken) return false;
    const res = await api.addGenerus(payload, { accessToken, adminToken });
    if (res.success) {
      pushToast('success', 'Data generus ditambahkan.');
      await loadAllData(accessToken);
      await loadAdminDetails(accessToken, adminToken);
      return true;
    }
    if (!handleAuthCode(res.code, res.message)) {
      pushToast('error', res.message || 'Gagal menambah generus.');
    }
    return false;
  }

  async function handleUpdateGenerus(payload: {
    oldKey: string;
    namaLengkap: string;
    jenisKelamin: JenisKelamin;
    jenjang: Jenjang;
    kelompok: string;
    desa: string;
  }): Promise<boolean> {
    if (!accessToken || !adminToken) return false;
    const res = await api.updateGenerus(payload, { accessToken, adminToken });
    if (res.success) {
      pushToast('success', 'Data generus diperbarui.');
      await loadAllData(accessToken);
      await loadAdminDetails(accessToken, adminToken);
      return true;
    }
    if (!handleAuthCode(res.code, res.message)) {
      pushToast('error', res.message || 'Gagal memperbarui generus.');
    }
    return false;
  }

  async function handleDeleteGenerus(key: string): Promise<boolean> {
    if (!accessToken || !adminToken) return false;
    const res = await api.deleteGenerus(key, { accessToken, adminToken });
    if (res.success) {
      pushToast('success', 'Data generus dihapus.');
      await loadAllData(accessToken);
      await loadAdminDetails(accessToken, adminToken);
      return true;
    }
    if (!handleAuthCode(res.code, res.message)) {
      pushToast('error', res.message || 'Gagal menghapus generus.');
    }
    return false;
  }

  async function handleAddActivity(payload: {
    nama: string;
    tanggal: string;
    mulai: string;
    selesai: string;
    tempat: string;
    jenjangTarget: string[];
  }): Promise<boolean> {
    if (!accessToken || !adminToken) return false;
    const res = await api.addActivity(payload, { accessToken, adminToken });
    if (res.success) {
      pushToast('success', 'Kegiatan berhasil dibuat.');
      await loadAllData(accessToken);
      await loadAdminDetails(accessToken, adminToken);
      return true;
    }
    if (!handleAuthCode(res.code, res.message)) {
      pushToast('error', res.message || 'Gagal membuat kegiatan.');
    }
    return false;
  }

  async function handleUpdateActivity(payload: {
    id: string;
    nama: string;
    tanggal: string;
    mulai: string;
    selesai: string;
    tempat: string;
    jenjangTarget: string[];
  }): Promise<boolean> {
    if (!accessToken || !adminToken) return false;
    const res = await api.updateActivity(payload, { accessToken, adminToken });
    if (res.success) {
      pushToast('success', 'Kegiatan diperbarui.');
      await loadAllData(accessToken);
      await loadAdminDetails(accessToken, adminToken);
      return true;
    }
    if (!handleAuthCode(res.code, res.message)) {
      pushToast('error', res.message || 'Gagal memperbarui kegiatan.');
    }
    return false;
  }

  async function handleDeleteActivity(id: string): Promise<boolean> {
    if (!accessToken || !adminToken) return false;
    const res = await api.deleteActivity(id, { accessToken, adminToken });
    if (res.success) {
      pushToast('success', 'Kegiatan dihapus.');
      await loadAllData(accessToken);
      await loadAdminDetails(accessToken, adminToken);
      return true;
    }
    if (!handleAuthCode(res.code, res.message)) {
      pushToast('error', res.message || 'Gagal menghapus kegiatan.');
    }
    return false;
  }

  async function handleResetPresensi(id: string): Promise<boolean> {
    if (!accessToken || !adminToken) return false;
    const res = await api.resetPresensiKegiatan(id, { accessToken, adminToken });
    if (res.success) {
      pushToast('success', res.message || 'Presensi kegiatan direset.');
      await loadAllData(accessToken);
      await loadAdminDetails(accessToken, adminToken);
      return true;
    }
    if (!handleAuthCode(res.code, res.message)) {
      pushToast('error', res.message || 'Gagal mereset presensi.');
    }
    return false;
  }

  async function handleDeletePresensi(id: string): Promise<boolean> {
    if (!accessToken || !adminToken) return false;
    const res = await api.deletePresensi(id, { accessToken, adminToken });
    if (res.success) {
      pushToast('success', 'Catatan presensi dihapus.');
      await loadAllData(accessToken);
      await loadAdminDetails(accessToken, adminToken);
      return true;
    }
    if (!handleAuthCode(res.code, res.message)) {
      pushToast('error', res.message || 'Gagal menghapus catatan.');
    }
    return false;
  }

  async function handleDeleteSaran(id: string): Promise<boolean> {
    if (!accessToken || !adminToken) return false;
    const res = await api.deleteSaran(id, { accessToken, adminToken });
    if (res.success) {
      pushToast('success', 'Saran dihapus.');
      await loadAdminDetails(accessToken, adminToken);
      return true;
    }
    if (!handleAuthCode(res.code, res.message)) {
      pushToast('error', res.message || 'Gagal menghapus saran.');
    }
    return false;
  }

  // ===== Render Gate while Unauthenticated =====
  if (!accessToken) {
    return (
      <>
        <AccessGate
          theme={theme}
          onToggleTheme={toggleTheme}
          onVerifyPin={handleVerifyAccess}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const navItems: Array<{ id: TabKey; label: string; icon: typeof ClipboardCheck }> = hasAdmin
    ? [
        { id: 'beranda', label: 'Beranda', icon: ClipboardCheck },
        { id: 'generus', label: 'Generus', icon: Users },
        { id: 'kegiatan', label: 'Kegiatan', icon: CalendarDays },
        { id: 'evaluasi', label: 'Evaluasi', icon: BarChart3 },
        { id: 'saran', label: 'Saran & Usul', icon: MessageSquarePlus },
      ]
    : [
        { id: 'beranda', label: 'Beranda', icon: ClipboardCheck },
        { id: 'saran', label: 'Saran & Usul', icon: MessageSquarePlus },
      ];

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink pb-[calc(3.75rem+env(safe-area-inset-bottom))] md:pb-0">
      {/* Clean 3-Zone Top Bar (Zero hints for hidden secondary access) */}
      <header className="sticky top-0 z-30 h-13 sm:h-14 lg:h-16 bg-surface/95 backdrop-blur-md border-b border-line">
        <div className="max-w-7xl mx-auto h-full px-3 sm:px-5 lg:px-8 flex items-center justify-between gap-2.5 sm:gap-4 lg:gap-6">
          {/* Zone 1: Brand mark */}
          <div
            onClick={handleLogoTap}
            className="flex items-center gap-2 select-none shrink-0"
          >
            <img
              src="/icon/kmm-emblem.png"
              alt="Logo KMM"
              className="w-6 h-6 sm:w-7 sm:h-7 lg:w-8 lg:h-8 object-contain shrink-0"
            />
            <span className="text-[13px] sm:text-sm lg:text-base font-bold tracking-tight text-ink whitespace-nowrap">
              Presensi KMM
            </span>
          </div>

          {/* Zone 2: Clean Typography Nav Links (Tablet & Desktop) */}
          <nav className="hidden md:flex items-center gap-3.5 lg:gap-6" aria-label="Navigasi utama">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    if (item.id === 'evaluasi' && hasAdmin) {
                      loadAdminDetails(accessToken, adminToken);
                    }
                  }}
                  className={`py-1 text-xs lg:text-sm whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                    active
                      ? 'font-bold text-accent border-accent'
                      : 'font-medium text-ink-muted border-transparent hover:text-ink'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Primary Action + Theme */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Tema terang' : 'Tema gelap'}
              className="inline-flex items-center justify-center w-8 h-8 lg:w-9 lg:h-9 rounded-lg text-ink-muted hover:text-ink hover:bg-hover transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={hasAdmin ? handleLogoutAdmin : handleLogoutAccess}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 sm:px-3 py-1 sm:py-1.5 text-[11px] sm:text-xs font-semibold text-ink-muted hover:text-ink hover:bg-hover transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{hasAdmin ? 'Tutup Sesi' : 'Keluar'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-5 lg:px-8 py-3.5 sm:py-5 lg:py-8">
        {loadingData && activities.length === 0 && Object.keys(masterWilayah).length === 0 ? (
          <div className="py-20 flex flex-col items-center gap-3">
            <div className="w-8 h-8 rounded-full border-2 border-line border-t-accent animate-spin" />
            <p className="text-sm text-ink-muted">Memuat data...</p>
          </div>
        ) : (
          <>
            {activeTab === 'beranda' && (
              <BerandaPresensi
                activities={activities}
                masterWilayah={masterWilayah}
                generus={generus}
                markedKeys={markedKeysSet}
                alfaKeys={alfaKeysSet}
                summaryCounts={summaryCounts}
                kelompokCounts={kelompokCounts}
                riwayat={hasAdmin ? riwayatAdmin : []}
                selectedDesa={selectedDesa}
                selectedKelompok={selectedKelompok}
                onChangeDesa={setSelectedDesa}
                onChangeKelompok={setSelectedKelompok}
                onMarkPresensi={handleMarkPresensi}
                onRestoreAlfa={handleRestoreAlfa}
              />
            )}

            {activeTab === 'saran' && (
              <SaranUsulView
                masterWilayah={masterWilayah}
                defaultDesa={selectedDesa}
                defaultKelompok={selectedKelompok}
                onSubmitSaran={handleSubmitSaran}
              />
            )}

            {hasAdmin && activeTab === 'generus' && (
              <AdminGenerusView
                generus={generus}
                masterWilayah={masterWilayah}
                onAdd={handleAddGenerus}
                onUpdate={handleUpdateGenerus}
                onDelete={handleDeleteGenerus}
              />
            )}

            {hasAdmin && activeTab === 'kegiatan' && (
              <AdminKegiatanView
                activities={activities}
                summaryCounts={summaryCounts}
                onAdd={handleAddActivity}
                onUpdate={handleUpdateActivity}
                onDelete={handleDeleteActivity}
                onResetPresensi={handleResetPresensi}
              />
            )}

            {hasAdmin && activeTab === 'evaluasi' && (
              <AdminEvaluasiView
                theme={theme}
                activities={activities}
                masterWilayah={masterWilayah}
                generus={generus}
                riwayat={riwayatAdmin}
                saranUsul={saranAdmin}
                diagnostics={diagnostics}
                loading={loadingAdminData}
                onRefresh={() => {
                  loadAllData(accessToken);
                  loadAdminDetails(accessToken, adminToken);
                }}
                onDeletePresensi={handleDeletePresensi}
                onDeleteSaran={handleDeleteSaran}
              />
            )}
          </>
        )}
      </main>

      {/* Quiet Footer (zero hints, zero telemetry) */}
      <footer className="hidden md:block py-6 border-t border-line-subtle">
        <div className="max-w-7xl mx-auto px-6 lg:px-8 flex items-center justify-between text-xs text-ink-faint">
          <span>KMM Daerah Karanganyar Barat</span>
          <span>Sistem Presensi Generus</span>
        </div>
      </footer>

      {/* Mobile Bottom Navigation */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-30 pb-[env(safe-area-inset-bottom)] bg-surface/95 backdrop-blur-md border-t border-line"
        aria-label="Navigasi bawah"
      >
        <div
          className={`grid h-14 ${navItems.length === 5 ? 'grid-cols-5' : 'grid-cols-2'}`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id === 'evaluasi' && hasAdmin) {
                    loadAdminDetails(accessToken, adminToken);
                  }
                }}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] min-w-0 transition-colors ${
                  active ? 'font-bold text-accent' : 'font-medium text-ink-muted'
                }`}
              >
                <Icon className="w-[18px] h-[18px] shrink-0" />
                <span className="truncate max-w-full px-1">{item.label === 'Saran & Usul' ? 'Saran' : item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Hidden Verification Modal */}
      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setAuthModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-ink">
                Verifikasi PIN
              </h3>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                aria-label="Tutup dialog"
                className="text-ink-faint hover:text-ink"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitSecondaryPin} className="space-y-4" autoComplete="off">
              <div className="relative">
                <input
                  type={showAuthPin ? 'text' : 'password'}
                  value={authPinInput}
                  onChange={(e) => setAuthPinInput(e.target.value)}
                  placeholder="Masukkan PIN..."
                  autoComplete="off"
                  autoFocus
                  className="w-full rounded-xl border border-line bg-inset px-4 py-3 pr-11 text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowAuthPin((v) => !v)}
                  aria-label={showAuthPin ? 'Sembunyikan PIN' : 'Lihat PIN'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-faint hover:text-ink p-1"
                >
                  {showAuthPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {authError && (
                <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                  {authError}
                </p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-line text-xs font-semibold text-ink-muted hover:text-ink hover:bg-hover"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={authBusy}
                  className="px-4 py-2 rounded-lg bg-[#1c5280] hover:bg-[#153f64] dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {authBusy ? 'Memeriksa...' : 'Lanjutkan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
