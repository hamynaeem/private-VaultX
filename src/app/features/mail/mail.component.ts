import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MailService, LocalEmailMessage } from '../../services/mail.service';

@Component({
  selector: 'app-mail',
  standalone: true,
  imports: [CommonModule, MatIconModule, MatButtonModule],
  template: `
    <div class="mail-page animate-fadeIn">
      <div class="mail-header">
        <div>
          <h1>Local Mail Reader</h1>
          <p class="subtitle">Read .eml or .mbox files directly from your device storage (100% offline)</p>
        </div>
        <div class="mail-actions">
          <input
            #emlInput
            type="file"
            accept=".eml,.mbox,message/rfc822"
            multiple
            style="display: none"
            (change)="onFilesSelected($event)"
          />
          <button mat-raised-button class="btn-gradient" (click)="emlInput.click()">
            <mat-icon>upload_file</mat-icon>
            Open .eml / .mbox
          </button>
          @if (mail.messages().length > 0) {
            <button mat-stroked-button (click)="clearAll()">
              <mat-icon>clear_all</mat-icon>
              Clear
            </button>
          }
        </div>
      </div>

      @if (mail.messages().length === 0) {
        <div class="empty-state glass-card">
          <mat-icon>mail_outline</mat-icon>
          <h3>No local emails loaded</h3>
          <p>Select one or more <code>.eml</code> or <code>.mbox</code> files from your computer or phone.</p>
        </div>
      } @else {
        <div class="mail-layout">
          <div class="mail-list glass-card">
            @for (msg of mail.messages(); track msg.id) {
              <button
                type="button"
                class="mail-item"
                [class.active]="selectedMessage()?.id === msg.id"
                (click)="selectedMessage.set(msg)"
              >
                <div class="mail-subject">{{ msg.subject }}</div>
                <div class="mail-from">{{ msg.from }}</div>
                <div class="mail-date">{{ msg.date }}</div>
              </button>
            }
          </div>

          <div class="mail-viewer glass-card">
            @if (selectedMessage(); as msg) {
              <div class="viewer-header">
                <h2>{{ msg.subject }}</h2>
                <div class="viewer-meta">
                  <span><strong>From:</strong> {{ msg.from }}</span>
                  @if (msg.to) { <span><strong>To:</strong> {{ msg.to }}</span> }
                  <span><strong>Date:</strong> {{ msg.date }}</span>
                  <span><strong>File:</strong> {{ msg.fileName }}</span>
                </div>
              </div>
              <pre class="viewer-body">{{ msg.body }}</pre>
            } @else {
              <div class="viewer-placeholder">
                <mat-icon>drafts</mat-icon>
                <p>Select an email to read</p>
              </div>
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .mail-page { display: flex; flex-direction: column; gap: 20px; }
    .mail-header { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; }
    .mail-header h1 { margin: 0; font-size: 24px; font-weight: 700; }
    .subtitle { margin: 4px 0 0; color: var(--text-secondary); font-size: 14px; }
    .mail-actions { display: flex; gap: 10px; }
    .empty-state { padding: 48px 24px; text-align: center; color: var(--text-secondary); }
    .empty-state mat-icon { font-size: 48px; width: 48px; height: 48px; opacity: 0.6; margin-bottom: 12px; }
    .mail-layout { display: grid; grid-template-columns: 320px 1fr; gap: 16px; min-height: 460px; }
    .mail-list { display: flex; flex-direction: column; overflow-y: auto; max-height: 65vh; }
    .mail-item { text-align: left; background: transparent; border: none; border-bottom: 1px solid var(--border-color); padding: 14px 16px; cursor: pointer; color: inherit; }
    .mail-item.active, .mail-item:hover { background: rgba(99, 102, 241, 0.12); }
    .mail-subject { font-weight: 600; font-size: 14px; margin-bottom: 4px; }
    .mail-from, .mail-date { font-size: 12px; color: var(--text-secondary); }
    .mail-viewer { padding: 20px; overflow-y: auto; max-height: 65vh; }
    .viewer-header h2 { margin: 0 0 10px; font-size: 18px; }
    .viewer-meta { display: flex; flex-direction: column; gap: 4px; font-size: 13px; color: var(--text-secondary); padding-bottom: 12px; border-bottom: 1px solid var(--border-color); margin-bottom: 16px; }
    .viewer-body { white-space: pre-wrap; font-family: inherit; font-size: 14px; line-height: 1.6; margin: 0; }
    .viewer-placeholder { display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; color: var(--text-secondary); }
    @media (max-width: 768px) { .mail-layout { grid-template-columns: 1fr; } }
  `],
})
export class MailComponent {
  mail = inject(MailService);
  selectedMessage = signal<LocalEmailMessage | null>(null);

  async onFilesSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      await this.mail.loadEmlFiles(input.files);
      const msgs = this.mail.messages();
      if (msgs.length > 0 && !this.selectedMessage()) {
        this.selectedMessage.set(msgs[0]);
      }
      input.value = '';
    }
  }

  clearAll() {
    this.mail.clearMessages();
    this.selectedMessage.set(null);
  }
}
