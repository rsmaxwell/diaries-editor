
import { Component, EventEmitter, OnDestroy, OnInit, Output, Injector, ViewChild, ElementRef, inject } from '@angular/core';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { SignOutActionService } from '../../user/signout/sign-out-action.service';
import { AccessTokenService } from '../../user/token/accessTokenService';
import { MatToolbarModule } from '@angular/material/toolbar';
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
import { AsyncPipe } from '@angular/common';
import { Fragment, hasAuthoritativePage, isMarqueeFragment, isImageFragment } from '../../model/fragment';
import { ImageFragmentActionStateService } from '../../fragment/image-fragment-action-state.service';
import { Marquee } from '../../model/marquee';
import { alertText } from '../../utilities/rpc-reason';


@Component({
  selector: 'app-pageheader',
  standalone: true,
  imports: [
    MatToolbarModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    AsyncPipe
  ],
  templateUrl: './pageheader.component.html',
  styleUrl: './pageheader.component.scss'
})
export class PageheaderComponent implements OnInit, OnDestroy {

  @Output() add = new EventEmitter<void>();
  @Output() addImageFragment = new EventEmitter<void>();
  @Output() delete = new EventEmitter<void>();
  @Output() view = new EventEmitter<void>();
  @Output() select = new EventEmitter<void>();
  @Output() upload = new EventEmitter<void>();
  @Output() listFiles = new EventEmitter<void>();
  @Output() deleteFile = new EventEmitter<void>();
  @Output() createMarquee = new EventEmitter<void>();
  @Output() editMarquee = new EventEmitter<void>();
  @Output() deleteMarquee = new EventEmitter<void>();

  title: string = 'Diaries';
  diary: Diary | null = null;
  page: Page | null = null;

  editMarqueeMode = false;
  hasSelectedPage$: Observable<boolean>;
  hasSelectedFragment$: Observable<boolean>;
  hasSelectedMarquee$: Observable<boolean>;
  canCreateMarquee$: Observable<boolean>;
  canEditMarquee$: Observable<boolean>;
  canAddImageFragment$: Observable<boolean>;
  addImageFragmentInFlight$: Observable<boolean>;


  private destroy$ = new Subject<void>();
  private readonly injector = inject(Injector);
  @ViewChild('menuButton', { read: ElementRef }) private menuButton?: ElementRef<HTMLButtonElement>;

  // 0086-FEAT: account and (ADMIN only) user administration. The Responder checks every request.
  private readonly accessTokens = inject(AccessTokenService);

  get isAdmin(): boolean {
    return this.accessTokens.isAdmin;
  }

  onAccount(): void {
    void this.injector.get(Router).navigate(['/account']);
  }

  onUsers(): void {
    void this.injector.get(Router).navigate(['/users']);
  }

  async onSignOut(): Promise<void> {
    const signedOut = await this.injector.get(SignOutActionService).requestSignOut();
    if (!signedOut) this.menuButton?.nativeElement.focus();
  }

