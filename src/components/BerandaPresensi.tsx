import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  Clock,
  MapPin,
  Search,
  X,
  Check,
  RotateCcw,
  Sparkles,
  CheckCircle2,
  Layers,
} from 'lucide-react';
import {
  JENJANG_OPTIONS,
  activityAppliesToJenjang,
  formatTanggalIndonesiaClient,
  getActivityBucket,
  getActivityTimeStatus,
  getJakartaNow,
  makeMarkedKey,
  normalizeHHmmClient,
  normalizeJenjangCanonical,
  normalizeKeyPart,
  parseJenjangTargetList,
  type ActivityFilterBucket,
  type ActivityRecord,
  type ActivitySummaryCount,
  type ActivityTimeStatus,
  type GenerusRecord,
  type KelompokSummaryCount,
  type MasterWilayahMap,
  type PresensiDetailRecord,
  type PresensiStatus,
} from '../types';

interface BerandaPresensiProps {
  activities: ActivityRecord[];
  masterWilayah: MasterWilayahMap;
  generus: GenerusRecord[];
  markedKeys: Set<string>;
  alfaKeys: Set<string>;
  summaryCounts: ActivitySummaryCount[];
  kelompokCounts?: KelompokSummaryCount[];
  riwayat?: PresensiDetailRecord[];
  selectedDesa: string;
  selectedKelompok: string;
  onChangeDesa: (desa: string) => void;
  onChangeKelompok: (kelompok: string) => void;
  onMarkPresensi: (payload: {
    kegiatanId: string;
    generus: GenerusRecord;
    status: PresensiStatus;
    alasan?: string;
  }) => Promise<boolean>;
  onRestoreAlfa: (payload: {
    kegiatanId: string;
    generus: GenerusRecord;
  }) => Promise<boolean>;
}

type BucketFilter = 'aktif' | 'selesai' | 'semua';

function getCardBadgeInfo(
  bucket: ActivityFilterBucket,
  timeStatus: ActivityTimeStatus,
  actDate: string,
  todayDate: string
) {
  if (bucket === 'selesai') {
    return {
      label: 'Selesai',
      accentBar: 'bg-slate-400 dark:bg-slate-500',
      textClass: 'text-ink-faint',
      dotClass: 'bg-slate-400 dark:bg-slate-500',
      selectedClass: 'border-slate-500 dark:border-slate-400 bg-slate-500/[0.08] dark:bg-slate-400/12',
      barFill: 'bg-slate-500 dark:bg-slate-400',
      pctText: 'text-ink-muted',
    };
  }
  if (actDate === todayDate && timeStatus === 'berlangsung') {
    return {
      label: 'Aktif · Berlangsung',
      accentBar: 'bg-emerald-500',
      textClass: 'text-emerald-700 dark:text-emerald-400',
      dotClass: 'bg-emerald-500 animate-pulse',
      selectedClass: 'border-emerald-600 dark:border-emerald-500 bg-emerald-500/[0.07] dark:bg-emerald-500/12',
      barFill: 'bg-emerald-600 dark:bg-emerald-500',
      pctText: 'text-emerald-700 dark:text-emerald-400',
    };
  }
  if (actDate === todayDate) {
    return {
      label: 'Aktif · Hari H',
      accentBar: 'bg-[#1c5280] dark:bg-sky-400',
      textClass: 'text-accent',
      dotClass: 'bg-[#1c5280] dark:bg-sky-400 animate-pulse',
      selectedClass: 'border-[#1c5280] dark:border-sky-500 bg-[#1c5280]/[0.07] dark:bg-sky-500/12',
      barFill: 'bg-[#1c5280] dark:bg-sky-500',
      pctText: 'text-accent',
    };
  }
  return {
    label: 'Aktif · Mendatang',
    accentBar: 'bg-[#1c5280] dark:bg-sky-400',
    textClass: 'text-accent',
    dotClass: 'bg-[#1c5280] dark:bg-sky-400',
    selectedClass: 'border-[#1c5280] dark:border-sky-500 bg-[#1c5280]/[0.07] dark:bg-sky-500/12',
    barFill: 'bg-[#1c5280] dark:bg-sky-500',
    pctText: 'text-accent',
  };
}

