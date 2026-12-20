import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { EvidenceButtons } from './EvidenceButtons';

it('explains each expired photo and keeps available photos selectable', async () => {
  const onSelect = vi.fn();
  const { rerender } = render(
    <EvidenceButtons
      evidence={['CHECK_OUT']}
      expired={['CHECK_IN']}
      onSelect={onSelect}
    />,
  );
  expect(
    screen.getByText('Foto masuk dihapus (masa simpan berakhir)'),
  ).toBeTruthy();
  expect(screen.queryByText('Foto tidak tersedia.')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Foto masuk' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Foto pulang' }));
  expect(onSelect).toHaveBeenCalledWith('CHECK_OUT');
  rerender(
    <EvidenceButtons
      evidence={[]}
      expired={['CHECK_IN', 'CHECK_OUT']}
      onSelect={onSelect}
    />,
  );
  expect(
    screen.getByText('Foto pulang dihapus (masa simpan berakhir)'),
  ).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
});

it('keeps the existing message for attendance without evidence', () => {
  render(<EvidenceButtons evidence={[]} expired={[]} onSelect={vi.fn()} />);
  expect(screen.getByText('Foto tidak tersedia.')).toBeTruthy();
  expect(screen.queryByText(/masa simpan/)).toBeNull();
});
