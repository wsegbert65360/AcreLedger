/**
 * @vitest-environment jsdom
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const farm = vi.hoisted(() => ({
  current: {
    farmRole: 'owner' as string | null,
    session: { user: { id: 'user-1' } } as { user?: { id?: string } } | null,
  },
}));

const api = vi.hoisted(() => ({
  getFarmApiKey: vi.fn(),
  createFarmApiKey: vi.fn(),
  regenerateFarmApiKey: vi.fn(),
  revokeFarmApiKey: vi.fn(),
}));

const toastMocks = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock('@/store/farmStore', () => ({
  useFarm: () => farm.current,
}));

vi.mock('@/lib/apiKeys', () => ({
  getFarmApiKey: api.getFarmApiKey,
  createFarmApiKey: api.createFarmApiKey,
  regenerateFarmApiKey: api.regenerateFarmApiKey,
  revokeFarmApiKey: api.revokeFarmApiKey,
}));

const native = vi.hoisted(() => ({ isNativePlatform: vi.fn(() => false) }));
vi.mock('@/lib/native', () => native);

vi.mock('sonner', () => ({
  toast: toastMocks,
}));

import ApiKeysManager from '../ApiKeysManager';

const EXISTING_KEY = {
  id: 'key-1',
  key_prefix: 'al_ro_OLDPREFI',
  label: 'Read-Only API Key',
  created_at: '2026-12-01T15:04:00.000Z',
  last_used_at: null,
};

const CREATED_KEY = {
  id: 'key-2',
  key_prefix: 'al_ro_NEWKEY12',
  label: 'Harvest feed',
  created_at: '2026-12-22T16:30:00.000Z',
  last_used_at: null,
  key: 'al_ro_NEWKEY12_FULL_SECRET_VALUE',
};

const REGENERATED_KEY = {
  id: 'key-3',
  key_prefix: 'al_ro_REGEN999',
  label: 'Read-Only API Key',
  created_at: '2026-12-22T18:00:00.000Z',
  last_used_at: null,
  key: 'al_ro_REGEN999_FULL_SECRET_VALUE',
};

describe('ApiKeysManager', () => {
  beforeEach(() => {
    native.isNativePlatform.mockReturnValue(false);
    farm.current.farmRole = 'owner';
    farm.current.session = { user: { id: 'user-1' } };
    api.getFarmApiKey.mockReset();
    api.createFarmApiKey.mockReset();
    api.regenerateFarmApiKey.mockReset();
    api.revokeFarmApiKey.mockReset();
    toastMocks.success.mockReset();
    toastMocks.error.mockReset();
  });

  it.each(['admin', 'worker', null] as const)('renders nothing when farm_role is %s', (role) => {
    farm.current.farmRole = role;
    const { container } = render(<ApiKeysManager />);
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByTestId('api-keys-manager')).not.toBeInTheDocument();
    expect(api.getFarmApiKey).not.toHaveBeenCalled();
  });

  it('shows the Pro-only state for a free owner and hides create and regenerate', async () => {
    api.getFarmApiKey.mockResolvedValue({ is_pro: false, active_key: null });
    render(<ApiKeysManager />);

    expect(await screen.findByText('API keys are part of Pro.')).toBeInTheDocument();
    expect(screen.getByText('Pro')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /create api key/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^regenerate$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'OpenAPI spec' })).toHaveAttribute('href', '/api/v1/openapi.json');
    expect(screen.getByRole('link', { name: 'OpenAPI spec' })).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('link', { name: 'OpenAPI spec' })).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('links to the website copy of the spec inside the native app', async () => {
    native.isNativePlatform.mockReturnValue(true);
    api.getFarmApiKey.mockResolvedValue({ is_pro: true, active_key: null });
    render(<ApiKeysManager />);
    expect(await screen.findByRole('link', { name: 'OpenAPI spec' }))
      .toHaveAttribute('href', 'https://www.acreledger.app/api/v1/openapi.json');
  });

  it('keeps the new key on screen when the farmer taps outside the dialog', async () => {
    api.getFarmApiKey.mockResolvedValue({ is_pro: true, active_key: null });
    api.createFarmApiKey.mockResolvedValue(CREATED_KEY);
    render(<ApiKeysManager />);
    fireEvent.click(await screen.findByRole('button', { name: /create api key/i }));
    expect(await screen.findByTestId('revealed-api-key')).toBeInTheDocument();
    await new Promise((done) => { setTimeout(done, 0); });

    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
    await new Promise((done) => { setTimeout(done, 0); });
    expect(screen.getByTestId('revealed-api-key')).toHaveTextContent(CREATED_KEY.key);
  });

  it('lets a free owner revoke a lingering key without offering create or regenerate', async () => {
    api.getFarmApiKey.mockResolvedValue({ is_pro: false, active_key: EXISTING_KEY });
    api.revokeFarmApiKey.mockResolvedValue({ revoked: true });
    render(<ApiKeysManager />);

    expect(await screen.findByText(EXISTING_KEY.key_prefix)).toBeInTheDocument();
    expect(screen.getByText('Never used')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /create api key/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^regenerate$/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^revoke$/i }));
    expect(screen.getByText(/immediately stops any integration using this key/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^revoke key$/i }));

    await waitFor(() => expect(api.revokeFarmApiKey).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByText(EXISTING_KEY.key_prefix)).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /create api key/i })).not.toBeInTheDocument();
    expect(screen.getByText('API keys are part of Pro.')).toBeInTheDocument();
  });

  it('creates a key, reveals it once, copies it, and then shows only metadata', async () => {
    api.getFarmApiKey.mockResolvedValue({ is_pro: true, active_key: null });
    api.createFarmApiKey.mockResolvedValue(CREATED_KEY);
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    render(<ApiKeysManager />);

    const labelInput = await screen.findByLabelText('Label');
    expect(labelInput).toHaveValue('Read-Only API Key');
    expect(labelInput).toHaveAttribute('maxlength', '100');
    fireEvent.change(labelInput, { target: { value: 'Harvest feed' } });
    fireEvent.click(screen.getByRole('button', { name: /create api key/i }));

    expect(await screen.findByTestId('revealed-api-key')).toHaveTextContent(CREATED_KEY.key);
    expect(screen.getByText('Copy this key now. For security, it will not be shown again.')).toBeInTheDocument();
    expect(screen.getByText(/GET-only/)).toBeInTheDocument();
    expect(screen.getByText(/Authorization: Bearer <key>/)).toBeInTheDocument();
    expect(screen.getByText(/60 req\/min, 2,000 req\/day/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^copy$/i }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(CREATED_KEY.key));
    expect(toastMocks.success).toHaveBeenCalledWith('API key copied.');

    fireEvent.click(screen.getByRole('button', { name: /^done$/i }));

    await waitFor(() => {
      expect(screen.queryByTestId('revealed-api-key')).not.toBeInTheDocument();
      expect(document.body.innerHTML).not.toContain(CREATED_KEY.key);
    });
    expect(screen.getByText(CREATED_KEY.key_prefix)).toBeInTheDocument();
    expect(screen.getByText(CREATED_KEY.label)).toBeInTheDocument();
    expect(api.createFarmApiKey).toHaveBeenCalledWith('Harvest feed');
  });

  it('regenerates after confirmation, reveals the new key once, and updates the prefix', async () => {
    api.getFarmApiKey.mockResolvedValue({ is_pro: true, active_key: EXISTING_KEY });
    api.regenerateFarmApiKey.mockResolvedValue(REGENERATED_KEY);
    render(<ApiKeysManager />);

    expect(await screen.findByText(EXISTING_KEY.key_prefix)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^regenerate$/i }));
    expect(screen.getByText(/immediately revokes the current key and issues a new one/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^regenerate key$/i }));

    expect(await screen.findByTestId('revealed-api-key')).toHaveTextContent(REGENERATED_KEY.key);
    expect(api.regenerateFarmApiKey).toHaveBeenCalledOnce();
    expect(api.regenerateFarmApiKey).toHaveBeenCalledWith();

    fireEvent.click(screen.getByRole('button', { name: /^done$/i }));

    await waitFor(() => {
      expect(document.body.innerHTML).not.toContain(REGENERATED_KEY.key);
      expect(screen.getByText(REGENERATED_KEY.key_prefix)).toBeInTheDocument();
    });
    expect(screen.queryByText(EXISTING_KEY.key_prefix)).not.toBeInTheDocument();
  });

  it('revokes after confirmation and returns to the create state', async () => {
    api.getFarmApiKey.mockResolvedValue({ is_pro: true, active_key: EXISTING_KEY });
    api.revokeFarmApiKey.mockResolvedValue({ revoked: true });
    render(<ApiKeysManager />);

    expect(await screen.findByText(EXISTING_KEY.key_prefix)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^revoke$/i }));
    expect(screen.getByText(/immediately stops any integration using this key/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^revoke key$/i }));

    expect(await screen.findByRole('button', { name: /create api key/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Label')).toBeInTheDocument();
    expect(screen.queryByText(EXISTING_KEY.key_prefix)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^regenerate$/i })).not.toBeInTheDocument();
    expect(api.revokeFarmApiKey).toHaveBeenCalledOnce();
  });
});