  constructor(
    private modelContext: ModelContext,
    private iconRegistry: MatIconRegistry,
    private sanitizer: DomSanitizer,
    private rpcService: RpcService,
    private dialog: Dialog,
    private router: Router,
    private alertService: AlertService,
    private imageFragmentActionState: ImageFragmentActionStateService
  ) {
    this.iconRegistry.addSvgIcon('hand-pointer', this.sanitizer.bypassSecurityTrustResourceUrl('assets/icons/hand-pointer.svg'));
    this.iconRegistry.addSvgIcon('select', this.sanitizer.bypassSecurityTrustResourceUrl('assets/icons/select.svg'));
    this.iconRegistry.addSvgIcon('cross', this.sanitizer.bypassSecurityTrustResourceUrl('assets/icons/plus.svg'));
    this.iconRegistry.addSvgIcon('upload', this.sanitizer.bypassSecurityTrustResourceUrl('assets/icons/upload.svg'));
    this.iconRegistry.addSvgIcon('files', this.sanitizer.bypassSecurityTrustResourceUrl('assets/icons/files.svg'));
    this.iconRegistry.addSvgIcon('delete', this.sanitizer.bypassSecurityTrustResourceUrl('assets/icons/trash.svg'));
    this.iconRegistry.addSvgIcon('create-marquee', this.sanitizer.bypassSecurityTrustResourceUrl('assets/icons/create-marquee.svg'));
    this.iconRegistry.addSvgIcon('edit-marquee', this.sanitizer.bypassSecurityTrustResourceUrl('assets/icons/edit-marquee.svg'));
    this.iconRegistry.addSvgIcon('delete-marquee', this.sanitizer.bypassSecurityTrustResourceUrl('assets/icons/trash-marquee.svg'));

    this.hasSelectedPage$ = this.modelContext.hasSelectedPage$.pipe(
      startWith(false),
      observeOn(asapScheduler)
    );

    this.hasSelectedFragment$ = this.modelContext.hasSelectedFragment$.pipe(
      startWith(false),
      observeOn(asapScheduler)
    );

    this.hasSelectedMarquee$ = this.modelContext.hasSelectedMarquee$.pipe(
      startWith(false),
      observeOn(asapScheduler)
    );

    const marqueeRelationship$ = combineLatest([
      this.modelContext.selectedFragment$.pipe(startWith(null)),
      this.modelContext.selectedPage$.pipe(startWith(null)),
      this.modelContext.selectedMarquee$.pipe(startWith(null))
    ]).pipe(
      map(([fragment, page, marquee]) => ({
        fragment,
        page,
        marquee,
        consistent: this.hasConsistentMarquee(fragment, marquee)
      }))
    );

    this.canCreateMarquee$ = marqueeRelationship$.pipe(
      map(({ fragment, page, consistent }) =>
        (isMarqueeFragment(fragment) || isImageFragment(fragment)) &&
        hasAuthoritativePage(fragment) &&
        page?.id === fragment.pageId &&
        !consistent
      ),
      distinctUntilChanged(),
      startWith(false),
      observeOn(asapScheduler)
    );

    this.canEditMarquee$ = marqueeRelationship$.pipe(
      map(({ fragment, page, consistent }) =>
        (isMarqueeFragment(fragment) || isImageFragment(fragment)) &&
        hasAuthoritativePage(fragment) &&
        page?.id === fragment.pageId &&
        consistent
      ),
      distinctUntilChanged(),
      startWith(false),
      observeOn(asapScheduler)
    );

    this.canAddImageFragment$ = this.imageFragmentActionState.canAddImageFragment$.pipe(
      startWith(false),
      observeOn(asapScheduler)
    );

    this.addImageFragmentInFlight$ = this.imageFragmentActionState.addInFlight$.pipe(
      startWith(false),
      observeOn(asapScheduler)
    );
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
      });

    this.modelContext.selectedPage$
      .pipe(
        takeUntil(this.destroy$)
      )
      .subscribe(page => {
        console.log(`PageheaderComponent.ngOnInit: page: ${JSON.stringify(page)}`);
        this.page = page;
        this.title = `${this.diary?.name} - ${this.page.name} `;
      });

    this.modelContext.editMarqueeMode$
      .pipe(takeUntil(this.destroy$))
      .subscribe(value => {
        this.editMarqueeMode = value;
      });
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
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

  onAddClick() {
    console.log('Add button clicked');
    this.add.emit();
  }

  onAddImageFragmentClick() {
    console.log('Add Image Fragment button clicked');
    this.addImageFragment.emit();
  }

  onDeleteClick() {
    console.log('Delete button clicked');
    this.delete.emit();
  }

  onCreateMarqueeClick() {
    console.log('Create Marquee button clicked');
    this.createMarquee.emit();
  }

  onEditMarqueeClick() {
    console.log('Edit Marquee button clicked');
    this.editMarquee.emit();
  }

  onDeleteMarqueeClick() {
    console.log('Delete Marquee button clicked');
    this.deleteMarquee.emit();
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

      this.rpcService.uploadFile$(file, subdir).pipe(
        // after upload, refresh the list and show it
        switchMap(() => this.rpcService.listFiles$(subdir)),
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

  private hasConsistentMarquee(fragment: Fragment | null, marquee: Marquee | null): boolean {
    return (isMarqueeFragment(fragment) || isImageFragment(fragment)) &&
      hasAuthoritativePage(fragment) &&
      !!marquee &&
      marquee.fragmentId === fragment.id &&
      marquee.pageId === fragment.pageId;
  }
}

