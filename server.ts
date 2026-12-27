import crypto from 'node:crypto';
import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const ACCESS_TTL_SEC = 7200; // 2 jam sliding TTL
const ADMIN_TTL_SEC = 3600; // 1 jam sliding TTL
const ACCESS_MAX_ATTEMPTS = 3;
const ADMIN_MAX_ATTEMPTS = 3;
const LOCKOUT_SEC = 3600; // 1 jam

const GAS_WEBAPP_URL = String(process.env.GAS_WEBAPP_URL || '').trim();

function isTrustedGasExecUrl(raw: string): boolean {
  try {
    const parsed = new URL(String(raw || '').trim());
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      /^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(parsed.pathname)
    );
  } catch {
    return false;
  }
}

const USE_GAS_PROXY = isTrustedGasExecUrl(GAS_WEBAPP_URL);

// Real organizational wilayah structure imported from the user's KMM Code.gs
const DEFAULT_MASTER_WILAYAH: Record<string, string[]> = {
  Banjarharjo: [
    'Mojotelu Timur', 'Mojotelu Barat', 'Babatok Selatan', 'Babatok Utara',
    'Manggal Barat', 'Manggal Utara', 'Manggal Timur', 'Mirukun',
    'Karangmanis', 'Sumberan', 'Jatiarum',
  ],
  Kaling: [
    'Sarirejo', 'Alastuwo', 'Ngemplak', 'Kaling', 'Kauman', 'Celengan',
    'Gulunan', 'Pandeyan', 'Suruh 1', 'Suruh 2', 'Kalijirak',
  ],
  Karangmojo: [
    'Karangmojo Timur', 'Karangmojo Barat', 'Karangmojo Utara', 'Jongkang',
    'Ngamban Timur', 'Ngamban Barat', 'Sawahan', 'Tegalarum',
    'Kodokan', 'Kranggan', 'Jetis', 'Dawan',
  ],
  Jaten: [
    'Celep', 'Bulu Utara', 'Bulu Selatan 1', 'Bulu Selatan 2', 'Jatimalang',
    'Sapen', 'Ngiri Barat', 'Ngiri Timur', 'Ngiri Utara', 'Karangsono',
    'Jumok 1', 'Jumok 2',
  ],
};

// ===== Sanitization & Normalization Helpers =====
function cleanText(val: unknown, maxLen: number): string {
  if (val === null || val === undefined) return '';
  let s = String(val).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  s = s.replace(/\s+/g, ' ');
  if (s.length > maxLen) s = s.slice(0, maxLen);
  return s;
}

function cleanTitle(val: unknown, maxLen: number): string {
  return cleanText(val, maxLen).replace(/^[:;\-–—•·\s]+/, '').trim();
}

function neutralizeFormulaPrefix(val: string): string {
  return val.replace(/^'+/, '').trim();
}

function normKey(val: unknown): string {
  return cleanText(val, 200).toLowerCase();
}

function normalizeGender(val: unknown): 'Laki-laki' | 'Perempuan' | null {
  const k = normKey(val).replace(/[-–—_/.,()]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (['l', 'lk', 'laki laki', 'putra', 'pria', 'male', 'ikhwan', 'co'].includes(k)) return 'Laki-laki';
  if (['p', 'pr', 'perempuan', 'putri', 'wanita', 'female', 'akhwat', 'ce'].includes(k)) return 'Perempuan';
  return null;
}

function normalizeJenjang(val: unknown): 'Pra Remaja' | 'Remaja' | 'Muda-Mudi' | 'MT' | null {
  const k = normKey(val)
    .replace(/[-–—_/&.,()]+/g, ' ')
    .replace(/\bdan\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!k) return null;
  if (
    ['pra remaja', 'praremaja', 'pr', 'p r', 'smp', 'tsanawiyah'].includes(k) ||
    k.startsWith('pra remaja ') ||
    k.startsWith('praremaja ')
  ) {
    return 'Pra Remaja';
  }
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
  if (['remaja', 'rmj', 'rm', 'sma', 'smk', 'ma', 'aliyah'].includes(k) || k.startsWith('remaja ')) {
    return 'Remaja';
  }
  return null;
}

function parseJenjangTargets(raw: unknown): string[] {
  const arr: unknown[] = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,;\n|]+/)
      : [];
  const parsed = arr
    .map((j): string | null => {
      const k = normKey(j);
      if (!k) return null;
      if (k === 'semua' || k === 'semua jenjang' || k === 'all') return 'Semua';
      return normalizeJenjang(j);
    })
    .filter((j): j is string => Boolean(j));
  return parsed.length > 0 ? Array.from(new Set(parsed)) : ['Semua'];
}

