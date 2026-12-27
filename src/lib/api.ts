import type {
  AdminRiwayatPayload,
  AllDataPayload,
  ApiResponse,
  AuthStatusResponse,
  JenisKelamin,
  Jenjang,
  PresensiStatus,
  SystemDiagnostics,
} from '../types';

const API_ENDPOINT = '/api/gas';

// Tokens stay strictly in JS memory — never written to localStorage/sessionStorage or URLs.
export interface SessionTokens {
  accessToken: string;
  adminToken: string;
}

async function postGas<T>(
  action: string,
  extra: Record<string, unknown> = {},
  tokens?: Partial<SessionTokens>
): Promise<ApiResponse<T>> {
  const body: Record<string, unknown> = { action, ...extra };
  if (tokens?.accessToken) body.accessToken = tokens.accessToken;
  if (tokens?.adminToken) body.adminToken = tokens.adminToken;

  const response = await fetch(API_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify(body),
  });

  let parsed: ApiResponse<T>;
  try {
    parsed = (await response.json()) as ApiResponse<T>;
  } catch {
    return {
      success: false,
      code: 'SERVER_ERROR',
      message: 'Respons server tidak dapat dibaca.',
    };
  }
  return parsed;
}

export const api = {
  getAuthStatus(): Promise<ApiResponse<AuthStatusResponse>> {
    return postGas<AuthStatusResponse>('getAuthStatus');
  },

  setupInitialPins(accessPin: string, adminPin: string): Promise<ApiResponse> {
    return postGas('setupInitialPins', { accessPin, adminPin });
  },

  verifyAccess(pin: string): Promise<ApiResponse> {
    return postGas('verifyAccess', { pin });
  },

  logoutAccess(tokens: Partial<SessionTokens>): Promise<ApiResponse> {
    return postGas('logoutAccess', {}, tokens);
  },

  verifyAdmin(pin: string, accessToken: string): Promise<ApiResponse> {
    return postGas('verifyAdmin', { pin }, { accessToken });
  },

  logoutAdmin(tokens: Partial<SessionTokens>): Promise<ApiResponse> {
    return postGas('logoutAdmin', {}, tokens);
  },

  getAllData(accessToken: string): Promise<ApiResponse<AllDataPayload>> {
    return postGas<AllDataPayload>('getAllData', {}, { accessToken });
  },

  savePresensi(
    payload: {
      kegiatanId: string;
      namaLengkap: string;
      desa: string;
      kelompok: string;
      status: PresensiStatus;
      alasan?: string;
    },
    tokens: Partial<SessionTokens>
  ): Promise<ApiResponse> {
    return postGas('savePresensi', { payload }, tokens);
  },

  restorePresensi(
    payload: {
      kegiatanId: string;
      namaLengkap: string;
      desa: string;
      kelompok: string;
    },
    tokens: Partial<SessionTokens>
  ): Promise<ApiResponse> {
    return postGas('restorePresensi', { payload }, tokens);
  },

  saveSaran(
    payload: {
      pengirim: string;
      desa: string;
      kelompok: string;
      kategori: string;
      pesan: string;
    },
    accessToken: string
  ): Promise<ApiResponse> {
    return postGas('saveSaran', { payload }, { accessToken });
  },

  // ===== Admin Only Endpoints =====
  getRiwayatAdmin(tokens: SessionTokens): Promise<ApiResponse<AdminRiwayatPayload>> {
    return postGas<AdminRiwayatPayload>('getRiwayatAdmin', {}, tokens);
  },

  getDiagnostics(tokens: SessionTokens): Promise<ApiResponse<SystemDiagnostics>> {
    return postGas<SystemDiagnostics>('getDiagnostics', {}, tokens);
  },

  addGenerus(
    payload: {
      namaLengkap: string;
      jenisKelamin: JenisKelamin;
      jenjang: Jenjang;
      kelompok: string;
      desa: string;
    },
    tokens: SessionTokens
  ): Promise<ApiResponse> {
    return postGas('addGenerus', { payload }, tokens);
  },

  updateGenerus(
    payload: {
      oldKey: string;
      namaLengkap: string;
      jenisKelamin: JenisKelamin;
      jenjang: Jenjang;
      kelompok: string;
      desa: string;
    },
    tokens: SessionTokens
  ): Promise<ApiResponse> {
    return postGas('updateGenerus', { payload }, tokens);
  },

  deleteGenerus(key: string, tokens: SessionTokens): Promise<ApiResponse> {
    return postGas('deleteGenerus', { payload: { key } }, tokens);
  },

  addActivity(
    payload: {
      nama: string;
      tanggal: string;
      mulai: string;
      selesai: string;
      tempat: string;
      jenjangTarget: string[];
    },
    tokens: SessionTokens
  ): Promise<ApiResponse> {
    return postGas('addActivity', { payload }, tokens);
  },

  updateActivity(
    payload: {
      id: string;
      nama: string;
      tanggal: string;
      mulai: string;
      selesai: string;
      tempat: string;
      jenjangTarget: string[];
    },
    tokens: SessionTokens
  ): Promise<ApiResponse> {
    return postGas('updateActivity', { payload }, tokens);
  },

  deleteActivity(id: string, tokens: SessionTokens): Promise<ApiResponse> {
    return postGas('deleteActivity', { payload: { id } }, tokens);
  },

  deletePresensi(id: string, tokens: SessionTokens): Promise<ApiResponse> {
    return postGas('deletePresensi', { payload: { id } }, tokens);
  },

  deleteSaran(id: string, tokens: SessionTokens): Promise<ApiResponse> {
    return postGas('deleteSaran', { payload: { id } }, tokens);
  },

  resetPresensiKegiatan(kegiatanId: string, tokens: SessionTokens): Promise<ApiResponse> {
    return postGas('resetPresensiKegiatan', { payload: { kegiatanId } }, tokens);
  },
};