export function BerandaPresensi({
  activities,
  masterWilayah,
  generus,
  markedKeys,
  alfaKeys,
  summaryCounts,
  kelompokCounts = [],
  riwayat = [],
  selectedDesa,
  selectedKelompok,
  onChangeDesa,
  onChangeKelompok,
  onMarkPresensi,
  onRestoreAlfa,
}: BerandaPresensiProps) {
  const [selectedActivityId, setSelectedActivityId] = useState<string>('');
  const [bucketFilter, setBucketFilter] = useState<BucketFilter>('aktif');
  const [searchQuery, setSearchQuery] = useState('');
  const [jenjangFilter, setJenjangFilter] = useState<string>('Semua');
  const [busyKeys, setBusyKeys] = useState<Set<string>>(() => new Set());
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Keep Aktif/Selesai & live status fresh every 30s
  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  // In-app modal for Izin reason
  const [izinTarget, setIzinTarget] = useState<GenerusRecord | null>(null);
  const [izinAlasan, setIzinAlasan] = useState('');

  const desaList = useMemo(() => Object.keys(masterWilayah).sort(), [masterWilayah]);
  const kelompokList = useMemo(() => {
    if (!selectedDesa) return [];
    const direct = masterWilayah[selectedDesa];
    if (Array.isArray(direct)) return direct;
    const matchKey = Object.keys(masterWilayah).find(
      (k) => normalizeKeyPart(k) === normalizeKeyPart(selectedDesa)
    );
    return matchKey && Array.isArray(masterWilayah[matchKey]) ? masterWilayah[matchKey] : [];
  }, [masterWilayah, selectedDesa]);

  const todayDate = useMemo(() => getJakartaNow(new Date(nowTick)).date, [nowTick]);

  // Attach bucket ('aktif' | 'selesai') and live timeStatus; sort Aktif soonest/today first, Selesai newest first
  const annotatedActivities = useMemo(() => {
    const nowDate = new Date(nowTick);
    return activities
      .map((act) => ({
        act,
        bucket: getActivityBucket(act, nowDate),
        timeStatus: getActivityTimeStatus(act, nowDate),
      }))
      .sort((a, b) => {
        if (a.bucket !== b.bucket) return a.bucket === 'aktif' ? -1 : 1;
        const aDate = String(a.act.tanggal || '').trim();
        const bDate = String(b.act.tanggal || '').trim();
        if (a.bucket === 'aktif') {
          if (aDate !== bDate) return aDate.localeCompare(bDate);
          return (normalizeHHmmClient(a.act.mulai) || '00:00').localeCompare(
            normalizeHHmmClient(b.act.mulai) || '00:00'
          );
        }
        if (aDate !== bDate) return bDate.localeCompare(aDate);
        return (normalizeHHmmClient(b.act.mulai) || '00:00').localeCompare(
          normalizeHHmmClient(a.act.mulai) || '00:00'
        );
      });
  }, [activities, nowTick]);

  const bucketCounts = useMemo(() => {
    let aktif = 0;
    let selesai = 0;
    for (const item of annotatedActivities) {
      if (item.bucket === 'aktif') aktif += 1;
      else selesai += 1;
    }
    return { aktif, selesai, semua: annotatedActivities.length };
  }, [annotatedActivities]);

  const visibleActivities = useMemo(() => {
    if (bucketFilter === 'semua') return annotatedActivities;
    return annotatedActivities.filter((item) => item.bucket === bucketFilter);
  }, [annotatedActivities, bucketFilter]);

  // Default automatically to an active activity when available
  const activeActivity = useMemo(() => {
    if (annotatedActivities.length === 0) return null;
    if (selectedActivityId) {
      const found = annotatedActivities.find((item) => item.act.id === selectedActivityId);
      if (found) return found.act;
    }
    const firstAktif = annotatedActivities.find((item) => item.bucket === 'aktif');
    return (firstAktif || annotatedActivities[0]).act;
  }, [annotatedActivities, selectedActivityId]);

  const activeMeta = useMemo(() => {
    if (!activeActivity) return null;
    const found = annotatedActivities.find((item) => item.act.id === activeActivity.id);
    if (!found) return null;
    return getCardBadgeInfo(found.bucket, found.timeStatus, String(found.act.tanggal || '').trim(), todayDate);
  }, [annotatedActivities, activeActivity, todayDate]);

  // Jenjang applicable to the selected activity (in exact order)
  const activityJenjangOptions = useMemo(() => {
    if (!activeActivity) return JENJANG_OPTIONS;
    return JENJANG_OPTIONS.filter((j) => activityAppliesToJenjang(activeActivity, j));
  }, [activeActivity]);

  useEffect(() => {
    if (
      jenjangFilter !== 'Semua' &&
      !activityJenjangOptions.includes(jenjangFilter as (typeof JENJANG_OPTIONS)[number])
    ) {
      setJenjangFilter('Semua');
    }
  }, [activityJenjangOptions, jenjangFilter]);

  // All eligible generus for selected wilayah & activity
  const eligibleGenerus = useMemo(() => {
    if (!activeActivity || !selectedDesa || !selectedKelompok) return [];
    const selDesaNorm = normalizeKeyPart(selectedDesa);
    const selKelNorm = normalizeKeyPart(selectedKelompok);
    return generus.filter(
      (g) =>
        normalizeKeyPart(g.desa) === selDesaNorm &&
        normalizeKeyPart(g.kelompok) === selKelNorm &&
        activityAppliesToJenjang(activeActivity, g.jenjang)
    );
  }, [activeActivity, generus, selectedDesa, selectedKelompok]);

  // Roster keeps BOTH unmarked AND Alfa generus visible! Only Hadir/Izin are removed.
  const visibleRoster = useMemo(() => {
    if (!activeActivity) return [];
    const q = searchQuery.trim().toLowerCase();
    const filterCanon = jenjangFilter !== 'Semua' ? normalizeJenjangCanonical(jenjangFilter) : null;
    return eligibleGenerus.filter((g) => {
      const mk = makeMarkedKey(activeActivity.id, g.namaLengkap, g.kelompok, g.desa);
      if (markedKeys.has(mk)) return false;
      if (jenjangFilter !== 'Semua') {
        const gCanon = normalizeJenjangCanonical(g.jenjang);
        if (filterCanon && gCanon) {
          if (gCanon !== filterCanon) return false;
        } else if (normalizeKeyPart(g.jenjang) !== normalizeKeyPart(jenjangFilter)) {
          return false;
        }
      }
      if (q && !g.namaLengkap.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [activeActivity, eligibleGenerus, markedKeys, jenjangFilter, searchQuery]);

  // Fast lookup map for aggregate-only per-(kegiatan, desa, kelompok) counts
  const kelompokCountMap = useMemo(() => {
    const map = new Map<string, KelompokSummaryCount>();
    for (const kc of kelompokCounts) {
      const k = `${kc.kegiatanId}||${normalizeKeyPart(kc.desa)}||${normalizeKeyPart(kc.kelompok)}`;
      map.set(k, kc);
    }
    return map;
  }, [kelompokCounts]);

  // Admin-only exact split fallback computed from riwayatAdmin (never populated for non-admin sessions)
  const adminRiwayatBreakdownMap = useMemo(() => {
    const map = new Map<string, { hadir: number; izin: number; alfa: number }>();
    if (!riwayat || riwayat.length === 0) return map;
    for (const r of riwayat) {
      const k = `${r.kegiatanId}||${normalizeKeyPart(r.desa)}||${normalizeKeyPart(r.kelompok)}`;
      let cur = map.get(k);
      if (!cur) {
        cur = { hadir: 0, izin: 0, alfa: 0 };
        map.set(k, cur);
      }
      if (r.status === 'Hadir') cur.hadir += 1;
      else if (r.status === 'Izin') cur.izin += 1;
      else if (r.status === 'Alfa') cur.alfa += 1;
    }
    return map;
  }, [riwayat]);

  const getKelompokStatsForActivity = (act: ActivityRecord) => {
    if (!selectedDesa || !selectedKelompok) return null;
    const selDesaNorm = normalizeKeyPart(selectedDesa);
    const selKelNorm = normalizeKeyPart(selectedKelompok);
    const lookupKey = `${act.id}||${selDesaNorm}||${selKelNorm}`;
    const serverEntry = kelompokCountMap.get(lookupKey);
    if (serverEntry) {
      return {
        total: serverEntry.totalGenerus,
        hadir: serverEntry.hadir,
        izin: serverEntry.izin,
        alfa: serverEntry.alfa,
        belum: serverEntry.belumDiisi,
        sudah: serverEntry.hadir + serverEntry.izin + serverEntry.alfa,
        hasExactSplit: true,
      };
    }

    const kelEligible = generus.filter(
      (g) =>
        normalizeKeyPart(g.desa) === selDesaNorm &&
        normalizeKeyPart(g.kelompok) === selKelNorm &&
        activityAppliesToJenjang(act, g.jenjang)
    );

    const adminSplit = adminRiwayatBreakdownMap.get(lookupKey);
    if (adminSplit) {
      const sudah = adminSplit.hadir + adminSplit.izin + adminSplit.alfa;
      return {
        total: kelEligible.length,
        hadir: adminSplit.hadir,
        izin: adminSplit.izin,
        alfa: adminSplit.alfa,
        belum: Math.max(0, kelEligible.length - sudah),
        sudah,
        hasExactSplit: true,
      };
    }

    // Fallback when connected to older external backend without kelompokCounts
    let markedCount = 0;
    let alfa = 0;
    for (const g of kelEligible) {
      const mk = makeMarkedKey(act.id, g.namaLengkap, g.kelompok, g.desa);
      if (markedKeys.has(mk)) markedCount += 1;
      else if (alfaKeys.has(mk)) alfa += 1;
    }
    return {
      total: kelEligible.length,
      hadir: 0,
      izin: 0,
      alfa,
      belum: Math.max(0, kelEligible.length - markedCount - alfa),
      sudah: markedCount + alfa,
      hasExactSplit: markedCount === 0,
    };
  };

  const activeKelompokStats = useMemo(() => {
    if (!activeActivity) return null;
    return getKelompokStatsForActivity(activeActivity);
  }, [
    activeActivity,
    selectedDesa,
    selectedKelompok,
    kelompokCountMap,
    adminRiwayatBreakdownMap,
    generus,
    markedKeys,
    alfaKeys,
  ]);

  // Group visible roster by activity-targeted Jenjang order (unmarked first, Alfa stays visible too)
  const groupedByJenjang = useMemo(() => {
    if (!activeActivity) return [];
    return activityJenjangOptions
      .map((jenjang) => {
        const items = visibleRoster
          .filter((g) => (normalizeJenjangCanonical(g.jenjang) || g.jenjang) === jenjang)
          .sort((a, b) => a.namaLengkap.localeCompare(b.namaLengkap, 'id'));
        const alfaInGroup = items.filter((g) =>
          alfaKeys.has(makeMarkedKey(activeActivity.id, g.namaLengkap, g.kelompok, g.desa))
        ).length;
        return {
          jenjang,
          items,
          alfaInGroup,
          unmarkedInGroup: items.length - alfaInGroup,
        };
      })
      .filter((group) => group.items.length > 0);
  }, [activeActivity, activityJenjangOptions, visibleRoster, alfaKeys]);

  async function markStatus(g: GenerusRecord, status: PresensiStatus, alasan?: string) {
    if (!activeActivity || busyKeys.has(g.key)) return;
    setBusyKeys((prev) => {
      const next = new Set(prev);
      next.add(g.key);
      return next;
    });
    await onMarkPresensi({ kegiatanId: activeActivity.id, generus: g, status, alasan });
    setBusyKeys((prev) => {
      const next = new Set(prev);
      next.delete(g.key);
      return next;
    });
  }

  async function handleRestore(g: GenerusRecord) {
    if (!activeActivity || busyKeys.has(g.key)) return;
    setBusyKeys((prev) => {
      const next = new Set(prev);
      next.add(g.key);
      return next;
    });
    await onRestoreAlfa({ kegiatanId: activeActivity.id, generus: g });
    setBusyKeys((prev) => {
      const next = new Set(prev);
      next.delete(g.key);
      return next;
    });
  }

  async function confirmIzin() {
    if (!activeActivity || !izinTarget || busyKeys.has(izinTarget.key)) return;
    const target = izinTarget;
    const reason = izinAlasan.trim();
    setIzinTarget(null);
    setIzinAlasan('');
    await markStatus(target, 'Izin', reason);
  }

  return (
    <div className="space-y-3.5 sm:space-y-4 lg:space-y-6">
      {/* Wilayah Selector */}
      <section className="rounded-xl sm:rounded-2xl border border-line bg-surface p-3.5 sm:p-4 lg:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-2 mb-3 lg:mb-4">
          <div>
            <h2 className="text-sm sm:text-base lg:text-lg font-bold text-ink">
              Identitas Wilayah
            </h2>
            <p className="text-[11px] sm:text-xs lg:text-sm text-ink-muted">
              Pilih Desa dan Kelompok untuk menampilkan daftar generus.
            </p>
          </div>
          {selectedDesa && selectedKelompok && (
            <p className="text-[11px] sm:text-xs font-semibold text-accent">
              {selectedDesa} · {selectedKelompok}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3 lg:gap-4">
          <div>
            <label
              htmlFor="select-desa"
              className="block text-[11px] sm:text-xs font-semibold text-ink-muted mb-1"
            >
              Desa
            </label>
            <select
              id="select-desa"
              value={selectedDesa}
              onChange={(e) => {
                onChangeDesa(e.target.value);
                onChangeKelompok('');
              }}
              className="w-full rounded-lg sm:rounded-xl border border-line bg-inset px-3 py-2 lg:px-3.5 lg:py-2.5 text-xs sm:text-sm font-medium text-ink focus:outline-none focus:ring-2 focus:ring-accent"
            >
              <option value="">-- Pilih Desa --</option>
              {desaList.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="select-kelompok"
              className="block text-[11px] sm:text-xs font-semibold text-ink-muted mb-1"
            >
              Kelompok
            </label>
            <select
              id="select-kelompok"
              value={selectedKelompok}
              disabled={!selectedDesa}
              onChange={(e) => onChangeKelompok(e.target.value)}
              className="w-full rounded-lg sm:rounded-xl border border-line bg-inset px-3 py-2 lg:px-3.5 lg:py-2.5 text-xs sm:text-sm font-medium text-ink disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-accent"
            >
              <option value="">-- Pilih Kelompok --</option>
              {kelompokList.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Activity Selection */}
      {activities.length === 0 ? (
        <section className="rounded-2xl border border-dashed border-line bg-surface py-14 px-6 text-center">
          <Calendar className="w-8 h-8 mx-auto text-ink-faint mb-3" />
          <h3 className="text-base font-bold text-ink">
            Belum Ada Kegiatan
          </h3>
          <p className="text-sm text-ink-muted mt-1 max-w-sm mx-auto">
            Kegiatan yang dijadwalkan akan muncul di sini untuk diisi presensi setiap kelompok.
          </p>
        </section>
      ) : (
        <div className="space-y-4 lg:space-y-6">
          <section className="space-y-3 lg:space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 lg:gap-3">
              <div>
                <h2 className="text-sm sm:text-base lg:text-lg font-bold text-ink tracking-tight">
                  Pilih Kegiatan
                </h2>
                <p className="text-[11px] lg:text-xs text-ink-muted mt-0.5 font-mono-num">
                  {bucketCounts.aktif} aktif (mendatang & hari H) · {bucketCounts.selesai} selesai
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 rounded-lg sm:rounded-xl bg-inset overflow-x-auto w-full sm:w-auto">
                {(
                  [
                    { id: 'aktif', label: 'Aktif', count: bucketCounts.aktif, icon: Sparkles },
                    { id: 'selesai', label: 'Selesai', count: bucketCounts.selesai, icon: CheckCircle2 },
                    { id: 'semua', label: 'Semua', count: bucketCounts.semua, icon: Layers },
                  ] as const
                ).map((tab) => {
                  const active = bucketFilter === tab.id;
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setBucketFilter(tab.id)}
                      className={`inline-flex items-center justify-center flex-1 sm:flex-initial gap-1 sm:gap-1.5 px-2.5 lg:px-3.5 py-1.5 lg:py-2 rounded-md sm:rounded-lg text-[11px] lg:text-xs font-semibold whitespace-nowrap shrink-0 transition-all active:scale-[0.98] ${
                        active
                          ? 'bg-surface text-ink shadow-sm'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      <Icon className="w-3 h-3 lg:w-3.5 lg:h-3.5 shrink-0" />
                      <span>{tab.label}</span>
                      <span className="font-mono-num text-[10px] lg:text-[11px] opacity-75">({tab.count})</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {visibleActivities.length === 0 ? (
              <div className="rounded-xl sm:rounded-2xl border border-dashed border-line bg-surface py-9 lg:py-12 px-4 text-center space-y-1.5">
                <p className="text-xs sm:text-sm font-semibold text-ink">
                  {bucketFilter === 'aktif'
                    ? 'Tidak ada kegiatan aktif saat ini'
                    : 'Belum ada kegiatan yang selesai'}
                </p>
                <p className="text-[11px] sm:text-xs text-ink-muted">
                  {bucketFilter === 'aktif'
                    ? 'Buka tab "Selesai" atau "Semua" untuk melihat kegiatan sebelumnya.'
                    : 'Kegiatan yang melewati hari H akan otomatis masuk ke tab Selesai.'}
                </p>
                {bucketFilter === 'aktif' && bucketCounts.semua > 0 && (
                  <button
                    type="button"
                    onClick={() => setBucketFilter('semua')}
                    className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline"
                  >
                    Tampilkan semua kegiatan ({bucketCounts.semua})
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-3.5 lg:gap-5">
                {visibleActivities.map(({ act, bucket, timeStatus }) => {
                  const isSelected = activeActivity?.id === act.id;
                  const meta = getCardBadgeInfo(
                    bucket,
                    timeStatus,
                    String(act.tanggal || '').trim(),
                    todayDate
                  );
                  const mulaiNorm = normalizeHHmmClient(act.mulai);
                  const selesaiNorm = normalizeHHmmClient(act.selesai);
                  const timeText =
                    mulaiNorm && selesaiNorm
                      ? `${mulaiNorm} - ${selesaiNorm} WIB`
                      : mulaiNorm
                        ? `${mulaiNorm} WIB`
                        : selesaiNorm
                          ? `s.d. ${selesaiNorm} WIB`
                          : '';
                  const parsedTargets = parseJenjangTargetList(act.jenjangTarget);
                  const targetText = parsedTargets.some((j) => normalizeKeyPart(j) === 'semua')
                    ? 'Semua jenjang'
                    : parsedTargets.join(', ');
                  const dayLabel = act.tanggalLabel || formatTanggalIndonesiaClient(act.tanggal);
                  const summary = summaryCounts.find((s) => s.kegiatanId === act.id);
                  const totalGen = summary ? summary.totalGenerus : 0;
                  const sudahGen = summary ? summary.sudahDiisi : 0;
                  const progressPct = totalGen > 0 ? Math.min(100, Math.round((sudahGen / totalGen) * 100)) : 0;
                  const kelStats = getKelompokStatsForActivity(act);

                  return (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => setSelectedActivityId(act.id)}
                      className={`group relative text-left rounded-xl lg:rounded-2xl border overflow-hidden transition-all active:scale-[0.99] flex flex-col justify-between ${
                        isSelected
                          ? `${meta.selectedClass} shadow-sm`
                          : 'border-line bg-surface hover:bg-hover'
                      } ${bucket === 'selesai' && !isSelected ? 'opacity-85 hover:opacity-100' : ''}`}
                    >
                      <div className={`h-1 lg:h-1.5 w-full ${meta.accentBar} ${bucket === 'selesai' && !isSelected ? 'opacity-50' : ''}`} />

                      <div className="p-3.5 sm:p-4 lg:p-6 flex-1 flex flex-col justify-between gap-3 lg:gap-5 w-full">
                        <div className="space-y-2 lg:space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`inline-flex items-center gap-1.5 text-[10px] lg:text-[11px] font-bold tracking-wide uppercase ${meta.textClass}`}>
                              <span className={`w-1.5 h-1.5 lg:w-2 lg:h-2 rounded-full ${meta.dotClass}`} />
                              {meta.label}
                            </span>
                            {isSelected && (
                              <span className="inline-flex items-center gap-1 text-[10px] lg:text-[11px] font-bold text-accent">
                                <Check className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                                Dipilih
                              </span>
                            )}
                          </div>

                          <h3 className="text-[14px] sm:text-[15px] lg:text-lg font-bold text-ink leading-snug tracking-tight">
                            {act.nama}
                          </h3>

                          <div className="space-y-1.5 lg:space-y-2 text-[11px] sm:text-xs lg:text-[13px] text-ink-muted">
                            <p className="flex items-center gap-2">
                              <Calendar className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-ink-faint shrink-0" />
                              <span className="font-medium text-ink">{dayLabel}</span>
                            </p>
                            {timeText && (
                              <p className="flex items-center gap-2 font-mono-num text-[11px] lg:text-xs">
                                <Clock className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-ink-faint shrink-0" />
                                <span>{timeText}</span>
                              </p>
                            )}
                            <p className="flex items-center gap-2">
                              <MapPin className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-ink-faint shrink-0" />
                              <span className="truncate">{act.tempat}</span>
                            </p>
                          </div>
                        </div>

                        <div className="space-y-2 lg:space-y-3 pt-2.5 lg:pt-4 border-t border-line-subtle w-full">
                          <div className="space-y-1.5 lg:space-y-2">
                            <div className="flex items-baseline justify-between gap-2">
                              <div>
                                <span className={`text-lg sm:text-xl lg:text-2xl font-bold font-mono-num leading-none ${totalGen > 0 ? meta.pctText : 'text-ink-faint'}`}>
                                  {totalGen > 0 ? `${progressPct}%` : '0%'}
                                </span>
                                <span className="text-[10px] lg:text-[11px] font-medium text-ink-muted ml-1">
                                  telah mengisi
                                </span>
                              </div>
                              <span className="text-[11px] lg:text-xs font-mono-num text-ink-muted shrink-0">
                                {sudahGen}/{totalGen}
                              </span>
                            </div>

                            <div className="h-1.5 lg:h-2 w-full rounded-full bg-inset overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all duration-300 ${meta.barFill}`}
                                style={{ width: `${progressPct}%` }}
                              />
                            </div>
                          </div>

                          {/* Breakdown for selected Desa & Kelompok */}
                          {kelStats && kelStats.total > 0 && (
                            <div className="rounded-lg lg:rounded-xl border border-line-subtle bg-canvas/75 px-2.5 py-2 lg:px-3 lg:py-2.5 space-y-1">
                              <div className="flex items-center justify-between gap-2 text-[10px] lg:text-[11px]">
                                <span className="font-semibold text-ink-muted truncate">
                                  {selectedKelompok}
                                </span>
                                <span className="font-mono-num text-ink-faint shrink-0">
                                  {kelStats.sudah}/{kelStats.total} terisi
                                </span>
                              </div>
                              <div className="grid grid-cols-4 gap-1 text-center">
                                <div className="rounded-md lg:rounded-lg bg-emerald-500/[0.10] px-1 py-0.5 lg:py-1">
                                  <p className="text-[9px] lg:text-[10px] font-medium text-emerald-700 dark:text-emerald-400">Hadir</p>
                                  <p className="text-[11px] lg:text-xs font-bold font-mono-num text-emerald-700 dark:text-emerald-300">
                                    {kelStats.hasExactSplit ? kelStats.hadir : '–'}
                                  </p>
                                </div>
                                <div className="rounded-md lg:rounded-lg bg-amber-500/[0.12] px-1 py-0.5 lg:py-1">
                                  <p className="text-[9px] lg:text-[10px] font-medium text-amber-800 dark:text-amber-300">Izin</p>
                                  <p className="text-[11px] lg:text-xs font-bold font-mono-num text-amber-800 dark:text-amber-300">
                                    {kelStats.hasExactSplit ? kelStats.izin : '–'}
                                  </p>
                                </div>
                                <div className="rounded-md lg:rounded-lg bg-rose-500/[0.10] px-1 py-0.5 lg:py-1">
                                  <p className="text-[9px] lg:text-[10px] font-medium text-rose-700 dark:text-rose-400">Alfa</p>
                                  <p className="text-[11px] lg:text-xs font-bold font-mono-num text-rose-700 dark:text-rose-300">
                                    {kelStats.alfa}
                                  </p>
                                </div>
                                <div className="rounded-md lg:rounded-lg bg-inset px-1 py-0.5 lg:py-1">
                                  <p className="text-[9px] lg:text-[10px] font-medium text-ink-muted">Belum</p>
                                  <p className="text-[11px] lg:text-xs font-bold font-mono-num text-ink">
                                    {kelStats.belum}
                                  </p>
                                </div>
                              </div>
                            </div>
                          )}

                          <p className="text-[10px] lg:text-[11px] font-medium text-ink-faint truncate">
                            Sasaran: {targetText}
                          </p>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Attendance Roster Grouped in Grid by Jenjang */}
          {activeActivity && (
            <section className="rounded-xl sm:rounded-2xl border border-line bg-surface overflow-hidden">
              <div className="p-3.5 sm:p-4 lg:p-6 border-b border-line-subtle space-y-3 lg:space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 lg:gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h2 className="text-[14px] sm:text-base lg:text-lg font-bold text-ink">
                        Presensi · {activeActivity.nama}
                      </h2>
                      {activeMeta && (
                        <span className={`inline-flex items-center gap-1 text-[10px] lg:text-[11px] font-bold ${activeMeta.textClass}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${activeMeta.dotClass}`} />
                          {activeMeta.label}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] lg:text-xs text-ink-muted mt-0.5">
                      {activeActivity.tanggalLabel || formatTanggalIndonesiaClient(activeActivity.tanggal)}
                      {normalizeHHmmClient(activeActivity.mulai)
                        ? ` · ${normalizeHHmmClient(activeActivity.mulai)}${normalizeHHmmClient(activeActivity.selesai) ? ` - ${normalizeHHmmClient(activeActivity.selesai)}` : ''} WIB`
                        : ''}
                      {' · '}
                      {activeActivity.tempat}
                      {' · Sasaran: '}
                      {activityJenjangOptions.length === JENJANG_OPTIONS.length
                        ? 'Semua jenjang'
                        : activityJenjangOptions.join(', ')}
                    </p>
                  </div>

                  {selectedDesa && selectedKelompok && activeKelompokStats && (
                    <div className="grid grid-cols-4 gap-1.5 sm:gap-2 lg:gap-2.5 shrink-0 w-full sm:w-auto">
                      <div className="rounded-lg lg:rounded-xl border border-emerald-500/30 bg-emerald-500/[0.08] px-2 sm:px-2.5 lg:px-3.5 py-1.5 lg:py-2 text-center">
                        <p className="text-[9px] sm:text-[10px] lg:text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Hadir</p>
                        <p className="text-sm sm:text-base lg:text-lg font-bold font-mono-num text-emerald-700 dark:text-emerald-300 leading-tight mt-0.5">
                          {activeKelompokStats.hasExactSplit ? activeKelompokStats.hadir : '–'}
                        </p>
                      </div>
                      <div className="rounded-lg lg:rounded-xl border border-amber-500/35 bg-amber-500/[0.10] px-2 sm:px-2.5 lg:px-3.5 py-1.5 lg:py-2 text-center">
                        <p className="text-[9px] sm:text-[10px] lg:text-[11px] font-semibold text-amber-800 dark:text-amber-300">Izin</p>
                        <p className="text-sm sm:text-base lg:text-lg font-bold font-mono-num text-amber-800 dark:text-amber-300 leading-tight mt-0.5">
                          {activeKelompokStats.hasExactSplit ? activeKelompokStats.izin : '–'}
                        </p>
                      </div>
                      <div className="rounded-lg lg:rounded-xl border border-rose-500/30 bg-rose-500/[0.08] px-2 sm:px-2.5 lg:px-3.5 py-1.5 lg:py-2 text-center">
                        <p className="text-[9px] sm:text-[10px] lg:text-[11px] font-semibold text-rose-700 dark:text-rose-400">Alfa</p>
                        <p className="text-sm sm:text-base lg:text-lg font-bold font-mono-num text-rose-700 dark:text-rose-300 leading-tight mt-0.5">
                          {activeKelompokStats.alfa}
                        </p>
                      </div>
                      <div className="rounded-lg lg:rounded-xl border border-line bg-inset px-2 sm:px-2.5 lg:px-3.5 py-1.5 lg:py-2 text-center">
                        <p className="text-[9px] sm:text-[10px] lg:text-[11px] font-semibold text-ink-muted">Belum</p>
                        <p className="text-sm sm:text-base lg:text-lg font-bold font-mono-num text-ink leading-tight mt-0.5">
                          {activeKelompokStats.belum}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {selectedDesa && selectedKelompok && eligibleGenerus.length > 0 && (
                  <div className="flex flex-col sm:flex-row gap-2 sm:gap-3">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari nama generus..."
                        className="w-full rounded-lg sm:rounded-xl border border-line bg-inset pl-9 pr-3 py-1.5 lg:py-2 text-xs sm:text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent"
                      />
                    </div>
                    {activityJenjangOptions.length > 1 && (
                      <div className="flex items-center gap-1 p-1 rounded-lg sm:rounded-xl bg-inset overflow-x-auto">
                        {['Semua', ...activityJenjangOptions].map((j) => (
                          <button
                            key={j}
                            type="button"
                            onClick={() => setJenjangFilter(j)}
                            className={`px-2.5 lg:px-3 py-1 lg:py-1.5 rounded-md sm:rounded-lg text-[11px] lg:text-xs font-semibold whitespace-nowrap shrink-0 transition-all active:scale-[0.98] ${
                              jenjangFilter === j
                                ? 'bg-surface text-ink shadow-sm'
                                : 'text-ink-muted hover:text-ink'
                            }`}
                          >
                            {j}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="p-3 sm:p-4 lg:p-6">
                {!selectedDesa || !selectedKelompok ? (
                  <p className="py-8 lg:py-10 text-center text-xs sm:text-sm text-ink-muted">
                    Pilih Desa dan Kelompok terlebih dahulu untuk memuat daftar nama generus.
                  </p>
                ) : eligibleGenerus.length === 0 ? (
                  <p className="py-8 lg:py-10 text-center text-xs sm:text-sm text-ink-muted">
                    Belum ada data generus terdaftar untuk kelompok {selectedKelompok} pada jenjang kegiatan ini.
                  </p>
                ) : groupedByJenjang.length === 0 ? (
                  <div className="py-9 lg:py-12 text-center space-y-1.5">
                    <div className="w-9 h-9 lg:w-10 lg:h-10 rounded-full bg-emerald-600/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mx-auto">
                      <Check className="w-4 h-4 lg:w-5 lg:h-5" />
                    </div>
                    <h3 className="text-sm lg:text-base font-bold text-ink">
                      {searchQuery || jenjangFilter !== 'Semua'
                        ? 'Tidak ada nama yang cocok'
                        : 'Seluruh generus telah hadir atau izin'}
                    </h3>
                    <p className="text-xs lg:text-sm text-ink-muted">
                      {searchQuery || jenjangFilter !== 'Semua'
                        ? 'Ubah kata kunci pencarian atau filter jenjang.'
                        : activeKelompokStats?.hasExactSplit
                          ? `${selectedKelompok}: Hadir ${activeKelompokStats.hadir} · Izin ${activeKelompokStats.izin} · Alfa ${activeKelompokStats.alfa} · Belum ${activeKelompokStats.belum}`
                          : `${activeKelompokStats?.sudah ?? 0} generus dari ${selectedKelompok} sudah tercatat pada kegiatan ini.`}
                    </p>
                  </div>
                ) : (
                  <div
                    className={`grid gap-3 sm:gap-4 lg:gap-5 items-start ${
                      groupedByJenjang.length > 1 ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {groupedByJenjang.map((group) => (
                      <div
                        key={group.jenjang}
                        className="rounded-xl border border-line bg-canvas/70 overflow-hidden"
                      >
                        <div className="flex items-center justify-between px-3 lg:px-4 py-2 lg:py-3 border-b border-line-subtle bg-inset/60">
                          <h3 className="text-xs lg:text-sm font-bold text-accent">
                            {group.jenjang}
                          </h3>
                          <span className="text-[11px] lg:text-xs text-ink-muted font-mono-num">
                            {group.unmarkedInGroup} belum diisi
                            {group.alfaInGroup > 0 ? ` · ${group.alfaInGroup} alfa` : ''}
                          </span>
                        </div>

                        <div className="divide-y divide-line-subtle">
                          {group.items.map((g, idx) => {
                            const isBusy = busyKeys.has(g.key);
                            const mk = makeMarkedKey(
                              activeActivity.id,
                              g.namaLengkap,
                              g.kelompok,
                              g.desa
                            );
                            const isAlfa = alfaKeys.has(mk);

                            return (
                              <div
                                key={g.key}
                                className={`px-3 lg:px-4 py-2.5 lg:py-3 flex flex-col sm:flex-row lg:flex-col xl:flex-row sm:items-center lg:items-stretch xl:items-center justify-between gap-2 lg:gap-3 transition-colors ${
                                  isAlfa ? 'bg-rose-500/[0.06] border-l-4 border-l-rose-500/70' : ''
                                }`}
                              >
                                <div className="flex items-start gap-2 lg:gap-3 min-w-0">
                                  <span className="w-5 lg:w-6 text-right text-[11px] lg:text-xs font-mono-num text-ink-faint pt-0.5 shrink-0">
                                    {idx + 1}.
                                  </span>
                                  <div className="min-w-0">
                                    <p className="text-[13px] lg:text-sm font-semibold text-ink break-words sm:truncate leading-tight">
                                      {g.namaLengkap}
                                    </p>
                                    <p className="text-[11px] lg:text-xs text-ink-muted mt-0.5">
                                      {g.jenisKelamin} · {g.kelompok}
                                      {isAlfa && (
                                        <span className="font-semibold text-rose-700 dark:text-rose-400">
                                          {' '}· Tersimpan: Alfa
                                        </span>
                                      )}
                                    </p>
                                  </div>
                                </div>

                                <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-1.5 pl-7 sm:pl-0 lg:pl-7 xl:pl-0 shrink-0">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => markStatus(g, 'Hadir')}
                                    className="px-2 lg:px-3 py-1.5 lg:py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-[11px] lg:text-xs font-semibold transition-all active:scale-[0.96] whitespace-nowrap shrink-0 disabled:opacity-50 min-h-[32px] lg:min-h-[36px] text-center"
                                  >
                                    Hadir
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => {
                                      setIzinTarget(g);
                                      setIzinAlasan('');
                                    }}
                                    className="px-2 lg:px-3 py-1.5 lg:py-2 rounded-lg border border-amber-500/40 bg-amber-500/12 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 text-[11px] lg:text-xs font-semibold transition-all active:scale-[0.96] whitespace-nowrap shrink-0 disabled:opacity-50 min-h-[32px] lg:min-h-[36px] text-center"
                                  >
                                    Izin
                                  </button>
                                  {isAlfa ? (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => handleRestore(g)}
                                      className="inline-flex items-center justify-center gap-1 px-2 lg:px-3 py-1.5 lg:py-2 rounded-lg border border-line bg-surface hover:bg-hover text-ink text-[11px] lg:text-xs font-semibold transition-all active:scale-[0.96] whitespace-nowrap shrink-0 disabled:opacity-50 min-h-[32px] lg:min-h-[36px]"
                                    >
                                      <RotateCcw className="w-3 h-3 lg:w-3.5 lg:h-3.5 shrink-0" />
                                      <span>Pulihkan</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => markStatus(g, 'Alfa')}
                                      className="px-2 lg:px-3 py-1.5 lg:py-2 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-400 text-[11px] lg:text-xs font-semibold transition-all active:scale-[0.96] whitespace-nowrap shrink-0 disabled:opacity-50 min-h-[32px] lg:min-h-[36px] text-center"
                                    >
                                      Alfa
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Modal Alasan Izin */}
      {izinTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setIzinTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-ink">
                  Konfirmasi Izin
                </h3>
                <p className="text-xs text-ink-muted mt-0.5">
                  {izinTarget.namaLengkap} · {izinTarget.jenjang}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIzinTarget(null)}
                aria-label="Tutup dialog"
                className="text-ink-faint hover:text-ink"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <label
                htmlFor="izin-alasan-input"
                className="block text-xs font-semibold text-ink-muted mb-1.5"
              >
                Keterangan Izin (opsional)
              </label>
              <textarea
                id="izin-alasan-input"
                rows={3}
                maxLength={200}
                value={izinAlasan}
                onChange={(e) => setIzinAlasan(e.target.value)}
                placeholder="Contoh: Sakit, ada keperluan keluarga, dinas..."
                className="w-full rounded-xl border border-line bg-inset px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent resize-none"
                autoFocus
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIzinTarget(null)}
                className="px-4 py-2 rounded-lg border border-line text-xs font-semibold text-ink-muted hover:text-ink hover:bg-hover transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={confirmIzin}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-all active:scale-[0.98]"
              >
                Simpan Izin
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
