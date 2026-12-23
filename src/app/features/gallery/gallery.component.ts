import { Component, inject, signal, computed, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatInputModule } from '@angular/material/input';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import JSZip from 'jszip';
import { AuthService } from '../../services/auth.service';
import { FirestoreService } from '../../services/firestore.service';
import { StorageService } from '../../services/storage.service';
import { LocalStorageService } from '../../services/local-storage.service';
import { VaultFile } from '../../models/vault.models';

@Component({
  selector: 'app-gallery',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatIconModule,
    MatButtonModule,
    MatInputModule,
    MatFormFieldModule,
    MatSelectModule,
    MatCheckboxModule,
    MatDialogModule,
    MatSnackBarModule,
  ],
  template: `
    <div class="gallery-page animate-fadeIn">
      <div class="page-header">
        <h1>Photo Gallery</h1>
        <p>{{ photos().length }} photos in your secure vault</p>
      </div>

      <!-- Controls -->
      <div class="controls glass-card">
        <div class="search-box">
          <mat-icon>search</mat-icon>
          <input
            [ngModel]="search()"
            (ngModelChange)="search.set($event)"
            placeholder="Search photos..."
            class="search-input"
          />
        </div>
        <div class="control-right">
          <mat-form-field appearance="outline" class="sort-select">
            <mat-label>Sort</mat-label>
            <mat-select [ngModel]="sortBy()" (ngModelChange)="sortBy.set($event)">
              <mat-option value="newest">Newest First</mat-option>
              <mat-option value="oldest">Oldest First</mat-option>
              <mat-option value="name">Name</mat-option>
              <mat-option value="size">Size</mat-option>
            </mat-select>
          </mat-form-field>
          <div class="view-toggle">
            <button type="button" [class.active]="viewMode() === 'grid'" (click)="viewMode.set('grid')">
              <mat-icon>grid_view</mat-icon>
            </button>
            <button type="button" [class.active]="viewMode() === 'large'" (click)="viewMode.set('large')">
              <mat-icon>view_module</mat-icon>
            </button>
          </div>
        </div>
      </div>

      <!-- Selection & Bulk Actions Bar -->
      @if (filtered().length > 0) {
        <div class="bulk-bar glass-card">
          <mat-checkbox
            [checked]="allFilteredSelected()"
            [indeterminate]="someFilteredSelected()"
            [disabled]="bulkBusy()"
            (change)="toggleSelectAllFiltered()"
          >
            @if (selectedCount() > 0) {
              {{ selectedCount() }} selected
            } @else {
              Select all ({{ filtered().length }})
            }
          </mat-checkbox>

          @if (selectedCount() > 0) {
            <div class="bulk-actions">
              <button
                type="button"
                class="btn-gradient bulk-btn"
                [disabled]="bulkBusy()"
                (click)="downloadSelectedZip()"
              >
                <mat-icon>folder_zip</mat-icon>
                {{ zipping() ? 'Zipping...' : 'Download ZIP' }}
              </button>
              <button
                type="button"
                class="bulk-btn danger-btn"
                [disabled]="bulkBusy()"
                (click)="deleteSelectedPhotos()"
              >
                <mat-icon>delete_sweep</mat-icon>
                {{ deletingBulk() ? 'Deleting...' : 'Delete Selected' }}
              </button>
              <button
                type="button"
                mat-button
                [disabled]="bulkBusy()"
                (click)="clearSelection()"
              >
                Clear
              </button>
            </div>
          }
        </div>
      }

      <!-- Photo Grid -->
      @if (filtered().length === 0) {
        <div class="empty-state glass-card">
          <mat-icon>photo_library</mat-icon>
          <h3>No Photos Found</h3>
          <p>Upload photos to see them here</p>
        </div>
      } @else {
        <div class="photo-grid" [class.large-grid]="viewMode() === 'large'">
          @for (photo of filtered(); track photo.id) {
            <div
              class="photo-card"
              [class.selected]="isSelected(photo.id)"
              (click)="openPhoto(photo)"
            >
              <div class="photo-thumb">
                <div class="select-corner" (click)="$event.stopPropagation()">
                  <mat-checkbox
                    [checked]="isSelected(photo.id)"
                    [disabled]="bulkBusy()"
                    (change)="toggleSelect(photo.id)"
                    [attr.aria-label]="'Select ' + photo.fileName"
                  />
                </div>
                @if (getSrc(photo); as src) {
                  <img [src]="src" [alt]="photo.fileName" loading="lazy" />
                } @else {
                  <div class="photo-placeholder" aria-label="Loading photo thumbnail">
                    <mat-icon>hourglass_top</mat-icon>
                  </div>
                }
                <div class="photo-overlay">
                  <div class="overlay-actions">
                    <button type="button" (click)="downloadFile(photo, $event)" aria-label="Download photo">
                      <mat-icon>download</mat-icon>
                    </button>
                    <button type="button" class="danger" (click)="deletePhoto(photo, $event)" aria-label="Delete photo">
                      <mat-icon>delete</mat-icon>
                    </button>
                  </div>
                </div>
              </div>
              <div class="photo-info">
                <span class="photo-name">{{ photo.fileName }}</span>
                <span class="photo-size">{{ storage.formatBytes(photo.fileSize) }}</span>
              </div>
            </div>
          }
        </div>
      }

      <!-- Lightbox Modal -->
      @if (activePhoto()) {
        <div class="lightbox" (click)="activePhoto.set(null)">
          <div class="lightbox-content" (click)="$event.stopPropagation()">
            <button type="button" class="lightbox-close" (click)="activePhoto.set(null)">
              <mat-icon>close</mat-icon>
            </button>
            @if (getSrc(activePhoto()!); as src) {
              <img [src]="src" [alt]="activePhoto()!.fileName" />
            } @else {
              <div class="photo-placeholder lightbox-placeholder" aria-label="Loading photo">
                <mat-icon>hourglass_top</mat-icon>
              </div>
            }
            <div class="lightbox-info">
              <span>{{ activePhoto()!.fileName }}</span>
              <span>{{ storage.formatBytes(activePhoto()!.fileSize) }}</span>
              <button type="button" class="btn-gradient" (click)="downloadFile(activePhoto()!)">
                <mat-icon>download</mat-icon> Download
              </button>
            </div>
          </div>
          <button type="button" class="lightbox-nav prev" (click)="navigate(-1, $event)">
            <mat-icon>chevron_left</mat-icon>
          </button>
          <button type="button" class="lightbox-nav next" (click)="navigate(1, $event)">
            <mat-icon>chevron_right</mat-icon>
          </button>
        </div>
      }
    </div>
  `,
  styles: [`
    .gallery-page { display: flex; flex-direction: column; gap: 20px; }
    .page-header h1 { font-size: 24px; font-weight: 800; margin-bottom: 4px; }
    .page-header p { color: var(--text-secondary); font-size: 14px; }

    .controls {
      padding: 14px 20px; display: flex; align-items: center;
      justify-content: space-between; gap: 16px; flex-wrap: wrap;
    }
    .search-box {
      display: flex; align-items: center; gap: 10px;
      background: rgba(255,255,255,0.05); border: 1px solid var(--glass-border);
      border-radius: 10px; padding: 8px 14px; flex: 1; max-width: 360px;
    }
    .search-box mat-icon { color: var(--text-muted); font-size: 18px; width: 18px; height: 18px; }
    .search-input {
      background: none; border: none; outline: none; color: var(--text-primary);
      font-size: 14px; width: 100%;
    }
    .control-right { display: flex; align-items: center; gap: 12px; }
    .sort-select { width: 150px; }
    .view-toggle { display: flex; border: 1px solid var(--glass-border); border-radius: 8px; overflow: hidden; }
    .view-toggle button {
      padding: 7px 10px; background: none; border: none; color: var(--text-muted); cursor: pointer;
      transition: all 0.2s; display: flex; align-items: center;
    }
    .view-toggle button.active { background: var(--primary); color: white; }
    .view-toggle mat-icon { font-size: 18px; width: 18px; height: 18px; }

    .bulk-bar {
      padding: 10px 18px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .bulk-actions {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }
    .bulk-btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 14px;
      border-radius: 10px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid transparent;
    }
    .bulk-btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .danger-btn {
      background: rgba(239, 68, 68, 0.16);
      border-color: rgba(239, 68, 68, 0.45);
      color: #fca5a5;
    }
    .danger-btn:hover:not(:disabled) {
      background: rgba(239, 68, 68, 0.28);
    }

    .photo-grid {
      display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px;
    }
    .photo-grid.large-grid { grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); }

    .photo-card {
      border-radius: 12px; overflow: hidden;
      background: var(--bg-card); border: 1px solid var(--glass-border);
      cursor: pointer; transition: transform 0.2s, box-shadow 0.2s, border-color 0.2s;
    }
    .photo-card.selected {
      border-color: var(--primary, #6366f1);
      box-shadow: 0 0 0 2px rgba(99, 102, 241, 0.35);
    }
    .photo-card:hover { transform: translateY(-4px); box-shadow: 0 12px 40px rgba(0,0,0,0.3); }
    .photo-thumb { position: relative; aspect-ratio: 1; overflow: hidden; }
    .select-corner {
      position: absolute;
      top: 8px;
      left: 8px;
      z-index: 3;
      background: rgba(15, 23, 42, 0.72);
      border-radius: 8px;
      padding: 0 2px;
      backdrop-filter: blur(4px);
    }
    .photo-thumb img { width: 100%; height: 100%; object-fit: cover; transition: transform 0.3s; }
    .photo-placeholder { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; background: rgba(99,102,241,0.12); color: var(--text-muted); }
    .photo-placeholder mat-icon { font-size: 32px; width: 32px; height: 32px; }
    .photo-card:hover .photo-thumb img { transform: scale(1.05); }
    .photo-overlay {
      position: absolute; inset: 0; background: rgba(0,0,0,0.5);
      display: flex; align-items: center; justify-content: center;
      opacity: 0; transition: opacity 0.2s;
    }
    .photo-card:hover .photo-overlay,
    .photo-card.selected .photo-overlay { opacity: 1; }
    .overlay-actions { display: flex; gap: 8px; }
    .overlay-actions button {
      width: 36px; height: 36px; border-radius: 50%; background: rgba(255,255,255,0.15);
      border: 1px solid rgba(255,255,255,0.3); color: white; cursor: pointer;
      display: flex; align-items: center; justify-content: center; transition: all 0.2s;
    }
    .overlay-actions button:hover { background: rgba(255,255,255,0.25); }
    .overlay-actions button.danger:hover { background: rgba(239,68,68,0.6); }
    .overlay-actions mat-icon { font-size: 18px; width: 18px; height: 18px; }
    .photo-info { padding: 10px 12px; }
    .photo-name { font-size: 12px; font-weight: 500; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .photo-size { font-size: 11px; color: var(--text-muted); }

    .empty-state { text-align: center; padding: 60px 20px; color: var(--text-muted); }
    .empty-state mat-icon { font-size: 64px; width: 64px; height: 64px; margin-bottom: 16px; opacity: 0.5; }
    .empty-state h3 { font-size: 18px; margin-bottom: 8px; color: var(--text-secondary); }

    /* Lightbox */
    .lightbox {
      position: fixed; inset: 0; background: rgba(0,0,0,0.92);
      z-index: 1000; display: flex; align-items: center; justify-content: center;
    }
    .lightbox-content {
      position: relative; max-width: 90vw; max-height: 90vh;
      display: flex; flex-direction: column; align-items: center;
    }
    .lightbox-content img { max-width: 80vw; max-height: 75vh; object-fit: contain; border-radius: 12px; }
    .lightbox-placeholder { width: min(80vw, 640px); height: min(75vh, 640px); border-radius: 12px; }
    .lightbox-close {
      position: absolute; top: -50px; right: 0; width: 40px; height: 40px;
      border-radius: 50%; background: rgba(255,255,255,0.15); border: 1px solid rgba(255,255,255,0.2);
      color: white; cursor: pointer; display: flex; align-items: center; justify-content: center;
    }
    .lightbox-info {
      display: flex; align-items: center; gap: 16px; margin-top: 16px;
      color: rgba(255,255,255,0.8); font-size: 14px;
    }
    .lightbox-info .btn-gradient {
      display: flex; align-items: center; gap: 6px; padding: 8px 16px; border-radius: 8px;
    }
    .lightbox-nav {
      position: absolute; top: 50%; transform: translateY(-50%);
      width: 48px; height: 48px; border-radius: 50%; background: rgba(255,255,255,0.1);
      border: 1px solid rgba(255,255,255,0.2); color: white; cursor: pointer;
      display: flex; align-items: center; justify-content: center;
    }
    .lightbox-nav.prev { left: -80px; }
    .lightbox-nav.next { right: -80px; }
    .lightbox-nav:hover { background: rgba(255,255,255,0.2); }

    @media (max-width: 640px) {
      .photo-grid { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); }
      .lightbox-nav { display: none; }
    }
  `],
})
export class GalleryComponent implements OnDestroy {
  private auth = inject(AuthService);
  private firestoreService = inject(FirestoreService);
  storage = inject(StorageService);
  private localStorage = inject(LocalStorageService);
  private snackBar = inject(MatSnackBar);