function normalizeTimeHHmm(val: unknown): string {
  const s = cleanText(val, 40);
  if (!s) return '';
  const match = s.match(/(\d{1,2})[:.](\d{2})/);
  if (match) {
    const hh = Math.min(23, Math.max(0, Number(match[1])));
    const mm = Math.min(59, Math.max(0, Number(match[2])));
    if (Number.isFinite(hh) && Number.isFinite(mm)) {
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
  }
  return '';
}

function getJakartaDateString(dateObj = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(dateObj);
  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

function getJakartaTimestamp(dateObj = new Date()): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(dateObj) + ' WIB';
}

function formatTanggalIndonesia(dateStr: string): string {
  const clean = cleanText(dateStr, 40);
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

// ===== Cryptographic SHA-256 + Random Salt + Constant-Time Compare =====
function hashPinWithSalt(pin: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${pin}`, 'utf8').digest('base64');
}

function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  const len = Math.max(bufA.length, bufB.length, 1);
  const paddedA = Buffer.alloc(len);
  const paddedB = Buffer.alloc(len);
  bufA.copy(paddedA);
  bufB.copy(paddedB);
  const eq = crypto.timingSafeEqual(paddedA, paddedB);
  return eq && bufA.length === bufB.length;
}

interface CredPair {
  salt: string;
  hash: string;
}

interface SessionEntry {
  expiresAt: number;
}

interface LockState {
  failCount: number;
  lockedUntil: number;
}

// Env credentials override any claimed first-run hashes
let claimedAccessCred: CredPair | null = null;
let claimedAdminCred: CredPair | null = null;

function getAccessCred(): CredPair | null {
  const envSalt = cleanText(process.env.ACCESS_PIN_SALT, 128);
  const envHash = cleanText(process.env.ACCESS_PIN_HASH, 128);
  if (envSalt && envHash) return { salt: envSalt, hash: envHash };
  return claimedAccessCred;
}

function getAdminCred(): CredPair | null {
  const envSalt = cleanText(process.env.ADMIN_PIN_SALT, 128);
  const envHash = cleanText(process.env.ADMIN_PIN_HASH, 128);
  if (envSalt && envHash) return { salt: envSalt, hash: envHash };
  return claimedAdminCred;
}

const accessSessions = new Map<string, SessionEntry>();
const adminSessions = new Map<string, SessionEntry>();
const accessLock: LockState = { failCount: 0, lockedUntil: 0 };
const adminLock: LockState = { failCount: 0, lockedUntil: 0 };

function makeToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

function verifyAndSlideToken(map: Map<string, SessionEntry>, token: string, ttlSec: number): boolean {
  if (!token || token.length < 32) return false;
  const entry = map.get(token);
  if (!entry) return false;
  const now = Date.now();
  if (now > entry.expiresAt) {
    map.delete(token);
    return false;
  }
  entry.expiresAt = now + ttlSec * 1000;
  return true;
}

function checkLockout(lock: LockState): { locked: boolean; secondsLeft: number } {
  const now = Date.now();
  if (lock.lockedUntil > now) {
    return { locked: true, secondsLeft: Math.ceil((lock.lockedUntil - now) / 1000) };
  }
  if (lock.lockedUntil > 0 && now >= lock.lockedUntil) {
    lock.failCount = 0;
    lock.lockedUntil = 0;
  }
  return { locked: false, secondsLeft: 0 };
}

function recordFailedAttempt(lock: LockState, maxAttempts: number): { locked: boolean; remaining: number; secondsLeft: number } {
  lock.failCount += 1;
  if (lock.failCount >= maxAttempts) {
    lock.lockedUntil = Date.now() + LOCKOUT_SEC * 1000;
    return { locked: true, remaining: 0, secondsLeft: LOCKOUT_SEC };
  }
  return { locked: false, remaining: maxAttempts - lock.failCount, secondsLeft: 0 };
}

// ===== In-Memory Store (Standalone Preview Mode Only) =====
interface StoredGenerus {
  key: string;
  namaLengkap: string;
  jenisKelamin: 'Laki-laki' | 'Perempuan';
  jenjang: 'Pra Remaja' | 'Remaja' | 'Muda-Mudi' | 'MT';
  kelompok: string;
  desa: string;
}

interface StoredActivity {
  id: string;
  nama: string;
  tanggal: string;
  tanggalLabel: string;
  mulai: string;
  selesai: string;
  tempat: string;
  jenjangTarget: string[];
  timestamp: string;
}

interface StoredPresensi {
  id: string;
  kegiatanId: string;
  namaLengkap: string;
  jenisKelamin: 'Laki-laki' | 'Perempuan';
  jenjang: 'Pra Remaja' | 'Remaja' | 'Muda-Mudi' | 'MT';
  kelompok: string;
  desa: string;
  status: 'Hadir' | 'Izin' | 'Alfa';
  alasan: string;
  timestamp: string;
}

interface StoredSaran {
  id: string;
  pengirim: string;
  kelompok: string;
  desa: string;
  kategori: string;
  pesan: string;
  timestamp: string;
}

const masterWilayah: Record<string, string[]> = DEFAULT_MASTER_WILAYAH;
const generusStore: StoredGenerus[] = [];
const activityStore: StoredActivity[] = [];
const presensiStore: StoredPresensi[] = [];
const saranStore: StoredSaran[] = [];

// Simple mutex for atomic writes (mirrors Apps Script LockService)
let writeChain: Promise<unknown> = Promise.resolve();
function withWriteLock<T>(fn: () => T): Promise<T> {
  const next = writeChain.then(fn, fn);
  writeChain = next.then(() => undefined, () => undefined);
  return next;
}

function makeGenerusKey(nama: string, kelompok: string, desa: string): string {
  return `${normKey(nama)}||${normKey(kelompok)}||${normKey(desa)}`;
}

function makeMarkedKey(kegiatanId: string, nama: string, kelompok: string, desa: string): string {
  return `${cleanText(kegiatanId, 80)}||${makeGenerusKey(nama, kelompok, desa)}`;
}

function findCanonicalWilayah(desa: string, kelompok: string): { desa: string; kelompok: string } | null {
  const desaNorm = normKey(desa);
  const kelompokNorm = normKey(kelompok);
  if (!desaNorm || !kelompokNorm) return null;
  for (const [dName, kList] of Object.entries(masterWilayah)) {
    if (normKey(dName) === desaNorm) {
      const foundKel = kList.find((k) => normKey(k) === kelompokNorm);
      if (foundKel) return { desa: dName, kelompok: foundKel };
    }
  }
  return null;
}

function isValidWilayah(desa: string, kelompok: string): boolean {
  return Boolean(findCanonicalWilayah(desa, kelompok));
}

function activityAppliesToJenjang(act: StoredActivity, jenjang: string): boolean {
  if (!act.jenjangTarget || act.jenjangTarget.length === 0) return true;
  if (act.jenjangTarget.some((j) => normKey(j) === 'semua')) return true;
  const targetCanonical = normalizeJenjang(jenjang);
  const targetNorm = normKey(jenjang);
  return act.jenjangTarget.some((j) => {
    const jCanonical = normalizeJenjang(j);
    if (targetCanonical && jCanonical) return jCanonical === targetCanonical;
    return normKey(j) === targetNorm;
  });
}

function buildAllDataPayload() {
  const markedKeys: string[] = [];
  const alfaKeys: string[] = [];
  const filledSet = new Set<string>();
  const statusByKey = new Map<string, StoredPresensi['status']>();

  for (const p of presensiStore) {
    const mk = makeMarkedKey(p.kegiatanId, p.namaLengkap, p.kelompok, p.desa);
    if (!filledSet.has(mk)) {
      filledSet.add(mk);
      statusByKey.set(mk, p.status);
      if (p.status === 'Alfa') {
        alfaKeys.push(mk);
      } else {
        markedKeys.push(mk);
      }
    }
  }

  const kelompokCounts: Array<{
    kegiatanId: string;
    desa: string;
    kelompok: string;
    totalGenerus: number;
    hadir: number;
    izin: number;
    alfa: number;
    belumDiisi: number;
  }> = [];

  const summaryCounts = activityStore.map((act) => {
    const eligible = generusStore.filter((g) => activityAppliesToJenjang(act, g.jenjang));
    let hadir = 0;
    let izin = 0;
    let alfa = 0;

    const perKelMap = new Map<
      string,
      { desa: string; kelompok: string; totalGenerus: number; hadir: number; izin: number; alfa: number }
    >();

    for (const g of eligible) {
      const desaNorm = normKey(g.desa);
      const kelNorm = normKey(g.kelompok);
      const groupKey = `${desaNorm}||${kelNorm}`;
      let entry = perKelMap.get(groupKey);
      if (!entry) {
        entry = { desa: g.desa, kelompok: g.kelompok, totalGenerus: 0, hadir: 0, izin: 0, alfa: 0 };
        perKelMap.set(groupKey, entry);
      }
      entry.totalGenerus += 1;

      const st = statusByKey.get(makeMarkedKey(act.id, g.namaLengkap, g.kelompok, g.desa));
      if (st === 'Hadir') {
        hadir += 1;
        entry.hadir += 1;
      } else if (st === 'Izin') {
        izin += 1;
        entry.izin += 1;
      } else if (st === 'Alfa') {
        alfa += 1;
        entry.alfa += 1;
      }
    }

    for (const entry of perKelMap.values()) {
      const filled = entry.hadir + entry.izin + entry.alfa;
      kelompokCounts.push({
        kegiatanId: act.id,
        desa: entry.desa,
        kelompok: entry.kelompok,
        totalGenerus: entry.totalGenerus,
        hadir: entry.hadir,
        izin: entry.izin,
        alfa: entry.alfa,
        belumDiisi: Math.max(0, entry.totalGenerus - filled),
      });
    }

    const sudah = hadir + izin + alfa;
    return {
      kegiatanId: act.id,
      totalGenerus: eligible.length,
      sudahDiisi: sudah,
      belumDiisi: Math.max(0, eligible.length - sudah),
      hadir,
      izin,
      alfa,
    };
  });

  return {
    activities: activityStore.map(({ timestamp: _ts, ...rest }) => rest),
    masterWilayah,
    generus: generusStore.slice(),
    markedKeys, // anonymous Hadir/Izin keys only
    alfaKeys, // anonymous Alfa keys (stay visible & restorable on Beranda)
    summaryCounts,
    kelompokCounts, // aggregate-only counts per (kegiatan, desa, kelompok)
  };
}

async function handleStandaloneAction(
  body: Record<string, unknown>
): Promise<{ status: number; json: Record<string, unknown> }> {
  const action = cleanText(body.action, 60);
  const accessToken = cleanText(body.accessToken, 128);
  const adminToken = cleanText(body.adminToken, 128);

  if (action === 'getAuthStatus') {
    const accessCfg = Boolean(getAccessCred());
    const adminCfg = Boolean(getAdminCred());
    return {
      status: 200,
      json: {
        success: true,
        data: {
          mode: 'standalone',
          setupRequired: !accessCfg || !adminCfg,
          accessConfigured: accessCfg,
          adminConfigured: adminCfg,
        },
      },
    };
  }

  if (action === 'setupInitialPins') {
    return withWriteLock(() => {
      if (getAccessCred() && getAdminCred()) {
        return {
          status: 403,
          json: {
            success: false,
            code: 'UNAUTHORIZED',
            message: 'Kedua PIN sudah dikonfigurasi dan tidak dapat ditimpa dari halaman publik.',
          },
        };
      }
      const accessPin = cleanText(body.accessPin, 32);
      const adminPin = cleanText(body.adminPin, 32);
      if (accessPin.length < 4 || adminPin.length < 6) {
        return {
          status: 400,
          json: {
            success: false,
            code: 'VALIDATION_ERROR',
            message: 'PIN Akses minimal 4 karakter dan PIN Admin minimal 6 karakter.',
          },
        };
      }
      if (accessPin === adminPin) {
        return {
          status: 400,
          json: {
            success: false,
            code: 'VALIDATION_ERROR',
            message: 'PIN Akses dan PIN Admin wajib berbeda.',
          },
        };
      }
      const aSalt = crypto.randomBytes(16).toString('hex');
      const mSalt = crypto.randomBytes(16).toString('hex');
      if (!getAccessCred()) {
        claimedAccessCred = { salt: aSalt, hash: hashPinWithSalt(accessPin, aSalt) };
      }
      if (!getAdminCred()) {
        claimedAdminCred = { salt: mSalt, hash: hashPinWithSalt(adminPin, mSalt) };
      }
      accessLock.failCount = 0;
      accessLock.lockedUntil = 0;
      adminLock.failCount = 0;
      adminLock.lockedUntil = 0;
      return {
        status: 200,
        json: {
          success: true,
          message: 'PIN Akses dan PIN Admin berhasil dikonfigurasi dengan aman.',
        },
      };
    });
  }

  if (action === 'verifyAccess') {
    const cred = getAccessCred();
    if (!cred) {
      return {
        status: 503,
        json: {
          success: false,
          code: 'CONFIG_ERROR',
          message: 'Sistem belum siap menerima verifikasi.',
        },
      };
    }
    const lockCheck = checkLockout(accessLock);
    if (lockCheck.locked) {
      return {
        status: 429,
        json: {
          success: false,
          code: 'LOCKED_OUT',
          isValid: false,
          lockoutSeconds: lockCheck.secondsLeft,
          message: `Terlalu banyak percobaan gagal. Coba lagi dalam ${Math.ceil(lockCheck.secondsLeft / 60)} menit.`,
        },
      };
    }
    const pin = cleanText(body.pin, 64);
    const actualHash = hashPinWithSalt(pin, cred.salt);
    if (!pin || !constantTimeEqual(actualHash, cred.hash)) {
      const fail = recordFailedAttempt(accessLock, ACCESS_MAX_ATTEMPTS);
      if (fail.locked) {
        return {
          status: 429,
          json: {
            success: false,
            code: 'LOCKED_OUT',
            isValid: false,
            remainingAttempts: 0,
            lockoutSeconds: fail.secondsLeft,
            message: 'Percobaan habis. Akses diblokir sementara selama 1 jam.',
          },
        };
      }
      return {
        status: 200,
        json: {
          success: true,
          isValid: false,
          remainingAttempts: fail.remaining,
          message: `PIN tidak sesuai. Sisa percobaan: ${fail.remaining}.`,
        },
      };
    }
    accessLock.failCount = 0;
    accessLock.lockedUntil = 0;
    const token = makeToken();
    accessSessions.set(token, { expiresAt: Date.now() + ACCESS_TTL_SEC * 1000 });
    return {
      status: 200,
      json: {
        success: true,
        isValid: true,
        token,
        expiresInSeconds: ACCESS_TTL_SEC,
      },
    };
  }

  if (action === 'logoutAccess') {
    if (accessToken) accessSessions.delete(accessToken);
    if (adminToken) adminSessions.delete(adminToken);
    return { status: 200, json: { success: true } };
  }

  // ===== Gate 1: All actions below REQUIRE valid accessToken =====
  if (!verifyAndSlideToken(accessSessions, accessToken, ACCESS_TTL_SEC)) {
    return {
      status: 401,
      json: {
        success: false,
        code: 'ACCESS_REQUIRED',
        message: 'Sesi berakhir atau tidak valid. Silakan masukkan PIN kembali.',
      },
    };
  }

  if (action === 'verifyAdmin') {
    const cred = getAdminCred();
    if (!cred) {
      return {
        status: 503,
        json: {
          success: false,
          code: 'SETUP_REQUIRED',
          message: 'PIN Admin belum dikonfigurasi.',
        },
      };
    }
    const lockCheck = checkLockout(adminLock);
    if (lockCheck.locked) {
      return {
        status: 429,
        json: {
          success: false,
          code: 'LOCKED_OUT',
          isValid: false,
          lockoutSeconds: lockCheck.secondsLeft,
          message: `Akses ditolak sementara. Coba lagi dalam ${Math.ceil(lockCheck.secondsLeft / 60)} menit.`,
        },
      };
    }
    const pin = cleanText(body.pin, 64);
    const actualHash = hashPinWithSalt(pin, cred.salt);
    if (!pin || !constantTimeEqual(actualHash, cred.hash)) {
      const fail = recordFailedAttempt(adminLock, ADMIN_MAX_ATTEMPTS);
      if (fail.locked) {
        return {
          status: 429,
          json: {
            success: false,
            code: 'LOCKED_OUT',
            isValid: false,
            remainingAttempts: 0,
            lockoutSeconds: fail.secondsLeft,
            message: 'Terlalu banyak percobaan gagal. Diblokir sementara selama 1 jam.',
          },
        };
      }
      return {
        status: 200,
        json: {
          success: true,
          isValid: false,
          remainingAttempts: fail.remaining,
          message: `PIN tidak sesuai. Sisa percobaan: ${fail.remaining}.`,
        },
      };
    }
    adminLock.failCount = 0;
    adminLock.lockedUntil = 0;
    const token = makeToken();
    adminSessions.set(token, { expiresAt: Date.now() + ADMIN_TTL_SEC * 1000 });
    return {
      status: 200,
      json: {
        success: true,
        isValid: true,
        token,
        expiresInSeconds: ADMIN_TTL_SEC,
      },
    };
  }

  if (action === 'logoutAdmin') {
    if (adminToken) adminSessions.delete(adminToken);
    return { status: 200, json: { success: true } };
  }

  if (action === 'getAllData') {
    return { status: 200, json: { success: true, data: buildAllDataPayload() } };
  }

  if (action === 'savePresensi') {
    if (adminToken) {
      verifyAndSlideToken(adminSessions, adminToken, ADMIN_TTL_SEC);
    }
    const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>;
    return withWriteLock(() => {
      const kegiatanId = cleanText(payload.kegiatanId, 80);
      const namaLengkap = cleanTitle(payload.namaLengkap, 120);
      const desa = cleanText(payload.desa, 80);
      const kelompok = cleanText(payload.kelompok, 80);
      const statusRaw = cleanText(payload.status, 20);
      const status: 'Hadir' | 'Izin' | 'Alfa' | null =
        statusRaw === 'Hadir'
          ? 'Hadir'
          : statusRaw === 'Izin'
            ? 'Izin'
            : statusRaw === 'Alfa'
              ? 'Alfa'
              : null;
      const alasan = cleanText(payload.alasan, 200);

      if (!kegiatanId || !namaLengkap || !desa || !kelompok || !status) {
        return {
          status: 400,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Data presensi belum lengkap.' },
        };
      }
      const act = activityStore.find((a) => cleanText(a.id, 80) === kegiatanId);
      if (!act) {
        return {
          status: 404,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Kegiatan tidak ditemukan.' },
        };
      }
      const canonWilayah = findCanonicalWilayah(desa, kelompok);
      if (!canonWilayah) {
        return {
          status: 400,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Wilayah tidak terdaftar.' },
        };
      }
      const gKey = makeGenerusKey(namaLengkap, canonWilayah.kelompok, canonWilayah.desa);
      const generus = generusStore.find(
        (g) => makeGenerusKey(g.namaLengkap, g.kelompok, g.desa) === gKey
      );
      if (!generus) {
        return {
          status: 404,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Nama generus tidak ditemukan.' },
        };
      }

      const existingIdx = presensiStore.findIndex(
        (p) =>
          p.kegiatanId === kegiatanId &&
          makeGenerusKey(p.namaLengkap, p.kelompok, p.desa) === gKey
      );
      const markedKey = makeMarkedKey(kegiatanId, generus.namaLengkap, generus.kelompok, generus.desa);
      if (existingIdx !== -1) {
        const existing = presensiStore[existingIdx];
        if (existing.status === 'Alfa') {
          // Allow upgrading Alfa to Hadir/Izin (or re-saving Alfa) in place
          presensiStore[existingIdx] = {
            ...existing,
            status,
            alasan: status === 'Izin' ? neutralizeFormulaPrefix(alasan) : '',
            timestamp: getJakartaTimestamp(),
          };
          return {
            status: 200,
            json: {
              success: true,
              id: existing.id,
              key: markedKey,
              message: `Status diperbarui menjadi ${status}.`,
            },
          };
        }
        return {
          status: 200,
          json: {
            success: true,
            duplicate: true,
            key: markedKey,
            message: 'Presensi sudah tercatat sebelumnya.',
          },
        };
      }

      const id = `PRS_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      presensiStore.push({
        id,
        kegiatanId,
        namaLengkap: generus.namaLengkap,
        jenisKelamin: generus.jenisKelamin,
        jenjang: generus.jenjang,
        kelompok: generus.kelompok,
        desa: generus.desa,
        status,
        alasan: status === 'Izin' ? neutralizeFormulaPrefix(alasan) : '',
        timestamp: getJakartaTimestamp(),
      });

      return {
        status: 200,
        json: {
          success: true,
          id,
          key: markedKey,
          message: `Presensi ${status} tersimpan.`,
        },
      };
    });
  }

  if (action === 'restorePresensi') {
    if (adminToken) {
      verifyAndSlideToken(adminSessions, adminToken, ADMIN_TTL_SEC);
    }
    const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>;
    return withWriteLock(() => {
      const kegiatanId = cleanText(payload.kegiatanId, 80);
      const namaLengkap = cleanTitle(payload.namaLengkap, 120);
      const desa = cleanText(payload.desa, 80);
      const kelompok = cleanText(payload.kelompok, 80);
      if (!kegiatanId || !namaLengkap || !desa || !kelompok) {
        return {
          status: 400,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Data pemulihan belum lengkap.' },
        };
      }
      const canonWilayah = findCanonicalWilayah(desa, kelompok);
      const gKey = makeGenerusKey(
        namaLengkap,
        canonWilayah ? canonWilayah.kelompok : kelompok,
        canonWilayah ? canonWilayah.desa : desa
      );
      const idx = presensiStore.findIndex(
        (p) =>
          p.kegiatanId === kegiatanId &&
          makeGenerusKey(p.namaLengkap, p.kelompok, p.desa) === gKey
      );
      if (idx === -1) {
        return {
          status: 200,
          json: { success: true, message: 'Data sudah pulih.' },
        };
      }
      // Strictly allow restoring ONLY Alfa records without admin token
      if (presensiStore[idx].status !== 'Alfa') {
        return {
          status: 403,
          json: {
            success: false,
            code: 'UNAUTHORIZED',
            message: 'Hanya status Alfa yang dapat dipulihkan dari Beranda.',
          },
        };
      }
      presensiStore.splice(idx, 1);
      return {
        status: 200,
        json: {
          success: true,
          key: makeMarkedKey(
            kegiatanId,
            namaLengkap,
            canonWilayah ? canonWilayah.kelompok : kelompok,
            canonWilayah ? canonWilayah.desa : desa
          ),
          message: 'Status Alfa dipulihkan.',
        },
      };
    });
  }

  if (action === 'saveSaran') {
    const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>;
    return withWriteLock(() => {
      const pengirim = cleanTitle(payload.pengirim, 100) || 'Anonim';
      const desa = cleanText(payload.desa, 80);
      const kelompok = cleanText(payload.kelompok, 80);
      const kategori = cleanText(payload.kategori, 40) || 'Lainnya';
      const pesan = neutralizeFormulaPrefix(cleanText(payload.pesan, 800));

      if (!pesan || pesan.length < 5) {
        return {
          status: 400,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Isi saran & usul minimal 5 karakter.' },
        };
      }
      if (desa && kelompok && !isValidWilayah(desa, kelompok)) {
        return {
          status: 400,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Pilihan wilayah tidak valid.' },
        };
      }

      const id = `SRN_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      saranStore.unshift({
        id,
        pengirim: neutralizeFormulaPrefix(pengirim),
        kelompok,
        desa,
        kategori,
        pesan,
        timestamp: getJakartaTimestamp(),
      });
      return {
        status: 200,
        json: { success: true, id, message: 'Saran dan usul berhasil dikirim.' },
      };
    });
  }

  // ===== Gate 2: All actions below REQUIRE valid adminToken =====
  if (!verifyAndSlideToken(adminSessions, adminToken, ADMIN_TTL_SEC)) {
    return {
      status: 401,
      json: {
        success: false,
        code: 'UNAUTHORIZED',
        message: 'Sesi tidak valid atau sudah kedaluwarsa.',
      },
    };
  }

  if (action === 'getRiwayatAdmin') {
    return {
      status: 200,
      json: {
        success: true,
        data: {
          riwayat: presensiStore.slice().reverse(),
          saranUsul: saranStore.slice(),
        },
      },
    };
  }

  if (action === 'addGenerus') {
    const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>;
    return withWriteLock(() => {
      const namaLengkap = neutralizeFormulaPrefix(cleanTitle(payload.namaLengkap, 120));
      const jenisKelamin = normalizeGender(payload.jenisKelamin);
      const jenjang = normalizeJenjang(payload.jenjang);
      const desa = cleanText(payload.desa, 80);
      const kelompok = cleanText(payload.kelompok, 80);

      const canonWilayah = findCanonicalWilayah(desa, kelompok);
      if (!namaLengkap || !jenisKelamin || !jenjang || !canonWilayah) {
        return {
          status: 400,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Lengkapi data generus dengan benar.' },
        };
      }
      const key = makeGenerusKey(namaLengkap, canonWilayah.kelompok, canonWilayah.desa);
      if (generusStore.some((g) => g.key === key)) {
        return {
          status: 409,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Nama generus di kelompok tersebut sudah terdaftar.' },
        };
      }
      const record: StoredGenerus = {
        key,
        namaLengkap,
        jenisKelamin,
        jenjang,
        kelompok: canonWilayah.kelompok,
        desa: canonWilayah.desa,
      };
      generusStore.push(record);
      return { status: 200, json: { success: true, key, message: 'Data generus ditambahkan.' } };
    });
  }

  if (action === 'updateGenerus') {
    const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>;
    return withWriteLock(() => {
      const oldKey = cleanText(payload.oldKey, 300).toLowerCase();
      const idx = generusStore.findIndex((g) => g.key === oldKey);
      if (idx === -1) {
        return {
          status: 404,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Data generus tidak ditemukan.' },
        };
      }
      const namaLengkap = neutralizeFormulaPrefix(cleanTitle(payload.namaLengkap, 120));
      const jenisKelamin = normalizeGender(payload.jenisKelamin);
      const jenjang = normalizeJenjang(payload.jenjang);
      const desa = cleanText(payload.desa, 80);
      const kelompok = cleanText(payload.kelompok, 80);
      const canonWilayah = findCanonicalWilayah(desa, kelompok);
      if (!namaLengkap || !jenisKelamin || !jenjang || !canonWilayah) {
        return {
          status: 400,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Lengkapi data generus dengan benar.' },
        };
      }
      const newKey = makeGenerusKey(namaLengkap, canonWilayah.kelompok, canonWilayah.desa);
      if (newKey !== oldKey && generusStore.some((g) => g.key === newKey)) {
        return {
          status: 409,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Nama generus di kelompok tersebut sudah ada.' },
        };
      }
      generusStore[idx] = {
        key: newKey,
        namaLengkap,
        jenisKelamin,
        jenjang,
        kelompok: canonWilayah.kelompok,
        desa: canonWilayah.desa,
      };
      // Keep historical attendance keys aligned when a generus profile is updated
      for (const p of presensiStore) {
        if (makeGenerusKey(p.namaLengkap, p.kelompok, p.desa) === oldKey) {
          p.namaLengkap = namaLengkap;
          p.jenisKelamin = jenisKelamin;
          p.jenjang = jenjang;
          p.kelompok = canonWilayah.kelompok;
          p.desa = canonWilayah.desa;
        }
      }
      return { status: 200, json: { success: true, key: newKey, message: 'Data generus diperbarui.' } };
    });
  }

  if (action === 'deleteGenerus') {
    const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>;
    return withWriteLock(() => {
      const key = cleanText(payload.key, 300).toLowerCase();
      const idx = generusStore.findIndex((g) => g.key === key);
      if (idx === -1) {
        return {
          status: 404,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Data generus tidak ditemukan.' },
        };
      }
      generusStore.splice(idx, 1);
      return { status: 200, json: { success: true, message: 'Data generus dihapus.' } };
    });
  }

  if (action === 'addActivity') {
    const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>;
    return withWriteLock(() => {
      const nama = neutralizeFormulaPrefix(cleanTitle(payload.nama, 150));
      const tanggal = cleanText(payload.tanggal, 20) || getJakartaDateString();
      const mulai = normalizeTimeHHmm(payload.mulai);
      const selesai = normalizeTimeHHmm(payload.selesai);
      const tempat = neutralizeFormulaPrefix(cleanTitle(payload.tempat, 150));
      const jenjangTarget = parseJenjangTargets(payload.jenjangTarget);

      if (!nama || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || !tempat) {
        return {
          status: 400,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Nama, tanggal, dan tempat kegiatan wajib diisi.' },
        };
      }
      const id = `ACT_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      activityStore.unshift({
        id,
        nama,
        tanggal,
        tanggalLabel: formatTanggalIndonesia(tanggal),
        mulai,
        selesai,
        tempat,
        jenjangTarget,
        timestamp: getJakartaTimestamp(),
      });
      return { status: 200, json: { success: true, id, message: 'Kegiatan berhasil ditambahkan.' } };
    });
  }

  if (action === 'updateActivity') {
    const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>;
    return withWriteLock(() => {
      const id = cleanText(payload.id, 80);
      const idx = activityStore.findIndex((a) => a.id === id);
      if (idx === -1) {
        return {
          status: 404,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Kegiatan tidak ditemukan.' },
        };
      }
      const nama = neutralizeFormulaPrefix(cleanTitle(payload.nama, 150));
      const tanggal = cleanText(payload.tanggal, 20);
      const mulai = normalizeTimeHHmm(payload.mulai);
      const selesai = normalizeTimeHHmm(payload.selesai);
      const tempat = neutralizeFormulaPrefix(cleanTitle(payload.tempat, 150));
      const jenjangTarget = parseJenjangTargets(payload.jenjangTarget);

      if (!nama || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || !tempat) {
        return {
          status: 400,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Nama, tanggal, dan tempat kegiatan wajib diisi.' },
        };
      }
      activityStore[idx] = {
        ...activityStore[idx],
        nama,
        tanggal,
        tanggalLabel: formatTanggalIndonesia(tanggal),
        mulai,
        selesai,
        tempat,
        jenjangTarget,
      };
      return { status: 200, json: { success: true, id, message: 'Kegiatan berhasil diperbarui.' } };
    });
  }

  if (action === 'deleteActivity') {
    const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>;
    return withWriteLock(() => {
      const id = cleanText(payload.id, 80);
      const idx = activityStore.findIndex((a) => a.id === id);
      if (idx === -1) {
        return {
          status: 404,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Kegiatan tidak ditemukan.' },
        };
      }
      activityStore.splice(idx, 1);
      for (let i = presensiStore.length - 1; i >= 0; i--) {
        if (presensiStore[i].kegiatanId === id) {
          presensiStore.splice(i, 1);
        }
      }
      return { status: 200, json: { success: true, message: 'Kegiatan berhasil dihapus.' } };
    });
  }

  if (action === 'deletePresensi') {
    const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>;
    return withWriteLock(() => {
      const id = cleanText(payload.id, 80);
      const idx = presensiStore.findIndex((p) => p.id === id);
      if (idx === -1) {
        return {
          status: 404,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Riwayat presensi tidak ditemukan.' },
        };
      }
      presensiStore.splice(idx, 1);
      return { status: 200, json: { success: true, message: 'Catatan presensi dihapus.' } };
    });
  }

  if (action === 'deleteSaran') {
    const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>;
    return withWriteLock(() => {
      const id = cleanText(payload.id, 80);
      const idx = saranStore.findIndex((s) => s.id === id);
      if (idx === -1) {
        return {
          status: 404,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Saran tidak ditemukan.' },
        };
      }
      saranStore.splice(idx, 1);
      return { status: 200, json: { success: true, message: 'Saran dihapus.' } };
    });
  }

  if (action === 'resetPresensiKegiatan') {
    const payload = (body.payload && typeof body.payload === 'object' ? body.payload : {}) as Record<string, unknown>;
    return withWriteLock(() => {
      const kegiatanId = cleanText(payload.kegiatanId, 80);
      if (!kegiatanId) {
        return {
          status: 400,
          json: { success: false, code: 'VALIDATION_ERROR', message: 'Pilih kegiatan terlebih dahulu.' },
        };
      }
      let removed = 0;
      for (let i = presensiStore.length - 1; i >= 0; i--) {
        if (presensiStore[i].kegiatanId === kegiatanId) {
          presensiStore.splice(i, 1);
          removed += 1;
        }
      }
      return { status: 200, json: { success: true, message: `${removed} catatan presensi direset.` } };
    });
  }

  if (action === 'getDiagnostics') {
    const totalKelompok = Object.values(masterWilayah).reduce((sum, list) => sum + list.length, 0);
    return {
      status: 200,
      json: {
        success: true,
        data: {
          mode: 'standalone',
          accessPinConfigured: Boolean(getAccessCred()),
          adminPinConfigured: Boolean(getAdminCred()),
          totalDesa: Object.keys(masterWilayah).length,
          totalKelompok,
          totalGenerus: generusStore.length,
          totalKegiatan: activityStore.length,
          totalPresensi: presensiStore.length,
          totalSaran: saranStore.length,
          accessLockActive: checkLockout(accessLock).locked,
          adminLockActive: checkLockout(adminLock).locked,
        },
      },
    };
  }

  return { status: 400, json: { success: false, code: 'VALIDATION_ERROR', message: 'Aksi tidak dikenal.' } };
}

