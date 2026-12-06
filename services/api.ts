
import { InverterData, SystemConfig, HistoryData, TimeRange, Tariff, Expense, RoiData, SystemInfo, ForecastData, BatteryHealthData, SimulationDataPoint, AwattarComparisonResponse, AwattarComparePeriod } from '../types';

const API_BASE = ''; 

/** Thrown when a change needs the admin password (or the session has expired). */
export class AuthRequiredError extends Error {
  readonly setupRequired: boolean;
  constructor(setupRequired: boolean) {
    super(setupRequired ? 'Admin password not set yet' : 'Admin login required');
    this.name = 'AuthRequiredError';
    this.setupRequired = setupRequired;
  }
}

const throwIfAuthRequired = async (res: Response): Promise<void> => {
  if (res.status !== 401) return;
  let code = '';
  try {
    code = (await res.clone().json())?.code || '';
  } catch {
    // not JSON
  }
  throw new AuthRequiredError(code === 'AUTH_SETUP_REQUIRED');
};

// --- Admin authentication ---

export interface AuthStatus {
  enabled: boolean;
  configured: boolean;
  authenticated: boolean;
}

const postJson = (path: string, body: unknown) =>
  fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const errorMessage = async (res: Response, fallback: string): Promise<string> => {
  try {
    return (await res.json())?.error || fallback;
  } catch {
    return fallback;
  }
};

export const getAuthStatus = async (): Promise<AuthStatus> => {
  const res = await fetch(`${API_BASE}/api/auth/status`);
  if (!res.ok) throw new Error('Failed to read login status');
  return res.json();
};

export const setupAdminPassword = async (password: string): Promise<AuthStatus> => {
  const res = await postJson('/api/auth/setup', { password });
  if (!res.ok) throw new Error(await errorMessage(res, 'Setting the password failed'));
  return res.json();
};

export const loginAdmin = async (password: string): Promise<AuthStatus> => {
  const res = await postJson('/api/auth/login', { password });
  if (!res.ok) throw new Error(await errorMessage(res, 'Login failed'));
  return res.json();
};

export const logoutAdmin = async (): Promise<void> => {
  await postJson('/api/auth/logout', {});
};

export const changeAdminPassword = async (currentPassword: string, newPassword: string): Promise<void> => {
  const res = await postJson('/api/auth/change-password', { currentPassword, newPassword });
  await throwIfAuthRequired(res);
  if (!res.ok) throw new Error(await errorMessage(res, 'Changing the password failed'));
};

export const getRealtimeData = async (): Promise<InverterData> => {
  const res = await fetch(`${API_BASE}/api/data`);
  if (!res.ok) throw new Error("API call failed");
  return res.json();
};

export const getHistory = async (range: TimeRange, startDate?: string, endDate?: string, offset: number = 0): Promise<HistoryData> => {
  let url = `${API_BASE}/api/history?range=${range}&offset=${offset}`;
  if (range === 'custom' && startDate && endDate) {
    url += `&start=${startDate}&end=${endDate}`;
  }
  
  const res = await fetch(url);
  if (!res.ok) throw new Error("History call failed");
  return res.json();
};

export const getRoiData = async (): Promise<RoiData> => {
  const res = await fetch(`${API_BASE}/api/roi`);
  if (!res.ok) throw new Error("ROI data call failed");
  return res.json();
};

export const getBatteryHealth = async (): Promise<BatteryHealthData> => {
  const res = await fetch(`${API_BASE}/api/battery-health`);
  if (!res.ok) throw new Error("Battery Health data call failed");
  return res.json();
};

export const getSimulationData = async (): Promise<SimulationDataPoint[]> => {
    const res = await fetch(`${API_BASE}/api/simulation-data`);
    if (!res.ok) throw new Error("Simulation data call failed");
    return res.json();
};

export const getConfig = async (): Promise<SystemConfig> => {
  const res = await fetch(`${API_BASE}/api/config`);
  if (!res.ok) throw new Error("API call failed");
  return res.json();
};

