
import { Component, EventEmitter, Input, OnChanges, OnDestroy, OnInit, Output, Injector, ViewChild, ElementRef, inject, ChangeDetectionStrategy } from '@angular/core';
import { MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';
import { ModelContext } from '../../model/model-context';
import { asapScheduler, map, observeOn, Observable, Subject, switchMap, take, takeUntil, startWith, distinctUntilChanged, combineLatest, BehaviorSubject } from 'rxjs';
import { Diary } from '../../model/diary';
import { Page } from '../../model/page';
import { Dialog } from '@angular/cdk/dialog';
import { RpcService } from '../../mqtt/rpc.service';
import { FilesListDialogComponent } from '../../files-list-dialog/files-list-dialog.component';
import { Router } from '@angular/router';
import { AlertService } from '../../alerts/alert.service';
import { alertText } from '../../utilities/rpc-reason';
import { AboutDialogData } from './about-dialog.component';
import { MenuDiscItem } from '../menu-disc/menu-disc.component';
import { NavPillButton } from '../nav-pill/nav-pill.component';
import { TopbarComponent } from '../topbar/topbar.component';


@Component({
  selector: 'app-pageheader',
  standalone: true,
  imports: [TopbarComponent],
  templateUrl: './pageheader.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './pageheader.component.scss'
})
export class PageheaderComponent implements OnInit, OnDestroy, OnChanges {

  // 0085-FEAT E5: fragment and marquee actions moved onto the panels (panel-actions.component.ts).
  @Output() view = new EventEmitter<void>();
  @Output() select = new EventEmitter<void>();
  @Output() upload = new EventEmitter<void>();
  @Output() listFiles = new EventEmitter<void>();
  @Output() deleteFile = new EventEmitter<void>();
  // 0085-FEAT: page navigation (moved from the footer).
  @Output() back = new EventEmitter<void>();
  @Output() up = new EventEmitter<void>();
  @Output() forward = new EventEmitter<void>();
  // 0085-FEAT: previous/next fragment in date order, and which navigation buttons have somewhere to go.
  @Output() previousFragment = new EventEmitter<void>();
  @Output() nextFragment = new EventEmitter<void>();
  @Input() hasPreviousPage = true;
  @Input() hasPreviousFragment = true;
  @Input() hasNextFragment = true;
  @Input() hasNextPage = true;

  navButtons: (NavPillButton | null)[] = this.buildNavButtons();

  ngOnChanges(): void {
    this.navButtons = this.buildNavButtons();
  }

  private buildNavButtons(): (NavPillButton | null)[] {
    return [
      this.hasPreviousPage ? { label: 'Previous page', icon: 'double-left', action: () => this.onBackClick() } : null,
      this.hasPreviousFragment ? { label: 'Previous fragment', icon: 'left', action: () => this.onPreviousFragmentClick() } : null,
      { label: 'Up to diary', icon: 'up', action: () => this.onUpClick() },
      this.hasNextFragment ? { label: 'Next fragment', icon: 'right', action: () => this.onNextFragmentClick() } : null,
      this.hasNextPage ? { label: 'Next page', icon: 'double-right', action: () => this.onForwardClick() } : null
    ];
  }

  title: string = 'Diaries';
  diary: Diary | null = null;
  page: Page | null = null;



  private destroy$ = new Subject<void>();
  private readonly injector = inject(Injector);

  // 0085-FEAT: this page's entries in the common menu (account, About, Sign out are in MenuDiscComponent).
  menuItems: MenuDiscItem[] = this.buildMenuItems();
  aboutData: AboutDialogData = { diaryName: null, pageName: null };

  private buildMenuItems(): MenuDiscItem[] {
    // 0102-DEF: Upload is offered only once a diary is selected (hidden, not disabled).
    const items: MenuDiscItem[] = [];
    if (this.diary?.name?.trim()) {
      items.push({ label: 'Upload image', svgIcon: 'upload', ariaLabel: 'Upload file', title: 'Upload an image to this diary',
        action: () => this.onUploadClick() });
    }
    items.push({ label: 'Files', svgIcon: 'files', ariaLabel: 'List files', title: "List this diary's files",
      action: () => this.onListFilesClick() });
    return items;
  }

  private refreshMenu(): void {
    this.menuItems = this.buildMenuItems();
    this.aboutData = {
      diaryName: this.diary?.name ?? null,
      pageName: this.page ? `${this.page.name ?? ''}${(this.page as any).extension ?? ''}` : null
    };
  }

  constructor(
    private modelContext: ModelContext,
    private iconRegistry: MatIconRegistry,
    private sanitizer: DomSanitizer,
    private rpcService: RpcService,
    private dialog: Dialog,
    private router: Router,
    private alertService: AlertService
  ) {
    this.iconRegistry.addSvgIcon('upload', this.sanitizer.bypassSecurityTrustResourceUrl('assets/icons/upload.svg'));
    this.iconRegistry.addSvgIcon('files', this.sanitizer.bypassSecurityTrustResourceUrl('assets/icons/files.svg'));
  }

  ngOnInit(): void {
    console.log(`PageheaderComponent.ngOnInit`);


    this.modelContext.selectedDiary$
      .pipe(
        takeUntil(this.destroy$)
      )
      .subscribe(diary => {
        console.log(`PageheaderComponent.ngOnInit: diary: ${JSON.stringify(diary)}`);
        this.diary = diary;
        this.title = `${this.diary?.name} - ${this.page?.name} `;
        this.refreshMenu();
      });

    this.modelContext.selectedPage$
      .pipe(
        takeUntil(this.destroy$)
      )
      .subscribe(page => {
        console.log(`PageheaderComponent.ngOnInit: page: ${JSON.stringify(page)}`);
        this.page = page;
        this.title = `${this.diary?.name} - ${this.page.name} `;
        this.refreshMenu();
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  onBackClick(): void {
    this.back.emit();
  }

  onUpClick(): void {
    this.up.emit();
  }

  onForwardClick(): void {
    this.forward.emit();
  }

  onPreviousFragmentClick(): void {
    this.previousFragment.emit();
  }

  onNextFragmentClick(): void {
    this.nextFragment.emit();
  }

  onMenuClick() {
    console.log('Menu button clicked');
  }

  onViewClick() {
    console.log('View button clicked');
    this.view.emit();
  }

  onSelectClick() {
    console.log('Select button clicked');
    this.select.emit();
  }

  onUploadClick() {
    if (!this.diary?.name?.trim()) {
      this.alertService.warning('Select a diary before uploading an image.');
      return;
    }
    // Capture the destination before the picker opens, even if selection later changes.
    const subdir = `${this.diary.name}/images`;
    console.log('Upload button clicked');
    this.upload.emit(); // keep existing Output if others listen

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*'; // limit to images; remove/adjust if you allow other types
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) { return; }

      // 0092-FEAT (Q3): open the dialog straight after the upload; the dialog lists the folder itself.
      this.rpcService.uploadFile$(file, subdir).pipe(
        take(1)
      ).subscribe({
        next: () => {
          const path$ = new BehaviorSubject<string>(`/${subdir}`);

          this.dialog.open(FilesListDialogComponent, {
            width: '80vw',
            height: '70vh',
            minWidth: 'min(560px, 96vw)',
            minHeight: 'min(380px, 92vh)',
            maxWidth: '96vw',
            maxHeight: '92vh',
            panelClass: 'files-dialog-panel',
            data: { path$, select: false }
          });
        },
        error: (err) => {
          console.error('Upload failed:', err);
          this.alertService.error(alertText(err, 'Could not upload the image or refresh the folder'));
        }
      });
    };
    input.click();
  }


  onListFilesClick() {
    console.log('List Files button clicked');
    this.listFiles.emit();
  }


  onDeleteFileClick() {
    console.log('Delete File button clicked');
    this.deleteFile.emit();
  }

  // centralised helper (same idea as in ImageViewerComponent)
  private handleAuthError(err: any): boolean {
    if (err?.status === 401) {
      const returnUrl = this.router.url; // capture current route+query
      this.router.navigate(['/signin'], { queryParams: { returnUrl } });
      return true;
    }
    return false;
  }

}

