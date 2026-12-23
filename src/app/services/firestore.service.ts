import { Injectable, inject, signal } from '@angular/core';
import {
  Firestore,
  collection,
  query,
  where,
  orderBy,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  writeBatch,
  serverTimestamp,
  onSnapshot,
  limit,
  Unsubscribe,
  Timestamp,
} from '@angular/fire/firestore';
import { MatSnackBar } from '@angular/material/snack-bar';
import { db } from './file-db';
import { AuthService } from './auth.service';
import { GoogleAuthService } from './google-auth.service';
import { VaultFile, VaultFolder, StorageStats } from '../models/vault.models';

export interface DriveBackupFile {
  id: string;
  name: string;
  modifiedTime?: string;
  size?: string;
}

export interface VaultBackupPayload {
  version: 1;
  exportedAt: string;
  userId: string;
  folders: unknown[];
  files: unknown[];
  stats: unknown;
}

export interface ImportBackupOptions {
  mode?: 'merge' | 'skip-duplicates';
}

export interface ImportBackupResult {
  foldersRestored: number;
  filesRestored: number;
  skipped: number;
}

@Injectable({ providedIn: 'root' })
export class FirestoreService {
  private firestore = inject(Firestore);
  private auth = inject(AuthService);
  private googleAuth = inject(GoogleAuthService);
  private snackBar = inject(MatSnackBar);

  private readonly apiBase = 'https://www.googleapis.com/drive/v3';
  private readonly uploadBase = 'https://www.googleapis.com/upload/drive/v3';

  files = signal<VaultFile[]>([]);
  folders = signal<VaultFolder[]>([]);
  isLoading = signal(false);

  private unsubFiles?: Unsubscribe;
  private unsubFolders?: Unsubscribe;