export const saveConfig = async (config: SystemConfig): Promise<void> => {
  const res = await fetch(`${API_BASE}/api/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config)
  });
  await throwIfAuthRequired(res);
  if (!res.ok) throw new Error("API call failed");
};

export const getSystemInfo = async (): Promise<SystemInfo> => {
  const res = await fetch(`${API_BASE}/api/info`);
  if (!res.ok) throw new Error("Failed to fetch system info");
  return res.json();
};

// --- Forecast API ---
export const getForecast = async (): Promise<ForecastData> => {
    const res = await fetch(`${API_BASE}/api/forecast`);
    if (!res.ok) throw new Error("Failed to fetch forecast");
    return res.json();
};

// --- Tariff API ---

export const getTariffs = async (): Promise<Tariff[]> => {
  const res = await fetch(`${API_BASE}/api/tariffs`);
  if (!res.ok) throw new Error("Failed to fetch tariffs");
  return res.json();
};

export const addTariff = async (tariff: Tariff): Promise<void> => {
  const res = await fetch(`${API_BASE}/api/tariffs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(tariff)
  });
  await throwIfAuthRequired(res);
  if (!res.ok) throw new Error("Failed to add tariff");
};

export const deleteTariff = async (id: number): Promise<void> => {
  const res = await fetch(`${API_BASE}/api/tariffs/${id}`, {
    method: 'DELETE'
  });
  await throwIfAuthRequired(res);
  if (!res.ok) throw new Error("Failed to delete tariff");
};

// --- Expenses API ---

export const getExpenses = async (): Promise<Expense[]> => {
  const res = await fetch(`${API_BASE}/api/expenses`);
  if (!res.ok) throw new Error("Failed to fetch expenses");
  return res.json();
};

export const addExpense = async (expense: Expense): Promise<void> => {
  const res = await fetch(`${API_BASE}/api/expenses`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(expense)
  });
  await throwIfAuthRequired(res);
  if (!res.ok) throw new Error("Failed to add expense");
};

export const deleteExpense = async (id: number): Promise<void> => {
  const res = await fetch(`${API_BASE}/api/expenses/${id}`, {
    method: 'DELETE'
  });
  await throwIfAuthRequired(res);
  if (!res.ok) throw new Error("Failed to delete expense");
};

// --- Data Import API ---

export interface CsvPreview {
    headers: string[];
    preview: any[]; // Array of rows
}

export const previewCsv = async (file: File): Promise<CsvPreview> => {
    const formData = new FormData();
    formData.append('file', file);
    
    const res = await fetch(`${API_BASE}/api/preview-csv`, {
        method: 'POST',
        body: formData
    });
    
    await throwIfAuthRequired(res);
    if (!res.ok) throw new Error("CSV Preview Failed");
    return res.json();
};

export const importCsv = async (file: File, mapping: any): Promise<{success: boolean, imported: number, failed: number}> => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('mapping', JSON.stringify(mapping));
    
    const res = await fetch(`${API_BASE}/api/import-csv`, {
        method: 'POST',
        body: formData
    });
    
    await throwIfAuthRequired(res);
    if (!res.ok) throw new Error("CSV Import Failed");
    return res.json();
};

// --- Dynamic Tariff Comparison (aWATTar) ---

export interface AwattarComparisonParams {
  period?: AwattarComparePeriod;
  from?: string; // YYYY-MM-DD
  to?: string;   // YYYY-MM-DD
  country?: 'DE' | 'AT';
  surchargeCt?: number;
  vatPercent?: number;
}

export const getAwattarComparison = async (params: AwattarComparisonParams = {}): Promise<AwattarComparisonResponse> => {
  const qs = new URLSearchParams();
  if (params.period) qs.set('period', params.period);
  if (params.from) qs.set('from', params.from);
  if (params.to) qs.set('to', params.to);
  if (params.country) qs.set('country', params.country);
  if (params.surchargeCt !== undefined) qs.set('surchargeCt', String(params.surchargeCt));
  if (params.vatPercent !== undefined) qs.set('vatPercent', String(params.vatPercent));

  const res = await fetch(`${API_BASE}/api/dynamic-pricing/awattar/compare?${qs.toString()}`);
  if (!res.ok) {
    let msg = 'Failed to fetch aWATTar comparison';
    try {
      const j = await res.json();
      if (j?.error) msg = j.error;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return res.json();
};

