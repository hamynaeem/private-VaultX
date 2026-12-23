import { Injectable, signal } from '@angular/core';

export interface LocalEmailMessage {
  id: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  body: string;
  fileName: string;
}

@Injectable({
  providedIn: 'root',
})
export class MailService {
  readonly messages = signal<LocalEmailMessage[]>([]);
  readonly loading = signal<boolean>(false);
  readonly error = signal<string | null>(null);

  async loadEmlFiles(fileList: FileList | File[]): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const files = Array.from(fileList);
      const parsed: LocalEmailMessage[] = [];
      for (const file of files) {
        const text = await file.text();
        parsed.push(this.parseEml(text, file.name));
      }
      this.messages.update((prev) => [...parsed, ...prev]);
    } catch (e: any) {
      this.error.set(e?.message || 'Failed to read local email file.');
    } finally {
      this.loading.set(false);
    }
  }

  clearMessages(): void {
    this.messages.set([]);
  }

  private parseEml(raw: string, fileName: string): LocalEmailMessage {
    const splitIdx = raw.search(/\r?\n\r?\n/);
    const headerBlock = splitIdx >= 0 ? raw.slice(0, splitIdx) : raw;
    const body = splitIdx >= 0 ? raw.slice(splitIdx).trim() : '';

    const getHeader = (name: string): string => {
      const regex = new RegExp(`^${name}:\\s*(.+)$`, 'im');
      const match = headerBlock.match(regex);
      return match ? match[1].trim() : '';
    };

    return {
      id: crypto.randomUUID(),
      subject: getHeader('Subject') || '(No Subject)',
      from: getHeader('From') || 'Unknown Sender',
      to: getHeader('To') || '',
      date: getHeader('Date') || new Date().toISOString(),
      body,
      fileName,
    };
  }
}