// ===== Express App Setup =====
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Reject direct GET data requests without valid token
app.get('/api/gas', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.status(401).json({
    success: false,
    code: 'ACCESS_REQUIRED',
    message: 'PIN diperlukan. Gunakan permintaan POST terautentikasi.',
  });
});

app.options('/api/gas', (_req, res) => {
  res.setHeader('Allow', 'POST, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  res.status(204).end();
});

app.post('/api/gas', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const body = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)
    ? req.body
    : null) as Record<string, unknown> | null;

  if (!body || typeof body.action !== 'string') {
    res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Permintaan tidak valid.' });
    return;
  }

  // Forward to real Google Apps Script Web App when GAS_WEBAPP_URL is configured
  if (USE_GAS_PROXY) {
    if (body.action === 'getAuthStatus') {
      res.json({
        success: true,
        data: {
          mode: 'gas-proxy',
          setupRequired: false,
          accessConfigured: true,
          adminConfigured: true,
        },
      });
      return;
    }
    try {
      const upstream = await fetch(GAS_WEBAPP_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
        redirect: 'follow',
      });
      const text = await upstream.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const status =
        parsed.code === 'ACCESS_REQUIRED' || parsed.code === 'UNAUTHORIZED'
          ? 401
          : parsed.code === 'LOCKED_OUT'
            ? 429
            : 200;
      res.status(status).json(parsed);
    } catch {
      res.status(502).json({
        success: false,
        code: 'SERVER_ERROR',
        message: 'Gagal terhubung ke Google Apps Script.',
      });
    }
    return;
  }

  try {
    const result = await handleStandaloneAction(body);
    res.status(result.status).json(result.json);
  } catch {
    res.status(500).json({
      success: false,
      code: 'SERVER_ERROR',
      message: 'Terjadi kesalahan pada server.',
    });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server berjalan di http://localhost:${PORT} (${USE_GAS_PROXY ? 'GAS Proxy' : 'Standalone Preview'})`);
  });
}

startServer();
