import { useState, type FormEvent } from 'react';
import { Plus, Pencil, Trash2, RotateCcw, Calendar, Clock, MapPin, X } from 'lucide-react';
import {
  JENJANG_OPTIONS,
  formatTanggalIndonesiaClient,
  getActivityDateParts,
  getActivityTimeStatus,
  getJakartaNow,
  normalizeHHmmClient,
  normalizeKeyPart,
  parseJenjangTargetList,
  type ActivityRecord,
  type ActivitySummaryCount,
} from '../types';
import { ConfirmModal } from './ConfirmModal';

interface AdminKegiatanViewProps {
  activities: ActivityRecord[];
  summaryCounts: ActivitySummaryCount[];
  onAdd: (payload: {
    nama: string;
    tanggal: string;
    mulai: string;
    selesai: string;
    tempat: string;
    jenjangTarget: string[];
  }) => Promise<boolean>;
  onUpdate: (payload: {
    id: string;
    nama: string;
    tanggal: string;
    mulai: string;
    selesai: string;
    tempat: string;
    jenjangTarget: string[];
  }) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
  onResetPresensi: (id: string) => Promise<boolean>;
}

function formatTypedTime(raw: string): string {
  // Accept digits plus ":" or "." and gently format as HH:mm (24-hour)
  const replaced = raw.replace(/\./g, ':').replace(/[^\d:]/g, '');
  if (replaced.includes(':')) {
    const [hPart = '', ...rest] = replaced.split(':');
    const mPart = rest.join('');
    const h = hPart.slice(0, 2);
    const m = mPart.slice(0, 2);
    return `${h}:${m}`;
  }
  const digits = replaced.slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

function validateStrict24h(raw: string): { valid: boolean; normalized: string } {
  const s = String(raw || '').trim();
  if (!s) return { valid: true, normalized: '' };
  const normalizedDots = s.replace(/\./g, ':');
  const match = normalizedDots.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return { valid: false, normalized: s };
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return { valid: false, normalized: s };
  }
  return {
    valid: true,
    normalized: `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`,
  };
}

function TimeInput24({
  id,
  label,
  placeholder,
  value,
  onChange,
}: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (next: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-semibold text-ink-muted">
          {label} <span className="font-normal text-ink-faint">(24 jam)</span>
        </label>
        {value && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="text-[11px] font-medium text-ink-faint hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
          >
            Kosongkan
          </button>
        )}
      </div>
      <div className="relative flex items-center">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={5}
          value={value}
          onChange={(e) => onChange(formatTypedTime(e.target.value))}
          onBlur={() => {
            const checked = validateStrict24h(value);
            if (checked.valid && checked.normalized !== value) {
              onChange(checked.normalized);
            }
          }}
          placeholder={placeholder}
          className="w-full rounded-xl border border-line bg-inset pl-3.5 pr-11 py-2.5 text-sm font-mono-num text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent"
        />
        <span className="absolute right-3 text-[11px] font-semibold text-ink-faint pointer-events-none">
          WIB
        </span>
      </div>
    </div>
  );
}

const STATUS_META = {
  berlangsung: {
    label: 'Sedang Berlangsung',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    dotClass: 'bg-emerald-500 animate-pulse',
  },
  mendatang: {
    label: 'Mendatang',
    textClass: 'text-accent',
    dotClass: 'bg-[#1c5280] dark:bg-sky-400',
  },
  selesai: {
    label: 'Telah Selesai',
    textClass: 'text-ink-faint',
    dotClass: 'bg-ink-faint',
  },
} as const;

