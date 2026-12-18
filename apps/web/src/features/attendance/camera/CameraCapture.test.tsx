import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient } from '../../../lib/api';
import { CameraCapture } from './CameraCapture';

const receipt = {
  attendanceId: 'synthetic-attendance',
  type: 'CHECK_IN',
  occurredAt: '2026-12-18T01:05:00.000Z',
};
let tracks: { stop: ReturnType<typeof vi.fn> }[];
let getUserMedia: ReturnType<typeof vi.fn>;
let drawImage: ReturnType<typeof vi.fn>;
let blobs: number;

function stream() {
  const track = { stop: vi.fn() };
  tracks.push(track);
  return { getTracks: () => [track] };
}

beforeEach(() => {
  tracks = [];
  blobs = 0;
  getUserMedia = vi.fn(() => Promise.resolve(stream()));
  drawImage = vi.fn();
  Object.defineProperty(window, 'isSecureContext', {
    value: true,
    configurable: true,
  });
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia },
    configurable: true,
  });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoWidth', {
    get: () => 1920,
    configurable: true,
  });
  Object.defineProperty(HTMLVideoElement.prototype, 'videoHeight', {
    get: () => 1080,
    configurable: true,
  });
  // jsdom has no modal dialogs; opening is enough for these tests.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage,
  } as never);
  HTMLCanvasElement.prototype.toBlob = function (callback) {
    callback(new Blob([`jpeg-${++blobs}`], { type: 'image/jpeg' }));
  };
  vi.stubGlobal('URL', {
    ...URL,
    createObjectURL: vi.fn(() => 'blob:synthetic'),
    revokeObjectURL: vi.fn(),
  });
});

function mount(
  onClose = vi.fn(),
  action: 'check-in' | 'check-out' = 'check-in',
) {
  const view = render(
    <QueryClientProvider client={queryClient}>
      <CameraCapture action={action} onClose={onClose} />
    </QueryClientProvider>,
  );
  return { ...view, onClose };
}
const captureButton = () =>
  screen.getByRole<HTMLButtonElement>('button', { name: 'Ambil foto' });
async function cameraReady() {
  const video = screen.getByLabelText('Pratinjau kamera');
  await waitFor(() =>
    expect((video as HTMLVideoElement).srcObject).toBeTruthy(),
  );
  expect(captureButton().disabled).toBe(true);
  fireEvent(video, new Event('loadeddata'));
  expect(captureButton().disabled).toBe(false);
}
async function takePhoto() {
  await cameraReady();
  await userEvent.click(captureButton());
  await screen.findByRole('img', { name: 'Foto yang akan dikirim' });
}
function sent(call: unknown[]) {
  const [path, init] = call as [string, RequestInit];
  const photo = (init.body as FormData).get('photo') as File;
  return {
    path,
    key: new Headers(init.headers).get('Idempotency-Key'),
    photo,
  };
}

