import { Component, Inject, ChangeDetectionStrategy } from '@angular/core';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';

export interface RemoveMarqueeConfirmationData {
  fragmentId: number;
  marqueeId: number;
}

/** 0102-DEF: Remove marquee asks first (owner 2026-12-25); the fragment and its text are kept. */
@Component({
  standalone: true,
  template: `
    <h2 id="remove-marquee-title">Remove marquee?</h2>
    <p>
      Remove marquee {{ data.marqueeId }} from fragment {{ data.fragmentId }}?
      The fragment keeps its text; only its box on the source image is removed.
    </p>
    <div class="actions">
      <button type="button" (click)="ref.close(false)">Cancel</button>
      <button type="button" class="danger" (click)="ref.close(true)">Remove marquee</button>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    :host { display: block; padding: 24px; background: var(--diaries-surface); color: var(--diaries-ink); border-radius: 6px; }
    h2 { margin-top: 0; }
    p { overflow-wrap: anywhere; }
    .actions { display: flex; justify-content: flex-end; gap: 12px; }
    button { padding: 8px 16px; cursor: pointer; font: inherit; color: inherit;
      background: var(--diaries-paper); border: 1px solid var(--diaries-line); border-radius: 4px; }
    button.danger { border-color: var(--mat-sys-error, #b3261e); color: var(--mat-sys-error, #b3261e); }
    button:focus-visible { outline: 2px solid var(--diaries-focus); outline-offset: 2px; }
  `]
})
export class RemoveMarqueeConfirmationComponent {
  constructor(
    @Inject(DIALOG_DATA) public data: RemoveMarqueeConfirmationData,
    public ref: DialogRef<boolean>
  ) {}
}
