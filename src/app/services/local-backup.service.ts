import { Injectable, inject } from '@angular/core';
import { MatSnackBar } from '@angular/material/snack-bar';
import JSZip from 'jszip';
import { SqliteService } from './sqlite.service';
import { DeviceFileService } from './device-file.service';

export interface VaultBackupPayload {
  version: number;
  exportedAt: string;
  folders: Array<{
    id: string;
    name: string;
    parentId?: string | null;
    createdAt?: number | string;
    updatedAt?: number | string;
  }>;
  files: Array<{
    id?: string;
    folderId?: string | null;
    fileName: string;
    fileType: 'photo' | 'document' | 'pdf' | 'other';
    mimeType: string;
    fileSize: number;
    localUri?: string;
    relativePath: string;
    sha256?: string;
    createdAt?: number | string;
  }>;
}

export interface ImportBackupResult {
  foldersImported: number;
  foldersSkipped: number;
  filesImported: number;
  filesSkipped: number;
}

@Injectable({
  providedIn: 'root',
})
export class LocalBackupService {
  private sqlite = inject(SqliteService);
  private deviceFiles = inject(DeviceFileService);
  private snackBar = inject(MatSnackBar);

  async exportJsonBackup(userId: string): Promise<void> {
    const payload = await this.buildPayload(userId);
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    this.triggerDownload(blob, this.formatBackupFilename('json'));
    this.snackBar.open('Local JSON backup exported.', 'Dismiss', { duration: 3500 });
  }

  async exportZipBackup(userId: string): Promise<void> {
    const payload = await this.buildPayload(userId);
    const zip = new JSZip();
    zip.file('vaultx-metadata.json', JSON.stringify(payload, null, 2));

    const filesFolder = zip.folder('files');
    if (filesFolder) {
      for (const f of payload.files) {
        const blob = await this.deviceFiles.readFileBlob(f.relativePath);
        if (blob) {
          filesFolder.file(f.relativePath, blob);
        }
      }
    }

    const zipBlob = await zip.generateAsync({ type: 'blob' });
    this.triggerDownload(zipBlob, this.formatBackupFilename('zip'));
    this.snackBar.open('Local ZIP backup exported.', 'Dismiss', { duration: 3500 });
  }

