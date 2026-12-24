import { Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { Diary } from '../model/diary';
import { AnnualEditorComponent } from './annual-editor/annual-editor.component';

import { ActivatedRoute, Router } from '@angular/router';
import { TopbarComponent } from '../headers/topbar/topbar.component';
import { MatTableDataSource } from '@angular/material/table';
import { FullfooterComponent } from "../headers/fullfooter/fullfooter.component";
import { map, Subject, takeUntil } from 'rxjs';
import { AlertService } from '../alerts/alert.service';
import { Page } from '../model/page';
import { DragDropModule, CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { RpcService } from '../mqtt/rpc.service';
import { ModelContext } from '../model/model-context';
import { alertText } from '../utilities/rpc-reason';
import { NavPillButton } from '../headers/nav-pill/nav-pill.component';



@Component({
  selector: 'app-diary',
  standalone: true,
  imports: [
    TopbarComponent,
    FullfooterComponent,
    DragDropModule,
    AnnualEditorComponent
  ],
  templateUrl: './diary.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './diary.component.scss'
})
export class DiaryComponent implements OnInit, OnDestroy {

  title = 'Diaries';
  dataSource = new MatTableDataSource<Page>();
  diaryId: number | undefined;
  diary: Diary | undefined;
  private destroy$ = new Subject<void>();

  /** 0085-FEAT: all diaries in their list order, for « previous / » next diary. */
  private diaries: Diary[] = [];
  /** « previous diary, (gap), ⌂ home, (gap), » next diary — as the Reader's pill. */
  navButtons: (NavPillButton | null)[] = this.buildNavButtons();

  private neighbour(step: -1 | 1): Diary | null {
    const i = this.diaries.findIndex(d => d.id === (this.diary?.id ?? this.diaryId));
    if (i < 0) return null;
    return this.diaries[i + step] ?? null;
  }

  private buildNavButtons(): (NavPillButton | null)[] {
    const previous = this.neighbour(-1);
    const next = this.neighbour(1);
    return [
      previous ? { label: 'Previous diary', title: previous.name, icon: 'double-left', action: () => this.goToDiary(previous) } : null,
      null,
      { label: 'Home', icon: 'home', action: () => void this.router.navigate(['/']) },
      null,
      next ? { label: 'Next diary', title: next.name, icon: 'double-right', action: () => this.goToDiary(next) } : null
    ];
  }

  private goToDiary(diary: Diary): void {
    void this.router.navigate(['/diary', diary.id]);
  }

  constructor(
    private rpcService: RpcService,
    private router: Router,
    private route: ActivatedRoute,
    private alertService: AlertService,
    private modelContext: ModelContext
  ) { }

  ngOnInit(): void {
    console.log(`DiaryComponent.ngOnInit`);

    // 🚦 Listen reactively for param changes
    this.route.paramMap
      .pipe(
        takeUntil(this.destroy$),
        map(paramMap => ({
          diaryId: paramMap.get('diaryId') ? +paramMap.get('diaryId')! : null
        }))
      )
      .subscribe(({ diaryId }) => {
        console.log(`DiaryComponent.ngOnInit: Route changed: diaryId: ${diaryId}`);

        if (diaryId) {
          this.diaryId = diaryId;
          this.modelContext.setDiaryId(diaryId);
          this.navButtons = this.buildNavButtons();
        }
      })

    // Subscribe to the reactive Diary stream 
    this.modelContext.selectedDiary$
      .pipe(takeUntil(this.destroy$))
      .subscribe(diary => {
        console.log(`DiaryComponent.ngOnInit: diary.id: ${diary.id}`);
        this.diary = diary;
        this.navButtons = this.buildNavButtons();
      });

    // 0085-FEAT: the diary list, for previous/next diary (same order as the Diaries page).
    if (typeof this.modelContext.getDiaries$ === 'function') {
      this.modelContext.getDiaries$()
        .pipe(takeUntil(this.destroy$))
        .subscribe(diaries => {
          this.diaries = (diaries ?? []).slice().sort((a, b) => a.sequence - b.sequence || a.id - b.id);
          this.navButtons = this.buildNavButtons();
        });
    }

    // Begin fetching pages immediately
    this.modelContext.pages$
      .pipe(takeUntil(this.destroy$))
      .subscribe(pages => {
        // console.log(`DiaryComponent.ngOnInit: pages.length: ${pages.length}`);
        this.dataSource.data = pages;
      });
  }

  ngOnDestroy(): void {
    console.log('DiaryComponent.ngOnDestroy');

    this.destroy$.next();
    this.destroy$.complete();

    this.modelContext.cleanupTopicTree();
  }

  selectItem(id: number) {
    console.log(`DiaryComponent.selectItem: id: ${id}`);

    if (typeof id !== 'number') {
      console.error('Expected numeric page ID, got:', id);
      return;
    }

    console.log(`DiaryComponent.selectItem: this.diary: ${JSON.stringify(this.diary)}`);

    this.router.navigate([`/diary/${this.diary?.id}/${id}`]);
  }

  drop(event: CdkDragDrop<Page[]>) {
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

    // Update the Item 
    this.rpcService.updatePage$(movedItem).subscribe({
      next: (n) => {
        console.log(`UpdatePage succeeded: n: ${n}`);

        // Normalise
        this.rpcService.normalisePages$().subscribe({
          next: (n) => {
            console.log(`NormalisePages succeeded: n: ${n}`);
          },
          error: (err) => {
            console.log(`NormalisePages failed: ${err}`)
            this.alertService.error(alertText(err, 'Could not renumber the pages'));
          }
        });

      },
      error: (err) => {
        console.log(`UpdatePage failed: ${err}`)
        this.alertService.error(alertText(err, 'Could not save the page'));
      }
    });
  }
}
