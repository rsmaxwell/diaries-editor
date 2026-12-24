import { Component, ChangeDetectionStrategy } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';

@Component({
  selector: 'app-sign-out-confirmation',
  standalone: true,
  imports: [MatButtonModule, MatDialogModule],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <h2 mat-dialog-title>Unsaved changes</h2>
    <mat-dialog-content>
      You have unsaved changes. Would you like to save them before signing out?
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button [mat-dialog-close]="'cancel'" cdkFocusInitial>Cancel</button>
      <button mat-button [mat-dialog-close]="'discard'">Discard</button>
      <button mat-flat-button [mat-dialog-close]="'save'">Save</button>
    </mat-dialog-actions>
  `
})
export class SignOutConfirmationComponent {}
