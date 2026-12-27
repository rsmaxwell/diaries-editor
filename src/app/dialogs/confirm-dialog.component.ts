import { ChangeDetectionStrategy, Component, Inject } from '@angular/core';
import { Dialog, DIALOG_DATA, DialogConfig, DialogRef } from '@angular/cdk/dialog';

import { ComponentType } from '@angular/cdk/portal';
import { DialogFrameComponent, dialogTitleId } from './dialog-frame.component';

/** cancel/normal: plain; primary: the main action; danger: a destructive action. */
export type ConfirmKind = 'cancel' | 'normal' | 'primary' | 'danger';

export interface ConfirmChoice<T> {
  value: T;
  label: string;
  kind?: ConfirmKind;
}

export interface ConfirmDialogData<T = boolean> {
  title: string;
  /** One paragraph, or several. */
  message: string | readonly string[];
  /** Buttons in display order (left to right). */
  choices: readonly ConfirmChoice<T>[];
  titleId?: string;
}

/**
 * 0061-FEAT: the one confirmation dialog of the Editor. It closes with the chosen value, or `undefined`
 * when dismissed (Escape or a click outside, unless the dialog is opened with `disableClose`).
 */
@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  imports: [DialogFrameComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-dialog-frame [title]="data.title" [titleId]="titleId">
      @for (paragraph of paragraphs; track $index) { <p>{{ paragraph }}</p> }
      <div dialogActions>
        @for (choice of data.choices; track $index) {
          <button type="button" class="diaries-dialog-button"
            [class.diaries-dialog-button--primary]="choice.kind === 'primary'"
            [class.diaries-dialog-button--danger]="choice.kind === 'danger'"
            (click)="ref.close(choice.value)">{{ choice.label }}</button>
        }
      </div>
    </app-dialog-frame>
  `
})
export class ConfirmDialogComponent<T = boolean> {
  readonly titleId: string;
  readonly paragraphs: readonly string[];

  constructor(@Inject(DIALOG_DATA) readonly data: ConfirmDialogData<T>, readonly ref: DialogRef<T>) {
    this.titleId = data.titleId ?? dialogTitleId('diaries-confirm-title');
    this.paragraphs = typeof data.message === 'string' ? [data.message] : data.message;
  }
}

/** A yes/no question: Cancel (false) and one action (true). */
export function confirmation(title: string, message: string | readonly string[], actionLabel: string,
  kind: 'primary' | 'danger' = 'primary'): ConfirmDialogData<boolean> {
  return { title, message, choices: [{ value: false, label: 'Cancel', kind: 'cancel' }, { value: true, label: actionLabel, kind }] };
}

/** The dialog options shared by every confirmation; `overrides` may add or replace any of them. */
export type ConfirmDialogOverrides = Pick<DialogConfig,
  'width' | 'maxWidth' | 'panelClass' | 'restoreFocus' | 'disableClose' | 'autoFocus' | 'ariaLabelledBy'>;

export function confirmDialogConfig<T>(data: ConfirmDialogData<T>,
  overrides: ConfirmDialogOverrides = {}): DialogConfig<ConfirmDialogData<T>, DialogRef<T, ConfirmDialogComponent<T>>> {
  const titleId = data.titleId ?? dialogTitleId('diaries-confirm-title');
  return {
    width: '440px', maxWidth: '90vw', autoFocus: 'first-tabbable', restoreFocus: true, ariaLabelledBy: titleId,
    ...overrides,
    data: { ...data, titleId }
  };
}

/** Open the shared confirmation dialog; the result is the chosen value, or undefined when dismissed. */
export function openConfirmDialog<T>(dialog: Dialog, data: ConfirmDialogData<T>,
  overrides: ConfirmDialogOverrides = {}): DialogRef<T, ConfirmDialogComponent<T>> {
  return dialog.open<T, ConfirmDialogData<T>, ConfirmDialogComponent<T>>(
    ConfirmDialogComponent as ComponentType<ConfirmDialogComponent<T>>, confirmDialogConfig(data, overrides));
}
