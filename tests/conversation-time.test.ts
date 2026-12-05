import { expect, test } from 'vitest';
import { formatConversationTime } from '../web/src/utils/conversation-time';

test('missing and invalid timestamps never become a fabricated message time', () => {
  const now = new Date(2026, 4, 12, 10, 30);
  expect(formatConversationTime(undefined, now)).toBeNull();
  expect(formatConversationTime(null, now)).toBeNull();
  expect(formatConversationTime('  ', now)).toBeNull();
  expect(formatConversationTime('not-a-date', now)).toBeNull();
  expect(
    formatConversationTime(now.toISOString(), new Date('invalid')),
  ).toBeNull();
});

test('today uses local hours and minutes with leading zeros', () => {
  const now = new Date(2026, 4, 12, 20, 30);
  expect(
    formatConversationTime(new Date(2026, 4, 12, 8, 5).toISOString(), now),
  ).toBe('08:05');
});

test('yesterday is a calendar day even across month and year boundaries', () => {
  expect(
    formatConversationTime(
      new Date(2026, 2, 31, 23, 55).toISOString(),
      new Date(2026, 3, 1, 0, 5),
    ),
  ).toBe('昨天');
  expect(
    formatConversationTime(
      new Date(2025, 11, 31, 0, 1).toISOString(),
      new Date(2026, 0, 1, 23, 59),
    ),
  ).toBe('昨天');
});

test('other calendar days show their month and day without inventing recency', () => {
  const now = new Date(2026, 4, 12, 10, 30);
  expect(
    formatConversationTime(new Date(2026, 4, 10, 9, 0).toISOString(), now),
  ).toBe('5月10日');
  expect(
    formatConversationTime(new Date(2026, 4, 13, 9, 0).toISOString(), now),
  ).toBe('5月13日');
});
