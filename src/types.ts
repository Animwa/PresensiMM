export type JenisKelamin = 'Laki-laki' | 'Perempuan';
export type Jenjang = 'Pra Remaja' | 'Remaja' | 'Muda-Mudi' | 'MT';
export type PresensiStatus = 'Hadir' | 'Izin' | 'Alfa';
export type ThemeMode = 'light' | 'dark';

export const JENIS_KELAMIN_OPTIONS: JenisKelamin[] = ['Laki-laki', 'Perempuan'];
export const JENJANG_OPTIONS: Jenjang[] = ['Pra Remaja', 'Remaja', 'Muda-Mudi', 'MT'];
export const SARAN_KATEGORI_OPTIONS = ['Kegiatan', 'Presensi', 'Fasilitas', 'Pengurus', 'Lainnya'] as const;

export interface GenerusRecord {
  key: string; // normalized unique key: nama||kelompok||desa
  rowIndex?: number;
  namaLengkap: string;
  jenisKelamin: JenisKelamin;
  jenjang: Jenjang;
  kelompok: string;
  desa: string;
}

export interface ActivityRecord {
  id: string;
  nama: string;
  tanggal: string; // YYYY-MM-DD (Asia/Jakarta)
  tanggalLabel: string; // Senin, 12 Januari 2026
  mulai: string; // HH:mm
  selesai: string; // HH:mm
  tempat: string;
  jenjangTarget: string[]; // empty or ['Semua'] means all jenjang
}

export interface ActivitySummaryCount {
  kegiatanId: string;
  totalGenerus: number;
  sudahDiisi: number;
  belumDiisi: number;
  hadir?: number;
  izin?: number;
  alfa?: number;
}

export interface KelompokSummaryCount {
  kegiatanId: string;
  desa: string;
  kelompok: string;
  totalGenerus: number;
  hadir: number;
  izin: number;
  alfa: number;
  belumDiisi: number;
}

export interface PresensiDetailRecord {
  id: string;
  kegiatanId: string;
  namaLengkap: string;
  jenisKelamin: JenisKelamin;
  jenjang: Jenjang;
  kelompok: string;
  desa: string;
  status: PresensiStatus;
  alasan: string;
  timestamp: string;
}

export interface SaranUsulRecord {
  id: string;
  pengirim: string;
  kelompok: string;
  desa: string;
  kategori: string;
  pesan: string;
  timestamp: string;
}

export interface MasterWilayahMap {
  [desa: string]: string[];
}

export interface AuthStatusResponse {
  success: boolean;
  mode: 'gas-proxy' | 'standalone';
  setupRequired: boolean;
  accessConfigured: boolean;
  adminConfigured: boolean;
}

export interface AllDataPayload {
  activities: ActivityRecord[];
  masterWilayah: MasterWilayahMap;
  generus: GenerusRecord[];
  markedKeys: string[]; // anonymous: kegiatanId||nama||kelompok||desa (Hadir/Izin — removed from Beranda)
  alfaKeys?: string[]; // anonymous: kegiatanId||nama||kelompok||desa (Alfa — stays visible & restorable)
  summaryCounts: ActivitySummaryCount[];
  kelompokCounts?: KelompokSummaryCount[]; // aggregate-only counts per (kegiatan, desa, kelompok)
}

export interface AdminRiwayatPayload {
  riwayat: PresensiDetailRecord[];
  saranUsul: SaranUsulRecord[];
}

export interface SystemDiagnostics {
  mode: 'gas-proxy' | 'standalone';
  accessPinConfigured: boolean;
  adminPinConfigured: boolean;
  totalDesa: number;
  totalKelompok: number;
  totalGenerus: number;
  totalKegiatan: number;
  totalPresensi: number;
  totalSaran: number;
  accessLockActive: boolean;
  adminLockActive: boolean;
}

export interface ApiResponse<T = unknown> {
  success: boolean;
  code?: 'ACCESS_REQUIRED' | 'UNAUTHORIZED' | 'SETUP_REQUIRED' | 'LOCKED_OUT' | 'VALIDATION_ERROR' | 'SERVER_ERROR' | 'CONFIG_ERROR';
  message?: string;
  data?: T;
  isValid?: boolean;
  token?: string;
  remainingAttempts?: number;
  lockoutSeconds?: number;
  expiresInSeconds?: number;
  id?: string;
  key?: string;
  duplicate?: boolean;
}

