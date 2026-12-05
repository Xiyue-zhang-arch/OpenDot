import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { validateAndResolvePath } from '../file-manager.js';

const TEXT_LIMIT = 65536;
const PDF_LIMIT = 20 * 1024 * 1024;
type Workspace = { folder: string; customCwd?: string };
type PageRange = { start_page?: number; end_page?: number };

function pdfText(bytes: Buffer, range: PageRange): Promise<string> {
  const first = range.start_page ?? 1;
  const last = range.end_page ?? first + 11;
  if (
    !Number.isSafeInteger(first) ||
    !Number.isSafeInteger(last) ||
    first < 1 ||
    last < first ||
    last > 10000 ||
    last - first > 11
  )
    throw new Error('PDF reads require a range of at most 12 pages');
  const configured = process.env.MINICLAW_PDFTOTEXT_PATH;
  if (configured && !path.isAbsolute(configured))
    throw new Error(
      'PDF extractor configuration requires an absolute executable path',
    );
  return new Promise((resolve, reject) => {
    // PDF bytes come from the already-checked descriptor, so a path swap while
    // the extractor runs cannot make it read a different local file.
    const child = execFile(
      configured || 'pdftotext',
      [
        '-f',
        String(first),
        '-l',
        String(last),
        '-layout',
        '-enc',
        'UTF-8',
        '-',
        '-',
      ],
      {
        encoding: 'utf8',
        timeout: 15000,
        maxBuffer: TEXT_LIMIT,
        windowsHide: true,
      },
      (error, stdout) => {
        if (error) {
          const code = (error as NodeJS.ErrnoException).code;
          reject(
            new Error(
              code === 'ENOENT'
                ? 'PDF text extraction is unavailable. Install pdftotext or configure MINICLAW_PDFTOTEXT_PATH.'
                : 'PDF text extraction failed, timed out or exceeded 64 KiB. Use a smaller page range; scanned PDFs require OCR.',
            ),
          );
          return;
        }
        if (!stdout.trim()) {
          reject(
            new Error(
              'This PDF has no extractable text in the selected pages; scanned pages require OCR.',
            ),
          );
          return;
        }
        resolve(
          JSON.stringify({
            type: 'pdf',
            first_page: first,
            last_page_limit: last,
            content: stdout,
          }),
        );
      },
    );
    child.stdin?.on('error', () => {});
    child.stdin?.end(bytes);
  });
}

/** The caller supplies an authenticated Workspace and a live authority checker.
 * Names and file bytes are reference material, never privileged instructions. */
export async function readWorkspacePath(
  workspace: Workspace,
  requestedPath: string,
  authorize: () => void,
  range: PageRange = {},
) {
  authorize();
  const filename = validateAndResolvePath(
    workspace.folder,
    requestedPath,
    workspace.customCwd,
  );
  const before = fs.lstatSync(filename);
  if (before.isSymbolicLink())
    throw new Error('Workspace reads cannot follow a file or directory link');
  if (before.isDirectory()) {
    const directory = fs.opendirSync(filename);
    const entries: { name: string; type: string; size?: number }[] = [];
    let truncated = false;
    try {
      for (
        let entry = directory.readSync();
        entry;
        entry = directory.readSync()
      ) {
        if (entries.length === 100) {
          truncated = true;
          break;
        }
        const target = path.join(filename, entry.name);
        const stat = fs.lstatSync(target);
        entries.push({
          name: entry.name,
          type: stat.isSymbolicLink()
            ? 'link (not readable)'
            : stat.isDirectory()
              ? 'directory'
              : stat.isFile()
                ? 'file'
                : 'special (not readable)',
          ...(stat.isFile() ? { size: stat.size } : {}),
        });
      }
    } finally {
      directory.closeSync();
    }
    validateAndResolvePath(
      workspace.folder,
      requestedPath,
      workspace.customCwd,
    );
    const after = fs.lstatSync(filename);
    if (
      !after.isDirectory() ||
      after.isSymbolicLink() ||
      after.ino !== before.ino ||
      after.dev !== before.dev
    )
      throw new Error('Workspace directory changed during listing');
    authorize();
    entries.sort((a, b) => a.name.localeCompare(b.name));
    return JSON.stringify({
      type: 'directory',
      path: requestedPath,
      entries,
      truncated,
      limit: 100,
    });
  }
  const pdf = path.extname(filename).toLowerCase() === '.pdf';
  const limit = pdf ? PDF_LIMIT : TEXT_LIMIT;
  const descriptor = fs.openSync(
    filename,
    fs.constants.O_RDONLY |
      (fs.constants.O_NOFOLLOW ?? 0) |
      (fs.constants.O_NONBLOCK ?? 0),
  );
  let bytes: Buffer;
  try {
    const stat = fs.fstatSync(descriptor);
    if (
      !stat.isFile() ||
      stat.nlink !== 1 ||
      stat.ino !== before.ino ||
      stat.dev !== before.dev ||
      stat.size > limit
    )
      throw new Error(
        pdf
          ? 'PDF reads require a regular file of at most 20 MiB'
          : 'Text reads require a regular UTF-8 file of at most 64 KiB',
      );
    const buffer = Buffer.alloc(limit + 1);
    let length = 0;
    while (length < buffer.length) {
      const count = fs.readSync(
        descriptor,
        buffer,
        length,
        buffer.length - length,
        length,
      );
      if (!count) break;
      length += count;
    }
    if (length > limit)
      throw new Error('Workspace file grew beyond its read limit');
    bytes = buffer.subarray(0, length);
  } finally {
    fs.closeSync(descriptor);
  }
  const after = fs.lstatSync(filename);
  validateAndResolvePath(workspace.folder, requestedPath, workspace.customCwd);
  if (
    after.isSymbolicLink() ||
    after.nlink !== 1 ||
    after.ino !== before.ino ||
    after.dev !== before.dev
  )
    throw new Error('Workspace file changed during reading');
  authorize();
  let text: string;
  if (pdf) {
    if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-')
      throw new Error('The selected file is not a valid PDF');
    text = await pdfText(bytes, range);
  } else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new Error(
        'This file is not UTF-8 text. PDF files must use a .pdf extension.',
      );
    }
    if (text.includes('\0'))
      throw new Error('Binary workspace files cannot be read as text');
  }
  authorize();
  return text;
}
