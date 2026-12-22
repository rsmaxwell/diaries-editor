import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';

/**
 * 0085-FEAT E5: fragment-page actions raised from inside the panels (Source page, Transcription).
 * The panels are hosted by Golden Layout outside FragmentComponent's template, so they cannot bind
 * outputs to it; FragmentComponent provides this service and performs each command.
 */
export type FragmentCommand =
  | { kind: 'add' }
  | { kind: 'delete' }
  | { kind: 'addImageFragment' }
  | { kind: 'createMarquee' }
  | { kind: 'editMarquee' }
  | { kind: 'deleteMarquee' }
  | { kind: 'selectImage' }
  | { kind: 'clearImage' }
  | { kind: 'setImageLink'; url: string }
  | { kind: 'clearImageLink' }
  | { kind: 'showOnSourcePage' };

@Injectable()
export class FragmentActionsService {
  private readonly commands = new Subject<FragmentCommand>();
  readonly command$: Observable<FragmentCommand> = this.commands.asObservable();

  run(command: FragmentCommand): void {
    this.commands.next(command);
  }
}