export function normalizeKeyPart(val: string): string {
  return String(val || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function normalizeGenderCanonical(val: unknown): JenisKelamin | null {
  const k = normalizeKeyPart(String(val ?? '')).replace(/[-–—_/.,()]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (['l', 'lk', 'laki laki', 'putra', 'pria', 'male', 'ikhwan', 'co'].includes(k)) return 'Laki-laki';
  if (['p', 'pr', 'perempuan', 'putri', 'wanita', 'female', 'akhwat', 'ce'].includes(k)) return 'Perempuan';
  return null;
}

export function normalizeJenjangCanonical(val: unknown): Jenjang | null {
  const raw = normalizeKeyPart(String(val ?? ''));
  if (!raw) return null;
  const k = raw
    .replace(/[-–—_/&.,()]+/g, ' ')
    .replace(/\bdan\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!k) return null;

  // Check Pra Remaja BEFORE Remaja so "pra remaja" never matches "remaja"
  if (
    ['pra remaja', 'praremaja', 'pr', 'p r', 'smp', 'tsanawiyah'].includes(k) ||
    k.startsWith('pra remaja ') ||
    k.startsWith('praremaja ')
  ) {
    return 'Pra Remaja';
  }

  // Check Muda-Mudi (all spacing, hyphen, slash, abbreviation, and legacy aliases)
  if (
    [
      'muda mudi',
      'mudamudi',
      'mm',
      'm m',
      'pra nikah',
      'pranikah',
      'pn',
      'p n',
      'usia nikah',
      'dewasa muda',
      'remaja akhir',
      'kuliah',
      'mandiri',
    ].includes(k) ||
    k.includes('muda mudi') ||
    k.includes('mudamudi') ||
    k.includes('pra nikah') ||
    k.includes('pranikah') ||
    k.includes('usia nikah') ||
    k.includes('dewasa muda') ||
    k.includes('remaja akhir')
  ) {
    return 'Muda-Mudi';
  }

  // Check MT (Mubaligh / Mubalighot / Mubaligh Tugasan / MT/MS)
  if (
    [
      'mt',
      'm t',
      'mt ms',
      'ms',
      'mubaligh',
      'mubalighot',
      'mubalighah',
      'muballigh',
      'muballighot',
      'mubaligh tugasan',
      'mubaligh mubalighot',
      'muballigh muballighot',
      'mubalig',
      'mubaligot',
    ].includes(k) ||
    k.startsWith('mt ') ||
    k.startsWith('m t ') ||
    k.includes('mubalig') ||
    k.includes('muballig')
  ) {
    return 'MT';
  }

  // Check Remaja
  if (
    ['remaja', 'rmj', 'rm', 'sma', 'smk', 'ma', 'aliyah'].includes(k) ||
    k.startsWith('remaja ')
  ) {
    return 'Remaja';
  }

  return null;
}

export function parseJenjangTargetList(raw: unknown): string[] {
  const arr: unknown[] = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,;\n|]+/)
      : [];
  const cleaned = arr
    .map((j) => {
      const s = String(j ?? '').trim();
      if (!s) return '';
      if (normalizeKeyPart(s) === 'semua' || normalizeKeyPart(s) === 'semua jenjang' || normalizeKeyPart(s) === 'all') {
        return 'Semua';
      }
      return normalizeJenjangCanonical(s) || s;
    })
    .filter(Boolean);
  return cleaned.length > 0 ? Array.from(new Set(cleaned)) : ['Semua'];
}

export function makeGenerusKey(namaLengkap: string, kelompok: string, desa: string): string {
  return `${normalizeKeyPart(namaLengkap)}||${normalizeKeyPart(kelompok)}||${normalizeKeyPart(desa)}`;
}

export function makeMarkedKey(kegiatanId: string, namaLengkap: string, kelompok: string, desa: string): string {
  return `${String(kegiatanId || '').trim()}||${makeGenerusKey(namaLengkap, kelompok, desa)}`;
}

export function normalizeMarkedKey(raw: string): string {
  const parts = String(raw || '').split('||');
  if (parts.length !== 4) return String(raw || '').trim();
  return makeMarkedKey(parts[0], parts[1], parts[2], parts[3]);
}

export function activityAppliesToJenjang(activity: ActivityRecord, jenjang: string): boolean {
  const targets = parseJenjangTargetList(activity.jenjangTarget);
  if (targets.some((j) => normalizeKeyPart(j) === 'semua')) return true;
  const targetCanonical = normalizeJenjangCanonical(jenjang);
  const targetNorm = normalizeKeyPart(jenjang);
  return targets.some((j) => {
    const jCanonical = normalizeJenjangCanonical(j);
    if (targetCanonical && jCanonical) return jCanonical === targetCanonical;
    return normalizeKeyPart(j) === targetNorm;
  });
}

export function formatTanggalIndonesiaClient(dateStr: string): string {
  const clean = String(dateStr || '').trim();
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return clean;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (Number.isNaN(dt.getTime())) return clean;
  const namaHari = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const namaBulan = [
    '', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];
  return `${namaHari[dt.getUTCDay()]}, ${day} ${namaBulan[month]} ${year}`;
}

export function getJakartaNow(dateObj = new Date()): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dateObj);
  const get = (t: string, fallback: string) => parts.find((p) => p.type === t)?.value || fallback;
  const hhRaw = get('hour', '00');
  const hh = hhRaw === '24' ? '00' : hhRaw;
  return {
    date: `${get('year', '2026')}-${get('month', '01')}-${get('day', '01')}`,
    time: `${hh}:${get('minute', '00')}`,
  };
}

