import { Component, Inject, ChangeDetectionStrategy } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';

import { VersionInfoComponent } from '../../build-info/version-info.component';
import { DialogFrameComponent } from '../../dialogs/dialog-frame.component';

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
  imports: [VersionInfoComponent, DialogFrameComponent],
  // 0061-FEAT: the shared dialog frame and buttons.
  styles: [`
    dl { display: grid; grid-template-columns: auto 1fr; gap: 0.35rem 0.9rem; margin: 0 0 0.9rem; }
    dt { color: var(--diaries-muted, #655e54); font-size: 0.8rem; }
    dd { margin: 0; overflow-wrap: anywhere; }
    .about-version { display: block; }
  `],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-dialog-frame title="Diaries Editor">
      <dl>
        <dt>Diary</dt>
        <dd class="about-diary">{{ data.diaryName || '—' }}</dd>
        <dt>Page</dt>
        <dd class="about-page">{{ data.pageName || '—' }}</dd>
      </dl>
      <app-version-info class="about-version"></app-version-info>
      <div dialogActions>
        <button type="button" class="diaries-dialog-button diaries-dialog-button--primary" (click)="close()">Close</button>
      </div>
    </app-dialog-frame>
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
