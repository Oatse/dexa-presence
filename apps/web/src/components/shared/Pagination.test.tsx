import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Pagination } from './Pagination';

const defaults = {
  label: 'Halaman uji',
  page: 1,
  totalPages: 3,
  total: 26,
  limit: 10,
  onPage: vi.fn(),
};

describe('Pagination', () => {
  it.each([
    [1, 26, 3, 'Menampilkan 1–10 dari 26'],
    [2, 26, 3, 'Menampilkan 11–20 dari 26'],
    [3, 26, 3, 'Menampilkan 21–26 dari 26'],
    [1, 0, 0, 'Menampilkan 0–0 dari 0'],
    [4, 26, 3, 'Menampilkan 0–0 dari 26'],
  ])('describes page %i with total %i', (page, total, totalPages, text) => {
    render(
      <Pagination
        {...defaults}
        page={page}
        total={total}
        totalPages={totalPages}
      />,
    );
    expect(screen.getByText(text)).toBeTruthy();
    expect(
      screen
        .getByRole('button', { name: 'Sebelumnya' })
        .hasAttribute('disabled'),
    ).toBe(page <= 1);
    expect(
      screen
        .getByRole('button', { name: 'Berikutnya' })
        .hasAttribute('disabled'),
    ).toBe(page >= Math.max(1, totalPages));
  });

  it('selects a numbered page and both neighbours using the keyboard', async () => {
    const onPage = vi.fn();
    const user = userEvent.setup();
    render(<Pagination {...defaults} page={2} onPage={onPage} />);
    const selected = screen.getByRole('button', {
      name: 'Halaman 2',
    });
    expect(selected.getAttribute('aria-current')).toBe('page');
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Sebelumnya' }),
    );
    await user.keyboard('{Enter}');
    expect(onPage).toHaveBeenLastCalledWith(1);
    selected.focus();
    await user.keyboard(' ');
    expect(onPage).toHaveBeenLastCalledWith(2);
    await user.tab();
    await user.keyboard('{Enter}');
    expect(onPage).toHaveBeenLastCalledWith(3);
    await user.tab();
    await user.keyboard('{Enter}');
    expect(onPage).toHaveBeenLastCalledWith(3);
  });

  it.each([1, 50, 100])(
    'bounds numbered controls for page %i of many pages',
    (page) => {
      render(
        <Pagination {...defaults} page={page} total={1000} totalPages={100} />,
      );
      expect(
        screen
          .getByRole('button', { name: `Halaman ${page}` })
          .getAttribute('aria-current'),
      ).toBe('page');
      expect(screen.getByRole('button', { name: 'Halaman 1' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Halaman 100' })).toBeTruthy();
      expect(screen.getAllByText('…').length).toBeGreaterThan(0);
      expect(screen.getAllByRole('button').length).toBeLessThanOrEqual(7);
      expect(
        screen.getByLabelText(`Halaman ${page} dari 100`).textContent,
      ).toBe(`${page} / 100`);
    },
  );

  it('shows all pages of a short list without ellipsis', () => {
    render(<Pagination {...defaults} totalPages={6} total={60} />);
    expect(screen.queryByText('…')).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(8);
  });
});