  async importBackupData(
    userId: string,
    payload: VaultBackupPayload,
    options: { mode: 'merge' | 'skip-duplicates' } = { mode: 'skip-duplicates' },
  ): Promise<ImportBackupResult> {
    if (!payload || payload.version !== 1) {
      throw new Error('Invalid backup format: expected version === 1.');
    }

    const result: ImportBackupResult = {
      foldersImported: 0,
      foldersSkipped: 0,
      filesImported: 0,
      filesSkipped: 0,
    };

    const now = Date.now();
    const folderIdMap = new Map<string, string>();

    await this.sqlite.runInTransaction(async () => {
      const existingFolders = await this.sqlite.query<any>(
        'SELECT id, name FROM folders WHERE user_id = ?',
        [userId],
      );
      const folderByNormalizedName = new Map<string, string>();
      for (const ef of existingFolders) {
        folderByNormalizedName.set(String(ef.name).trim().toLowerCase(), ef.id);
      }

      for (const rawFolder of payload.folders ?? []) {
        const name = String(rawFolder.name ?? '').trim();
        if (!name) {
          result.foldersSkipped++;
          continue;
        }
        const normName = name.toLowerCase();
        const existingId = folderByNormalizedName.get(normName);

        if (existingId) {
          folderIdMap.set(rawFolder.id, existingId);
          if (options.mode === 'skip-duplicates') {
            result.foldersSkipped++;
            continue;
          }
        }

        const newId = existingId && options.mode === 'merge' ? existingId : crypto.randomUUID();
        folderIdMap.set(rawFolder.id, newId);
        folderByNormalizedName.set(normName, newId);

        const createdAt = this.normalizeTimestamp(rawFolder.createdAt, now);
        const updatedAt = this.normalizeTimestamp(rawFolder.updatedAt, now);

        if (existingId && options.mode === 'merge') {
          await this.sqlite.execute(
            'UPDATE folders SET name = ?, updated_at = ? WHERE id = ? AND user_id = ?',
            [name, updatedAt, newId, userId],
          );
        } else {
          await this.sqlite.execute(
            `INSERT INTO folders (id, user_id, name, parent_id, created_at, updated_at)
             VALUES (?, ?, ?, NULL, ?, ?)`,
            [newId, userId, name, createdAt, updatedAt],
          );
        }
        result.foldersImported++;
      }

      const existingFiles = await this.sqlite.query<any>(
        'SELECT id, relative_path, sha256 FROM files WHERE user_id = ?',
        [userId],
      );
      const existingRelPaths = new Set(existingFiles.map((f) => String(f.relative_path)));
      const existingSha256s = new Set(
        existingFiles.map((f) => String(f.sha256 || '')).filter((s) => s.length > 0),
      );

      for (const rawFile of payload.files ?? []) {
        const fileName = String(rawFile.fileName ?? '').trim();
        const relativePath = String(rawFile.relativePath ?? '').trim();
        const sha256 = String(rawFile.sha256 ?? '').trim();

        if (!fileName || !relativePath) {
          result.filesSkipped++;
          continue;
        }

        const isDuplicate =
          existingRelPaths.has(relativePath) || (sha256.length > 0 && existingSha256s.has(sha256));

        if (isDuplicate && options.mode === 'skip-duplicates') {
          result.filesSkipped++;
          continue;
        }

        const remappedFolderId = rawFile.folderId
          ? folderIdMap.get(rawFile.folderId) ?? null
          : null;
        const newFileId = crypto.randomUUID();
        const createdAt = this.normalizeTimestamp(rawFile.createdAt, now);
        const fileType = this.allowlistFileType(rawFile.fileType);
        const mimeType = String(rawFile.mimeType || 'application/octet-stream');
        const fileSize = Math.max(0, Number(rawFile.fileSize) || 0);
        const localUri = String(rawFile.localUri || `opfs://${relativePath}`);

        await this.sqlite.execute(
          `INSERT INTO files (
            id, user_id, folder_id, file_name, file_type, mime_type,
            file_size, local_uri, relative_path, sha256, created_at, restored_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newFileId,
            userId,
            remappedFolderId,
            fileName,
            fileType,
            mimeType,
            fileSize,
            localUri,
            relativePath,
            sha256,
            createdAt,
            now,
          ],
        );

        existingRelPaths.add(relativePath);
        if (sha256) existingSha256s.add(sha256);
        result.filesImported++;
      }
    });

    await this.sqlite.syncUserState(userId);
    this.snackBar.open(
      `Restore complete: ${result.foldersImported} folders, ${result.filesImported} files imported (${result.foldersSkipped + result.filesSkipped} skipped).`,
      'Dismiss',
      { duration: 5000 },
    );
    return result;
  }

  private async buildPayload(userId: string): Promise<VaultBackupPayload> {
    await this.sqlite.syncUserState(userId);
    const folders = this.sqlite.folders().map((f) => ({
      id: f.id,
      name: f.name,
      parentId: f.parentId ?? null,
      createdAt: f.createdAt,
      updatedAt: f.updatedAt ?? f.createdAt,
    }));
    const files = this.sqlite.files().map((f) => ({
      id: f.id,
      folderId: f.folderId,
      fileName: f.fileName,
      fileType: f.fileType,
      mimeType: f.mimeType,
      fileSize: f.fileSize,
      localUri: f.localUri,
      relativePath: f.relativePath,
      sha256: f.sha256,
      createdAt: f.createdAt,
    }));

    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      folders,
      files,
    };
  }

  private allowlistFileType(type: unknown): 'photo' | 'document' | 'pdf' | 'other' {
    if (type === 'photo' || type === 'document' || type === 'pdf' || type === 'other') {
      return type;
    }
    return 'other';
  }

  private normalizeTimestamp(value: number | string | undefined, fallback: number): number {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
      const parsed = Date.parse(value);
      if (!Number.isNaN(parsed)) return parsed;
    }
    return fallback;
  }

  private formatBackupFilename(ext: 'json' | 'zip'): string {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
    return `vaultx-backup-${stamp}.${ext}`;
  }

  private triggerDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
