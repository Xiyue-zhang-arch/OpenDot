/** Format only an existing message timestamp, using the reader's local calendar. */
export function formatConversationTime(
  value?: string | null,
  now: Date = new Date(),
): string | null {
  if (!value?.trim() || !Number.isFinite(now.getTime())) return null;
  const timestamp = new Date(value);
  if (!Number.isFinite(timestamp.getTime())) return null;
  const sameDay = (left: Date, right: Date) =>
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate();
  if (sameDay(timestamp, now))
    return `${String(timestamp.getHours()).padStart(2, '0')}:${String(timestamp.getMinutes()).padStart(2, '0')}`;
  const yesterday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 1,
  );
  if (sameDay(timestamp, yesterday)) return '昨天';
  return `${timestamp.getMonth() + 1}月${timestamp.getDate()}日`;
}
