const VN_OFFSET_MS = 7 * 60 * 60 * 1000;
const WEEKDAYS = ['CN', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];

const pad = (value: number) => String(value).padStart(2, '0');

/** Wall-clock parts of an instant in Vietnam time (UTC+7, no DST). */
export function vnParts(value: Date | string) {
  const date = new Date(new Date(value).getTime() + VN_OFFSET_MS);

  return {
    date: `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`,
    weekday: date.getUTCDay(),
    time: `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`,
  };
}

export function formatRange(startsAt: Date | string, endsAt: Date | string) {
  const start = vnParts(startsAt);
  const [year, month, day] = start.date.split('-');

  return `${WEEKDAYS[start.weekday]} ${day}/${month}/${year} ${start.time}-${vnParts(endsAt).time}`;
}

export function formatNow(now = new Date()) {
  const parts = vnParts(now);
  return `${WEEKDAYS[parts.weekday]}, ${parts.date} ${parts.time} (giờ Việt Nam)`;
}

export function vnDayStart(date: string) {
  return new Date(`${date}T00:00:00+07:00`);
}
