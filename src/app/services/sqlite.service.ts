import { Injectable, signal } from '@angular/core';
import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import { AppSettings, VaultFile, VaultFolder, VaultUser } from '../models/vault.models';

export interface SqliteRow {
  [key: string]: string | number | null | Uint8Array;
}

const IDB_NAME = 'vaultx_sqlite_store';
const IDB_STORE = 'databases';
const IDB_KEY = 'vaultx_main_db';

@Injectable({
  providedIn: 'root',
})
export class SqliteService {
  private SQL: SqlJsStatic | null = null;
  private db: Database | null = null;
  private initPromise: Promise<void> | null = null;
  private transactionDepth = 0;

  // Reactive signal state synced from SQLite queries
  readonly currentUser = signal<VaultUser | null>(null);
  readonly vaultUser = this.currentUser;
  readonly folders = signal<VaultFolder[]>([]);
  readonly files = signal<VaultFile[]>([]);
  readonly ready = signal<boolean>(false);

  async init(): Promise<void> {
    if (this.db) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this._initInternal().catch((err) => {
      this.initPromise = null;
      throw err;
    });
    return this.initPromise;
  }

  private resolveWasmUrl(file: string): string {
    const relativePath = `assets/sql-wasm/${file}`;
    if (typeof document !== 'undefined' && document.baseURI) {
      return new URL(relativePath, document.baseURI).toString();
    }
    return `/${relativePath}`;
  }

  private async tryInitFromWasmUrl(wasmUrl: string): Promise<SqlJsStatic | null> {
    try {
      const response = await fetch(wasmUrl, { credentials: 'same-origin' });
      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();

      if (!response.ok || contentType.includes('text/html')) {
        return null;
      }

      if (
        typeof WebAssembly.instantiateStreaming === 'function' &&
        contentType.includes('application/wasm')
      ) {
        return await initSqlJs({
          instantiateWasm: (imports, successCallback) => {
            WebAssembly.instantiateStreaming(response, imports)
              .then((result) => successCallback(result.instance, result.module))
              .catch(async () => {
                const retry = await fetch(wasmUrl, { credentials: 'same-origin' });
                const bytes = await retry.arrayBuffer();
                const result = await WebAssembly.instantiate(bytes, imports);
                successCallback(result.instance, result.module);
              });
            return {};
          },
        });
      }

      const wasmBinary = await response.arrayBuffer();
      return await initSqlJs({ wasmBinary });
    } catch {
      return null;
    }
  }

  private async loadSqlJs(): Promise<SqlJsStatic> {
    const isNodeRuntime = Boolean(
      (globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node,
    );
    if (isNodeRuntime) {
      return initSqlJs();
    }

    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      const localUrl = this.resolveWasmUrl('sql-wasm-browser.wasm');
      const localSql = await this.tryInitFromWasmUrl(localUrl);
      if (localSql) {
        return localSql;
      }

      // Fallback if the dev server wasn't restarted after asset changes or host stripped .wasm
      const cdnUrl = 'https://cdn.jsdelivr.net/npm/sql.js@1.17.0/dist/sql-wasm-browser.wasm';
      try {
        const cdnResp = await fetch(cdnUrl);
        if (cdnResp.ok) {
          const wasmBinary = await cdnResp.arrayBuffer();
          return await initSqlJs({ wasmBinary });
        }
      } catch {
        // Ignore CDN error and throw descriptive message below
      }
    }

    throw new Error(
      'Unable to load sql-wasm-browser.wasm from /assets/sql-wasm/. Restart `ng serve` so static WASM assets are served.',
    );
  }

  private async _initInternal(): Promise<void> {
    this.SQL = await this.loadSqlJs();

    const savedBytes = await this.loadFromIndexedDB();
    this.db = savedBytes ? new this.SQL.Database(savedBytes) : new this.SQL.Database();

    this.initSchema();
    await this.persist();
    this.ready.set(true);
  }