describe('CameraCapture', () => {
  it('captures unmirrored at 1280px, retakes with a new stream, then confirms', async () => {
    const fetchMock = vi.fn(() =>
      Promise.resolve(new Response(JSON.stringify(receipt), { status: 201 })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const { onClose } = mount();
    expect(getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: 'user' },
      audio: false,
    });
    // The preview must match the saved photo, so it is never mirrored.
    expect(screen.getByLabelText('Pratinjau kamera').className).not.toContain(
      'scale-x',
    );
    await takePhoto();
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1280, 720);
    expect(tracks[0]!.stop).toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Ambil ulang' }));
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    await takePhoto();
    expect(tracks[1]!.stop).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Kirim' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const request = sent(fetchMock.mock.calls[0]!);
    expect(request.path).toBe('/api/v1/attendances/check-in');
    expect(request.key).toMatch(/^[0-9a-f-]{36}$/);
    expect(await request.photo.text()).toBe('jpeg-2');
  });

  it('keeps the same photo and key after a network failure and uses a new key after retake', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'UPSTREAM_TIMEOUT' }), {
          status: 504,
        }),
      )
      .mockResolvedValue(
        new Response(JSON.stringify(receipt), { status: 201 }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const { onClose } = mount();
    await takePhoto();
    await userEvent.click(screen.getByRole('button', { name: 'Kirim' }));
    await screen.findByText(/Tidak dapat terhubung/);
    await userEvent.click(
      screen.getByRole('button', { name: 'Coba kirim lagi' }),
    );
    await screen.findByText(/Layanan sedang tidak tersedia/);
    const [first, second] = fetchMock.mock.calls.map(sent);
    expect(second!.key).toBe(first!.key);
    expect(await second!.photo.text()).toBe(await first!.photo.text());
    expect(getUserMedia).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole('button', { name: 'Ambil ulang' }));
    await takePhoto();
    await userEvent.click(screen.getByRole('button', { name: 'Kirim' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const third = sent(fetchMock.mock.calls[2]!);
    expect(third.key).not.toBe(first!.key);
    expect(await third.photo.text()).toBe('jpeg-2');
  });

  it('posts checkout and retries the same captured bytes and key', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ...receipt, type: 'CHECK_OUT' }), {
          status: 201,
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const { onClose } = mount(vi.fn(), 'check-out');
    expect(screen.getByRole('dialog', { name: 'Absen Pulang' })).toBeTruthy();
    await takePhoto();
    await userEvent.click(screen.getByRole('button', { name: 'Kirim' }));
    await screen.findByText(/Tidak dapat terhubung/);
    await userEvent.click(
      screen.getByRole('button', { name: 'Coba kirim lagi' }),
    );
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    const [first, second] = fetchMock.mock.calls.map(sent);
    expect(first!.path).toBe('/api/v1/attendances/check-out');
    expect(second!.path).toBe(first!.path);
    expect(second!.key).toBe(first!.key);
    expect(await second!.photo.text()).toBe(await first!.photo.text());
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it.each(['ALREADY_CHECKED_IN', 'ALREADY_CHECKED_OUT', 'NOT_CHECKED_IN'])(
    'closes when the server reports %s',
    async (code) => {
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(
            new Response(JSON.stringify({ code }), { status: 409 }),
          ),
      );
      const { onClose } = mount(
        vi.fn(),
        code === 'ALREADY_CHECKED_IN' ? 'check-in' : 'check-out',
      );
      await takePhoto();
      await userEvent.click(screen.getByRole('button', { name: 'Kirim' }));
      await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    },
  );

  it('disables submit while the request is pending', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => undefined)),
    );
    mount();
    await takePhoto();
    await userEvent.click(screen.getByRole('button', { name: 'Kirim' }));
    for (const name of ['Mengirim…', 'Ambil ulang'])
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name }).disabled,
      ).toBe(true);
  });

  it('closes on Escape and stops tracks on cancel and unmount, including a late stream', async () => {
    const { onClose, unmount } = mount();
    await cameraReady();
    fireEvent(
      screen.getByRole('dialog', { name: 'Absen Masuk' }),
      new Event('cancel', { cancelable: true }),
    );
    expect(onClose).toHaveBeenCalled();
    unmount();
    expect(tracks[0]!.stop).toHaveBeenCalled();

    let resolve: (value: unknown) => void = () => undefined;
    getUserMedia.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    mount().unmount();
    resolve(stream());
    await waitFor(() => expect(tracks[1]!.stop).toHaveBeenCalled());
  });

  it.each([
    ['NotAllowedError', /Akses kamera ditolak/],
    ['NotFoundError', /Kamera tidak ditemukan/],
    ['NotReadableError', /sedang dipakai aplikasi lain/],
  ])('explains %s and retries', async (name, message) => {
    getUserMedia.mockRejectedValueOnce(new DOMException('denied', name));
    mount();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(message);
    expect(alert.textContent).toContain('hubungi HR');
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }));
    await cameraReady();
    expect(getUserMedia).toHaveBeenCalledTimes(2);
  });

  it('explains an insecure origin without asking for the camera', async () => {
    Object.defineProperty(window, 'isSecureContext', {
      value: false,
      configurable: true,
    });
    mount();
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /koneksi aman \(HTTPS\).*hubungi HR/,
    );
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});
