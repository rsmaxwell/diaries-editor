import type { Mock } from 'vitest';
import { MatMenuHarness } from '@angular/material/menu/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { SignOutActionService } from '../../user/signout/sign-out-action.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Dialog } from '@angular/cdk/dialog';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { BehaviorSubject, of, Subject } from 'rxjs';

import { AlertService } from '../../alerts/alert.service';
import { ModelContext } from '../../model/model-context';
import { RpcService } from '../../mqtt/rpc.service';
import { PageheaderComponent } from './pageheader.component';
import { FilesListDialogComponent } from '../../files-list-dialog/files-list-dialog.component';

describe('PageheaderComponent', () => {
  let component: PageheaderComponent;
  let fixture: ComponentFixture<PageheaderComponent>;

  const selectedFragment$ = new BehaviorSubject<any>({
    id: 33, pageId: 22, marqueeId: 44,
    year: 1830, month: 2, day: 3, sequence: 1000
  });
  const selectedPage$ = new BehaviorSubject<any>({ id: 22, diaryId: 11 });
  const selectedMarquee$ = new BehaviorSubject<any>({ id: 44, fragmentId: 33, pageId: 22 });
  const modelContext = {
    hasSelectedPage$: new BehaviorSubject(true),
    hasSelectedFragment$: new BehaviorSubject(true),
    hasSelectedMarquee$: new BehaviorSubject(true),
    selectedDiary$: new BehaviorSubject<any>({ id: 11, name: 'Diary' }),
    selectedPage$,
    selectedFragment$,
    selectedMarquee$,
    editMarqueeMode$: new BehaviorSubject(false)
  };

  beforeEach(async () => {
    modelContext.selectedDiary$.next({ id: 11, name: 'diary-1830' });
    selectedFragment$.next({
      id: 33, pageId: 22, marqueeId: 44,
      year: 1830, month: 2, day: 3, sequence: 1000
    });
    selectedPage$.next({ id: 22, diaryId: 11 });
    selectedMarquee$.next({ id: 44, fragmentId: 33, pageId: 22 });

    await TestBed.configureTestingModule({
      imports: [PageheaderComponent],
      providers: [
        provideNoopAnimations(),
        { provide: SignOutActionService, useValue: { requestSignOut: vi.fn().mockName('requestSignOut').mockResolvedValue(false) } },
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: ModelContext, useValue: modelContext },
        { provide: RpcService, useValue: { uploadFile$: () => of(null), listFiles$: () => of({}) } },
        { provide: Dialog, useValue: {
            open: vi.fn() .mockName('Dialog.open')
          } },
        { provide: Router, useValue: { url: '/fragment', navigate: vi.fn().mockName('navigate') } },
        AlertService
      ]
    })
    .compileComponents();

    fixture = TestBed.createComponent(PageheaderComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('keeps the List files output (0085 E5: file actions are in the menu)', () => {
    const listFiles = vi.spyOn(component.listFiles, 'emit').mockReturnValue(undefined);
    component.onListFilesClick();
    expect(listFiles).toHaveBeenCalled();
  });

  it('shows the menu button and the page navigation pill; page actions are on the panels (0085)', () => {
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
    expect(buttons.map(b => b.getAttribute('aria-label')))
      .toEqual(['Previous page', 'Previous fragment', 'Up to diary', 'Next fragment', 'Next page', 'Open page menu']);
    expect(buttons.every(b => !!b.getAttribute('title'))).toBe(true);
    expect(fixture.nativeElement.querySelector('nav.editor-nav[aria-label="Page navigation"]')).not.toBeNull();
  });

  it('emits previous/next page, previous/next fragment and up (0085)', () => {
    const back = vi.spyOn(component.back, 'emit').mockReturnValue(undefined);
    const previousFragment = vi.spyOn(component.previousFragment, 'emit').mockReturnValue(undefined);
    const up = vi.spyOn(component.up, 'emit').mockReturnValue(undefined);
    const nextFragment = vi.spyOn(component.nextFragment, 'emit').mockReturnValue(undefined);
    const forward = vi.spyOn(component.forward, 'emit').mockReturnValue(undefined);
    const nav = fixture.nativeElement.querySelector('nav.editor-nav') as HTMLElement;
    const click = (label: string) => (nav.querySelector(`[aria-label="${label}"]`) as HTMLButtonElement).click();

    click('Previous page');
    click('Previous fragment');
    click('Up to diary');
    click('Next fragment');
    click('Next page');

    expect(back).toHaveBeenCalledTimes(1);
    expect(previousFragment).toHaveBeenCalledTimes(1);
    expect(up).toHaveBeenCalledTimes(1);
    expect(nextFragment).toHaveBeenCalledTimes(1);
    expect(forward).toHaveBeenCalledTimes(1);
  });

  it('leaves a gap where there is nowhere to go, so the other buttons keep their places (0085)', () => {
    fixture.componentRef.setInput('hasPreviousPage', false);
    fixture.componentRef.setInput('hasNextFragment', false);
    fixture.detectChanges();
    const nav = fixture.nativeElement.querySelector('nav.editor-nav') as HTMLElement;

    expect(Array.from(nav.children).map(c => c.getAttribute('aria-label') ?? 'gap'))
      .toEqual(['gap', 'Previous fragment', 'Up to diary', 'gap', 'Next page']);
  });

  it('offers Upload image and Files in the menu (0085 E5)', async () => {
    const loader = TestbedHarnessEnvironment.loader(fixture);
    const menu = await loader.getHarness(MatMenuHarness);
    await menu.open();
    const items = await menu.getItems();
    const texts = await Promise.all(items.map(item => item.getText()));
    expect(texts.some(t => /Upload image/.test(t))).toBe(true);
    expect(texts.some(t => /Files/.test(t))).toBe(true);
  });

  it('0102: offers Upload image only once a diary is selected', async () => {
    modelContext.selectedDiary$.next(null);
    fixture.detectChanges();
    const loader = TestbedHarnessEnvironment.loader(fixture);
    const menu = await loader.getHarness(MatMenuHarness);
    await menu.open();
    const texts = await Promise.all((await menu.getItems()).map(item => item.getText()));
    expect(texts.some(t => /Upload image/.test(t))).toBe(false);
    expect(texts.some(t => /Files/.test(t))).toBe(true);
  });

  it('uploads to the original diary folder and opens it after success, preserving fragment selection', () => {
    const rpc = TestBed.inject(RpcService);
    const uploaded = new Subject<any>();
    const upload = vi.spyOn(rpc, 'uploadFile$').mockReturnValue(uploaded);
    const list = vi.spyOn(rpc, 'listFiles$').mockReturnValue(of({ subdir: '', items: [] }));
    const dialog = TestBed.inject(Dialog);
    const input = document.createElement('input');
    const file = new File(['synthetic'], 'image.png', { type: 'image/png' });
    Object.defineProperty(input, 'files', { value: [file] });
    vi.spyOn(input, 'click').mockReturnValue(undefined);
    const create = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string, options?: ElementCreationOptions) =>
      tag === 'input' ? input : create(tag, options)) as typeof document.createElement);
    const fragment = selectedFragment$.value;
    const marquee = selectedMarquee$.value;

    component.onUploadClick();
    modelContext.selectedDiary$.next({ id: 12, name: 'diary-1831' });
    input.dispatchEvent(new Event('change'));
    expect(upload).toHaveBeenCalledExactlyOnceWith(file, 'diary-1830/images');
    expect(list).not.toHaveBeenCalled();
    uploaded.next({ name: 'image.png', size: 9, url: '/files/diary-1830/images/image.png', imageId: 101,
      image: { id: 101, relativePath: 'diary-1830/images/image.png', mimeType: 'image/png' } });

    // 0092-FEAT (Q3): the folder is listed once, by the dialog, not before opening it.
    expect(list).not.toHaveBeenCalled();
    expect(dialog.open).toHaveBeenCalledTimes(1);
    const [dialogComponent, options] = vi.mocked((dialog.open as Mock)).mock.lastCall!;
    expect(dialogComponent).toBe(FilesListDialogComponent);
    expect(options.data.path$.value).toBe('/diary-1830/images');
    expect(selectedFragment$.value).toBe(fragment);
    expect(selectedMarquee$.value).toBe(marquee);
  });

  it('prevents uploads without a selected diary instead of falling back to the root', () => {
    modelContext.selectedDiary$.next(null);
    fixture.detectChanges();
    const upload = vi.spyOn(TestBed.inject(RpcService), 'uploadFile$').mockImplementation(() => undefined as any);
    const create = vi.spyOn(document, 'createElement');
    const warning = vi.spyOn(TestBed.inject(AlertService), 'warning').mockReturnValue(undefined);

    component.onUploadClick();

    expect(create).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalled();
  });
  it('puts the page menu on the right as a disc and opens About from it (0085)', async () => {
    const last = fixture.nativeElement.querySelector('.shell-inner')!.lastElementChild as HTMLElement;
    expect(last.tagName.toLowerCase()).toBe('app-menu-disc');
    expect(last.querySelector('button.menu-disc')).not.toBeNull();

    const loader = TestbedHarnessEnvironment.loader(fixture);
    const menu = await loader.getHarness(MatMenuHarness);
    await menu.open();
    await menu.clickItem({ text: /About/ });
    const dialog = TestBed.inject(Dialog);
    expect(dialog.open).toHaveBeenCalledTimes(1);
    const [, options] = vi.mocked((dialog.open as Mock)).mock.lastCall!;
    expect(options.data.diaryName).toBe('diary-1830');
  });

  it('offers Sign out in the menu and delegates to the shared action', async () => {
    const loader = TestbedHarnessEnvironment.loader(fixture);
    const menu = await loader.getHarness(MatMenuHarness);
    await menu.open();
    await menu.clickItem({ text: /Sign out/ });
    expect(TestBed.inject(SignOutActionService).requestSignOut).toHaveBeenCalledTimes(1);
  });
});
