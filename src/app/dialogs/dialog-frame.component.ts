import { ChangeDetectionStrategy, Component, Input } from '@angular/core';

let nextTitleId = 0;

/** A fresh id for a dialog title, to pass to the dialog's `ariaLabelledBy`. */
export function dialogTitleId(prefix = 'diaries-dialog-title'): string {
  return `${prefix}-${++nextTitleId}`;
}

/**
 * 0061-FEAT: the shared look of every Editor dialog - title, body and a row of actions on the Diaries
 * surface, in the UI font. Content is projected; put the buttons in an element marked `dialogActions` and give
 * them the `diaries-dialog-button` classes (styles/_dialogs.scss).
 */
@Component({
  selector: 'app-dialog-frame',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <section class="diaries-dialog">
      <h2 class="diaries-dialog__title" [id]="titleId">{{ title }}</h2>
      <div class="diaries-dialog__body"><ng-content /></div>
      <div class="diaries-dialog__actions"><ng-content select="[dialogActions]" /></div>
    </section>
  `
})
export class DialogFrameComponent {
  @Input({ required: true }) title!: string;
  /** Pass the same id as the dialog's `ariaLabelledBy`. */
  @Input() titleId: string = dialogTitleId();
}
