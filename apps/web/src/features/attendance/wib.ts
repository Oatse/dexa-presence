const zone = { timeZone: 'Asia/Jakarta' } as const;
const time = new Intl.DateTimeFormat('en-GB', {
  ...zone,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const seconds = new Intl.DateTimeFormat('id-ID', {
  ...zone,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
const date = new Intl.DateTimeFormat('id-ID', {
  ...zone,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

/** HH:mm in WIB. */
export const wibTime = (instant: Date | string) =>
  time.format(new Date(instant));
export const wibDate = (instant: Date) => date.format(instant);
/** Kamis, 17 Desember 2026 18.02.47 WIB */
export const wibStampTime = (instant: Date | string) =>
  `${wibDate(new Date(instant))} ${seconds.format(new Date(instant))} WIB`;

export const wibWorkDate = (value: string) =>
  wibDate(new Date(`${value}T00:00:00+07:00`));
export const attendanceDuration = (seconds: number | null) =>
  seconds === null
    ? '—'
    : `${Math.floor(seconds / 3600)} j ${Math.floor((seconds % 3600) / 60)} m`;
export const wibTimeLabel = (instant: string | null) =>
  instant ? `${wibTime(instant)} WIB` : '—';