  photos = computed(() =>
    this.firestoreService.files().filter((f) => f.fileType === 'photo'),
  );

  search = signal('');
  sortBy = signal<'newest' | 'oldest' | 'name' | 'size'>('newest');
  viewMode = signal<'grid' | 'large'>('grid');
  activePhoto = signal<VaultFile | null>(null);

  selectedIds = signal<Set<string>>(new Set());
  zipping = signal(false);
  deletingBulk = signal(false);
  bulkBusy = computed(() => this.zipping() || this.deletingBulk());

  filtered = computed(() => {
    const q = this.search().trim().toLowerCase();
    let list = this.photos();
    if (q) {
      list = list.filter((f) => f.fileName.toLowerCase().includes(q));
    }

    const sorted = [...list];
    switch (this.sortBy()) {
      case 'oldest':
        sorted.sort((a, b) => this.toTime(a) - this.toTime(b));
        break;
      case 'name':
        sorted.sort((a, b) => a.fileName.localeCompare(b.fileName));
        break;
      case 'size':
        sorted.sort((a, b) => (b.fileSize ?? 0) - (a.fileSize ?? 0));
        break;
      case 'newest':
      default:
        sorted.sort((a, b) => this.toTime(b) - this.toTime(a));
        break;
    }
    return sorted;
  });

