import { create } from 'zustand';
import { api, apiFetch, computeUploadTimeoutMs } from '../api/client';
import { useAuthStore } from './auth';

export interface FileEntry {
  name: string;
  path: string;
  type: 'file' | 'directory';
  size: number;
  modifiedAt: string;
  isSystem: boolean;
  absolutePath?: string;
}

export interface UploadProgress {
  total: number;
  completed: number;
  currentFile: string;
  /** bytes for current batch */
  totalBytes: number;
  uploadedBytes: number;
}

interface FileState {
  files: Record<string, FileEntry[]>;
  currentPath: Record<string, string>;
  listings: Record<string, FileListingState>;
  loading: boolean;
  uploading: boolean;
  uploadProgress: UploadProgress | null;
  error: string | null;

  loadFiles: (
    jid: string,
    path?: string,
    isCurrent?: () => boolean,
  ) => Promise<void>;
  uploadFiles: (
    jid: string,
    files: File[],
    basePath?: string,
    scope?: {
      isCurrent: () => boolean;
      onProgress: (progress: UploadProgress) => void;
    },
  ) => Promise<boolean>;
  deleteFile: (jid: string, filePath: string) => Promise<boolean>;
  createDirectory: (
    jid: string,
    parentPath: string,
    name: string,
  ) => Promise<void>;
  navigateTo: (jid: string, path: string) => void;
  getFileContent: (jid: string, filePath: string) => Promise<string | null>;
  saveFileContent: (
    jid: string,
    filePath: string,
    content: string,
  ) => Promise<boolean>;
}

export interface FileListingState {
  ownerId: string | null;
  jid: string;
  path: string;
  requestId: number;
  loading: boolean;
  error: string | null;
}

/** Errors describe one authorized directory read, never a global operation. */
export function fileListingKey(
  ownerId: string | null,
  jid: string,
  path: string,
): string {
  return JSON.stringify([ownerId, jid, path]);
}

let listingOwner = useAuthStore.getState().user?.id ?? null;
let listingOwnerEpoch = 0;
let listingRequestSequence = 0;
const latestListingRequests = new Map<string, number>();

function syncListingOwner(ownerId: string | null) {
  if (listingOwner === ownerId) return;
  listingOwner = ownerId;
  listingOwnerEpoch += 1;
  latestListingRequests.clear();
  useFileStore.setState({
    files: {},
    currentPath: {},
    listings: {},
    loading: false,
    error: null,
  });
}

function anyListingLoading(listings: Record<string, FileListingState>) {
  return Object.values(listings).some((listing) => listing.loading);
}

