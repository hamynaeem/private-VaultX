import { TestBed } from '@angular/core/testing';
import { SqliteService } from './sqlite.service';

describe('SqliteService', () => {
  let service: SqliteService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(SqliteService);
  });

  it('initializes SQLite WASM and executes schema queries', async () => {
    await service.init();
    expect(service.ready()).toBe(true);

    const rows = await service.query<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    );
    const tableNames = rows.map((r) => r.name);
    expect(tableNames).toContain('users');
    expect(tableNames).toContain('folders');
    expect(tableNames).toContain('files');
    expect(tableNames).toContain('app_settings');
  });
});
