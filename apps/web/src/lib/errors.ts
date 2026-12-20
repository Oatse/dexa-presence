import { ApiError } from './api';

export function errorMessage(error: unknown): string {
  if (!(error instanceof ApiError))
    return 'Tidak dapat terhubung. Periksa koneksi Anda dan coba lagi.';
  const messages: Record<string, string> = {
    INVALID_CREDENTIALS: 'NIK/email atau kata sandi salah.',
    UNAUTHENTICATED: 'Sesi Anda telah berakhir. Silakan masuk kembali.',
    PASSWORD_CHANGE_REQUIRED: 'Ubah kata sandi Anda untuk melanjutkan.',
    CSRF_REJECTED:
      'Sesi keamanan tidak sesuai. Muat ulang halaman dan coba lagi.',
    RATE_LIMITED: `Terlalu banyak percobaan. Coba lagi dalam ${Math.max(1, Math.ceil((error.retryAfter ?? 60) / 60))} menit.`,
    VALIDATION_FAILED: 'Periksa kembali data yang Anda masukkan.',
    EMAIL_TAKEN:
      'Email kerja sudah digunakan, termasuk oleh karyawan nonaktif.',
    EMPLOYEE_INACTIVE: 'Aktifkan karyawan sebelum mereset kata sandi.',
    WEAK_PASSWORD:
      'Kata sandi baru minimal 8 karakter dan harus berbeda dari kata sandi lama.',
    FILE_TOO_LARGE: 'Ukuran foto melebihi 3 MB. Ambil ulang foto.',
    IMAGE_TOO_LARGE: 'Resolusi foto terlalu besar. Ambil ulang foto.',
    UNSUPPORTED_IMAGE: 'Foto tidak dapat dibaca. Ambil ulang foto.',
    LOCATION_REQUIRED:
      'Lokasi perangkat wajib untuk absen. Izinkan akses lokasi lalu coba lagi.',
    NOT_YET_JOINED: 'Absensi baru bisa dilakukan mulai tanggal bergabung.',
    NOT_CHECKED_IN: 'Anda belum absen masuk hari ini.',
    ALREADY_CHECKED_OUT: 'Anda sudah absen pulang hari ini.',
    ALREADY_CHECKED_IN: 'Anda sudah absen masuk hari ini.',
    IDEMPOTENCY_CONFLICT:
      'Pengiriman foto ini tidak cocok dengan pengiriman sebelumnya. Ambil ulang foto.',
    FORBIDDEN: 'Anda tidak memiliki akses ke halaman ini.',
    NOT_FOUND: 'Data yang Anda cari tidak ditemukan.',
    UPSTREAM_UNAVAILABLE:
      'Layanan sedang tidak tersedia. Coba lagi sebentar lagi.',
    UPSTREAM_TIMEOUT: 'Layanan sedang tidak tersedia. Coba lagi sebentar lagi.',
  };
  return (
    messages[error.code] ??
    `Terjadi kesalahan. Kode referensi: ${error.requestId}`
  );
}