export function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  const binary = Array.from(bytes, (b) => String.fromCharCode(b)).join('');
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export const useFileStore = create<FileState>((set, get) => ({
  files: {},
  currentPath: {},
  listings: {},
  loading: false,
  uploading: false,
  uploadProgress: null,
  error: null,

  loadFiles: async (jid: string, path?: string, isCurrent?: () => boolean) => {
    const ownerId = useAuthStore.getState().user?.id ?? null;
    syncListingOwner(ownerId);
    if (!ownerId || (isCurrent && !isCurrent())) return;
    const ownerEpoch = listingOwnerEpoch;
    const targetPath = path !== undefined ? path : get().currentPath[jid] || '';
    const key = fileListingKey(ownerId, jid, targetPath);
    const requestId = ++listingRequestSequence;
    latestListingRequests.set(jid, requestId);
    const current = () =>
      listingOwnerEpoch === ownerEpoch &&
      useAuthStore.getState().user?.id === ownerId &&
      latestListingRequests.get(jid) === requestId &&
      (!isCurrent || isCurrent());
    set((state) => {
      const listings = Object.fromEntries(
        Object.entries(state.listings).map(([existingKey, listing]) => [
          existingKey,
          listing.jid === jid && listing.loading
            ? { ...listing, loading: false }
            : listing,
        ]),
      );
      listings[key] = {
        ownerId,
        jid,
        path: targetPath,
        requestId,
        loading: true,
        error: null,
      };
      return {
        listings,
        loading: anyListingLoading(listings),
        ...(!isCurrent ? { error: null } : {}),
      };
    });
    try {
      const params = new URLSearchParams();
      if (targetPath) params.set('path', targetPath);

      const data = await api.get<{ files: FileEntry[]; currentPath: string }>(
        `/api/groups/${encodeURIComponent(jid)}/files?${params}`,
      );

      if (!current()) return;
      set((state) => {
        const canonicalKey = fileListingKey(ownerId, jid, data.currentPath);
        const completed = {
          ownerId,
          jid,
          path: targetPath,
          requestId,
          loading: false,
          error: null,
        };
        const listings = {
          ...state.listings,
          [key]: completed,
          [canonicalKey]: { ...completed, path: data.currentPath },
        };
        return {
          files: { ...state.files, [jid]: data.files },
          currentPath: { ...state.currentPath, [jid]: data.currentPath },
          listings,
          loading: anyListingLoading(listings),
        };
      });
    } catch (err) {
      if (!current()) return;
      const msg =
        err instanceof Error
          ? err.message
          : typeof err === 'object' &&
              err !== null &&
              'message' in err &&
              typeof err.message === 'string'
            ? err.message
            : '文件列表加载失败，请重试。';
      console.error('Failed to load files:', err);
      set((state) => {
        const listings = {
          ...state.listings,
          [key]: {
            ownerId,
            jid,
            path: targetPath,
            requestId,
            loading: false,
            error: msg,
          },
        };
        return {
          listings,
          loading: anyListingLoading(listings),
          ...(!isCurrent ? { error: msg } : {}),
        };
      });
    } finally {
      // A caller can leave while its directory read is in flight. Settle only
      // that still-current request, without touching a successor or new owner.
      if (
        listingOwnerEpoch === ownerEpoch &&
        useAuthStore.getState().user?.id === ownerId &&
        latestListingRequests.get(jid) === requestId &&
        get().listings[key]?.loading
      ) {
        set((state) => {
          const listings = {
            ...state.listings,
            [key]: { ...state.listings[key], loading: false },
          };
          return { listings, loading: anyListingLoading(listings) };
        });
      }
    }
  },

  uploadFiles: async (
    jid: string,
    files: File[],
    basePath?: string,
    scope?: {
      isCurrent: () => boolean;
      onProgress: (progress: UploadProgress) => void;
    },
  ) => {
    if (files.length === 0) return false;

    const total = files.length;
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
    const updateProgress = (progress: UploadProgress) => {
      if (scope) {
        if (scope.isCurrent()) scope.onProgress(progress);
      } else set({ uploadProgress: progress });
    };
    if (!scope) set({ uploading: true });
    updateProgress({
      total,
      completed: 0,
      currentFile: files[0].name,
      totalBytes,
      uploadedBytes: 0,
    });

    const targetBase =
      basePath !== undefined ? basePath : get().currentPath[jid] || '';
    const apiUrl = `/api/groups/${encodeURIComponent(jid)}/files`;
    let uploadedBytes = 0;

    try {
      for (let i = 0; i < files.length; i++) {
        if (scope && !scope.isCurrent()) return false;
        const file = files[i];

        // For folder uploads, webkitRelativePath = "folderName/sub/file.txt"
        // Extract directory portion to preserve structure
        const relativePath = file.webkitRelativePath;
        let uploadPath = targetBase;
        if (relativePath) {
          const lastSlash = relativePath.lastIndexOf('/');
          if (lastSlash > 0) {
            const dir = relativePath.substring(0, lastSlash);
            uploadPath = targetBase ? `${targetBase}/${dir}` : dir;
          }
        }

        updateProgress({
          total,
          completed: i,
          currentFile: file.name,
          totalBytes,
          uploadedBytes,
        });

        const formData = new FormData();
        formData.append('files', file);
        if (uploadPath) formData.append('path', uploadPath);

        await apiFetch(apiUrl, {
          method: 'POST',
          body: formData,
          headers: {},
          timeoutMs: computeUploadTimeoutMs(file.size),
        });

        uploadedBytes += file.size;

        updateProgress({
          total,
          completed: i + 1,
          currentFile: i + 1 < total ? files[i + 1].name : '',
          totalBytes,
          uploadedBytes,
        });
      }

      // Reload file list
      if (scope && !scope.isCurrent()) return false;
      await get().loadFiles(jid, targetBase, scope?.isCurrent);
      return !scope || scope.isCurrent();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to upload files';
      console.error('Failed to upload files:', err);
      if (!scope) set({ error: msg });
      return false;
    } finally {
      if (!scope) set({ uploading: false, uploadProgress: null });
    }
  },

  deleteFile: async (jid: string, filePath: string) => {
    try {
      const encoded = toBase64Url(filePath);
      await api.delete(
        `/api/groups/${encodeURIComponent(jid)}/files/${encoded}`,
      );

      const currentPath = get().currentPath[jid] || '';
      await get().loadFiles(jid, currentPath);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete file';
      console.error('Failed to delete file:', err);
      set({ error: msg });
      return false;
    }
  },

  createDirectory: async (jid: string, parentPath: string, name: string) => {
    try {
      await api.post(`/api/groups/${encodeURIComponent(jid)}/directories`, {
        path: parentPath,
        name,
      });

      await get().loadFiles(jid, parentPath);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to create directory';
      console.error('Failed to create directory:', err);
      set({ error: msg });
    }
  },

  navigateTo: (jid: string, path: string) => {
    set((s) => ({
      currentPath: { ...s.currentPath, [jid]: path },
      files: { ...s.files, [jid]: [] },
    }));
    get().loadFiles(jid, path);
  },

  getFileContent: async (jid: string, filePath: string) => {
    try {
      const encoded = toBase64Url(filePath);
      const data = await api.get<{ content: string }>(
        `/api/groups/${encodeURIComponent(jid)}/files/content/${encoded}`,
      );
      return data.content;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to read file';
      console.error('Failed to read file content:', err);
      set({ error: msg });
      return null;
    }
  },

  saveFileContent: async (jid: string, filePath: string, content: string) => {
    try {
      const encoded = toBase64Url(filePath);
      await api.put(
        `/api/groups/${encodeURIComponent(jid)}/files/content/${encoded}`,
        { content },
      );
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save file';
      console.error('Failed to save file content:', err);
      set({ error: msg });
      return false;
    }
  },
}));

useAuthStore.subscribe((state, previous) => {
  if (state.user?.id !== previous.user?.id)
    syncListingOwner(state.user?.id ?? null);
});