export function normalizeHHmmClient(val: string): string {
  const s = String(val || '').trim();
  const m = s.match(/(\d{1,2})[:.](\d{2})/);
  if (!m) return '';
  const hh = Math.min(23, Math.max(0, Number(m[1])));
  const mm = Math.min(59, Math.max(0, Number(m[2])));
  if (!Number.isFinite(hh) || !Number.isFinite(mm)) return '';
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export type ActivityTimeStatus = 'berlangsung' | 'mendatang' | 'selesai';

export type ActivityFilterBucket = 'aktif' | 'selesai';

/**
 * Aktif: belum tanggal kegiatan (tanggal > hari ini) ATAU sampai hari H (tanggal === hari ini).
 * Selesai: sudah lewat hari H (tanggal < hari ini).
 */
export function getActivityBucket(activity: ActivityRecord, nowObj = new Date()): ActivityFilterBucket {
  const { date: today } = getJakartaNow(nowObj);
  const actDateMatch = String(activity.tanggal || '').trim().match(/^(\d{4}-\d{2}-\d{2})/);
  const actDate = actDateMatch ? actDateMatch[1] : '';
  if (!actDate) return 'aktif';
  return actDate < today ? 'selesai' : 'aktif';
}

export function getActivityDateParts(dateStr: string): {
  dayName: string;
  day: string;
  monthNumber: string;
  monthName: string;
  year: string;
  ddmmyyyy: string;
} | null {
  const clean = String(dateStr || '').trim();
  const match = clean.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (Number.isNaN(dt.getTime())) return null;
  const namaHari = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const namaBulan = [
    '', 'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
  ];
  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  return {
    dayName: namaHari[dt.getUTCDay()],
    day: dd,
    monthNumber: mm,
    monthName: namaBulan[month],
    year: String(year),
    ddmmyyyy: `${dd} - ${mm} - ${year}`,
  };
}

export function getActivityTimeStatus(activity: ActivityRecord, nowObj = new Date()): ActivityTimeStatus {
  const { date: today, time: nowTime } = getJakartaNow(nowObj);
  const actDateMatch = String(activity.tanggal || '').trim().match(/^(\d{4}-\d{2}-\d{2})/);
  const actDate = actDateMatch ? actDateMatch[1] : '';
  if (!actDate) return 'mendatang';
  if (actDate > today) return 'mendatang';
  if (actDate < today) return 'selesai';

  const mulai = normalizeHHmmClient(activity.mulai);
  const selesai = normalizeHHmmClient(activity.selesai);
  if (mulai && selesai) {
    if (nowTime < mulai) return 'mendatang';
    if (nowTime > selesai) return 'selesai';
    return 'berlangsung';
  }
  if (mulai) {
    return nowTime < mulai ? 'mendatang' : 'berlangsung';
  }
  if (selesai) {
    return nowTime > selesai ? 'selesai' : 'berlangsung';
  }
  return 'berlangsung';
}
