export interface VaultUser {
  uid: string;
  fullName: string;
  email: string;
  photoURL: string;
  createdAt: number; // epoch ms
  updatedAt?: number;
  storageUsed: number; // bytes
}

export interface VaultFolder {
  id: string;
  userId: string;
  name: string;
  parentId?: string | null;
  createdAt: number; // epoch ms
  updatedAt?: number;
  fileCount?: number;
}

export interface VaultFile {
  id: string;
  userId: string;
  folderId: string | null;
  fileName: string;
  fileType: 'photo' | 'document' | 'pdf' | 'other';
  mimeType: string;
  fileSize: number; // bytes
  localUri: string;
  relativePath: string;
  sha256?: string;
  downloadUrl?: string;
  thumbnailUrl?: string;
  storagePath?: string;
  createdAt: number; // epoch ms
  restoredAt?: number;
}

export interface UploadTask {
  file: File;
  progress: number;
  status: 'pending' | 'uploading' | 'success' | 'error';
  error?: string;
  downloadUrl?: string;
}

export interface StorageStats {
  totalFiles: number;
  totalPhotos: number;
  totalDocuments: number;
  totalPdfs: number;
  storageUsed: number;
  storageLimit: number;
}

export interface LoginActivity {
  id: string;
  userId: string;
  timestamp: number; // epoch ms
  device: string;
  location: string;
  ip: string;
  success: boolean;
}

export interface AppSettings {
  userId: string;
  theme: 'light' | 'dark' | 'system';
  storageLimitBytes: number;
  vaultRootPath: string;
  updatedAt: number;
}
