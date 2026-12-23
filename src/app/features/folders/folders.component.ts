import { Component, inject, signal, computed, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { LocalAuthService } from '../../services/local-auth.service';
import { SqliteService } from '../../services/sqlite.service';
import { DeviceFileService } from '../../services/device-file.service';
import { VaultFolder, VaultFile } from '../../models/vault.models';

@Component({
  selector: 'app-folders',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    MatButtonModule,
    MatDialogModule,
    MatSnackBarModule,
    MatFormFieldModule,
    MatInputModule,
    MatCheckboxModule,
  ],
  template: `
    <div class="folders-page animate-fadeIn">
      <!-- Header -->
      <div class="page-header-row">
        @if (selectedFolder(); as folder) {
          <div class="folder-view-header">
            <button class="icon-btn back-btn" (click)="closeFolder()" title="Back to Folders">
              <mat-icon>arrow_back</mat-icon>
            </button>
            <div>
              <h1>{{ folder.name }}</h1>
              <p>{{ folderFiles().length }} {{ folderFiles().length === 1 ? 'file' : 'files' }} inside</p>
            </div>
          </div>
        } @else {
          <div>
            <h1>Folder Management</h1>
            <p>Organize your vault with custom folders</p>
          </div>
          <button class="btn-gradient create-btn" (click)="showCreate.set(true)">
            <mat-icon>create_new_folder</mat-icon>
            New Folder
          </button>
        }
      </div>

      <!-- Create Folder Dialog -->
      @if (showCreate()) {
        <div class="modal-overlay" (click)="showCreate.set(false)">
          <div class="modal" (click)="$event.stopPropagation()">
            <h3>Create New Folder</h3>
            <div class="modal-field">
              <mat-form-field appearance="outline" class="full-width">
                <mat-label>Folder Name</mat-label>
                <input matInput [(ngModel)]="newFolderName" placeholder="My Documents" (keyup.enter)="createFolder()" />
                <mat-icon matPrefix>folder</mat-icon>
              </mat-form-field>
            </div>
            <div class="modal-actions">
              <button mat-stroked-button (click)="showCreate.set(false)">Cancel</button>
              <button class="btn-gradient" (click)="createFolder()" [disabled]="!newFolderName.trim()">
                Create
              </button>
            </div>
          </div>
        </div>
      }

      <!-- Rename Dialog -->
      @if (renaming()) {
        <div class="modal-overlay" (click)="renaming.set(null)">
          <div class="modal" (click)="$event.stopPropagation()">
            <h3>Rename Folder</h3>
            <div class="modal-field">
              <mat-form-field appearance="outline" class="full-width">
                <mat-label>New Name</mat-label>
                <input matInput [(ngModel)]="renameName" (keyup.enter)="confirmRename()" />
              </mat-form-field>
            </div>
            <div class="modal-actions">
              <button mat-stroked-button (click)="renaming.set(null)">Cancel</button>
              <button class="btn-gradient" (click)="confirmRename()">Rename</button>
            </div>
          </div>
        </div>
      }

      <!-- File Preview Modal -->
      @if (previewFile(); as file) {
        <div class="modal-overlay" (click)="previewFile.set(null)">
          <div class="preview-modal" (click)="$event.stopPropagation()">
            <div class="preview-header">
              <div class="preview-title">
                <mat-icon>{{ getFileIcon(file.fileType) }}</mat-icon>
                <span>{{ file.fileName }}</span>
              </div>
              <div class="preview-actions">
                <button class="icon-btn" (click)="downloadFile(file)" [disabled]="isDownloading()" title="Download">
                  <mat-icon>download</mat-icon>
                </button>
                @if (file.downloadUrl) {
                  <a class="icon-btn" [href]="file.downloadUrl" target="_blank" rel="noopener noreferrer" title="Open in new tab">
                    <mat-icon>open_in_new</mat-icon>
                  </a>
                }
                <button class="icon-btn" (click)="previewFile.set(null)" title="Close">
                  <mat-icon>close</mat-icon>
                </button>
              </div>
            </div>

            <div class="preview-body">
              @if (!file.downloadUrl) {
                <div class="preview-fallback">
                  <mat-icon>error_outline</mat-icon>
                  <p>Missing download URL for this file.</p>
                </div>
              } @else if (isPhoto(file)) {
                <img [src]="file.downloadUrl" [alt]="file.fileName" class="preview-image" />
              } @else if (isPdf(file) && previewSafeUrl()) {
                <iframe [src]="previewSafeUrl()" class="preview-frame" title="PDF Preview"></iframe>
              } @else {
                <div class="preview-fallback">
                  <mat-icon>{{ getFileIcon(file.fileType) }}</mat-icon>
                  <p>Preview is not available for this file type.</p>
                  <div class="fallback-actions">
                    <button class="btn-gradient" (click)="downloadFile(file)" [disabled]="isDownloading()">
                      <mat-icon>download</mat-icon>
                      {{ isDownloading() ? 'Downloading...' : 'Download File' }}
                    </button>
                    <a class="secondary-link" [href]="file.downloadUrl" target="_blank" rel="noopener noreferrer">
                      Open in New Tab
                    </a>
                  </div>
                </div>
              }
            </div>
          </div>
        </div>
      }

      <!-- Inside a Selected Folder -->
      @if (selectedFolder(); as folder) {
        @if (folderFiles().length === 0) {
          <div class="empty-state glass-card">
            <mat-icon>insert_drive_file</mat-icon>
            <h3>This Folder is Empty</h3>
            <p>Upload or move files into "{{ folder.name }}" to see them here</p>
          </div>
        } @else {
          <!-- Selection & Bulk Actions Bar -->
          <div class="selection-bar glass-card">
            <div class="selection-left">
              <mat-checkbox
                [checked]="allSelected()"
                [indeterminate]="someSelected()"
                (change)="toggleSelectAll()"
              >
                Select All ({{ selectedIds().size }}/{{ folderFiles().length }})
              </mat-checkbox>
            </div>
            @if (selectedIds().size > 0) {
              <div class="selection-actions">
                <button class="bulk-btn" (click)="downloadSelected()" [disabled]="isDownloading()">
                  <mat-icon>download</mat-icon>
                  Download ({{ selectedIds().size }})
                </button>
                <button class="bulk-btn danger" (click)="deleteSelected()" [disabled]="isDeleting()">
                  <mat-icon>delete</mat-icon>
                  Delete ({{ selectedIds().size }})
                </button>
              </div>
            }
          </div>

          <div class="files-list">
            @for (file of folderFiles(); track file.id) {
              <div
                class="file-row glass-card"
                [class.selected]="isSelected(file.id)"
                (click)="viewFile(file)"
              >
                <div class="file-info">
                  <mat-checkbox
                    [checked]="isSelected(file.id)"
                    (click)="$event.stopPropagation()"
                    (change)="toggleSelect(file.id)"
                  ></mat-checkbox>
                  <div class="file-icon">
                    <mat-icon>{{ getFileIcon(file.fileType) }}</mat-icon>
                  </div>
                  <div class="file-details">
                    <div class="file-name">{{ file.fileName }}</div>
                    <div class="file-meta">{{ formatSize(file.fileSize) }}</div>
                  </div>
                </div>
                <div class="file-actions" (click)="$event.stopPropagation()">
                  <button class="icon-btn" (click)="viewFile(file)" title="View">
                    <mat-icon>visibility</mat-icon>
                  </button>
                  <button class="icon-btn" (click)="downloadFile(file)" [disabled]="isDownloading()" title="Download">
                    <mat-icon>download</mat-icon>
                  </button>
                  <button class="icon-btn danger" (click)="deleteFile(file)" title="Delete">
                    <mat-icon>delete</mat-icon>
                  </button>
                </div>
              </div>
            }
          </div>
        }
      } @else {
        <!-- Folders Grid -->
        @if (folders().length === 0) {
          <div class="empty-state glass-card">
            <mat-icon>folder_open</mat-icon>
            <h3>No Folders Yet</h3>
            <p>Create folders to organize your files</p>
          </div>
        } @else {
          <div class="folders-grid">
            @for (folder of folders(); track folder.id) {
              <div class="folder-card glass-card" (click)="openFolder(folder)">
                <div class="folder-header">
                  <div class="folder-icon">
                    <mat-icon>folder</mat-icon>
                  </div>
                  <div class="folder-menu">
                    <button class="icon-btn" (click)="startRename(folder, $event)" title="Rename">
                      <mat-icon>edit</mat-icon>
                    </button>
                    <button class="icon-btn danger" (click)="deleteFolder(folder, $event)" title="Delete">
                      <mat-icon>delete</mat-icon>
                    </button>
                  </div>
                </div>
                <div class="folder-name">{{ folder.name }}</div>
                <div class="folder-stats">
                  <span>{{ getFileCount(folder.id) }} {{ getFileCount(folder.id) === 1 ? 'file' : 'files' }}</span>
                </div>
              </div>
            }
          </div>
        }
      }
    </div>
  `,
  styles: [`
    .folders-page { display: flex; flex-direction: column; gap: 20px; }
    .page-header-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
    .page-header-row h1 { font-size: 24px; font-weight: 800; margin-bottom: 4px; }
    .page-header-row p { color: var(--text-secondary); font-size: 14px; }
    .folder-view-header { display: flex; align-items: center; gap: 12px; }
    .back-btn { width: 38px; height: 38px; background: var(--bg-card-hover); color: var(--text-primary); }
    .create-btn { display: flex; align-items: center; gap: 8px; padding: 10px 20px; border-radius: 10px; }

    .folders-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 14px; }
    .folder-card { padding: 20px; transition: transform 0.2s, border-color 0.2s; cursor: pointer; user-select: none; }
    .folder-card:hover { transform: translateY(-3px); }
    .folder-header { display: flex; align-items: flex-start; justify-content: space-between; margin-bottom: 12px; }
    .folder-icon { width: 52px; height: 52px; border-radius: 14px; background: linear-gradient(135deg, rgba(245,158,11,0.2), rgba(245,158,11,0.1)); display: flex; align-items: center; justify-content: center; }
    .folder-icon mat-icon { font-size: 28px; width: 28px; height: 28px; color: #f59e0b; }
    .folder-menu { display: flex; gap: 4px; }
    .icon-btn { width: 32px; height: 32px; border-radius: 8px; background: none; border: none; color: #cbd5e1; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all 0.2s; text-decoration: none; }
    .icon-btn:hover:not(:disabled) { background: rgba(255,255,255,0.1); color: #ffffff; }
    .icon-btn:disabled { opacity: 0.45; cursor: not-allowed; }
    .icon-btn.danger:hover { background: rgba(239,68,68,0.18); color: #ef4444; }
    .icon-btn mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .folder-name { font-size: 15px; font-weight: 600; margin-bottom: 6px; }
    .folder-stats { font-size: 12px; color: var(--text-muted); }

    /* Selection Bar */
    .selection-bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 16px; flex-wrap: wrap; }
    .selection-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .bulk-btn { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.14); background: rgba(255,255,255,0.06); color: #f8fafc; font-size: 13px; font-weight: 600; cursor: pointer; transition: all 0.2s; }
    .bulk-btn:hover:not(:disabled) { background: rgba(255,255,255,0.12); }
    .bulk-btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .bulk-btn.danger { background: rgba(239,68,68,0.16); color: #f87171; border-color: rgba(239,68,68,0.35); }
    .bulk-btn mat-icon { font-size: 18px; width: 18px; height: 18px; }

    /* Files list inside selected folder */
    .files-list { display: flex; flex-direction: column; gap: 10px; }
    .file-row { display: flex; align-items: center; justify-content: space-between; padding: 14px 18px; gap: 12px; cursor: pointer; transition: transform 0.15s, border-color 0.15s; }
    .file-row:hover { border-color: rgba(99,102,241,0.45); }
    .file-row.selected { border-color: #6366f1; background: rgba(99,102,241,0.08); }
    .file-info { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .file-icon { width: 42px; height: 42px; border-radius: 10px; background: rgba(99,102,241,0.15); display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .file-icon mat-icon { color: #818cf8; }
    .file-details { min-width: 0; }
    .file-name { font-size: 14px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .file-meta { font-size: 12px; color: var(--text-muted); margin-top: 2px; }
    .file-actions { display: flex; gap: 4px; flex-shrink: 0; }

    .empty-state { text-align: center; padding: 60px 20px; color: var(--text-muted); }
    .empty-state mat-icon { font-size: 64px; width: 64px; height: 64px; margin-bottom: 16px; opacity: 0.5; color: #f59e0b; }
    .empty-state h3 { font-size: 18px; margin-bottom: 8px; color: var(--text-secondary); }

    /* Modal */
    .modal-overlay { position: fixed; inset: 0; background: rgba(2, 6, 23, 0.82); backdrop-filter: blur(6px); z-index: 9999; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .modal { padding: 28px; width: 400px; max-width: 90vw; border-radius: 16px; background: #111622; color: #f8fafc; border: 1px solid rgba(255,255,255,0.12); box-shadow: 0 24px 60px rgba(0,0,0,0.65); }
    .modal h3 { font-size: 18px; font-weight: 700; margin-bottom: 20px; }
    .modal-field { margin-bottom: 12px; }
    .full-width { width: 100%; }
    .modal-actions { display: flex; gap: 10px; justify-content: flex-end; margin-top: 8px; }
    .modal-actions .btn-gradient { padding: 8px 20px; border-radius: 8px; }

    /* Preview Modal */
    .preview-modal { width: 920px; max-width: 95vw; height: 84vh; display: flex; flex-direction: column; overflow: hidden; border-radius: 16px; background: #111622; color: #f8fafc; border: 1px solid rgba(255,255,255,0.14); box-shadow: 0 24px 64px rgba(0,0,0,0.75); }
    .preview-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px; background: #171e2e; border-bottom: 1px solid rgba(255,255,255,0.1); }
    .preview-title { display: flex; align-items: center; gap: 10px; font-weight: 700; color: #f8fafc; min-width: 0; }
    .preview-title mat-icon { color: #818cf8; flex-shrink: 0; }
    .preview-title span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .preview-actions { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .preview-body { flex: 1; display: flex; align-items: center; justify-content: center; overflow: hidden; background: #0b0f19; }
    .preview-image { max-width: 100%; max-height: 100%; object-fit: contain; }
    .preview-frame { width: 100%; height: 100%; border: none; background: #ffffff; }
    .preview-fallback { text-align: center; padding: 32px; display: flex; flex-direction: column; align-items: center; gap: 14px; color: #cbd5e1; }
    .preview-fallback mat-icon { font-size: 56px; width: 56px; height: 56px; color: #818cf8; }
    .fallback-actions { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; justify-content: center; }
    .preview-fallback .btn-gradient { display: inline-flex; align-items: center; gap: 8px; padding: 10px 18px; border-radius: 10px; }
    .secondary-link { color: #93c5fd; font-size: 14px; text-decoration: underline; }
  `],
})
export class FoldersComponent {
  private auth = inject(LocalAuthService);
  private sqlite = inject(SqliteService);
  private deviceFiles = inject(DeviceFileService);
  private snackBar = inject(MatSnackBar);
  private sanitizer = inject(DomSanitizer);