export function AdminKegiatanView({
  activities,
  summaryCounts,
  onAdd,
  onUpdate,
  onDelete,
  onResetPresensi,
}: AdminKegiatanViewProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ActivityRecord | null>(null);
  const [nama, setNama] = useState('');
  const [tanggal, setTanggal] = useState(() => getJakartaNow().date);
  const [mulai, setMulai] = useState('');
  const [selesai, setSelesai] = useState('');
  const [tempat, setTempat] = useState('');
  const [allJenjang, setAllJenjang] = useState(true);
  const [selectedJenjang, setSelectedJenjang] = useState<string[]>([]);
  const [timeError, setTimeError] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ActivityRecord | null>(null);
  const [resetTarget, setResetTarget] = useState<ActivityRecord | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  function openAdd() {
    setEditing(null);
    setNama('');
    setTanggal(getJakartaNow().date);
    setMulai('');
    setSelesai('');
    setTempat('');
    setAllJenjang(true);
    setSelectedJenjang([]);
    setTimeError('');
    setModalOpen(true);
  }

  function openEdit(act: ActivityRecord) {
    const parsedTargets = parseJenjangTargetList(act.jenjangTarget);
    const isAll = parsedTargets.some((j) => normalizeKeyPart(j) === 'semua');
    setEditing(act);
    setNama(act.nama);
    setTanggal(act.tanggal || getJakartaNow().date);
    setMulai(normalizeHHmmClient(act.mulai));
    setSelesai(normalizeHHmmClient(act.selesai));
    setTempat(act.tempat);
    setAllJenjang(isAll);
    setSelectedJenjang(isAll ? [] : parsedTargets);
    setTimeError('');
    setModalOpen(true);
  }

  function toggleJenjang(j: string) {
    setSelectedJenjang((prev) =>
      prev.includes(j) ? prev.filter((item) => item !== j) : [...prev, j]
    );
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (saving || !nama.trim() || !tanggal || !tempat.trim()) return;
    const mulaiCheck = validateStrict24h(mulai);
    const selesaiCheck = validateStrict24h(selesai);
    if (!mulaiCheck.valid || !selesaiCheck.valid) {
      setTimeError('Format jam harus 24 jam (00:00 – 23:59), contoh: 07:30 atau 19:30.');
      return;
    }
    if (mulaiCheck.normalized && selesaiCheck.normalized && selesaiCheck.normalized < mulaiCheck.normalized) {
      setTimeError('Jam selesai tidak boleh lebih awal dari jam mulai.');
      return;
    }
    setTimeError('');
    const targets = allJenjang || selectedJenjang.length === 0 ? ['Semua'] : selectedJenjang;
    setSaving(true);
    const ok = editing
      ? await onUpdate({
          id: editing.id,
          nama: nama.trim(),
          tanggal,
          mulai: mulaiCheck.normalized,
          selesai: selesaiCheck.normalized,
          tempat: tempat.trim(),
          jenjangTarget: targets,
        })
      : await onAdd({
          nama: nama.trim(),
          tanggal,
          mulai: mulaiCheck.normalized,
          selesai: selesaiCheck.normalized,
          tempat: tempat.trim(),
          jenjangTarget: targets,
        });
    setSaving(false);
    if (ok) setModalOpen(false);
  }

  async function handleDelete() {
    if (!deleteTarget || busyAction) return;
    setBusyAction(true);
    const ok = await onDelete(deleteTarget.id);
    setBusyAction(false);
    if (ok) setDeleteTarget(null);
  }

  async function handleReset() {
    if (!resetTarget || busyAction) return;
    setBusyAction(true);
    const ok = await onResetPresensi(resetTarget.id);
    setBusyAction(false);
    if (ok) setResetTarget(null);
  }

  const tanggalPreview = formatTanggalIndonesiaClient(tanggal);
  const dateParts = getActivityDateParts(tanggal);

  return (
    <div className="space-y-4 lg:space-y-6">
      <section className="rounded-xl lg:rounded-2xl border border-line bg-surface p-3.5 sm:p-4 lg:p-6 space-y-3.5 sm:space-y-4 lg:space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 lg:gap-4">
          <div>
            <h2 className="text-sm sm:text-base lg:text-lg font-bold text-ink">
              Kelola Kegiatan
            </h2>
            <p className="text-[11px] lg:text-xs text-ink-muted mt-0.5">
              Buat, perbarui, atau hapus jadwal kegiatan presensi generus dengan waktu 24 jam (WIB).
            </p>
          </div>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center justify-center gap-1.5 lg:gap-2 rounded-lg lg:rounded-xl bg-[#1c5280] hover:bg-[#153f64] dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs lg:text-sm font-semibold px-3 lg:px-4 py-2 lg:py-2.5 whitespace-nowrap shrink-0 transition-all active:scale-[0.98]"
          >
            <Plus className="w-3.5 h-3.5 lg:w-4 lg:h-4" />
            <span>Tambah Kegiatan</span>
          </button>
        </div>

        {activities.length === 0 ? (
          <div className="py-12 text-center border border-dashed border-line rounded-xl">
            <p className="text-sm text-ink-muted">
              Belum ada kegiatan. Tambahkan kegiatan pertama agar pengurus kelompok dapat mengisi presensi.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-line-subtle">
            {activities.map((act) => {
              const summary = summaryCounts.find((s) => s.kegiatanId === act.id);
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
              const statusKey = getActivityTimeStatus(act);
              const statusMeta = STATUS_META[statusKey];
              const dayLabel = act.tanggalLabel || formatTanggalIndonesiaClient(act.tanggal);

              return (
                <div
                  key={act.id}
                  className="py-3 lg:py-4 flex flex-col md:flex-row md:items-center justify-between gap-2.5 lg:gap-4"
                >
                  <div className="space-y-1 lg:space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h3 className="text-sm sm:text-[15px] lg:text-base font-bold text-ink">
                        {act.nama}
                      </h3>
                      <span className={`inline-flex items-center gap-1.5 text-[10px] lg:text-[11px] font-semibold ${statusMeta.textClass}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                        {statusMeta.label}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 lg:gap-x-4 gap-y-0.5 text-[11px] lg:text-xs text-ink-muted">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3 h-3 lg:w-3.5 lg:h-3.5 text-ink-faint" />
                        {dayLabel}
                      </span>
                      {timeText && (
                        <span className="inline-flex items-center gap-1 font-mono-num">
                          <Clock className="w-3 h-3 lg:w-3.5 lg:h-3.5 text-ink-faint" />
                          {timeText}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3 h-3 lg:w-3.5 lg:h-3.5 text-ink-faint" />
                        {act.tempat}
                      </span>
                    </div>
                    <p className="text-[11px] lg:text-xs text-ink-muted">
                      Sasaran: {targetText}
                      {summary ? (
                        <span className="font-mono-num">
                          {' '}· Presensi tercatat {summary.sudahDiisi} / {summary.totalGenerus}
                        </span>
                      ) : null}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 lg:gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEdit(act)}
                      className="inline-flex items-center gap-1 lg:gap-1.5 px-2.5 lg:px-3 py-1.5 lg:py-2 rounded-lg border border-line text-[11px] lg:text-xs font-semibold text-ink-muted hover:text-ink hover:bg-hover whitespace-nowrap shrink-0 transition-all active:scale-[0.98]"
                    >
                      <Pencil className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setResetTarget(act)}
                      className="inline-flex items-center gap-1 lg:gap-1.5 px-2.5 lg:px-3 py-1.5 lg:py-2 rounded-lg border border-line text-[11px] lg:text-xs font-semibold text-ink-muted hover:text-ink hover:bg-hover whitespace-nowrap shrink-0 transition-all active:scale-[0.98]"
                    >
                      <RotateCcw className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                      <span>Reset</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(act)}
                      className="inline-flex items-center gap-1 lg:gap-1.5 px-2.5 lg:px-3 py-1.5 lg:py-2 rounded-lg border border-rose-500/35 text-[11px] lg:text-xs font-semibold text-rose-700 dark:text-rose-400 hover:bg-rose-500/10 whitespace-nowrap shrink-0 transition-all active:scale-[0.98]"
                    >
                      <Trash2 className="w-3 h-3 lg:w-3.5 lg:h-3.5" />
                      <span>Hapus</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal Add / Edit Kegiatan */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 sm:p-6 shadow-xl space-y-4 max-h-[90dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-ink">
                {editing ? 'Edit Kegiatan' : 'Tambah Kegiatan Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Tutup dialog"
                className="text-ink-faint hover:text-ink"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1.5">
                  Nama Kegiatan
                </label>
                <input
                  type="text"
                  required
                  maxLength={150}
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                  placeholder="Contoh: Pengajian Daerah Generus"
                  autoFocus
                  className="w-full rounded-xl border border-line bg-inset px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div className="space-y-2">
                <label htmlFor="kegiatan-tanggal" className="block text-xs font-semibold text-ink-muted">
                  Tanggal Kegiatan
                </label>
                <input
                  id="kegiatan-tanggal"
                  type="date"
                  lang="id-ID"
                  required
                  value={tanggal}
                  onChange={(e) => setTanggal(e.target.value)}
                  className="w-full rounded-xl border border-line bg-inset px-3.5 py-2.5 text-sm font-mono-num text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                />
                {dateParts ? (
                  <div className="space-y-2 rounded-xl border border-line-subtle bg-canvas/60 p-3">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="rounded-lg bg-surface border border-line-subtle px-2 py-1.5">
                        <p className="text-[10px] font-medium uppercase tracking-wide text-ink-faint">Tanggal</p>
                        <p className="text-sm font-bold font-mono-num text-ink mt-0.5">{dateParts.day}</p>
                      </div>
                      <div className="rounded-lg bg-surface border border-line-subtle px-2 py-1.5">
                        <p className="text-[10px] font-medium uppercase tracking-wide text-ink-faint">Bulan</p>
                        <p className="text-sm font-bold text-ink mt-0.5 truncate">{dateParts.monthName}</p>
                      </div>
                      <div className="rounded-lg bg-surface border border-line-subtle px-2 py-1.5">
                        <p className="text-[10px] font-medium uppercase tracking-wide text-ink-faint">Tahun</p>
                        <p className="text-sm font-bold font-mono-num text-ink mt-0.5">{dateParts.year}</p>
                      </div>
                    </div>
                    <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent">
                      <Calendar className="w-3.5 h-3.5 shrink-0" />
                      <span>{tanggalPreview}</span>
                      <span className="text-ink-faint font-mono-num font-normal">({dateParts.ddmmyyyy})</span>
                    </p>
                  </div>
                ) : null}
              </div>

              <div className="space-y-2.5 rounded-xl border border-line-subtle bg-canvas/60 p-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <TimeInput24
                    id="kegiatan-mulai"
                    label="Jam Mulai"
                    placeholder="19:30"
                    value={mulai}
                    onChange={(next) => {
                      setMulai(next);
                      setTimeError('');
                    }}
                  />
                  <TimeInput24
                    id="kegiatan-selesai"
                    label="Jam Selesai"
                    placeholder="21:00"
                    value={selesai}
                    onChange={(next) => {
                      setSelesai(next);
                      setTimeError('');
                    }}
                  />
                </div>
                {timeError && (
                  <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-400">
                    {timeError}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-ink-muted mb-1.5">
                  Tempat / Lokasi
                </label>
                <input
                  type="text"
                  required
                  maxLength={150}
                  value={tempat}
                  onChange={(e) => setTempat(e.target.value)}
                  placeholder="Contoh: Masjid Agung Karanganyar"
                  className="w-full rounded-xl border border-line bg-inset px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div className="space-y-2">
                <p className="text-xs font-semibold text-ink-muted">
                  Target Jenjang
                </p>
                <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allJenjang}
                    onChange={(e) => {
                      setAllJenjang(e.target.checked);
                      if (e.target.checked) setSelectedJenjang([]);
                    }}
                    className="rounded border-line text-[#1c5280] focus:ring-accent"
                  />
                  <span>Semua Jenjang</span>
                </label>
                {!allJenjang && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    {JENJANG_OPTIONS.map((j) => (
                      <label
                        key={j}
                        className="flex items-center gap-2 text-sm text-ink cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={selectedJenjang.includes(j)}
                          onChange={() => toggleJenjang(j)}
                          className="rounded border-line text-[#1c5280] focus:ring-accent"
                        />
                        <span>{j}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-line text-xs font-semibold text-ink-muted hover:text-ink hover:bg-hover transition-colors"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#1c5280] hover:bg-[#153f64] dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs font-semibold disabled:opacity-50 transition-all active:scale-[0.98]"
                >
                  {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Buat Kegiatan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Kegiatan"
        description={`Hapus kegiatan "${deleteTarget?.nama}" beserta seluruh catatan presensi terkait? Tindakan ini tidak dapat dibatalkan.`}
        confirmLabel="Hapus Kegiatan"
        danger
        busy={busyAction}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      <ConfirmModal
        open={Boolean(resetTarget)}
        title="Reset Presensi Kegiatan"
        description={`Kosongkan seluruh catatan presensi pada "${resetTarget?.nama}"? Seluruh nama generus akan tampil kembali di daftar presensi.`}
        confirmLabel="Reset Presensi"
        danger
        busy={busyAction}
        onConfirm={handleReset}
        onCancel={() => setResetTarget(null)}
      />
    </div>
  );
}
