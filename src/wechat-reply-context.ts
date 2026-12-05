import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, WEB_SESSION_SECRET } from './config.js';

const purpose = 'opendot.wechat.reply-context.v1';
const key = crypto
  .createHmac('sha256', WEB_SESSION_SECRET)
  .update(purpose)
  .digest();
type Entry = { token: string; updatedAt: number };

function filename(account: string) {
  return path.join(
    DATA_DIR,
    'config',
    'wechat-reply-contexts',
    crypto.createHash('sha256').update(account).digest('hex') + '.json',
  );
}

function read(account: string): Record<string, Entry> {
  const file = filename(account);
  if (!fs.existsSync(file)) return Object.create(null);
  if (
    fs.lstatSync(file).isSymbolicLink() ||
    fs.statSync(file).size > 4 * 1024 * 1024
  )
    throw new Error('WeChat reply context storage is invalid');
  const envelope = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (envelope.version !== 1)
    throw new Error('Unsupported WeChat reply context version');
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(envelope.iv, 'base64'),
  );
  decipher.setAAD(Buffer.from(purpose + '\0' + account));
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  const decoded = JSON.parse(
    Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8'),
  );
  const result: Record<string, Entry> = Object.create(null);
  for (const [peer, entry] of Object.entries(decoded) as [string, Entry][]) {
    if (
      peer.length <= 1024 &&
      typeof entry?.token === 'string' &&
      entry.token.length <= 65536 &&
      Number.isFinite(entry.updatedAt) &&
      Date.now() - entry.updatedAt < 30 * 86400000
    )
      result[peer] = entry;
  }
  return result;
}

/** Tokens remain opaque transport credentials, never model context or plaintext logs. */
export function loadWeChatReplyTokens(account: string): Map<string, string> {
  return new Map(
    Object.entries(read(account)).map(([peer, entry]) => [peer, entry.token]),
  );
}

export function saveWeChatReplyToken(
  account: string,
  peer: string,
  token: string,
): void {
  if (!account || !peer || peer.length > 1024 || !token || token.length > 65536)
    throw new Error('Invalid WeChat reply context');
  const entries = read(account);
  entries[peer] = { token, updatedAt: Date.now() };
  const bounded = Object.fromEntries(
    Object.entries(entries)
      .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
      .slice(0, 256),
  );
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(purpose + '\0' + account));
  const ciphertext = Buffer.concat([
    cipher.update(JSON.stringify(bounded), 'utf8'),
    cipher.final(),
  ]);
  const file = filename(account);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  if (fs.lstatSync(path.dirname(file)).isSymbolicLink())
    throw new Error('WeChat reply context directory is invalid');
  const temporary = file + '.' + crypto.randomUUID() + '.tmp';
  try {
    fs.writeFileSync(
      temporary,
      JSON.stringify({
        version: 1,
        iv: iv.toString('base64'),
        tag: cipher.getAuthTag().toString('base64'),
        ciphertext: ciphertext.toString('base64'),
      }),
      { flag: 'wx', mode: 0o600 },
    );
    fs.renameSync(temporary, file);
  } finally {
    if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
  }
}
