import { Injectable, inject, signal } from '@angular/core';
import { SqliteService } from './sqlite.service';
import { StorageStats, VaultFile, VaultFolder } from '../models/vault.models';

export const MAX_FILE_SIZE_BYTES = 500 * 1024 * 1024; // 500 MB
const BLOB_IDB_NAME = 'vaultx_device_blobs';
const BLOB_IDB_STORE = 'blobs';

@Injectable({
  providedIn: 'root',
})
export class DeviceFileService {
  private sqlite = inject(SqliteService);

  readonly uploadProgress = signal<number>(0);
  readonly isUploading = signal<boolean>(false);

  async createFolder(userId: string, name: string, parentId: string | null = null): Promise<VaultFolder> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error('Folder name cannot be empty.');
    const id = crypto.randomUUID();
    const now = Date.now();
    await this.sqlite.execute(
      `INSERT INTO folders (id, user_id, name, parent_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, userId, trimmed, parentId, now, now],
    );
    await this.sqlite.syncUserState(userId);
    return {
      id,
      userId,
      name: trimmed,
      parentId,
      createdAt: now,
      updatedAt: now,
      fileCount: 0,
    };
  }

  async renameFolder(userId: string, folderId: string, newName: string): Promise<void> {
    const trimmed = newName.trim();
    if (!trimmed) throw new Error('Folder name cannot be empty.');
    await this.sqlite.execute(
      'UPDATE folders SET name = ?, updated_at = ? WHERE id = ? AND user_id = ?',
      [trimmed, Date.now(), folderId, userId],
    );
    await this.sqlite.syncUserState(userId);
  }

  async deleteFolder(userId: string, folderId: string): Promise<void> {
    await this.sqlite.execute('DELETE FROM folders WHERE id = ? AND user_id = ?', [folderId, userId]);
    await this.sqlite.syncUserState(userId);
  }

  async uploadFile(
    userId: string,
    file: File,
    folderId: string | null = null,
    onProgress?: (pct: number) => void,
  ): Promise<VaultFile> {
    if (file.size > MAX_FILE_SIZE_BYTES) {
      throw new Error(`File "${file.name}" exceeds the 500 MB local storage limit.`);
    }

    this.isUploading.set(true);
    this.uploadProgress.set(5);
    onProgress?.(5);

    try {
      const id = crypto.randomUUID();
      const relativePath = `VaultX/${userId}/${id}_${file.name}`;
      const sha256 = await this.computeSha256(file);
      this.uploadProgress.set(35);
      onProgress?.(35);

      const localUri = await this.writeBinaryToDevice(relativePath, file, (pct) => {
        const mapped = 35 + Math.round(pct * 0.55);
        this.uploadProgress.set(mapped);
        onProgress?.(mapped);
      });

      const fileType = this.classifyFileType(file.type, file.name);
      const now = Date.now();

      await this.sqlite.execute(
        `INSERT INTO files (
          id, user_id, folder_id, file_name, file_type, mime_type,
          file_size, local_uri, relative_path, sha256, created_at, restored_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        [
          id,
          userId,
          folderId,
          file.name,
          fileType,
          file.type || 'application/octet-stream',
          file.size,
          localUri,
          relativePath,
          sha256,
          now,
        ],
      );

      await this.sqlite.syncUserState(userId);
      this.uploadProgress.set(100);
      onProgress?.(100);

      return {
        id,
        userId,
        folderId,
        fileName: file.name,
        fileType,
        mimeType: file.type || 'application/octet-stream',
        fileSize: file.size,
        localUri,
        relativePath,
        sha256,
        downloadUrl: localUri,
        storagePath: relativePath,
        createdAt: now,
      };
    } finally {
      this.isUploading.set(false);
    }
  }

  async readFileBlob(relativePath: string): Promise<Blob | null> {
    // Try OPFS first
    if (typeof navigator !== 'undefined' && 'storage' in navigator && 'getDirectory' in navigator.storage) {
      try {
        const root = await navigator.storage.getDirectory();
        const parts = relativePath.split('/').filter(Boolean);
        let dir: FileSystemDirectoryHandle = root;
        for (let i = 0; i < parts.length - 1; i++) {
          dir = await dir.getDirectoryHandle(parts[i]);
        }
        const fileHandle = await dir.getFileHandle(parts[parts.length - 1]);
        return await fileHandle.getFile();
      } catch {
        // Fall through to IndexedDB
      }
    }

    return this.readBlobFromIdb(relativePath);
  }

  async getFileObjectUrl(file: VaultFile): Promise<string> {
    const blob = await this.readFileBlob(file.relativePath);
    if (blob) {
      return URL.createObjectURL(blob);
    }
    return file.localUri;
  }

  async deleteFile(userId: string, file: VaultFile): Promise<void> {
    await this.deleteBinaryFromDevice(file.relativePath);
    await this.sqlite.execute('DELETE FROM files WHERE id = ? AND user_id = ?', [file.id, userId]);
    await this.sqlite.syncUserState(userId);
  }

  async wipeUserFiles(userId: string): Promise<void> {
    const files = this.sqlite.files().filter((f) => f.userId === userId);
    for (const f of files) {
      await this.deleteBinaryFromDevice(f.relativePath);
    }
  }

  async getStats(userId: string): Promise<StorageStats> {
    const files = await this.sqlite.query<any>('SELECT file_type, file_size FROM files WHERE user_id = ?', [
      userId,
    ]);
    const settings = await this.sqlite.getSettings(userId);

    let totalPhotos = 0;
    let totalDocuments = 0;
    let totalPdfs = 0;
    let storageUsed = 0;

    for (const f of files) {
      const size = Number(f.file_size) || 0;
      storageUsed += size;
      if (f.file_type === 'photo') totalPhotos++;
      else if (f.file_type === 'pdf') totalPdfs++;
      else totalDocuments++;
    }

    return {
      totalFiles: files.length,
      totalPhotos,
      totalDocuments,
      totalPdfs,
      storageUsed,
      storageLimit: settings.storageLimitBytes,
    };
  }

  formatBytes(bytes: number): string {
    if (!bytes || bytes <= 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
  }

  private classifyFileType(mimeType: string, fileName: string): VaultFile['fileType'] {
    const lower = fileName.toLowerCase();
    if (mimeType.startsWith('image/')) return 'photo';
    if (mimeType === 'application/pdf' || lower.endsWith('.pdf')) return 'pdf';
    if (
      mimeType.includes('document') ||
      mimeType.includes('text') ||
      lower.endsWith('.doc') ||
      lower.endsWith('.docx') ||
      lower.endsWith('.txt') ||
      lower.endsWith('.md')
    ) {
      return 'document';
    }
    return 'other';
  }

  private async computeSha256(file: File): Promise<string> {
    const buffer = await file.arrayBuffer();
    const hashBuffer = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  private async writeBinaryToDevice(
    relativePath: string,
    file: File,
    onProgress?: (pct: number) => void,
  ): Promise<string> {
    if (typeof navigator !== 'undefined' && 'storage' in navigator && 'getDirectory' in navigator.storage) {
      try {
        const root = await navigator.storage.getDirectory();
        const parts = relativePath.split('/').filter(Boolean);
        let dir: FileSystemDirectoryHandle = root;
        for (let i = 0; i < parts.length - 1; i++) {
          dir = await dir.getDirectoryHandle(parts[i], { create: true });
        }
        const fileHandle = await dir.getFileHandle(parts[parts.length - 1], { create: true });
        const writable = await fileHandle.createWritable();

        const chunkSize = 4 * 1024 * 1024; // 4 MB chunks
        let offset = 0;
        while (offset < file.size) {
          const slice = file.slice(offset, offset + chunkSize);
          await writable.write(await slice.arrayBuffer());
          offset += slice.size;
          onProgress?.(Math.min(100, Math.round((offset / Math.max(1, file.size)) * 100)));
        }
        await writable.close();
        return `opfs://${relativePath}`;
      } catch {
        // Fallback to IndexedDB
      }
    }

    await this.writeBlobToIdb(relativePath, file);
    onProgress?.(100);
    return `idb://${relativePath}`;
  }

  private async deleteBinaryFromDevice(relativePath: string): Promise<void> {
    if (typeof navigator !== 'undefined' && 'storage' in navigator && 'getDirectory' in navigator.storage) {
      try {
        const root = await navigator.storage.getDirectory();
        const parts = relativePath.split('/').filter(Boolean);
        let dir: FileSystemDirectoryHandle = root;
        for (let i = 0; i < parts.length - 1; i++) {
          dir = await dir.getDirectoryHandle(parts[i]);
        }
        await dir.removeEntry(parts[parts.length - 1]);
      } catch {
        // ignore if not in OPFS
      }
    }

    if (typeof indexedDB !== 'undefined') {
      await new Promise<void>((resolve) => {
        const req = indexedDB.open(BLOB_IDB_NAME, 1);
        req.onupgradeneeded = () => {
          const idb = req.result;
          if (!idb.objectStoreNames.contains(BLOB_IDB_STORE)) {
            idb.createObjectStore(BLOB_IDB_STORE);
          }
        };
        req.onsuccess = () => {
          const idb = req.result;
          const tx = idb.transaction(BLOB_IDB_STORE, 'readwrite');
          tx.objectStore(BLOB_IDB_STORE).delete(relativePath);
          tx.oncomplete = () => {
            idb.close();
            resolve();
          };
          tx.onerror = () => {
            idb.close();
            resolve();
          };
        };
        req.onerror = () => resolve();
      });
    }
  }

  private async writeBlobToIdb(key: string, blob: Blob): Promise<void> {
    if (typeof indexedDB === 'undefined') return;
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(BLOB_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const idb = req.result;
        if (!idb.objectStoreNames.contains(BLOB_IDB_STORE)) {
          idb.createObjectStore(BLOB_IDB_STORE);
        }
      };
      req.onsuccess = () => {
        const idb = req.result;
        const tx = idb.transaction(BLOB_IDB_STORE, 'readwrite');
        tx.objectStore(BLOB_IDB_STORE).put(blob, key);
        tx.oncomplete = () => {
          idb.close();
          resolve();
        };
        tx.onerror = () => {
          idb.close();
          reject(tx.error);
        };
      };
      req.onerror = () => reject(req.error);
    });
  }

  private async readBlobFromIdb(key: string): Promise<Blob | null> {
    if (typeof indexedDB === 'undefined') return null;
    return new Promise<Blob | null>((resolve) => {
      const req = indexedDB.open(BLOB_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const idb = req.result;
        if (!idb.objectStoreNames.contains(BLOB_IDB_STORE)) {
          idb.createObjectStore(BLOB_IDB_STORE);
        }
      };
      req.onsuccess = () => {
        const idb = req.result;
        const tx = idb.transaction(BLOB_IDB_STORE, 'readonly');
        const getReq = tx.objectStore(BLOB_IDB_STORE).get(key);
        getReq.onsuccess = () => {
          idb.close();
          resolve(getReq.result instanceof Blob ? getReq.result : null);
        };
        getReq.onerror = () => {
          idb.close();
          resolve(null);
        };
      };
      req.onerror = () => resolve(null);
    });
  }
}
