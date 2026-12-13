import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DeletionProvider } from './DeletionProvider';
import { useDeletions } from './useDeletions';

const state = vi.hoisted(() => ({ remove: vi.fn(async () => true), toast: vi.fn() }));
vi.mock('sonner', () => ({ toast: state.toast }));
vi.mock('@/store/farmStore', () => ({ useFarm: () => ({ farm_id: 'farm', deleteField: state.remove }) }));

function Fields() {
  const { fields } = useDeletions();
  return <button onClick={() => fields.requestDelete(['field'], 'Delete field', 'Field')}>
    {fields.pending.has('field') ? 'Pending' : 'Delete'}
  </button>;
}

afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

it('keeps Undo available across route changes for the entire window', async () => {
  vi.useFakeTimers();
  const view = render(<DeletionProvider><Fields /></DeletionProvider>);
  fireEvent.click(screen.getByText('Delete'));
  view.rerender(<DeletionProvider><div>Other page</div></DeletionProvider>);
  await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
  expect(state.remove).not.toHaveBeenCalled();
  view.rerender(<DeletionProvider><Fields /></DeletionProvider>);
  expect(screen.getByText('Pending')).toBeVisible();
  act(() => state.toast.mock.calls[0][1].action.onClick());
  await act(async () => { await vi.advanceTimersByTimeAsync(1001); });
  expect(screen.getByText('Delete')).toBeVisible();
  expect(state.remove).not.toHaveBeenCalled();
});