  private initSchema(): void {
    if (!this.db) return;
    this.db.run('PRAGMA foreign_keys = ON;');

    this.db.run(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        salt TEXT NOT NULL,
        photo_url TEXT DEFAULT '',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

      CREATE TABLE IF NOT EXISTS folders (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        parent_id TEXT DEFAULT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (parent_id) REFERENCES folders(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_folders_user_id ON folders(user_id);
      CREATE INDEX IF NOT EXISTS idx_folders_parent_id ON folders(parent_id);

      CREATE TABLE IF NOT EXISTS files (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        folder_id TEXT DEFAULT NULL,
        file_name TEXT NOT NULL,
        file_type TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        local_uri TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        sha256 TEXT DEFAULT '',
        created_at INTEGER NOT NULL,
        restored_at INTEGER DEFAULT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (folder_id) REFERENCES folders(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_files_user_id ON files(user_id);
      CREATE INDEX IF NOT EXISTS idx_files_folder_id ON files(folder_id);
      CREATE INDEX IF NOT EXISTS idx_files_sha256 ON files(sha256);

      CREATE TABLE IF NOT EXISTS app_settings (
        user_id TEXT PRIMARY KEY,
        theme TEXT NOT NULL DEFAULT 'system',
        storage_limit_bytes INTEGER NOT NULL DEFAULT 5368709120,
        vault_root_path TEXT NOT NULL DEFAULT 'VaultX',
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
    `);
  }

  async execute(sql: string, params: (string | number | null | Uint8Array)[] = []): Promise<void> {
    await this.init();
    if (!this.db) throw new Error('SQLite database not initialized');
    this.db.run(sql, params);
    if (this.transactionDepth === 0) {
      await this.persist();
    }
  }

  async query<T = SqliteRow>(
    sql: string,
    params: (string | number | null | Uint8Array)[] = [],
  ): Promise<T[]> {
    await this.init();
    if (!this.db) throw new Error('SQLite database not initialized');

    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  async queryOne<T = SqliteRow>(
    sql: string,
    params: (string | number | null | Uint8Array)[] = [],
  ): Promise<T | null> {
    const rows = await this.query<T>(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  async runInTransaction<T>(fn: () => Promise<T> | T): Promise<T> {
    await this.init();
    if (!this.db) throw new Error('SQLite database not initialized');

    const isOuter = this.transactionDepth === 0;
    if (isOuter) {
      this.db.run('BEGIN TRANSACTION;');
    }
    this.transactionDepth++;

    try {
      const result = await fn();
      this.transactionDepth--;
      if (isOuter) {
        this.db.run('COMMIT;');
        await this.persist();
      }
      return result;
    } catch (err) {
      this.transactionDepth = Math.max(0, this.transactionDepth - 1);
      if (isOuter) {
        try {
          this.db.run('ROLLBACK;');
        } catch {
          // ignore rollback error
        }
      }
      throw err;
    }
  }

  async syncUserState(userId: string | null): Promise<void> {
    if (!userId) {
      this.currentUser.set(null);
      this.folders.set([]);
      this.files.set([]);
      return;
    }

    const userRow = await this.queryOne<any>('SELECT * FROM users WHERE id = ?', [userId]);
    if (!userRow) {
      this.currentUser.set(null);
      this.folders.set([]);
      this.files.set([]);
      return;
    }

    const folderRows = await this.query<any>(
      'SELECT * FROM folders WHERE user_id = ? ORDER BY created_at DESC',
      [userId],
    );
    const fileRows = await this.query<any>(
      'SELECT * FROM files WHERE user_id = ? ORDER BY created_at DESC',
      [userId],
    );

    const mappedFiles: VaultFile[] = fileRows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      folderId: r.folder_id ?? null,
      fileName: r.file_name,
      fileType: r.file_type,
      mimeType: r.mime_type,
      fileSize: Number(r.file_size) || 0,
      localUri: r.local_uri,
      relativePath: r.relative_path,
      sha256: r.sha256 || undefined,
      downloadUrl: r.local_uri,
      storagePath: r.relative_path,
      createdAt: Number(r.created_at),
      restoredAt: r.restored_at ? Number(r.restored_at) : undefined,
    }));

    const mappedFolders: VaultFolder[] = folderRows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      name: r.name,
      parentId: r.parent_id ?? null,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
      fileCount: mappedFiles.filter((f) => f.folderId === r.id).length,
    }));

    const storageUsed = mappedFiles.reduce((sum, f) => sum + f.fileSize, 0);

    const nextUser: VaultUser = {
      uid: userRow.id,
      email: userRow.email,
      fullName: userRow.full_name,
      photoURL: userRow.photo_url || '',
      createdAt: Number(userRow.created_at),
      updatedAt: Number(userRow.updated_at),
      storageUsed,
    };

    const prevUser = this.currentUser();
    if (
      !prevUser ||
      prevUser.uid !== nextUser.uid ||
      prevUser.email !== nextUser.email ||
      prevUser.fullName !== nextUser.fullName ||
      prevUser.photoURL !== nextUser.photoURL ||
      prevUser.createdAt !== nextUser.createdAt ||
      prevUser.updatedAt !== nextUser.updatedAt ||
      prevUser.storageUsed !== nextUser.storageUsed
    ) {
      this.currentUser.set(nextUser);
    }
    this.folders.set(mappedFolders);
    this.files.set(mappedFiles);
  }

  async getSettings(userId: string): Promise<AppSettings> {
    const row = await this.queryOne<any>('SELECT * FROM app_settings WHERE user_id = ?', [userId]);
    if (row) {
      return {
        userId: row.user_id,
        theme: row.theme,
        storageLimitBytes: Number(row.storage_limit_bytes),
        vaultRootPath: row.vault_root_path,
        updatedAt: Number(row.updated_at),
      };
    }
    const defaults: AppSettings = {
      userId,
      theme: 'system',
      storageLimitBytes: 5 * 1024 * 1024 * 1024,
      vaultRootPath: `VaultX/${userId}`,
      updatedAt: Date.now(),
    };
    await this.execute(
      `INSERT OR IGNORE INTO app_settings (user_id, theme, storage_limit_bytes, vault_root_path, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      [defaults.userId, defaults.theme, defaults.storageLimitBytes, defaults.vaultRootPath, defaults.updatedAt],
    );
    return defaults;
  }

  async updateSettings(userId: string, patch: Partial<AppSettings>): Promise<void> {
    const current = await this.getSettings(userId);
    const next: AppSettings = {
      ...current,
      ...patch,
      userId,
      updatedAt: Date.now(),
    };
    await this.execute(
      `INSERT INTO app_settings (user_id, theme, storage_limit_bytes, vault_root_path, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         theme = excluded.theme,
         storage_limit_bytes = excluded.storage_limit_bytes,
         vault_root_path = excluded.vault_root_path,
         updated_at = excluded.updated_at`,
      [next.userId, next.theme, next.storageLimitBytes, next.vaultRootPath, next.updatedAt],
    );
  }

  private async persist(): Promise<void> {
    if (!this.db || this.transactionDepth > 0) return;
    const data = this.db.export();
    if (typeof indexedDB === 'undefined') return;
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const idb = req.result;
        if (!idb.objectStoreNames.contains(IDB_STORE)) {
          idb.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        const idb = req.result;
        const tx = idb.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(data, IDB_KEY);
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

  private async loadFromIndexedDB(): Promise<Uint8Array | null> {
    if (typeof indexedDB === 'undefined') return null;
    return new Promise<Uint8Array | null>((resolve) => {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const idb = req.result;
        if (!idb.objectStoreNames.contains(IDB_STORE)) {
          idb.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        const idb = req.result;
        const tx = idb.transaction(IDB_STORE, 'readonly');
        const getReq = tx.objectStore(IDB_STORE).get(IDB_KEY);
        getReq.onsuccess = () => {
          idb.close();
          resolve(getReq.result instanceof Uint8Array ? getReq.result : null);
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
