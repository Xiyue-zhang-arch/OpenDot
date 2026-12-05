import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, expect, test, vi } from 'vitest';
import { readWorkspacePath } from '../src/personal-agent/workspace-file-reader.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-file-reader-'));
const workspace = { folder: 'unused', customCwd: path.join(root, 'paper') };
fs.mkdirSync(workspace.customCwd);
const authorize = () => {};
afterEach(() => vi.unstubAllEnvs());
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

test('reads the actual bounded workspace and lists at most 100 directory entries', async () => {
  fs.writeFileSync(
    path.join(workspace.customCwd, 'evidence.txt'),
    '中文论文证据 SYNTHETIC',
  );
  expect(await readWorkspacePath(workspace, 'evidence.txt', authorize)).toBe(
    '中文论文证据 SYNTHETIC',
  );
  const directory = path.join(workspace.customCwd, 'many');
  fs.mkdirSync(directory);
  for (let index = 0; index < 105; index++)
    fs.writeFileSync(path.join(directory, `entry-${index}.txt`), '');
  const list = JSON.parse(
    await readWorkspacePath(workspace, 'many', authorize),
  );
  expect(list.entries).toHaveLength(100);
  expect(list.truncated).toBe(true);
  expect(list.path).toBe('many');
  expect(list.type).toBe('directory');
});

test('rejects escaping paths, junctions, hard links, binary and oversized files', async () => {
  const outside = path.join(root, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'private.txt'), 'must not be disclosed');
  await expect(
    readWorkspacePath(workspace, '../outside/private.txt', authorize),
  ).rejects.toThrow('traversal');
  await expect(
    readWorkspacePath(workspace, path.join(outside, 'private.txt'), authorize),
  ).rejects.toThrow();
  fs.symlinkSync(
    outside,
    path.join(workspace.customCwd, 'escape'),
    process.platform === 'win32' ? 'junction' : 'dir',
  );
  await expect(
    readWorkspacePath(workspace, 'escape/private.txt', authorize),
  ).rejects.toThrow('traversal');
  fs.linkSync(
    path.join(outside, 'private.txt'),
    path.join(workspace.customCwd, 'hardlink.txt'),
  );
  await expect(
    readWorkspacePath(workspace, 'hardlink.txt', authorize),
  ).rejects.toThrow('regular');
  fs.writeFileSync(
    path.join(workspace.customCwd, 'binary.bin'),
    Buffer.from([0xff, 0x00]),
  );
  await expect(
    readWorkspacePath(workspace, 'binary.bin', authorize),
  ).rejects.toThrow('UTF-8');
  fs.writeFileSync(
    path.join(workspace.customCwd, 'large.txt'),
    'a'.repeat(65537),
  );
  await expect(
    readWorkspacePath(workspace, 'large.txt', authorize),
  ).rejects.toThrow('64 KiB');
});

test('checks authorization before and after reading and never returns revoked data', async () => {
  fs.writeFileSync(
    path.join(workspace.customCwd, 'revoked.txt'),
    'synthetic revocable evidence',
  );
  const check = vi.fn(() => {
    if (check.mock.calls.length >= 2) throw new Error('revoked');
  });
  await expect(
    readWorkspacePath(workspace, 'revoked.txt', check),
  ).rejects.toThrow('revoked');
  expect(check).toHaveBeenCalledTimes(2);
});

function syntheticPdf() {
  const stream = 'BT /F1 12 Tf 72 720 Td (SYNTHETIC_PDF_EVIDENCE) Tj ET';
  const bodies = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let index = 0; index < bodies.length; index++) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${bodies[index]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf +=
    'xref\n0 6\n0000000000 65535 f \n' +
    offsets
      .slice(1)
      .map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n')
      .join('');
  pdf += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}

test('extracts real PDF text through the installed bounded pdftotext process', async () => {
  const executable =
    process.platform === 'win32'
      ? path.join(
          process.env.LOCALAPPDATA ?? '',
          'Programs/MiKTeX/miktex/bin/x64/pdftotext.exe',
        )
      : '/usr/bin/pdftotext';
  if (!fs.existsSync(executable)) return; // optional system dependency, explicit missing-tool test below
  vi.stubEnv('MINICLAW_PDFTOTEXT_PATH', executable);
  fs.writeFileSync(
    path.join(workspace.customCwd, 'synthetic.pdf'),
    syntheticPdf(),
  );
  const result = JSON.parse(
    await readWorkspacePath(workspace, 'synthetic.pdf', authorize, {
      start_page: 1,
      end_page: 1,
    }),
  );
  expect(result.content).toContain('SYNTHETIC_PDF_EVIDENCE');
  expect(result.first_page).toBe(1);
  expect(result.last_page_limit).toBe(1);
    expect(
      JSON.parse(
        await readWorkspacePath(workspace, 'synthetic.pdf', authorize),
      ).content,
    ).toContain('SYNTHETIC_PDF_EVIDENCE');
}, 20000);

test('PDF ranges and missing extractor fail clearly without a shell fallback', async () => {
  fs.writeFileSync(
    path.join(workspace.customCwd, 'unavailable.pdf'),
    syntheticPdf(),
  );
  await expect(
    readWorkspacePath(workspace, 'unavailable.pdf', authorize, {
      start_page: 1,
      end_page: 13,
    }),
  ).rejects.toThrow('at most 12 pages');
  vi.stubEnv('MINICLAW_PDFTOTEXT_PATH', path.join(root, 'not-installed.exe'));
  await expect(
    readWorkspacePath(workspace, 'unavailable.pdf', authorize),
  ).rejects.toThrow('unavailable');
});
