import { Component, Inject, ChangeDetectionStrategy } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';

import { VersionInfoComponent } from '../../build-info/version-info.component';

export interface AboutDialogData {
  diaryName: string | null;
  pageName: string | null;
}

/**
 * 0085-FEAT: the About box, opened from the page menu. It holds what used to sit in the footer
 * (the Editor and Responder versions) and, like the Reader's ⋯ menu, the current diary and page.
 */
@Component({
  selector: 'app-about-dialog',
  standalone: true,
  imports: [VersionInfoComponent],
  styles: [`
    :host { display: block; box-sizing: border-box; padding: 1.25rem 1.25rem 1rem;
      background: var(--diaries-surface, #fffdf8); color: var(--diaries-ink, #28241f);
      border: 1px solid var(--diaries-line, #d9cfbd); border-radius: 0.5rem;
      font: 15px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
    h2 { margin: 0 0 0.75rem; font: 700 1.3rem/1.2 Georgia, "Times New Roman", serif; }
    dl { display: grid; grid-template-columns: auto 1fr; gap: 0.35rem 0.9rem; margin: 0 0 0.9rem; }
    dt { color: var(--diaries-muted, #655e54); font-size: 0.8rem; }
    dd { margin: 0; overflow-wrap: anywhere; }
    .about-version { display: block; margin-bottom: 1rem; }
    .about-actions { display: flex; justify-content: flex-end; }
    button { min-height: 40px; padding: 0 1.1rem; border: 1px solid var(--diaries-accent, #765326);
      border-radius: 20px; background: var(--diaries-accent, #765326); color: #fffdf8; cursor: pointer; }
    button:hover { background: var(--diaries-accent-dark, #4d3417); }
  `],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <h2>Diaries Editor</h2>
    <dl>
      <dt>Diary</dt>
      <dd class="about-diary">{{ data.diaryName || '—' }}</dd>
      <dt>Page</dt>
      <dd class="about-page">{{ data.pageName || '—' }}</dd>
    </dl>
    <app-version-info class="about-version"></app-version-info>
    <div class="about-actions">
      <button type="button" (click)="close()">Close</button>
    </div>
  `
})
export class AboutDialogComponent {
  constructor(
    @Inject(DIALOG_DATA) readonly data: AboutDialogData,
    private readonly dialogRef: DialogRef<void>
  ) {}

  close(): void {
    this.dialogRef.close();
  }
}
