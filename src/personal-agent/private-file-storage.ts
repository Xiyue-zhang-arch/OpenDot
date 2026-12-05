import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

let cachedSid: string | undefined;
function windowsBinary(name: string) {
  return path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', name);
}
function currentWindowsSid() {
  if (cachedSid) return cachedSid;
  const result = spawnSync(
    windowsBinary('whoami.exe'),
    ['/user', '/fo', 'csv', '/nh'],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 10000,
      maxBuffer: 65536,
    },
  );
  const sid = result.stdout?.match(/S-1-5-\d+(?:-\d+)+/)?.[0];
  if (result.status !== 0 || !sid)
    throw new Error('Cannot verify Windows storage identity');
  return (cachedSid = sid);
}

/** Windows chmod bits do not describe NTFS access. Check the real DACL instead. */
function assertWindowsPrivateAcl(filename: string, directory: boolean) {
  const script = `
$ErrorActionPreference='Stop'
[Console]::InputEncoding=[System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
$data=[Console]::In.ReadToEnd() | ConvertFrom-Json
$acl=Get-Acl -LiteralPath $data.path
$rules=@($acl.Access | ForEach-Object { @{sid=$_.IdentityReference.Translate([System.Security.Principal.SecurityIdentifier]).Value;type=$_.AccessControlType.ToString();rights=[long]$_.FileSystemRights} })
@{owner=$acl.GetOwner([System.Security.Principal.SecurityIdentifier]).Value;protected=$acl.AreAccessRulesProtected;rules=$rules} | ConvertTo-Json -Compress -Depth 4
`;
  const result = spawnSync(
    windowsBinary('WindowsPowerShell\\v1.0\\powershell.exe'),
    ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
    {
      input: JSON.stringify({ path: filename }),
      encoding: 'utf8',
      windowsHide: true,
      timeout: 10000,
      maxBuffer: 65536,
    },
  );
  if (result.status !== 0)
    throw new Error('Cannot verify Windows private storage ACL');
  let acl: {
    owner: string;
    protected: boolean;
    rules: { sid: string; type: string; rights: number }[];
  };
  try {
    acl = JSON.parse(result.stdout.replace(/^\uFEFF/, '').trim());
  } catch {
    throw new Error('Cannot verify Windows private storage ACL');
  }
  const sid = currentWindowsSid();
  const allowed = new Set([sid, 'S-1-5-18', 'S-1-5-32-544']);
  if (
    !allowed.has(acl.owner) ||
    (directory && !acl.protected) ||
    !Array.isArray(acl.rules) ||
    acl.rules.some((rule) => rule.type === 'Allow' && !allowed.has(rule.sid)) ||
    !acl.rules.some(
      (rule) =>
        rule.type === 'Allow' &&
        rule.sid === sid &&
        (rule.rights & 0x1f01ff) === 0x1f01ff,
    )
  )
    throw new Error('Windows private storage ACL is unsafe');
}

export function assertPrivatePath(filename: string, directory: boolean) {
  const stat = fs.lstatSync(filename);
  if (
    stat.isSymbolicLink() ||
    (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)
  )
    throw new Error('Private storage must not use links or special files');
  if (process.platform === 'win32')
    assertWindowsPrivateAcl(filename, directory);
  else if ((stat.mode & 0o077) !== 0)
    throw new Error('Private storage permissions are unsafe');
  return stat;
}

export function ensurePrivateDirectory(
  directory: string,
  onCreated?: () => void,
) {
  let created = false;
  try {
    fs.mkdirSync(directory, { mode: 0o700 });
    created = true;
    onCreated?.();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  if (created && process.platform === 'win32') {
    const sid = currentWindowsSid();
    const result = spawnSync(
      windowsBinary('icacls.exe'),
      [
        directory,
        '/inheritance:r',
        '/grant:r',
        `*${sid}:(OI)(CI)F`,
        '*S-1-5-18:(OI)(CI)F',
        '*S-1-5-32-544:(OI)(CI)F',
      ],
      {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 10000,
        maxBuffer: 65536,
      },
    );
    if (result.status !== 0)
      throw new Error('Cannot protect Windows private storage');
  }
  assertPrivatePath(directory, true);
  return directory;
}

export function syncDirectory(directory: string) {
  // Windows has no Node directory fsync. The file is flushed with fsync and
  // exclusive creation plus a content digest reconciles a lost result receipt.
  if (process.platform === 'win32') return;
  const descriptor = fs.openSync(directory, 'r');
  try {
    fs.fsyncSync(descriptor);
  } finally {
    fs.closeSync(descriptor);
  }
}
