import { useMemo, useState } from 'react';
import { RefreshCw, Trash2, AlertCircle, CheckCircle2, CalendarRange, X } from 'lucide-react';
import {
  activityAppliesToJenjang,
  formatTanggalIndonesiaClient,
  makeGenerusKey,
  normalizeKeyPart,
  type ActivityRecord,
  type GenerusRecord,
  type MasterWilayahMap,
  type PresensiDetailRecord,
  type SaranUsulRecord,
  type SystemDiagnostics,
  type ThemeMode,
} from '../types';
import { EvaluationCharts } from './EvaluationCharts';
import { ConfirmModal } from './ConfirmModal';

interface AdminEvaluasiViewProps {
  theme: ThemeMode;
  activities: ActivityRecord[];
  masterWilayah: MasterWilayahMap;
  generus: GenerusRecord[];
  riwayat: PresensiDetailRecord[];
  saranUsul: SaranUsulRecord[];
  diagnostics: SystemDiagnostics | null;
  loading: boolean;
  onRefresh: () => void;
  onDeletePresensi: (id: string) => Promise<boolean>;
  onDeleteSaran: (id: string) => Promise<boolean>;
}

type EvalSubTab = 'kelompok' | 'riwayat' | 'saran' | 'diagnostik';

function extractDateOnly(raw: string): string {
  const m = String(raw || '').trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
}