  folders = this.sqlite.folders;
  selectedFolder = signal<VaultFolder | null>(null);
  selectedIds = signal<Set<string>>(new Set());
  previewFile = signal<VaultFile | null>(null);

  showCreate = signal(false);
  renaming = signal<VaultFolder | null>(null);
  isDownloading = signal(false);
  isDeleting = signal(false);

  newFolderName = '';
  renameName = '';

  folderFiles = computed(() => {
    const folder = this.selectedFolder();
    if (!folder) return [];
    return this.sqlite.files().filter((f) => f.folderId === folder.id);
  });

  allSelected = computed(() => {
    const files = this.folderFiles();
    const ids = this.selectedIds();
    return files.length > 0 && files.every((f) => ids.has(f.id));
  });

  someSelected = computed(() => {
    const files = this.folderFiles();
    const ids = this.selectedIds();
    const selectedCount = files.filter((f) => ids.has(f.id)).length;
    return selectedCount > 0 && selectedCount < files.length;
  });

  previewSafeUrl = computed<SafeResourceUrl | null>(() => {
    const file = this.previewFile();
    if (!file?.downloadUrl) return null;
    return this.sanitizer.bypassSecurityTrustResourceUrl(file.downloadUrl);
  });

  constructor() {
    effect(() => {
      const validIds = new Set(this.folderFiles().map((f) => f.id));
      const current = this.selectedIds();
      let changed = false;
      const next = new Set<string>();
      current.forEach((id) => {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      });
      if (changed) {
        this.selectedIds.set(next);
      }
    });
  }

