import { useMemo, useState, type FormEvent } from 'react';
import { Plus, Pencil, Trash2, Search, X } from 'lucide-react';
import {
  JENIS_KELAMIN_OPTIONS,
  JENJANG_OPTIONS,
  normalizeGenderCanonical,
  normalizeJenjangCanonical,
  normalizeKeyPart,
  type GenerusRecord,
  type JenisKelamin,
  type Jenjang,
  type MasterWilayahMap,
} from '../types';
import { ConfirmModal } from './ConfirmModal';

interface AdminGenerusViewProps {
  generus: GenerusRecord[];
  masterWilayah: MasterWilayahMap;
  onAdd: (payload: {
    namaLengkap: string;
    jenisKelamin: JenisKelamin;
    jenjang: Jenjang;
    kelompok: string;
    desa: string;
  }) => Promise<boolean>;
  onUpdate: (payload: {
    oldKey: string;
    namaLengkap: string;
    jenisKelamin: JenisKelamin;
    jenjang: Jenjang;
    kelompok: string;
    desa: string;
  }) => Promise<boolean>;
  onDelete: (key: string) => Promise<boolean>;
}

export function AdminGenerusView({
  generus,
  masterWilayah,
  onAdd,
  onUpdate,
  onDelete,
}: AdminGenerusViewProps) {
  const [filterDesa, setFilterDesa] = useState('Semua');
  const [filterKelompok, setFilterKelompok] = useState('Semua');
  const [filterJenjang, setFilterJenjang] = useState('Semua');
  const [search, setSearch] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<GenerusRecord | null>(null);
  const [formNama, setFormNama] = useState('');
  const [formJK, setFormJK] = useState<JenisKelamin>('Laki-laki');
  const [formJenjang, setFormJenjang] = useState<Jenjang>('Pra Remaja');
  const [formDesa, setFormDesa] = useState('');
  const [formKelompok, setFormKelompok] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<GenerusRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const desaList = useMemo(() => Object.keys(masterWilayah).sort(), [masterWilayah]);
  const filterKelompokList = useMemo(
    () => (filterDesa !== 'Semua' && Array.isArray(masterWilayah[filterDesa]) ? masterWilayah[filterDesa] : []),
    [masterWilayah, filterDesa]
  );
  const formKelompokList = useMemo(
    () => (formDesa && Array.isArray(masterWilayah[formDesa]) ? masterWilayah[formDesa] : []),
    [masterWilayah, formDesa]
  );

  // Dataset scoped by Desa, Kelompok, and Search (before Jenjang filter) for accurate per-jenjang counts
  const scopeBeforeJenjang = useMemo(() => {
    const q = search.trim().toLowerCase();
    const desaNorm = normalizeKeyPart(filterDesa);
    const kelNorm = normalizeKeyPart(filterKelompok);
    return generus.filter((g) => {
      if (filterDesa !== 'Semua' && normalizeKeyPart(g.desa) !== desaNorm) return false;
      if (filterKelompok !== 'Semua' && normalizeKeyPart(g.kelompok) !== kelNorm) return false;
      if (q && !g.namaLengkap.toLowerCase().includes(q) && !g.kelompok.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [generus, filterDesa, filterKelompok, search]);

  const filtered = useMemo(() => {
    const filterCanon = filterJenjang !== 'Semua' ? normalizeJenjangCanonical(filterJenjang) : null;
    return scopeBeforeJenjang
      .filter((g) => {
        if (filterJenjang === 'Semua') return true;
        const gCanon = normalizeJenjangCanonical(g.jenjang);
        if (filterCanon && gCanon) return gCanon === filterCanon;
        return normalizeKeyPart(g.jenjang) === normalizeKeyPart(filterJenjang);
      })
      .sort((a, b) => a.desa.localeCompare(b.desa) || a.kelompok.localeCompare(b.kelompok) || a.namaLengkap.localeCompare(b.namaLengkap));
  }, [scopeBeforeJenjang, filterJenjang]);

  const summary = useMemo(() => {
    const perJenjang: Record<Jenjang, number> = {
      'Pra Remaja': 0,
      Remaja: 0,
      'Muda-Mudi': 0,
      MT: 0,
    };
    const unrecognizedMap = new Map<string, number>();
    for (const g of scopeBeforeJenjang) {
      const j = normalizeJenjangCanonical(g.jenjang);
      if (j && j in perJenjang) {
        perJenjang[j] += 1;
      } else {
        const rawLabel = String(g.jenjang || '').trim() || '(kosong)';
        unrecognizedMap.set(rawLabel, (unrecognizedMap.get(rawLabel) || 0) + 1);
      }
    }

    let laki = 0;
    let perempuan = 0;
    for (const g of filtered) {
      const jk = normalizeGenderCanonical(g.jenisKelamin);
      if (jk === 'Laki-laki') laki += 1;
      else if (jk === 'Perempuan') perempuan += 1;
    }
    const total = filtered.length;
    const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

    return {
      total,
      laki,
      perempuan,
      lakiPct: pct(laki),
      perempuanPct: pct(perempuan),
      perJenjang,
      scopeTotal: scopeBeforeJenjang.length,
      unrecognized: Array.from(unrecognizedMap.entries()),
    };
  }, [scopeBeforeJenjang, filtered]);

  function openAddModal() {
    setEditing(null);
    setFormNama('');
    setFormJK('Laki-laki');
    setFormJenjang(filterJenjang !== 'Semua' ? (filterJenjang as Jenjang) : 'Pra Remaja');
    const defaultDesa = filterDesa !== 'Semua' ? filterDesa : desaList[0] || '';
    setFormDesa(defaultDesa);
    setFormKelompok(
      filterKelompok !== 'Semua'
        ? filterKelompok
        : (defaultDesa && masterWilayah[defaultDesa]?.[0]) || ''
    );
    setModalOpen(true);
  }

  function openEditModal(g: GenerusRecord) {
    setEditing(g);
    setFormNama(g.namaLengkap);
    setFormJK(g.jenisKelamin);
    setFormJenjang(g.jenjang);
    setFormDesa(g.desa);
    setFormKelompok(g.kelompok);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (saving || !formNama.trim() || !formDesa || !formKelompok) return;
    setSaving(true);
    const ok = editing
      ? await onUpdate({
          oldKey: editing.key,
          namaLengkap: formNama.trim(),
          jenisKelamin: formJK,
          jenjang: formJenjang,
          kelompok: formKelompok,
          desa: formDesa,
        })
      : await onAdd({
          namaLengkap: formNama.trim(),
          jenisKelamin: formJK,
          jenjang: formJenjang,
          kelompok: formKelompok,
          desa: formDesa,
        });
    setSaving(false);
    if (ok) {
      if (!editing) {
        setFormNama('');
      } else {
        setModalOpen(false);
      }
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    const ok = await onDelete(deleteTarget.key);
    setDeleting(false);
    if (ok) setDeleteTarget(null);
  }

  return (
    <div className="space-y-4 lg:space-y-6">
      <section className="rounded-xl lg:rounded-2xl border border-line bg-surface p-3.5 sm:p-4 lg:p-6 space-y-3.5 sm:space-y-4 lg:space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 lg:gap-4">
          <div>
            <h2 className="text-sm sm:text-base lg:text-lg font-bold text-ink">
              Data Generus
            </h2>
            <p className="text-[11px] lg:text-xs text-ink-muted mt-0.5">
              Urutan kolom: No · Nama Lengkap · Jenis Kelamin · Jenjang · Kelompok · Desa
            </p>
          </div>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-1.5 lg:gap-2 rounded-lg lg:rounded-xl bg-[#1c5280] hover:bg-[#153f64] dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs lg:text-sm font-semibold px-3 lg:px-4 py-2 lg:py-2.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Plus className="w-3.5 h-3.5 lg:w-4 lg:h-4" />
            <span>Tambah Generus</span>
          </button>
        </div>

        {/* Summary Strip: Totals by Selected Filter, Gender, and Jenjang */}
        <div className="space-y-2.5 lg:space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 lg:gap-3">
            <div className="rounded-lg lg:rounded-xl border border-line bg-inset/60 px-3 lg:px-4 py-2.5 lg:py-3.5 col-span-2 sm:col-span-1">
              <p className="text-[11px] lg:text-xs font-medium text-ink-muted">
                Total {filterJenjang === 'Semua' ? 'Semua Jenjang' : filterJenjang}
              </p>
              <p className="text-xl lg:text-2xl font-bold text-ink font-mono-num mt-0.5">
                {summary.total}
              </p>
              <p className="text-[10px] lg:text-[11px] text-ink-faint mt-0.5">
                {filterDesa !== 'Semua'
                  ? `${filterDesa}${filterKelompok !== 'Semua' ? ` · ${filterKelompok}` : ''}`
                  : 'Seluruh wilayah'}
              </p>
            </div>

            <div className="rounded-lg lg:rounded-xl border border-line bg-inset/60 px-3 lg:px-4 py-2.5 lg:py-3.5">
              <p className="text-[11px] lg:text-xs font-medium text-accent">Laki-laki</p>
              <div className="flex items-baseline gap-1.5 lg:gap-2 mt-0.5">
                <p className="text-xl lg:text-2xl font-bold text-ink font-mono-num">
                  {summary.laki}
                </p>
                <span className="text-[11px] lg:text-xs text-ink-muted font-mono-num">
                  ({summary.lakiPct}%)
                </span>
              </div>
              <p className="text-[10px] lg:text-[11px] text-ink-faint mt-0.5">
                Dari total pilihan jenjang
              </p>
            </div>

            <div className="rounded-lg lg:rounded-xl border border-line bg-inset/60 px-3 lg:px-4 py-2.5 lg:py-3.5">
              <p className="text-[11px] lg:text-xs font-medium text-rose-700 dark:text-rose-400">Perempuan</p>
              <div className="flex items-baseline gap-1.5 lg:gap-2 mt-0.5">
                <p className="text-xl lg:text-2xl font-bold text-ink font-mono-num">
                  {summary.perempuan}
                </p>
                <span className="text-[11px] lg:text-xs text-ink-muted font-mono-num">
                  ({summary.perempuanPct}%)
                </span>
              </div>
              <p className="text-[10px] lg:text-[11px] text-ink-faint mt-0.5">
                Dari total pilihan jenjang
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 lg:gap-2.5">
            {JENJANG_OPTIONS.map((j) => {
              const active = filterJenjang === j;
              return (
                <button
                  key={j}
                  type="button"
                  onClick={() => setFilterJenjang(active ? 'Semua' : j)}
                  className={`text-left rounded-lg lg:rounded-xl border px-3 lg:px-3.5 py-2 lg:py-2.5 transition-all active:scale-[0.98] ${
                    active
                      ? 'border-accent bg-[#1c5280]/[0.08] dark:bg-sky-500/12'
                      : 'border-line bg-canvas/70 hover:bg-hover'
                  }`}
                >
                  <p className={`text-[11px] lg:text-xs font-medium truncate ${active ? 'text-accent font-semibold' : 'text-ink-muted'}`}>
                    {j}
                  </p>
                  <p className="text-base lg:text-lg font-bold text-ink font-mono-num mt-0.5">
                    {summary.perJenjang[j]}
                  </p>
                </button>
              );
            })}
          </div>

          {summary.unrecognized.length > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Ditemukan nilai jenjang belum sesuai standar:{' '}
              {summary.unrecognized.map(([label, count]) => `${label} (${count})`).join(', ')}.
              Sesuaikan kolom Jenjang menjadi Pra Remaja, Remaja, Muda-Mudi, atau MT.
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 lg:gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 lg:w-4 lg:h-4 text-ink-faint absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama..."
              className="w-full rounded-lg lg:rounded-xl border border-line bg-inset pl-8 lg:pl-9 pr-3 py-1.5 lg:py-2 text-xs lg:text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent"
            />
          </div>

          <select
            value={filterJenjang}
            onChange={(e) => setFilterJenjang(e.target.value)}
            aria-label="Filter jenjang"
            className="rounded-lg lg:rounded-xl border border-line bg-inset px-2.5 lg:px-3 py-1.5 lg:py-2 text-xs lg:text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
          >
            <option value="Semua">Semua Jenjang</option>
            {JENJANG_OPTIONS.map((j) => (
              <option key={j} value={j}>{j}</option>
            ))}
          </select>

          <select
            value={filterDesa}
            onChange={(e) => {
              setFilterDesa(e.target.value);
              setFilterKelompok('Semua');
            }}
            aria-label="Filter desa"
            className="rounded-lg lg:rounded-xl border border-line bg-inset px-2.5 lg:px-3 py-1.5 lg:py-2 text-xs lg:text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
          >
            <option value="Semua">Semua Desa</option>
            {desaList.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>

          <select
            value={filterKelompok}
            disabled={filterDesa === 'Semua'}
            onChange={(e) => setFilterKelompok(e.target.value)}
            aria-label="Filter kelompok"
            className="rounded-lg lg:rounded-xl border border-line bg-inset px-2.5 lg:px-3 py-1.5 lg:py-2 text-xs lg:text-sm text-ink disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-accent"
          >
            <option value="Semua">Semua Kelompok</option>
            {filterKelompokList.map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
        </div>

        {/* Mobile Cards (phones) */}
        <div className="md:hidden divide-y divide-line-subtle -mx-3.5 px-3.5 border-y border-line">
          {filtered.length === 0 ? (
            <p className="py-8 text-center text-xs text-ink-muted">
              {generus.length === 0
                ? 'Belum ada data generus. Klik "Tambah Generus" untuk mulai menambahkan.'
                : 'Tidak ada data generus yang sesuai filter.'}
            </p>
          ) : (
            filtered.map((g, index) => (
              <div key={g.key} className="py-2.5 flex items-start justify-between gap-2.5">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[13px] font-semibold text-ink break-words">
                    <span className="font-mono-num text-[11px] text-ink-faint mr-1">
                      {index + 1}.
                    </span>
                    {g.namaLengkap}
                  </p>
                  <p className="text-[11px] text-ink-muted">
                    {g.jenisKelamin} · {g.jenjang}
                  </p>
                  <p className="text-[11px] text-ink-faint">
                    {g.kelompok} · {g.desa}
                  </p>
                </div>
                <div className="inline-flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditModal(g)}
                    aria-label={`Edit ${g.namaLengkap}`}
                    className="p-1.5 rounded-lg text-ink-muted hover:text-accent hover:bg-inset transition-colors"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(g)}
                    aria-label={`Hapus ${g.namaLengkap}`}
                    className="p-1.5 rounded-lg text-ink-muted hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Tablet / Laptop / Desktop Table */}
        <div className="hidden md:block overflow-x-auto -mx-4 lg:-mx-6 px-4 lg:px-6">
          <table className="w-full min-w-[680px] lg:min-w-[700px] text-left border-collapse text-xs lg:text-sm">
            <thead>
              <tr className="border-y border-line text-[11px] lg:text-xs font-semibold text-ink-muted">
                <th className="py-3 pr-3 w-12 text-center whitespace-nowrap">No</th>
                <th className="py-3 pr-4">Nama Lengkap</th>
                <th className="py-3 px-4 whitespace-nowrap">Jenis Kelamin</th>
                <th className="py-3 px-4 whitespace-nowrap">Jenjang</th>
                <th className="py-3 px-4 whitespace-nowrap">Kelompok</th>
                <th className="py-3 px-4 whitespace-nowrap">Desa</th>
                <th className="py-3 pl-4 text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-ink-muted">
                    {generus.length === 0
                      ? 'Belum ada data generus. Klik "Tambah Generus" untuk mulai menambahkan.'
                      : 'Tidak ada data generus yang sesuai filter.'}
                  </td>
                </tr>
              ) : (
                filtered.map((g, index) => (
                  <tr key={g.key} className="hover:bg-hover transition-colors">
                    <td className="py-3 pr-3 text-center font-mono-num text-xs text-ink-faint">
                      {index + 1}
                    </td>
                    <td className="py-3 pr-4 font-semibold text-ink">
                      {g.namaLengkap}
                    </td>
                    <td className="py-3 px-4 text-ink-muted whitespace-nowrap">
                      {g.jenisKelamin}
                    </td>
                    <td className="py-3 px-4 text-ink-muted whitespace-nowrap">
                      {g.jenjang}
                    </td>
                    <td className="py-3 px-4 text-ink-muted whitespace-nowrap">
                      {g.kelompok}
                    </td>
                    <td className="py-3 px-4 text-ink-muted whitespace-nowrap">
                      {g.desa}
                    </td>
                    <td className="py-3 pl-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(g)}
                          aria-label={`Edit ${g.namaLengkap}`}
                          className="p-2 rounded-lg text-ink-muted hover:text-accent hover:bg-inset transition-colors"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(g)}
                          aria-label={`Hapus ${g.namaLengkap}`}
                          className="p-2 rounded-lg text-ink-muted hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <p className="text-xs text-ink-muted font-mono-num">
          Menampilkan {filtered.length} dari {generus.length} generus
        </p>
      </section>

      {/* Modal Add / Edit Generus */}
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
                {editing ? 'Edit Data Generus' : 'Tambah Generus'}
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
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={formNama}
                  onChange={(e) => setFormNama(e.target.value)}
                  placeholder="Nama lengkap generus"
                  autoFocus
                  className="w-full rounded-xl border border-line bg-inset px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink-muted mb-1.5">
                    Jenis Kelamin
                  </label>
                  <select
                    value={formJK}
                    onChange={(e) => setFormJK(e.target.value as JenisKelamin)}
                    className="w-full rounded-xl border border-line bg-inset px-3 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                  >
                    {JENIS_KELAMIN_OPTIONS.map((jk) => (
                      <option key={jk} value={jk}>{jk}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink-muted mb-1.5">
                    Jenjang
                  </label>
                  <select
                    value={formJenjang}
                    onChange={(e) => setFormJenjang(e.target.value as Jenjang)}
                    className="w-full rounded-xl border border-line bg-inset px-3 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                  >
                    {JENJANG_OPTIONS.map((j) => (
                      <option key={j} value={j}>{j}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-ink-muted mb-1.5">
                    Desa
                  </label>
                  <select
                    required
                    value={formDesa}
                    onChange={(e) => {
                      const nextDesa = e.target.value;
                      setFormDesa(nextDesa);
                      setFormKelompok((nextDesa && masterWilayah[nextDesa]?.[0]) || '');
                    }}
                    className="w-full rounded-xl border border-line bg-inset px-3 py-2.5 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
                  >
                    <option value="">-- Pilih --</option>
                    {desaList.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-ink-muted mb-1.5">
                    Kelompok
                  </label>
                  <select
                    required
                    disabled={!formDesa}
                    value={formKelompok}
                    onChange={(e) => setFormKelompok(e.target.value)}
                    className="w-full rounded-xl border border-line bg-inset px-3 py-2.5 text-sm text-ink disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-accent"
                  >
                    <option value="">-- Pilih --</option>
                    {formKelompokList.map((k) => (
                      <option key={k} value={k}>{k}</option>
                    ))}
                  </select>
                </div>
              </div>

              {!editing && (
                <p className="text-xs text-ink-muted">
                  Setelah tersimpan, dialog tetap terbuka agar memudahkan input beberapa nama sekaligus.
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-line text-xs font-semibold text-ink-muted hover:text-ink hover:bg-hover"
                >
                  Tutup
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-[#1c5280] hover:bg-[#153f64] dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : editing ? 'Simpan Perubahan' : 'Tambah'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Data Generus"
        description={`Hapus "${deleteTarget?.namaLengkap}" dari kelompok ${deleteTarget?.kelompok} (${deleteTarget?.desa})?`}
        confirmLabel="Hapus"
        danger
        busy={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
