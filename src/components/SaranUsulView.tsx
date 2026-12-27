import { useState, type FormEvent } from 'react';
import { Send } from 'lucide-react';
import { SARAN_KATEGORI_OPTIONS, type MasterWilayahMap } from '../types';

interface SaranUsulViewProps {
  masterWilayah: MasterWilayahMap;
  defaultDesa: string;
  defaultKelompok: string;
  onSubmitSaran: (payload: {
    pengirim: string;
    desa: string;
    kelompok: string;
    kategori: string;
    pesan: string;
  }) => Promise<boolean>;
}

export function SaranUsulView({
  masterWilayah,
  defaultDesa,
  defaultKelompok,
  onSubmitSaran,
}: SaranUsulViewProps) {
  const [pengirim, setPengirim] = useState('');
  const [desa, setDesa] = useState(defaultDesa);
  const [kelompok, setKelompok] = useState(defaultKelompok);
  const [kategori, setKategori] = useState<string>(SARAN_KATEGORI_OPTIONS[0]);
  const [pesan, setPesan] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const desaList = Object.keys(masterWilayah).sort();
  const kelompokList = desa && Array.isArray(masterWilayah[desa]) ? masterWilayah[desa] : [];

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting || pesan.trim().length < 5) return;
    setSubmitting(true);
    const ok = await onSubmitSaran({
      pengirim: pengirim.trim(),
      desa,
      kelompok,
      kategori,
      pesan: pesan.trim(),
    });
    setSubmitting(false);
    if (ok) {
      setPengirim('');
      setPesan('');
    }
  }

  return (
    <div className="max-w-2xl mx-auto">
      <section className="rounded-xl lg:rounded-2xl border border-line bg-surface p-4 sm:p-5 lg:p-8">
        <div className="pb-3.5 sm:pb-4 lg:pb-5 mb-4 lg:mb-6 border-b border-line-subtle">
          <h2 className="text-base sm:text-lg lg:text-xl font-bold text-ink">
            Saran & Usul
          </h2>
          <p className="text-xs lg:text-sm text-ink-muted mt-0.5 lg:mt-1">
            Sampaikan masukan untuk kelancaran kegiatan dan pembinaan generus Daerah Karanganyar Barat.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5 lg:space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:gap-4">
            <div>
              <label
                htmlFor="saran-pengirim"
                className="block text-[11px] lg:text-xs font-semibold text-ink-muted mb-1 lg:mb-1.5"
              >
                Nama Pengirim (opsional)
              </label>
              <input
                id="saran-pengirim"
                type="text"
                maxLength={100}
                value={pengirim}
                onChange={(e) => setPengirim(e.target.value)}
                placeholder="Boleh dikosongkan (Anonim)"
                className="w-full rounded-lg lg:rounded-xl border border-line bg-inset px-3 lg:px-3.5 py-2 lg:py-2.5 text-xs sm:text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>

            <div>
              <label
                htmlFor="saran-kategori"
                className="block text-[11px] lg:text-xs font-semibold text-ink-muted mb-1 lg:mb-1.5"
              >
                Kategori
              </label>
              <select
                id="saran-kategori"
                value={kategori}
                onChange={(e) => setKategori(e.target.value)}
                className="w-full rounded-lg lg:rounded-xl border border-line bg-inset px-3 lg:px-3.5 py-2 lg:py-2.5 text-xs sm:text-sm font-medium text-ink focus:outline-none focus:ring-2 focus:ring-accent"
              >
                {SARAN_KATEGORI_OPTIONS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:gap-4">
            <div>
              <label
                htmlFor="saran-desa"
                className="block text-[11px] lg:text-xs font-semibold text-ink-muted mb-1 lg:mb-1.5"
              >
                Desa (opsional)
              </label>
              <select
                id="saran-desa"
                value={desa}
                onChange={(e) => {
                  setDesa(e.target.value);
                  setKelompok('');
                }}
                className="w-full rounded-lg lg:rounded-xl border border-line bg-inset px-3 lg:px-3.5 py-2 lg:py-2.5 text-xs sm:text-sm font-medium text-ink focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <option value="">-- Tidak dipilih --</option>
                {desaList.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="saran-kelompok"
                className="block text-[11px] lg:text-xs font-semibold text-ink-muted mb-1 lg:mb-1.5"
              >
                Kelompok (opsional)
              </label>
              <select
                id="saran-kelompok"
                value={kelompok}
                disabled={!desa}
                onChange={(e) => setKelompok(e.target.value)}
                className="w-full rounded-lg lg:rounded-xl border border-line bg-inset px-3 lg:px-3.5 py-2 lg:py-2.5 text-xs sm:text-sm font-medium text-ink disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <option value="">-- Tidak dipilih --</option>
                {kelompokList.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1 lg:mb-1.5">
              <label
                htmlFor="saran-pesan"
                className="block text-[11px] lg:text-xs font-semibold text-ink-muted"
              >
                Isi Saran & Usul
              </label>
              <span className="text-[11px] lg:text-xs text-ink-faint font-mono-num">{pesan.length}/800</span>
            </div>
            <textarea
              id="saran-pesan"
              rows={4}
              maxLength={800}
              required
              minLength={5}
              value={pesan}
              onChange={(e) => setPesan(e.target.value)}
              placeholder="Tuliskan saran atau usulan secara jelas dan sopan..."
              className="w-full rounded-lg lg:rounded-xl border border-line bg-inset px-3 lg:px-3.5 py-2.5 lg:py-3 text-xs sm:text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-accent resize-none"
            />
          </div>

          <div className="flex justify-end pt-1">
            <button
              type="submit"
              disabled={submitting || pesan.trim().length < 5}
              className="inline-flex items-center gap-1.5 lg:gap-2 rounded-lg lg:rounded-xl bg-[#1c5280] hover:bg-[#153f64] dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-xs lg:text-sm font-semibold px-4 lg:px-5 py-2 lg:py-2.5 transition-colors disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5 lg:w-4 lg:h-4" />
              <span>{submitting ? 'Mengirim...' : 'Kirim Saran'}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
