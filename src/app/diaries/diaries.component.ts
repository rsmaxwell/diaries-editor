import { Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';

import { Diary } from '../model/diary';
import { Router } from '@angular/router';
import { MatTableDataSource } from '@angular/material/table';
import { TopbarComponent } from '../headers/topbar/topbar.component';
import { FullfooterComponent } from '../headers/fullfooter/fullfooter.component';
import { Subject, takeUntil } from 'rxjs';
import { DragDropModule, CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { RpcService } from '../mqtt/rpc.service';
import { AlertService } from '../alerts/alert.service';
import { ModelContext } from '../model/model-context';
import { alertText } from '../utilities/rpc-reason';

@Component({
  selector: 'app-diaries',
  standalone: true,
  imports: [
    TopbarComponent,
    FullfooterComponent,
    DragDropModule
  ],
  templateUrl: './diaries.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './diaries.component.scss'
})
export class DiariesComponent implements OnInit, OnDestroy {

  title = 'Diaries';

  dataSource = new MatTableDataSource<Diary>();
  private destroy$ = new Subject<void>();

  constructor(
    private rpcService: RpcService,
    private fragmentContext: ModelContext,
    private router: Router,
    private alertService: AlertService
  ) { }

  ngOnInit(): void {
    console.log(`DiariesComponent.ngOnInit`);

    this.fragmentContext.getDiaries$()
      .pipe(takeUntil(this.destroy$))
      .subscribe(diaries => {
        this.dataSource.data = diaries;
      });
  }

  ngOnDestroy(): void {
    console.log('DiariesComponent.ngOnDestroy');

    this.destroy$.next();
    this.destroy$.complete();

    this.fragmentContext.cleanupTopicTree();
  }

  selectItem(id: number): void {
    console.log(`DiariesComponent.selectItem: id: ${id}`)
    this.router.navigate([`/diary/${id}`]);
  }

  drop(event: CdkDragDrop<Diary[]>) {
    const updated = [...this.dataSource.data];
    moveItemInArray(updated, event.previousIndex, event.currentIndex);
    this.dataSource.data = updated;

    // Get the moved item
    const movedItem = updated[event.currentIndex];

    // Determine surrounding sequence values
    const prevItem = updated[event.currentIndex - 1] ?? null;
    const nextItem = updated[event.currentIndex + 1] ?? null;

    if (prevItem && nextItem) {
      // Middle of the list --> set sequence to average
      movedItem.sequence = (prevItem.sequence + nextItem.sequence) / 2;
    } else if (!prevItem && nextItem) {
      // Moved to the beginning --> less than next
      movedItem.sequence = nextItem.sequence - 1000;
    } else if (prevItem && !nextItem) {
      // Moved to the end --> more than previous
      movedItem.sequence = prevItem.sequence + 1000;
    } else {
      // Only item in the list
      movedItem.sequence = 1000;
    }

    // Trigger table update
    this.dataSource.data = updated;

    // Update the item
    this.rpcService.updateDiary$(movedItem).subscribe({
      next: (n) => {
        console.log(`UpdateDiary succeeded: n: ${n}`);

        // Normalise 
        this.rpcService.normaliseDiaries$().subscribe({
          next: (n) => {
            console.log(`NormaliseDiaries succeeded: n: ${n}`);
          },
          error: (err) => {
            console.log(`NormaliseDiaries failed: ${err}`)
            this.alertService.error(alertText(err, 'Could not renumber the diaries'));
          }
        });

      },
      error: (err) => {
        console.log(`UpdateDiary failed: ${err}`)
        this.alertService.error(alertText(err, 'Could not save the diary'));
      }
    });
  }
}
