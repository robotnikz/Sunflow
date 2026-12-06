import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import App from '../App';
import * as api from '../services/api';

vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  const mocked: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(actual)) {
    mocked[key] = typeof value === 'function' && key !== 'AuthRequiredError' ? vi.fn() : value;
  }
  return mocked;
});

const mockDashboard = () => {
  (api.getConfig as any).mockResolvedValue({ inverterIp: '192.168.0.50', currency: 'EUR', systemStartDate: '2023-01-01' });
  (api.getSystemInfo as any).mockResolvedValue({ version: '2.0.0', updateAvailable: false });
  (api.getRealtimeData as any).mockResolvedValue({
    power: { pv: 0, load: 0, grid: 0, battery: 0 },
    battery: { soc: 50, state: 'idle' },
    energy: { today: { production: 0, consumption: 0 } },
    autonomy: 0,
    selfConsumption: 0,
  });
  (api.getHistory as any).mockResolvedValue({ chart: [], stats: { production: 0, consumption: 0, imported: 0, exported: 0, costSaved: 0, earnings: 0 } });
  (api.getRoiData as any).mockResolvedValue({ totalInvested: 0, roiPercent: 0 });
  (api.getForecast as any).mockResolvedValue({ forecasts: [] });
  (api.getTariffs as any).mockResolvedValue([]);
  (api.getExpenses as any).mockResolvedValue([]);
  (api.getBatteryHealth as any).mockResolvedValue(null);
};

describe('Admin login gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDashboard();
  });

  it('asks to set a password on first use, then opens the settings', async () => {
    (api.getAuthStatus as any).mockResolvedValue({ enabled: true, configured: false, authenticated: false });
    (api.setupAdminPassword as any).mockResolvedValue({ enabled: true, configured: true, authenticated: true });

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /settings/i }));

    expect(await screen.findByRole('dialog', { name: /set admin password/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'short' } });
    fireEvent.change(screen.getByLabelText(/repeat password/i), { target: { value: 'short' } });
    fireEvent.click(screen.getByRole('button', { name: /^set password$/i }));
    expect(await screen.findByText(/at least 8 characters/i)).toBeInTheDocument();
    expect(api.setupAdminPassword).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'long-enough-1' } });
    fireEvent.change(screen.getByLabelText(/repeat password/i), { target: { value: 'long-enough-1' } });
    fireEvent.click(screen.getByRole('button', { name: /^set password$/i }));

    await waitFor(() => expect(api.setupAdminPassword).toHaveBeenCalledWith('long-enough-1'));
    expect(await screen.findByRole('dialog', { name: /system settings/i })).toBeInTheDocument();
    expect(screen.getByText(/admin access/i)).toBeInTheDocument();
  });

  it('asks for the password when one is set, and shows an error for a wrong one', async () => {
    (api.getAuthStatus as any).mockResolvedValue({ enabled: true, configured: true, authenticated: false });
    (api.loginAdmin as any).mockRejectedValue(new Error('Wrong password'));

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /settings/i }));

    expect(await screen.findByRole('dialog', { name: /admin login/i })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'wrong-password' } });
    fireEvent.click(screen.getByRole('button', { name: /^log in$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/wrong password/i);
    expect(screen.queryByRole('dialog', { name: /system settings/i })).not.toBeInTheDocument();
  });

  it('opens the settings directly when already logged in or auth is disabled', async () => {
    (api.getAuthStatus as any).mockResolvedValue({ enabled: false, configured: false, authenticated: true });

    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /settings/i }));

    expect(await screen.findByRole('dialog', { name: /system settings/i })).toBeInTheDocument();
    expect(screen.queryByText(/admin access/i)).not.toBeInTheDocument();
  });
});