  selectedCount = computed(() => this.selectedIds().size);

  allFilteredSelected = computed(() => {
    const list = this.filtered();
    if (list.length === 0) return false;
    const selected = this.selectedIds();
    return list.every((photo) => selected.has(photo.id));
  });

  someFilteredSelected = computed(() => {
    const list = this.filtered();
    if (list.length === 0) return false;
    const selected = this.selectedIds();
    const count = list.filter((photo) => selected.has(photo.id)).length;
    return count > 0 && count < list.length;
  });

  isSelected(id: string): boolean {
    return this.selectedIds().has(id);
  }

  toggleSelect(id: string): void {
    this.selectedIds.update((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  toggleSelectAllFiltered(): void {
    const filteredIds = this.filtered().map((p) => p.id);
    if (filteredIds.length === 0) return;

    const allSelected = this.allFilteredSelected();
    this.selectedIds.update((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        filteredIds.forEach((id) => next.delete(id));
      } else {
        filteredIds.forEach((id) => next.add(id));
      }
      return next;
    });
  }

  clearSelection(): void {
    this.selectedIds.set(new Set());
  }

  openPhoto(photo: VaultFile) {
    this.activePhoto.set(photo);
    if (photo.downloadUrl?.startsWith('local:')) this.getSrc(photo);
  }

  navigate(dir: -1 | 1, e: Event) {
    e.stopPropagation();
    const list = this.filtered();
    const idx = list.findIndex((f) => f.id === this.activePhoto()?.id);
    const next = (idx + dir + list.length) % list.length;
    this.activePhoto.set(list[next]);
    if (this.activePhoto()?.downloadUrl?.startsWith('local:')) this.getSrc(this.activePhoto()!);
  }

  downloadFile(photo: VaultFile, e?: Event) {
    e?.stopPropagation();
    if (photo.downloadUrl?.startsWith('local:')) {
      const fileId = photo.downloadUrl.replace('local:', '');
      this.localStorage.downloadFileAsBlob(fileId).then((blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = photo.fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      }).catch(() => this.snackBar.open('Download failed', 'Dismiss', { duration: 3000 }));
      return;
    }

    const a = document.createElement('a');
    a.href = photo.downloadUrl;
    a.download = photo.fileName;
    a.target = '_blank';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  async downloadSelectedZip(): Promise<void> {
    const selected = this.photos().filter((p) => this.selectedIds().has(p.id));
    if (selected.length === 0 || this.bulkBusy()) return;

    this.zipping.set(true);
    try {
      const zip = new JSZip();
      const usedNames = new Map<string, number>();
      let added = 0;

      for (const photo of selected) {
        try {
          const blob = await this.fetchPhotoBlob(photo);
          const safeName = this.dedupeFileName(photo.fileName || `photo-${photo.id}`, usedNames);
          zip.file(safeName, blob);
          added++;
        } catch {
          // Skip unreadable items and report partial failures below
        }
      }

      if (added === 0) {
        this.snackBar.open('Could not package selected photos into ZIP', 'Dismiss', { duration: 3500 });
        return;
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      const url = URL.createObjectURL(zipBlob);
      const stamp = new Date().toISOString().slice(0, 10);
      const a = document.createElement('a');
      a.href = url;
      a.download = `vaultx-photos-${stamp}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 15000);

      const msg =
        added === selected.length
          ? `Downloaded ${added} photo(s) as ZIP`
          : `Downloaded ${added} of ${selected.length} photo(s) as ZIP`;
      this.snackBar.open(msg, 'OK', { duration: 3000 });
    } finally {
      this.zipping.set(false);
    }
  }

  async deleteSelectedPhotos(): Promise<void> {
    const selected = this.photos().filter((p) => this.selectedIds().has(p.id));
    if (selected.length === 0 || this.bulkBusy()) return;
    if (!confirm(`Delete ${selected.length} selected photo(s)?`)) return;

    this.deletingBulk.set(true);
    let deleted = 0;
    const failedIds = new Set<string>();

    try {
      for (const photo of selected) {
        try {
          await this.removeSinglePhoto(photo);
          deleted++;
        } catch {
          failedIds.add(photo.id);
        }
      }

      this.selectedIds.set(failedIds);

      if (failedIds.size === 0) {
        this.snackBar.open(`Deleted ${deleted} photo(s)`, 'OK', { duration: 2500 });
      } else {
        this.snackBar.open(
          `Deleted ${deleted}, ${failedIds.size} failed`,
          'Dismiss',
          { duration: 4000 },
        );
      }
    } finally {
      this.deletingBulk.set(false);
    }
  }

  async deletePhoto(photo: VaultFile, e: Event) {
    e.stopPropagation();
    if (!confirm(`Delete "${photo.fileName}"?`)) return;
    try {
      await this.removeSinglePhoto(photo);
      this.selectedIds.update((prev) => {
        const next = new Set(prev);
        next.delete(photo.id);
        return next;
      });
      this.snackBar.open('Photo deleted', 'OK', { duration: 2000 });
    } catch {
      this.snackBar.open('Failed to delete', 'Dismiss', { duration: 3000 });
    }
  }

  private async removeSinglePhoto(photo: VaultFile): Promise<void> {
    if (photo.storagePath?.startsWith('local:')) {
      const fileId = photo.storagePath.replace(/^local:/, '');
      await this.localStorage.deleteFile(fileId);
      this.revokeLocalPreview(fileId);
    } else if (photo.storagePath) {
      await this.storage.deleteFile(photo.storagePath);
    }
    await this.firestoreService.deleteFile(photo.id);
    if (this.activePhoto()?.id === photo.id) {
      this.activePhoto.set(null);
    }
  }

  private async fetchPhotoBlob(photo: VaultFile): Promise<Blob> {
    if (photo.downloadUrl?.startsWith('local:')) {
      const fileId = photo.downloadUrl.replace('local:', '');
      return this.localStorage.downloadFileAsBlob(fileId);
    }
    const response = await fetch(photo.downloadUrl);
    if (!response.ok) throw new Error('Network error');
    return response.blob();
  }

  private dedupeFileName(name: string, used: Map<string, number>): string {
    const cleaned = name.replace(/[\\/:*?"<>|]/g, '_');
    const count = used.get(cleaned) ?? 0;
    used.set(cleaned, count + 1);
    if (count === 0) return cleaned;

    const dotIdx = cleaned.lastIndexOf('.');
    if (dotIdx > 0) {
      return `${cleaned.slice(0, dotIdx)} (${count + 1})${cleaned.slice(dotIdx)}`;
    }
    return `${cleaned} (${count + 1})`;
  }

  private toTime(photo: VaultFile): number {
    const raw = (photo as VaultFile & { createdAt?: unknown }).createdAt;
    if (!raw) return 0;
    if (raw instanceof Date) return raw.getTime();
    if (typeof raw === 'object' && 'toMillis' in raw && typeof (raw as { toMillis: () => number }).toMillis === 'function') {
      return (raw as { toMillis: () => number }).toMillis();
    }
    if (typeof raw === 'object' && 'seconds' in raw) {
      return Number((raw as { seconds: number }).seconds) * 1000;
    }
    return 0;
  }

  // Preview cache
  private previewCache = new Map<string, string>();
  private fetching = new Set<string>();
  private previewVersion = signal(0);

  getSrc(photo: VaultFile): string {
    this.previewVersion();
    if (!photo.downloadUrl) return '';
    if (!photo.downloadUrl.startsWith('local:')) return photo.downloadUrl;
    const id = photo.downloadUrl.replace('local:', '');
    if (this.previewCache.has(id)) return this.previewCache.get(id)!;
    if (this.fetching.has(id)) return '';
    this.fetching.add(id);
    this.localStorage.downloadFileAsBlob(id).then((blob) => {
      const url = URL.createObjectURL(blob);
      this.previewCache.set(id, url);
      this.fetching.delete(id);
      this.previewVersion.update((version) => version + 1);
    }).catch(() => {
      this.fetching.delete(id);
      this.previewVersion.update((version) => version + 1);
    });
    return '';
  }

  private revokeLocalPreview(id: string): void {
    const url = this.previewCache.get(id);
    if (url) {
      URL.revokeObjectURL(url);
      this.previewCache.delete(id);
    }
  }

  ngOnDestroy(): void {
    for (const url of this.previewCache.values()) {
      URL.revokeObjectURL(url);
    }
    this.previewCache.clear();
  }
}