  subscribeToFiles(userId: string) {
    const q = query(
      collection(this.firestore, 'files'),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
    );
    this.unsubFiles = onSnapshot(q, (snap) => {
      this.files.set(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as VaultFile));
    });
  }

  subscribeToFolders(userId: string) {
    const q = query(
      collection(this.firestore, 'folders'),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
    );
    this.unsubFolders = onSnapshot(q, (snap) => {
      this.folders.set(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as VaultFolder));
    });
  }

  unsubscribeAll() {
    this.unsubFiles?.();
    this.unsubFolders?.();
  }

  async addFile(file: Omit<VaultFile, 'id'>) {
    return addDoc(collection(this.firestore, 'files'), {
      ...file,
      createdAt: Timestamp.now(),
    });
  }

  async deleteFile(fileId: string) {
    return deleteDoc(doc(this.firestore, 'files', fileId));
  }

  async addFolder(folder: Omit<VaultFolder, 'id'>) {
    return addDoc(collection(this.firestore, 'folders'), {
      ...folder,
      createdAt: Timestamp.now(),
    });
  }

  async updateFolder(folderId: string, data: Partial<VaultFolder>) {
    return updateDoc(doc(this.firestore, 'folders', folderId), data as Record<string, unknown>);
  }

  async deleteFolder(folderId: string) {
    return deleteDoc(doc(this.firestore, 'folders', folderId));
  }

  async moveFile(fileId: string, newFolderId: string | null) {
    return updateDoc(doc(this.firestore, 'files', fileId), { folderId: newFolderId });
  }

  async getRecentFiles(userId: string, count = 5): Promise<VaultFile[]> {
    const q = query(
      collection(this.firestore, 'files'),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc'),
      limit(count),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as VaultFile);
  }

  private mimeToFileType(mime: string): 'photo' | 'document' | 'pdf' | 'other' {
    if (!mime) return 'other';
    if (mime.startsWith('image/')) return 'photo';
    if (mime === 'application/pdf') return 'pdf';
    if (
      mime.includes('document') ||
      mime.includes('word') ||
      mime.includes('sheet') ||
      mime.includes('presentation') ||
      mime.includes('text/')
    )
      return 'document';
    return 'other';
  }

  // Sync local IndexedDB files into Firestore as metadata documents.
  async syncLocalFiles(userId?: string): Promise<{ created: number }> {
    const uid = userId ?? '';
    const entries = await db.files.toArray();
    let created = 0;
    for (const e of entries) {
      if (uid && e.userId && e.userId !== uid) continue;
      const storagePath = `local:${e.id}`;
      // check if exists
      const q = query(
        collection(this.firestore, 'files'),
        where('storagePath', '==', storagePath),
        where('userId', '==', uid),
      );
      const snap = await getDocs(q);
      if (!snap.empty) continue;
      const fileType = this.mimeToFileType(e.mimeType || '');
      await addDoc(collection(this.firestore, 'files'), {
        userId: uid,
        folderId: null,
        fileName: e.fileName,
        fileType,
        mimeType: e.mimeType,
        fileSize: e.fileSize,
        downloadUrl: storagePath,
        storagePath,
        createdAt: Timestamp.now(),
      });
      created++;
    }
    return { created };
  }

  getStats(userId: string): StorageStats {
    const allFiles = this.files();
    const userFiles = allFiles.filter((f) => f.userId === userId);
    return {
      totalFiles: userFiles.length,
      totalPhotos: userFiles.filter((f) => f.fileType === 'photo').length,
      totalDocuments: userFiles.filter((f) => f.fileType === 'document').length,
      totalPdfs: userFiles.filter((f) => f.fileType === 'pdf').length,
      storageUsed: userFiles.reduce((acc, f) => acc + (f.fileSize ?? 0), 0),
      storageLimit: 15 * 1024 * 1024 * 1024, // 15 GB
    };
  }

  // --- Google Drive Backup Export / Import ---

  private async getDriveToken(): Promise<string> {
    const authAny = this.googleAuth as unknown as {
      getAccessToken?: () => Promise<string> | string;
      accessToken?: string;
      token?: string;
      connect?: (prompt?: string) => Promise<void>;
    };

    const existing =
      (await authAny.getAccessToken?.()) ?? authAny.accessToken ?? authAny.token;
    if (existing) return existing;

    await authAny.connect?.('');
    const refreshed =
      (await authAny.getAccessToken?.()) ?? authAny.accessToken ?? authAny.token;
    if (!refreshed) throw new Error('No Google Drive access token available.');
    return refreshed;
  }

  private async ensureVaultDriveFolder(token: string): Promise<string> {
    const q = encodeURIComponent(
      "name = 'VaultX' and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
    );
    const listRes = await fetch(`${this.apiBase}/files?q=${q}&fields=files(id,name)`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!listRes.ok) throw new Error(`Drive folder lookup failed (${listRes.status})`);

    const listData = (await listRes.json()) as { files?: { id: string }[] };
    if (listData.files?.length) return listData.files[0].id;

    const createRes = await fetch(`${this.apiBase}/files`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: 'VaultX',
        mimeType: 'application/vnd.google-apps.folder',
      }),
    });
    if (!createRes.ok) throw new Error(`Drive folder creation failed (${createRes.status})`);

    const created = (await createRes.json()) as { id: string };
    return created.id;
  }

  async exportVaultBackup(): Promise<DriveBackupFile> {
    const uid = this.auth.currentUser()?.uid ?? '';
    const token = await this.getDriveToken();
    const folderId = await this.ensureVaultDriveFolder(token);

    const payload: VaultBackupPayload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      userId: uid,
      folders: this.folders(),
      files: this.files(),
      stats: this.getStats(uid),
    };

    const fileName = `vaultx-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    const form = new FormData();
    form.append(
      'metadata',
      new Blob([JSON.stringify({ name: fileName, parents: [folderId] })], {
        type: 'application/json',
      }),
    );
    form.append(
      'file',
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
    );

    const res = await fetch(
      `${this.uploadBase}/files?uploadType=multipart&fields=id,name,modifiedTime,size`,
      { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form },
    );
    if (!res.ok) throw new Error(`Drive export failed (${res.status})`);
    return (await res.json()) as DriveBackupFile;
  }

  async listDriveBackups(): Promise<DriveBackupFile[]> {
    const token = await this.getDriveToken();
    const q = encodeURIComponent(
      "name contains 'vaultx-backup-' and mimeType = 'application/json' and trashed = false",
    );
    const res = await fetch(
      `${this.apiBase}/files?q=${q}&orderBy=modifiedTime desc&pageSize=20&fields=files(id,name,modifiedTime,size)`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    if (!res.ok) throw new Error(`Drive list failed (${res.status})`);
    const data = (await res.json()) as { files?: DriveBackupFile[] };
    return data.files ?? [];
  }

  async downloadDriveBackup(fileId: string): Promise<VaultBackupPayload> {
    const token = await this.getDriveToken();
    const res = await fetch(`${this.apiBase}/files/${encodeURIComponent(fileId)}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error(`Drive download failed (${res.status})`);
    return (await res.json()) as VaultBackupPayload;
  }

  async importDriveBackup(
    fileId: string,
    options: ImportBackupOptions = { mode: 'skip-duplicates' },
  ): Promise<ImportBackupResult> {
    const payload = await this.downloadDriveBackup(fileId);
    return this.importBackupData(payload, options);
  }

  async importBackupData(
    payload: VaultBackupPayload,
    options: ImportBackupOptions = { mode: 'skip-duplicates' },
  ): Promise<ImportBackupResult> {
    const uid = this.auth.currentUser()?.uid;
    if (!uid) throw new Error('You must be signed in to import a backup.');
    if (!payload || payload.version !== 1) {
      throw new Error('Unsupported or invalid VaultX backup format.');
    }

    const rawFolders = Array.isArray(payload.folders)
      ? (payload.folders as Partial<VaultFolder>[])
      : [];
    const rawFiles = Array.isArray(payload.files)
      ? (payload.files as Partial<VaultFile>[])
      : [];

    const existingFolderByName = new Map(
      this.folders().map((f) => [f.name.trim().toLowerCase(), f.id]),
    );
    const existingFilePaths = new Set(
      this.files().map((f) => f.storagePath).filter(Boolean),
    );

    const foldersCol = collection(this.firestore, 'folders');
    const filesCol = collection(this.firestore, 'files');

    const folderIdMap = new Map<string, string>();
    const ops: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];

    let foldersRestored = 0;
    let filesRestored = 0;
    let skipped = 0;

    for (const folder of rawFolders) {
      const name = typeof folder.name === 'string' ? folder.name.trim() : '';
      if (!name) {
        skipped++;
        continue;
      }

      const duplicateId = existingFolderByName.get(name.toLowerCase());
      if (options.mode === 'skip-duplicates' && duplicateId) {
        if (folder.id) folderIdMap.set(folder.id, duplicateId);
        skipped++;
        continue;
      }

      const targetRef = doc(foldersCol);
      if (folder.id) folderIdMap.set(folder.id, targetRef.id);
      existingFolderByName.set(name.toLowerCase(), targetRef.id);

      ops.push({
        ref: targetRef,
        data: {
          userId: uid,
          name,
          createdAt: this.toTimestampOrServer(folder.createdAt),
          restoredAt: serverTimestamp(),
        },
      });
      foldersRestored++;
    }

    for (const file of rawFiles) {
      const fileName = typeof file.fileName === 'string' ? file.fileName.trim() : '';
      if (!fileName) {
        skipped++;
        continue;
      }

      if (
        options.mode === 'skip-duplicates' &&
        file.storagePath &&
        existingFilePaths.has(file.storagePath)
      ) {
        skipped++;
        continue;
      }

      const mappedFolderId =
        file.folderId && folderIdMap.has(file.folderId)
          ? folderIdMap.get(file.folderId)!
          : null;

      const targetRef = doc(filesCol);
      const safeData: Record<string, unknown> = {
        userId: uid,
        folderId: mappedFolderId,
        fileName,
        fileType: this.normalizeFileType(file.fileType),
        mimeType: typeof file.mimeType === 'string' ? file.mimeType : 'application/octet-stream',
        fileSize: typeof file.fileSize === 'number' && file.fileSize >= 0 ? file.fileSize : 0,
        downloadUrl: typeof file.downloadUrl === 'string' ? file.downloadUrl : '',
        storagePath: typeof file.storagePath === 'string' ? file.storagePath : '',
        createdAt: this.toTimestampOrServer(file.createdAt),
        restoredAt: serverTimestamp(),
      };

      if (typeof file.thumbnailUrl === 'string' && file.thumbnailUrl) {
        safeData['thumbnailUrl'] = file.thumbnailUrl;
      }

      ops.push({ ref: targetRef, data: safeData });
      filesRestored++;
    }

    const CHUNK_SIZE = 400;
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(this.firestore);
      for (const item of ops.slice(i, i + CHUNK_SIZE)) {
        batch.set(item.ref, item.data, { merge: true });
      }
      await batch.commit();
    }

    const result = { foldersRestored, filesRestored, skipped };
    this.snackBar.open(
      `Restored ${result.foldersRestored} folders, ${result.filesRestored} files (${result.skipped} skipped)`,
      'OK',
      { duration: 4000 },
    );
    return result;
  }

  private normalizeFileType(fileType: unknown): VaultFile['fileType'] {
    if (
      fileType === 'photo' ||
      fileType === 'document' ||
      fileType === 'pdf' ||
      fileType === 'other'
    ) {
      return fileType;
    }
    return 'other';
  }

  private toTimestampOrServer(value: unknown): Timestamp | ReturnType<typeof serverTimestamp> {
    if (value instanceof Timestamp) return value;
    if (
      value &&
      typeof value === 'object' &&
      'seconds' in value &&
      typeof (value as { seconds: unknown }).seconds === 'number'
    ) {
      const v = value as { seconds: number; nanoseconds?: number };
      return new Timestamp(v.seconds, typeof v.nanoseconds === 'number' ? v.nanoseconds : 0);
    }
    return serverTimestamp();
  }
}