  isPhoto(file: VaultFile): boolean {
    return file.fileType === 'photo' || file.mimeType?.startsWith('image/') || false;
  }

  isPdf(file: VaultFile): boolean {
    return (
      file.fileType === 'pdf' ||
      file.mimeType === 'application/pdf' ||
      file.fileName?.toLowerCase().endsWith('.pdf') ||
      false
    );
  }

  openFolder(folder: VaultFolder) {
    this.selectedFolder.set(folder);
    this.selectedIds.set(new Set());
  }

  closeFolder() {
    this.selectedFolder.set(null);
    this.selectedIds.set(new Set());
    this.previewFile.set(null);
  }

  isSelected(fileId: string): boolean {
    return this.selectedIds().has(fileId);
  }

  toggleSelect(fileId: string) {
    const next = new Set(this.selectedIds());
    if (next.has(fileId)) {
      next.delete(fileId);
    } else {
      next.add(fileId);
    }
    this.selectedIds.set(next);
  }

  toggleSelectAll() {
    if (this.allSelected()) {
      this.selectedIds.set(new Set());
    } else {
      this.selectedIds.set(new Set(this.folderFiles().map((f) => f.id)));
    }
  }

  viewFile(file: VaultFile) {
    this.previewFile.set(file);
  }

  private triggerBrowserDownload(url: string, fileName: string) {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName || 'download';
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async downloadFile(file: VaultFile) {
    if (!file.downloadUrl) {
      this.snackBar.open('No download URL available', 'Dismiss', { duration: 2500 });
      return;
    }

    this.isDownloading.set(true);
    try {
      const response = await fetch(file.downloadUrl);
      if (!response.ok) throw new Error('Network error');
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      this.triggerBrowserDownload(objectUrl, file.fileName);
      setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
      this.snackBar.open(`Downloading ${file.fileName}`, 'OK', { duration: 2000 });
    } catch {
      // Fallback when Firebase Storage CORS blocks fetch()
      this.triggerBrowserDownload(file.downloadUrl, file.fileName);
      this.snackBar.open('Opened download link (CORS fallback)', 'OK', { duration: 2500 });
    } finally {
      this.isDownloading.set(false);
    }
  }

  async downloadSelected() {
    const files = this.folderFiles().filter((f) => this.selectedIds().has(f.id));
    if (files.length === 0) return;

    this.isDownloading.set(true);
    try {
      for (const file of files) {
        await this.downloadFile(file);
        await new Promise((r) => setTimeout(r, 300));
      }
      this.snackBar.open(`Started download for ${files.length} file(s)`, 'OK', { duration: 2500 });
    } finally {
      this.isDownloading.set(false);
    }
  }

  async deleteFile(file: VaultFile) {
    if (!confirm(`Delete "${file.fileName}"?`)) return;
    const fs = this.deviceFiles as any;
    try {
      if (typeof fs.deleteFile === 'function') {
        await fs.deleteFile(file);
      } else if (typeof fs.deleteVaultFile === 'function') {
        await fs.deleteVaultFile(file.id);
      } else {
        throw new Error('deleteFile method not found on FirestoreService');
      }

      const next = new Set(this.selectedIds());
      next.delete(file.id);
      this.selectedIds.set(next);
      if (this.previewFile()?.id === file.id) {
        this.previewFile.set(null);
      }
      this.snackBar.open('File deleted', 'OK', { duration: 2000 });
    } catch {
      this.snackBar.open('Failed to delete file', 'Dismiss', { duration: 3000 });
    }
  }

  async deleteSelected() {
    const files = this.folderFiles().filter((f) => this.selectedIds().has(f.id));
    if (files.length === 0) return;
    if (!confirm(`Delete ${files.length} selected file(s)?`)) return;

    const fs = this.deviceFiles as any;
    this.isDeleting.set(true);
    let deleted = 0;

    try {
      for (const file of files) {
        if (typeof fs.deleteFile === 'function') {
          await fs.deleteFile(file);
        } else if (typeof fs.deleteVaultFile === 'function') {
          await fs.deleteVaultFile(file.id);
        } else {
          throw new Error('deleteFile method not found on FirestoreService');
        }
        deleted++;
      }
      this.selectedIds.set(new Set());
      this.snackBar.open(`Deleted ${deleted} file(s)`, 'OK', { duration: 2500 });
    } catch {
      this.snackBar.open(
        deleted > 0 ? `Deleted ${deleted} of ${files.length} files` : 'Failed to delete files',
        'Dismiss',
        { duration: 3000 }
      );
    } finally {
      this.isDeleting.set(false);
    }
  }

  getFileCount(folderId: string): number {
    return this.sqlite.files().filter((f) => f.folderId === folderId).length;
  }

  getFileIcon(fileType: VaultFile['fileType']): string {
    switch (fileType) {
      case 'photo':
        return 'image';
      case 'pdf':
        return 'picture_as_pdf';
      case 'document':
        return 'description';
      default:
        return 'insert_drive_file';
    }
  }

  formatSize(bytes: number): string {
    if (!bytes) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  }

  async createFolder() {
    const name = this.newFolderName.trim();
    if (!name) return;
    const uid = this.auth.currentUser()?.uid;
    if (!uid) return;
    try {
      await this.deviceFiles.createFolder(uid, name);
      this.newFolderName = '';
      this.showCreate.set(false);
      this.snackBar.open('Folder created', 'OK', { duration: 2000 });
    } catch {
      this.snackBar.open('Failed to create folder', 'Dismiss', { duration: 3000 });
    }
  }

  startRename(folder: VaultFolder, event: Event) {
    event.stopPropagation();
    this.renaming.set(folder);
    this.renameName = folder.name;
  }

  async confirmRename() {
    const folder = this.renaming();
    if (!folder || !this.renameName.trim()) return;
    try {
      await this.deviceFiles.renameFolder(folder.userId, folder.id, this.renameName.trim());
      this.renaming.set(null);
      this.snackBar.open('Folder renamed', 'OK', { duration: 2000 });
    } catch {
      this.snackBar.open('Failed to rename', 'Dismiss', { duration: 3000 });
    }
  }

  async deleteFolder(folder: VaultFolder, event: Event) {
    event.stopPropagation();
    if (!confirm(`Delete folder "${folder.name}"? Files inside will not be deleted.`)) return;
    try {
      await this.deviceFiles.deleteFolder(folder.userId, folder.id);
      if (this.selectedFolder()?.id === folder.id) {
        this.closeFolder();
      }
      this.snackBar.open('Folder deleted', 'OK', { duration: 2000 });
    } catch {
      this.snackBar.open('Failed to delete', 'Dismiss', { duration: 3000 });
    }
  }
}