export function AdminEvaluasiView({
  theme,
  activities,
  masterWilayah,
  generus,
  riwayat,
  saranUsul,
  diagnostics,
  loading,
  onRefresh,
  onDeletePresensi,
  onDeleteSaran,
}: AdminEvaluasiViewProps) {
  const [subTab, setSubTab] = useState<EvalSubTab>('kelompok');
  const [selectedActivityId, setSelectedActivityId] = useState<string>('all');
  const [selectedDesa, setSelectedDesa] = useState<string>('Semua');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');

  const [delPresensi, setDelPresensi] = useState<PresensiDetailRecord | null>(null);
  const [delSaran, setDelSaran] = useState<SaranUsulRecord | null>(null);
  const [busy, setBusy] = useState(false);

  const desaList = useMemo(() => Object.keys(masterWilayah).sort(), [masterWilayah]);

  const activityById = useMemo(() => {
    const map = new Map<string, ActivityRecord>();
    for (const a of activities) map.set(a.id, a);
    return map;
  }, [activities]);

  // Filter activities by optional date range (YYYY-MM-DD)
  const activitiesInRange = useMemo(() => {
    return activities.filter((act) => {
      const actDate = extractDateOnly(act.tanggal);
      if (dateFrom && (!actDate || actDate < dateFrom)) return false;
      if (dateTo && (!actDate || actDate > dateTo)) return false;
      return true;
    });
  }, [activities, dateFrom, dateTo]);

  // Effective selected activity: 'all' or a single activity inside the current range
  const effectiveSelectedId = useMemo(() => {
    if (selectedActivityId === 'all') return 'all';
    const found = activitiesInRange.some((a) => a.id === selectedActivityId);
    return found ? selectedActivityId : 'all';
  }, [selectedActivityId, activitiesInRange]);

  const isAllActivities = effectiveSelectedId === 'all';
  const activeActivity = useMemo(() => {
    if (isAllActivities) return null;
    return activitiesInRange.find((a) => a.id === effectiveSelectedId) || null;
  }, [isAllActivities, activitiesInRange, effectiveSelectedId]);

  const scopedActivities = useMemo(() => {
    if (isAllActivities) return activitiesInRange;
    return activeActivity ? [activeActivity] : [];
  }, [isAllActivities, activitiesInRange, activeActivity]);

  const scopedActivityIds = useMemo(
    () => new Set(scopedActivities.map((a) => a.id)),
    [scopedActivities]
  );

  const riwayatInScope = useMemo(() => {
    return riwayat.filter((r) => scopedActivityIds.has(r.kegiatanId));
  }, [riwayat, scopedActivityIds]);

  // Compute per-desa & per-kelompok rows across ALL scoped activities (works for both single & "Semua Kegiatan")
  const allWilayahRows = useMemo(() => {
    if (scopedActivities.length === 0) return [];
    const rows: Array<{
      desa: string;
      kelompok: string;
      target: number;
      hadir: number;
      izin: number;
      alfa: number;
      belum: number;
      hadirPct: number;
      sudahPct: number;
    }> = [];

    for (const desa of desaList) {
      const kelList = masterWilayah[desa] || [];
      const desaNorm = normalizeKeyPart(desa);
      for (const kelompok of kelList) {
        const kelNorm = normalizeKeyPart(kelompok);
        let target = 0;
        let hadir = 0;
        let izin = 0;
        let alfa = 0;

        for (const act of scopedActivities) {
          const eligible = generus.filter(
            (g) =>
              normalizeKeyPart(g.desa) === desaNorm &&
              normalizeKeyPart(g.kelompok) === kelNorm &&
              activityAppliesToJenjang(act, g.jenjang)
          );
          const eligibleKeys = new Set(eligible.map((g) => g.key));
          target += eligible.length;

          for (const rec of riwayatInScope) {
            if (
              rec.kegiatanId === act.id &&
              normalizeKeyPart(rec.desa) === desaNorm &&
              normalizeKeyPart(rec.kelompok) === kelNorm
            ) {
              if (
                eligible.length === 0 ||
                eligibleKeys.has(makeGenerusKey(rec.namaLengkap, rec.kelompok, rec.desa))
              ) {
                if (rec.status === 'Hadir') hadir += 1;
                else if (rec.status === 'Izin') izin += 1;
                else if (rec.status === 'Alfa') alfa += 1;
              }
            }
          }
        }

        const sudah = hadir + izin + alfa;
        const belum = Math.max(0, target - sudah);
        rows.push({
          desa,
          kelompok,
          target,
          hadir,
          izin,
          alfa,
          belum,
          hadirPct: target > 0 ? Math.round((hadir / target) * 100) : 0,
          sudahPct: target > 0 ? Math.round((sudah / target) * 100) : 0,
        });
      }
    }
    return rows;
  }, [scopedActivities, desaList, masterWilayah, generus, riwayatInScope]);

  // Desa summary specifically highlighting which Desa have NOT done attendance yet (for single activity)
  const desaStatusList = useMemo(() => {
    if (!activeActivity) return [];
    return desaList.map((desa) => {
      const desaRows = allWilayahRows.filter((r) => r.desa === desa);
      const target = desaRows.reduce((s, r) => s + r.target, 0);
      const hadir = desaRows.reduce((s, r) => s + r.hadir, 0);
      const izin = desaRows.reduce((s, r) => s + r.izin, 0);
      const alfa = desaRows.reduce((s, r) => s + r.alfa, 0);
      const sudah = hadir + izin + alfa;
      const belum = Math.max(0, target - sudah);
      const kelompokBelumMulai = desaRows.filter((r) => r.target > 0 && r.hadir + r.izin + r.alfa === 0).length;
      const kelompokSelesai = desaRows.filter((r) => r.target > 0 && r.belum === 0).length;
      const totalKelompokDenganGenerus = desaRows.filter((r) => r.target > 0).length;
      return {
        desa,
        target,
        hadir,
        izin,
        alfa,
        sudah,
        belum,
        totalKelompok: desaRows.length,
        kelompokBelumMulai,
        kelompokSelesai,
        totalKelompokDenganGenerus,
      };
    });
  }, [activeActivity, desaList, allWilayahRows]);

  const desaBelumPresensi = useMemo(
    () => desaStatusList.filter((d) => d.target > 0 && d.sudah === 0),
    [desaStatusList]
  );

  const desaTanpaDataGenerus = useMemo(
    () => desaStatusList.filter((d) => d.target === 0),
    [desaStatusList]
  );

  const evaluasiRows = useMemo(() => {
    if (selectedDesa === 'Semua') return allWilayahRows;
    return allWilayahRows.filter((r) => r.desa === selectedDesa);
  }, [allWilayahRows, selectedDesa]);

  const totals = useMemo(() => {
    const target = evaluasiRows.reduce((s, r) => s + r.target, 0);
    const hadir = evaluasiRows.reduce((s, r) => s + r.hadir, 0);
    const izin = evaluasiRows.reduce((s, r) => s + r.izin, 0);
    const alfa = evaluasiRows.reduce((s, r) => s + r.alfa, 0);
    const belum = evaluasiRows.reduce((s, r) => s + r.belum, 0);
    const pct = (v: number) => (target > 0 ? ((v / target) * 100).toFixed(1) : '0.0');
    return {
      target,
      hadir,
      izin,
      alfa,
      belum,
      hadirPct: pct(hadir),
      izinPct: pct(izin),
      alfaPct: pct(alfa),
      belumPct: pct(belum),
    };
  }, [evaluasiRows]);

  const [statusFilter, setStatusFilter] = useState<'semua' | 'belum_mulai' | 'belum_selesai' | 'selesai'>('semua');

  const getRowStatus = (row: { target: number; hadir: number; izin: number; alfa: number; belum: number }) => {
    const sudah = row.hadir + row.izin + row.alfa;
    if (row.target === 0) return 'kosong' as const;
    if (sudah === 0) return 'belum_mulai' as const;
    if (row.belum > 0) return 'belum_selesai' as const;
    return 'selesai' as const;
  };

  const rekapStatusCounts = useMemo(() => {
    let belumMulai = 0;
    let belumSelesai = 0;
    let selesai = 0;
    let kosong = 0;
    for (const row of evaluasiRows) {
      const s = getRowStatus(row);
      if (s === 'belum_mulai') belumMulai += 1;
      else if (s === 'belum_selesai') belumSelesai += 1;
      else if (s === 'selesai') selesai += 1;
      else kosong += 1;
    }
    return { belumMulai, belumSelesai, selesai, kosong, total: evaluasiRows.length };
  }, [evaluasiRows]);

  const filteredRekapRows = useMemo(() => {
    if (statusFilter === 'semua') return evaluasiRows;
    return evaluasiRows.filter((row) => getRowStatus(row) === statusFilter);
  }, [evaluasiRows, statusFilter]);

  const desaChartData = useMemo(() => {
    const labels = selectedDesa === 'Semua' ? desaList : [selectedDesa];
    const hadirArr = labels.map((d) =>
      evaluasiRows.filter((r) => r.desa === d).reduce((s, r) => s + r.hadir, 0)
    );
    const izinArr = labels.map((d) =>
      evaluasiRows.filter((r) => r.desa === d).reduce((s, r) => s + r.izin, 0)
    );
    const alfaArr = labels.map((d) =>
      evaluasiRows.filter((r) => r.desa === d).reduce((s, r) => s + r.alfa, 0)
    );
    const belumArr = labels.map((d) =>
      evaluasiRows.filter((r) => r.desa === d).reduce((s, r) => s + r.belum, 0)
    );
    return { labels, hadirArr, izinArr, alfaArr, belumArr };
  }, [desaList, selectedDesa, evaluasiRows]);

  const filteredRiwayat = useMemo(() => {
    const selDesaNorm = normalizeKeyPart(selectedDesa);
    return riwayatInScope.filter(
      (r) => selectedDesa === 'Semua' || normalizeKeyPart(r.desa) === selDesaNorm
    );
  }, [riwayatInScope, selectedDesa]);

  const hasDateFilter = Boolean(dateFrom || dateTo);

  const scopeTitle = useMemo(() => {
    if (activeActivity) return activeActivity.nama;
    if (hasDateFilter) {
      const fromText = dateFrom ? formatTanggalIndonesiaClient(dateFrom) : 'Awal';
      const toText = dateTo ? formatTanggalIndonesiaClient(dateTo) : 'Sekarang';
      return `Semua Kegiatan (${fromText} – ${toText})`;
    }
    return `Semua Kegiatan (${scopedActivities.length})`;
  }, [activeActivity, hasDateFilter, dateFrom, dateTo, scopedActivities.length]);

  async function confirmDelPresensi() {
    if (!delPresensi || busy) return;
    setBusy(true);
    const ok = await onDeletePresensi(delPresensi.id);
    setBusy(false);
    if (ok) setDelPresensi(null);
  }

  async function confirmDelSaran() {
    if (!delSaran || busy) return;
    setBusy(true);
    const ok = await onDeleteSaran(delSaran.id);
    setBusy(false);
    if (ok) setDelSaran(null);
  }

  const getRowVisual = (status: 'kosong' | 'belum_mulai' | 'belum_selesai' | 'selesai') => {
    if (status === 'belum_mulai') {
      return {
        label: 'Belum Presensi',
        rowClass:
          'bg-rose-500/[0.11] dark:bg-rose-500/[0.18] hover:bg-rose-500/[0.17] dark:hover:bg-rose-500/[0.24]',
        accentCell: 'border-l-4 border-l-rose-600 dark:border-l-rose-400',
        cardClass:
          'border-rose-500/40 border-l-4 border-l-rose-600 dark:border-l-rose-400 bg-rose-500/[0.10] dark:bg-rose-500/[0.16]',
        textClass: 'text-rose-700 dark:text-rose-300',
        dotClass: 'bg-rose-600 dark:bg-rose-400',
      };
    }
    if (status === 'belum_selesai') {
      return {
        label: 'Belum Selesai',
        rowClass:
          'bg-amber-500/[0.13] dark:bg-amber-500/[0.17] hover:bg-amber-500/[0.19] dark:hover:bg-amber-500/[0.23]',
        accentCell: 'border-l-4 border-l-amber-500 dark:border-l-amber-400',
        cardClass:
          'border-amber-500/40 border-l-4 border-l-amber-500 dark:border-l-amber-400 bg-amber-500/[0.12] dark:bg-amber-500/[0.16]',
        textClass: 'text-amber-800 dark:text-amber-300',
        dotClass: 'bg-amber-500 dark:bg-amber-400',
      };
    }
    if (status === 'selesai') {
      return {
        label: 'Selesai',
        rowClass:
          'bg-emerald-500/[0.07] dark:bg-emerald-500/[0.11] hover:bg-emerald-500/[0.12] dark:hover:bg-emerald-500/[0.16]',
        accentCell: 'border-l-4 border-l-emerald-600 dark:border-l-emerald-400',
        cardClass:
          'border-emerald-500/35 border-l-4 border-l-emerald-600 dark:border-l-emerald-400 bg-emerald-500/[0.07] dark:bg-emerald-500/[0.11]',
        textClass: 'text-emerald-700 dark:text-emerald-300',
        dotClass: 'bg-emerald-600 dark:bg-emerald-400',
      };
    }
    return {
      label: 'Kosong',
      rowClass: 'bg-canvas/40 hover:bg-hover opacity-75',
      accentCell: 'border-l-4 border-l-line',
      cardClass: 'border-line border-l-4 border-l-line bg-canvas/40 opacity-80',
      textClass: 'text-ink-faint',
      dotClass: 'bg-ink-faint',
    };
  };

  return (
    <div className="space-y-3.5 sm:space-y-4 lg:space-y-6">
      <section className="rounded-xl lg:rounded-2xl border border-line bg-surface p-3.5 sm:p-4 lg:p-6 space-y-3 sm:space-y-4 lg:space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 lg:gap-4">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base lg:text-lg font-bold text-ink">
              Evaluasi & Riwayat Presensi
            </h2>
            <p className="text-[11px] lg:text-xs text-ink-muted mt-0.5">
              Filter rentang tanggal, gabungkan semua kegiatan, dan pantau desa atau kelompok yang belum mengisi presensi.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg lg:rounded-xl border border-line px-2.5 sm:px-3 lg:px-3.5 py-1.5 lg:py-2 text-[11px] lg:text-xs font-semibold text-ink-muted hover:text-ink hover:bg-hover whitespace-nowrap shrink-0 transition-all active:scale-[0.98]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Segarkan</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg lg:rounded-xl bg-inset overflow-x-auto">
          {(
            [
              { id: 'kelompok', label: 'Evaluasi Kelompok' },
              { id: 'riwayat', label: `Riwayat Detail (${filteredRiwayat.length})` },
              { id: 'saran', label: `Saran Masuk (${saranUsul.length})` },
              { id: 'diagnostik', label: 'Status Sistem' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`px-2.5 sm:px-3 lg:px-3.5 py-1.5 lg:py-2 rounded-md lg:rounded-lg text-[11px] lg:text-xs font-semibold whitespace-nowrap shrink-0 transition-all active:scale-[0.98] ${
                subTab === t.id
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {(subTab === 'kelompok' || subTab === 'riwayat') && activities.length > 0 && (
          <div className="space-y-2.5 lg:space-y-3">
            {/* Date Range Row */}
            <div className="grid grid-cols-2 lg:grid-cols-[1fr_1fr_auto] gap-2 sm:gap-2.5 lg:gap-3 items-end">
              <div>
                <label htmlFor="eval-date-from" className="block text-[10px] lg:text-[11px] font-semibold text-ink-muted mb-1">
                  Dari Tanggal
                </label>
                <input
                  id="eval-date-from"
                  type="date"
                  lang="id-ID"
                  value={dateFrom}
                  max={dateTo || undefined}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="w-full rounded-lg lg:rounded-xl border border-line bg-inset px-2.5 sm:px-3 lg:px-3.5 py-1.5 lg:py-2 text-xs lg:text-sm font-mono-num text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>
              <div>
                <label htmlFor="eval-date-to" className="block text-[10px] lg:text-[11px] font-semibold text-ink-muted mb-1">
                  Sampai Tanggal
                </label>
                <input
                  id="eval-date-to"
                  type="date"
                  lang="id-ID"
                  value={dateTo}
                  min={dateFrom || undefined}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="w-full rounded-lg lg:rounded-xl border border-line bg-inset px-2.5 sm:px-3 lg:px-3.5 py-1.5 lg:py-2 text-xs lg:text-sm font-mono-num text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>
              {hasDateFilter ? (
                <button
                  type="button"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                  }}
                  className="col-span-2 lg:col-span-1 inline-flex items-center justify-center gap-1.5 rounded-lg lg:rounded-xl border border-line px-3 py-1.5 lg:py-2 text-[11px] lg:text-xs font-semibold text-ink-muted hover:text-ink hover:bg-hover whitespace-nowrap shrink-0 h-[32px] lg:h-[38px]"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Reset Tanggal</span>
                </button>
              ) : (
                <div className="hidden lg:flex items-center gap-1.5 text-xs text-ink-faint h-[38px] px-2">
                  <CalendarRange className="w-3.5 h-3.5" />
                  <span className="font-mono-num">{activitiesInRange.length} kegiatan</span>
                </div>
              )}
            </div>

            {/* Activity ("Semua Kegiatan" + individual) & Desa Filter */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5 lg:gap-3">
              <div>
                <label htmlFor="eval-activity" className="block text-[10px] lg:text-[11px] font-semibold text-ink-muted mb-1">
                  Pilih Kegiatan
                </label>
                <select
                  id="eval-activity"
                  value={effectiveSelectedId}
                  onChange={(e) => setSelectedActivityId(e.target.value)}
                  className="w-full rounded-lg lg:rounded-xl border border-line bg-inset px-2.5 sm:px-3 lg:px-3.5 py-1.5 sm:py-2 lg:py-2.5 text-xs lg:text-sm font-medium text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                >
                  <option value="all">
                    Semua Kegiatan ({activitiesInRange.length})
                  </option>
                  {activitiesInRange.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nama} — {a.tanggalLabel || formatTanggalIndonesiaClient(a.tanggal)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="eval-desa" className="block text-[10px] lg:text-[11px] font-semibold text-ink-muted mb-1">
                  Filter Desa
                </label>
                <select
                  id="eval-desa"
                  value={selectedDesa}
                  onChange={(e) => setSelectedDesa(e.target.value)}
                  className="w-full rounded-lg lg:rounded-xl border border-line bg-inset px-2.5 sm:px-3 lg:px-3.5 py-1.5 sm:py-2 lg:py-2.5 text-xs lg:text-sm font-medium text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                >
                  <option value="Semua">Semua Desa</option>
                  {desaList.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        )}
      </section>

      {subTab === 'kelompok' && (
        <>
          {scopedActivities.length === 0 ? (
            <section className="rounded-2xl border border-dashed border-line bg-surface py-12 px-6 text-center text-sm text-ink-muted">
              {activities.length === 0
                ? 'Tambahkan kegiatan terlebih dahulu untuk melihat evaluasi presensi setiap kelompok.'
                : 'Tidak ada kegiatan pada rentang tanggal yang dipilih.'}
            </section>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 sm:gap-2.5 lg:gap-4">
                <div className="rounded-xl lg:rounded-2xl border border-line bg-surface p-3 sm:p-3.5 lg:p-5">
                  <p className="text-[11px] lg:text-xs font-medium text-ink-muted">Target Generus</p>
                  <p className="text-lg sm:text-xl lg:text-2xl font-bold text-ink mt-0.5 lg:mt-1 font-mono-num">
                    {totals.target}
                  </p>
                  <p className="text-[10px] lg:text-xs text-ink-faint mt-0.5 lg:mt-1 truncate">
                    {isAllActivities ? `${scopedActivities.length} kegiatan` : 'Sesuai jenjang'}
                  </p>
                </div>

                <div className="rounded-xl lg:rounded-2xl border border-line bg-surface p-3 sm:p-3.5 lg:p-5">
                  <p className="text-[11px] lg:text-xs font-medium text-emerald-700 dark:text-emerald-400">Hadir</p>
                  <p className="text-lg sm:text-xl lg:text-2xl font-bold text-ink mt-0.5 lg:mt-1 font-mono-num">
                    {totals.hadir}
                  </p>
                  <p className="text-[10px] lg:text-xs text-emerald-700 dark:text-emerald-400 mt-0.5 lg:mt-1 font-mono-num">
                    {totals.hadirPct}%
                  </p>
                </div>

                <div className="rounded-xl lg:rounded-2xl border border-line bg-surface p-3 sm:p-3.5 lg:p-5">
                  <p className="text-[11px] lg:text-xs font-medium text-amber-700 dark:text-amber-400">Izin</p>
                  <p className="text-lg sm:text-xl lg:text-2xl font-bold text-ink mt-0.5 lg:mt-1 font-mono-num">
                    {totals.izin}
                  </p>
                  <p className="text-[10px] lg:text-xs text-amber-700 dark:text-amber-400 mt-0.5 lg:mt-1 font-mono-num">
                    {totals.izinPct}%
                  </p>
                </div>

                <div className="rounded-xl lg:rounded-2xl border border-line bg-surface p-3 sm:p-3.5 lg:p-5">
                  <p className="text-[11px] lg:text-xs font-medium text-rose-700 dark:text-rose-400">Alfa</p>
                  <p className="text-lg sm:text-xl lg:text-2xl font-bold text-ink mt-0.5 lg:mt-1 font-mono-num">
                    {totals.alfa}
                  </p>
                  <p className="text-[10px] lg:text-xs text-rose-700 dark:text-rose-400 mt-0.5 lg:mt-1 font-mono-num">
                    {totals.alfaPct}%
                  </p>
                </div>

                <div className="rounded-xl lg:rounded-2xl border border-line bg-surface p-3 sm:p-3.5 lg:p-5 col-span-2 sm:col-span-2 lg:col-span-1">
                  <p className="text-[11px] lg:text-xs font-medium text-ink-muted">Belum Mengisi</p>
                  <p className="text-lg sm:text-xl lg:text-2xl font-bold text-ink mt-0.5 lg:mt-1 font-mono-num">
                    {totals.belum}
                  </p>
                  <p className="text-[10px] lg:text-xs text-ink-muted mt-0.5 lg:mt-1 font-mono-num">
                    {totals.belumPct}%
                  </p>
                </div>
              </div>

              {/* Desa Belum Melakukan Presensi Panel — shown when selecting one specific activity */}
              {activeActivity && (
                <section className="rounded-xl lg:rounded-2xl border border-line bg-surface p-3.5 sm:p-4 lg:p-6 space-y-3 lg:space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-start sm:items-center gap-2 lg:gap-2.5 min-w-0">
                      {desaBelumPresensi.length > 0 ? (
                        <AlertCircle className="w-4 h-4 lg:w-5 lg:h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5 sm:mt-0" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 lg:w-5 lg:h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
                      )}
                      <div className="min-w-0">
                        <h3 className="text-xs sm:text-[13px] lg:text-sm font-bold text-ink break-words">
                          Status Pengisian Presensi per Desa · {activeActivity.nama}
                        </h3>
                        <p className="text-[11px] lg:text-xs text-ink-muted">
                          {desaBelumPresensi.length > 0
                            ? `${desaBelumPresensi.length} desa belum melakukan presensi generusnya sama sekali.`
                            : 'Seluruh desa yang memiliki data generus sudah mulai mengisi presensi.'}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2 sm:gap-2.5 lg:gap-3">
                    {desaStatusList.map((d) => {
                      const noData = d.target === 0;
                      const zeroFilled = d.target > 0 && d.sudah === 0;
                      const complete = d.target > 0 && d.belum === 0;
                      const partial = d.target > 0 && d.sudah > 0 && d.belum > 0;
                      const active = selectedDesa === d.desa;
                      const pct = d.target > 0 ? Math.round((d.sudah / d.target) * 100) : 0;

                      return (
                        <button
                          key={d.desa}
                          type="button"
                          onClick={() => setSelectedDesa(active ? 'Semua' : d.desa)}
                          className={`text-left rounded-lg lg:rounded-xl border p-3 lg:p-4 transition-all active:scale-[0.98] space-y-1.5 lg:space-y-2 ${
                            active
                              ? 'border-accent ring-1 ring-accent bg-[#1c5280]/[0.08] dark:bg-sky-500/12'
                              : zeroFilled
                                ? 'border-rose-500/45 bg-rose-500/[0.08] dark:bg-rose-500/[0.14] hover:bg-rose-500/[0.14]'
                                : partial
                                  ? 'border-amber-500/45 bg-amber-500/[0.08] dark:bg-amber-500/[0.14] hover:bg-amber-500/[0.14]'
                                  : complete
                                    ? 'border-emerald-500/40 bg-emerald-500/[0.06] dark:bg-emerald-500/[0.10] hover:bg-emerald-500/[0.12]'
                                    : 'border-line bg-canvas/70 hover:bg-hover'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13px] lg:text-sm font-bold text-ink truncate">{d.desa}</span>
                            <span
                              className={`text-[10px] lg:text-[11px] font-semibold shrink-0 ${
                                noData
                                  ? 'text-ink-faint'
                                  : zeroFilled
                                    ? 'text-rose-700 dark:text-rose-300'
                                    : partial
                                      ? 'text-amber-800 dark:text-amber-300'
                                      : 'text-emerald-700 dark:text-emerald-300'
                              }`}
                            >
                              {noData
                                ? 'Kosong'
                                : zeroFilled
                                  ? 'Belum Isi'
                                  : complete
                                    ? 'Lengkap'
                                    : `${pct}%`}
                            </span>
                          </div>
                          <p className="text-xs font-mono-num text-ink-muted">
                            {noData
                              ? 'Belum ada data generus'
                              : `${d.sudah}/${d.target} generus terpresensi`}
                          </p>
                          {!noData && (
                            <>
                              <div className="h-1.5 w-full rounded-full bg-inset overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    zeroFilled
                                      ? 'bg-rose-600 dark:bg-rose-400'
                                      : partial
                                        ? 'bg-amber-500 dark:bg-amber-400'
                                        : 'bg-emerald-600 dark:bg-emerald-500'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                              <p className="text-[11px] text-ink-faint font-mono-num">
                                {d.kelompokBelumMulai > 0
                                  ? `${d.kelompokBelumMulai} dari ${d.totalKelompokDenganGenerus} kelompok belum mulai`
                                  : complete
                                    ? `Semua ${d.totalKelompokDenganGenerus} kelompok selesai`
                                    : `${d.totalKelompokDenganGenerus - d.kelompokSelesai} kelompok belum selesai`}
                              </p>
                            </>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {desaTanpaDataGenerus.length > 0 && (
                    <p className="text-[11px] text-ink-faint">
                      Catatan: Desa berlabel &quot;Kosong&quot; belum memiliki data generus terdaftar untuk jenjang sasaran kegiatan ini.
                    </p>
                  )}
                </section>
              )}

              <EvaluationCharts
                theme={theme}
                hadir={totals.hadir}
                izin={totals.izin}
                alfa={totals.alfa}
                belum={totals.belum}
                desaLabels={desaChartData.labels}
                desaHadir={desaChartData.hadirArr}
                desaIzin={desaChartData.izinArr}
                desaAlfa={desaChartData.alfaArr}
                desaBelum={desaChartData.belumArr}
              />

              <section className="rounded-xl lg:rounded-2xl border border-line bg-surface overflow-hidden">
                <div className="px-3.5 sm:px-4 lg:px-5 py-3 lg:py-4 border-b border-line-subtle space-y-2.5 lg:space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs sm:text-[13px] lg:text-sm font-bold text-ink">
                      Rekapitulasi per Kelompok · {scopeTitle}
                    </h3>
                    {selectedDesa !== 'Semua' && (
                      <button
                        type="button"
                        onClick={() => setSelectedDesa('Semua')}
                        className="text-[11px] lg:text-xs font-semibold text-accent hover:underline"
                      >
                        Tampilkan semua desa
                      </button>
                    )}
                  </div>

                  {/* Color legend + quick status filter */}
                  <div className="flex flex-wrap items-center gap-1.5 lg:gap-2 text-[11px] lg:text-xs">
                    <button
                      type="button"
                      onClick={() => setStatusFilter('semua')}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 lg:px-2.5 py-1 lg:py-1.5 font-semibold transition-colors ${
                        statusFilter === 'semua'
                          ? 'border-accent bg-[#1c5280]/[0.08] dark:bg-sky-500/15 text-ink'
                          : 'border-line bg-canvas/60 text-ink-muted hover:text-ink'
                      }`}
                    >
                      <span>Semua</span>
                      <span className="font-mono-num opacity-80">({rekapStatusCounts.total})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setStatusFilter(statusFilter === 'belum_mulai' ? 'semua' : 'belum_mulai')
                      }
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 lg:px-2.5 py-1 lg:py-1.5 font-semibold transition-colors ${
                        statusFilter === 'belum_mulai'
                          ? 'border-rose-600 bg-rose-500/20 text-rose-800 dark:text-rose-200'
                          : 'border-rose-500/40 bg-rose-500/[0.10] text-rose-700 dark:text-rose-300 hover:bg-rose-500/[0.16]'
                      }`}
                    >
                      <span className="w-2 h-2 lg:w-2.5 lg:h-2.5 rounded-sm bg-rose-600 dark:bg-rose-400 shrink-0" />
                      <span>Belum Presensi</span>
                      <span className="font-mono-num opacity-85">({rekapStatusCounts.belumMulai})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setStatusFilter(statusFilter === 'belum_selesai' ? 'semua' : 'belum_selesai')
                      }
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 lg:px-2.5 py-1 lg:py-1.5 font-semibold transition-colors ${
                        statusFilter === 'belum_selesai'
                          ? 'border-amber-600 bg-amber-500/25 text-amber-900 dark:text-amber-100'
                          : 'border-amber-500/45 bg-amber-500/[0.12] text-amber-800 dark:text-amber-300 hover:bg-amber-500/[0.18]'
                      }`}
                    >
                      <span className="w-2 h-2 lg:w-2.5 lg:h-2.5 rounded-sm bg-amber-500 dark:bg-amber-400 shrink-0" />
                      <span>Belum Selesai</span>
                      <span className="font-mono-num opacity-85">({rekapStatusCounts.belumSelesai})</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setStatusFilter(statusFilter === 'selesai' ? 'semua' : 'selesai')}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 lg:px-2.5 py-1 lg:py-1.5 font-semibold transition-colors ${
                        statusFilter === 'selesai'
                          ? 'border-emerald-600 bg-emerald-500/20 text-emerald-800 dark:text-emerald-200'
                          : 'border-emerald-500/40 bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/[0.14]'
                      }`}
                    >
                      <span className="w-2 h-2 lg:w-2.5 lg:h-2.5 rounded-sm bg-emerald-600 dark:bg-emerald-400 shrink-0" />
                      <span>Selesai</span>
                      <span className="font-mono-num opacity-85">({rekapStatusCounts.selesai})</span>
                    </button>
                  </div>
                </div>

                {/* Mobile Cards (phones) */}
                <div className="md:hidden p-2.5 space-y-2">
                  {filteredRekapRows.length === 0 ? (
                    <p className="py-8 text-center text-xs text-ink-muted">
                      Tidak ada kelompok pada status filter ini.
                    </p>
                  ) : (
                    filteredRekapRows.map((row, idx) => {
                      const status = getRowStatus(row);
                      const vis = getRowVisual(status);
                      return (
                        <div
                          key={`${row.desa}||${row.kelompok}`}
                          className={`rounded-lg border p-2.5 space-y-2 ${vis.cardClass}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[13px] font-bold text-ink truncate">
                                <span className="font-mono-num text-[11px] text-ink-faint mr-1">
                                  {idx + 1}.
                                </span>
                                {row.kelompok}
                              </p>
                              <p className="text-[11px] text-ink-muted truncate">{row.desa}</p>
                            </div>
                            <span className={`inline-flex items-center gap-1 text-[10px] font-bold shrink-0 ${vis.textClass}`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${vis.dotClass}`} />
                              {vis.label}
                            </span>
                          </div>

                          <div className="grid grid-cols-5 gap-1 text-center rounded-md bg-surface/65 border border-line-subtle/70 py-1.5 px-1 font-mono-num">
                            <div>
                              <p className="text-[9px] text-ink-faint font-sans">Target</p>
                              <p className="text-[11px] font-bold text-ink">{row.target}</p>
                            </div>
                            <div>
                              <p className="text-[9px] text-emerald-700 dark:text-emerald-400 font-sans">Hadir</p>
                              <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">{row.hadir}</p>
                            </div>
                            <div>
                              <p className="text-[9px] text-amber-700 dark:text-amber-400 font-sans">Izin</p>
                              <p className="text-[11px] font-bold text-amber-700 dark:text-amber-400">{row.izin}</p>
                            </div>
                            <div>
                              <p className="text-[9px] text-rose-700 dark:text-rose-400 font-sans">Alfa</p>
                              <p className="text-[11px] font-bold text-rose-700 dark:text-rose-400">{row.alfa}</p>
                            </div>
                            <div>
                              <p className="text-[9px] text-ink-muted font-sans">Belum</p>
                              <p className="text-[11px] font-bold text-ink">{row.belum}</p>
                            </div>
                          </div>

                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-ink-muted font-mono-num">
                              Terisi {row.sudahPct}%
                            </span>
                            <span className="font-bold font-mono-num text-ink">
                              Hadir {row.hadirPct}%
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Tablet / Laptop / Desktop Table */}
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full min-w-[700px] lg:min-w-[780px] text-left border-collapse text-xs lg:text-sm">
                    <thead>
                      <tr className="border-b border-line text-[11px] lg:text-xs font-semibold text-ink-muted bg-inset/40">
                        <th className="py-3 pl-5 pr-3 w-12 text-center">No</th>
                        <th className="py-3 px-4">Desa</th>
                        <th className="py-3 px-4">Kelompok</th>
                        <th className="py-3 px-4 whitespace-nowrap">Status</th>
                        <th className="py-3 px-3.5 text-right">Target</th>
                        <th className="py-3 px-3.5 text-right">Hadir</th>
                        <th className="py-3 px-3.5 text-right">Izin</th>
                        <th className="py-3 px-3.5 text-right">Alfa</th>
                        <th className="py-3 px-3.5 text-right">Belum</th>
                        <th className="py-3 px-5 text-right whitespace-nowrap">% Hadir</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line-subtle">
                      {filteredRekapRows.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="py-10 text-center text-sm text-ink-muted">
                            Tidak ada kelompok pada status filter ini.
                          </td>
                        </tr>
                      ) : (
                        filteredRekapRows.map((row, idx) => {
                          const status = getRowStatus(row);
                          const vis = getRowVisual(status);
                          return (
                            <tr
                              key={`${row.desa}||${row.kelompok}`}
                              className={`transition-colors ${vis.rowClass}`}
                            >
                              <td className={`py-3 pl-4 pr-3 text-center font-mono-num text-xs text-ink-muted ${vis.accentCell}`}>
                                {idx + 1}
                              </td>
                              <td className="py-3 px-4 text-ink-muted whitespace-nowrap">
                                {row.desa}
                              </td>
                              <td className="py-3 px-4 font-semibold text-ink whitespace-nowrap">
                                {row.kelompok}
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${vis.textClass}`}>
                                  <span className={`w-2 h-2 rounded-full shrink-0 ${vis.dotClass}`} />
                                  {vis.label}
                                </span>
                              </td>
                              <td className="py-3 px-3.5 text-right font-mono-num text-ink-muted">
                                {row.target}
                              </td>
                              <td className="py-3 px-3.5 text-right font-mono-num font-semibold text-emerald-700 dark:text-emerald-400">
                                {row.hadir}
                              </td>
                              <td className="py-3 px-3.5 text-right font-mono-num font-semibold text-amber-700 dark:text-amber-400">
                                {row.izin}
                              </td>
                              <td className="py-3 px-3.5 text-right font-mono-num font-semibold text-rose-700 dark:text-rose-400">
                                {row.alfa}
                              </td>
                              <td className="py-3 px-3.5 text-right font-mono-num font-semibold text-ink">
                                {row.belum}
                              </td>
                              <td className="py-3 px-5 text-right font-mono-num font-bold text-ink">
                                {row.hadirPct}%
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </>
      )}

      {subTab === 'riwayat' && (
        <section className="rounded-xl lg:rounded-2xl border border-line bg-surface overflow-hidden">
          <div className="px-3.5 sm:px-4 lg:px-5 py-3 lg:py-4 border-b border-line-subtle">
            <h3 className="text-xs sm:text-[13px] lg:text-sm font-bold text-ink">
              Riwayat Detail Kehadiran · {scopeTitle}
            </h3>
          </div>

          {/* Mobile Cards */}
          <div className="md:hidden divide-y divide-line-subtle">
            {filteredRiwayat.length === 0 ? (
              <p className="py-8 px-4 text-center text-xs text-ink-muted">
                Belum ada riwayat presensi tercatat pada filter ini.
              </p>
            ) : (
              filteredRiwayat.map((r, idx) => {
                const actName = activityById.get(r.kegiatanId)?.nama || r.kegiatanId;
                return (
                  <div key={r.id} className="p-3 flex items-start justify-between gap-2.5">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-[13px] font-semibold text-ink break-words">
                        <span className="font-mono-num text-[11px] text-ink-faint mr-1">
                          {idx + 1}.
                        </span>
                        {r.namaLengkap}
                      </p>
                      <p className="text-[11px] text-ink-muted">
                        {r.jenjang} · {r.kelompok} · {r.desa}
                      </p>
                      {isAllActivities && (
                        <p className="text-[11px] text-ink-faint truncate">{actName}</p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] pt-0.5">
                        <span
                          className={`font-bold ${
                            r.status === 'Hadir'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : r.status === 'Alfa'
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {r.status}
                        </span>
                        {r.alasan ? <span className="text-ink-muted">· {r.alasan}</span> : null}
                        <span className="text-[10px] font-mono-num text-ink-faint">
                          · {r.timestamp}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDelPresensi(r)}
                      aria-label={`Hapus catatan ${r.namaLengkap}`}
                      className="p-1.5 rounded-lg text-ink-faint hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Tablet / Laptop / Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full min-w-[700px] lg:min-w-[760px] text-left border-collapse text-xs lg:text-sm">
              <thead>
                <tr className="border-b border-line text-[11px] lg:text-xs font-semibold text-ink-muted bg-inset/40">
                  <th className="py-3 pl-5 pr-3 w-12 text-center">No</th>
                  <th className="py-3 px-4">Nama Lengkap</th>
                  {isAllActivities && (
                    <th className="py-3 px-4 whitespace-nowrap">Kegiatan</th>
                  )}
                  <th className="py-3 px-4 whitespace-nowrap">Jenjang</th>
                  <th className="py-3 px-4 whitespace-nowrap">Kelompok / Desa</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4">Keterangan</th>
                  <th className="py-3 px-4 whitespace-nowrap">Waktu</th>
                  <th className="py-3 px-5 text-right">Hapus</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {filteredRiwayat.length === 0 ? (
                  <tr>
                    <td colSpan={isAllActivities ? 9 : 8} className="py-10 text-center text-sm text-ink-muted">
                      Belum ada riwayat presensi tercatat pada filter ini.
                    </td>
                  </tr>
                ) : (
                  filteredRiwayat.map((r, idx) => {
                    const actName = activityById.get(r.kegiatanId)?.nama || r.kegiatanId;
                    return (
                      <tr key={r.id} className="hover:bg-hover transition-colors">
                        <td className="py-3 pl-5 pr-3 text-center font-mono-num text-xs text-ink-faint">
                          {idx + 1}
                        </td>
                        <td className="py-3 px-4 font-semibold text-ink whitespace-nowrap">
                          {r.namaLengkap}
                        </td>
                        {isAllActivities && (
                          <td className="py-3 px-4 text-ink-muted whitespace-nowrap max-w-[180px] truncate">
                            {actName}
                          </td>
                        )}
                        <td className="py-3 px-4 text-ink-muted whitespace-nowrap">
                          {r.jenjang}
                        </td>
                        <td className="py-3 px-4 text-ink-muted whitespace-nowrap">
                          {r.kelompok} · {r.desa}
                        </td>
                        <td
                          className={`py-3 px-4 font-semibold whitespace-nowrap ${
                            r.status === 'Hadir'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : r.status === 'Alfa'
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {r.status}
                        </td>
                        <td className="py-3 px-4 text-ink-muted max-w-xs truncate">
                          {r.alasan || '-'}
                        </td>
                        <td className="py-3 px-4 text-xs font-mono-num text-ink-faint whitespace-nowrap">
                          {r.timestamp}
                        </td>
                        <td className="py-3 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => setDelPresensi(r)}
                            aria-label={`Hapus catatan ${r.namaLengkap}`}
                            className="p-2 rounded-lg text-ink-faint hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {subTab === 'saran' && (
        <section className="rounded-xl lg:rounded-2xl border border-line bg-surface overflow-hidden">
          <div className="px-3.5 sm:px-4 lg:px-5 py-3 lg:py-4 border-b border-line-subtle">
            <h3 className="text-xs sm:text-[13px] lg:text-sm font-bold text-ink">
              Kotak Masuk Saran & Usul
            </h3>
          </div>
          {saranUsul.length === 0 ? (
            <p className="py-10 text-center text-xs lg:text-sm text-ink-muted">
              Belum ada saran atau usulan masuk.
            </p>
          ) : (
            <div className="divide-y divide-line-subtle">
              {saranUsul.map((s) => (
                <div key={s.id} className="p-3.5 sm:p-4 lg:p-5 flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <p className="text-[11px] lg:text-xs text-ink-muted">
                      <span className="font-semibold text-ink">{s.pengirim}</span>
                      {s.kelompok || s.desa ? ` · ${[s.kelompok, s.desa].filter(Boolean).join(', ')}` : ''}
                      {` · ${s.kategori} · `}
                      <span className="font-mono-num">{s.timestamp}</span>
                    </p>
                    <p className="text-[13px] lg:text-sm text-ink leading-relaxed whitespace-pre-wrap break-words">
                      {s.pesan}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDelSaran(s)}
                    aria-label="Hapus saran"
                    className="p-1.5 lg:p-2 rounded-lg text-ink-faint hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5 lg:w-4 lg:h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {subTab === 'diagnostik' && (
        <section className="rounded-xl lg:rounded-2xl border border-line bg-surface p-3.5 sm:p-4 lg:p-6">
          <h3 className="text-xs sm:text-[13px] lg:text-sm font-bold text-ink mb-3 lg:mb-4">
            Ringkasan Konfigurasi Aman
          </h3>
          {!diagnostics ? (
            <p className="text-xs lg:text-sm text-ink-muted">Memuat ringkasan...</p>
          ) : (
            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 lg:gap-x-8 gap-y-3 lg:gap-y-4 text-xs lg:text-sm">
              <div className="border-b border-line-subtle pb-3">
                <dt className="text-xs text-ink-muted">PIN Akses</dt>
                <dd className="font-semibold text-ink mt-0.5">
                  {diagnostics.accessPinConfigured ? 'Terkonfigurasi (SHA-256 + salt)' : 'Belum dikonfigurasi'}
                </dd>
              </div>
              <div className="border-b border-line-subtle pb-3">
                <dt className="text-xs text-ink-muted">PIN Admin</dt>
                <dd className="font-semibold text-ink mt-0.5">
                  {diagnostics.adminPinConfigured ? 'Terkonfigurasi (SHA-256 + salt)' : 'Belum dikonfigurasi'}
                </dd>
              </div>
              <div className="border-b border-line-subtle pb-3">
                <dt className="text-xs text-ink-muted">Mode Backend</dt>
                <dd className="font-semibold text-ink mt-0.5">
                  {diagnostics.mode === 'gas-proxy' ? 'Proxy Google Apps Script' : 'Server Lokal Mandiri'}
                </dd>
              </div>
              <div className="border-b border-line-subtle pb-3">
                <dt className="text-xs text-ink-muted">Master Wilayah</dt>
                <dd className="font-semibold font-mono-num text-ink mt-0.5">
                  {diagnostics.totalDesa} Desa · {diagnostics.totalKelompok} Kelompok
                </dd>
              </div>
              <div className="border-b border-line-subtle pb-3">
                <dt className="text-xs text-ink-muted">Rekap Data</dt>
                <dd className="font-semibold font-mono-num text-ink mt-0.5">
                  {diagnostics.totalGenerus} Generus · {diagnostics.totalKegiatan} Kegiatan
                </dd>
              </div>
              <div className="border-b border-line-subtle pb-3">
                <dt className="text-xs text-ink-muted">Catatan Tersimpan</dt>
                <dd className="font-semibold font-mono-num text-ink mt-0.5">
                  {diagnostics.totalPresensi} Presensi · {diagnostics.totalSaran} Saran
                </dd>
              </div>
            </dl>
          )}
        </section>
      )}

      <ConfirmModal
        open={Boolean(delPresensi)}
        title="Hapus Catatan Presensi"
        description={`Hapus catatan ${delPresensi?.status} atas nama "${delPresensi?.namaLengkap}"? Nama akan tampil kembali di daftar presensi.`}
        confirmLabel="Hapus"
        danger
        busy={busy}
        onConfirm={confirmDelPresensi}
        onCancel={() => setDelPresensi(null)}
      />

      <ConfirmModal
        open={Boolean(delSaran)}
        title="Hapus Saran & Usul"
        description="Hapus pesan saran dan usul ini secara permanen?"
        confirmLabel="Hapus"
        danger
        busy={busy}
        onConfirm={confirmDelSaran}
        onCancel={() => setDelSaran(null)}
      />
    </div>
  );
}
