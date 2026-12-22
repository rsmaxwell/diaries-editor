import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { InstallEnvironment, InstallHintComponent, installPlatform } from './install-hint.component';

const IPHONE_SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 '
  + '(KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 '
  + '(KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1';
const IPAD_DESKTOP_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 '
  + '(KHTML, like Gecko) Version/26.1 Safari/605.1.15';
const ANDROID_CHROME = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const ANDROID_SAMSUNG = 'Mozilla/5.0 (Linux; Android 16; SM-S931B) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36';
const ANDROID_WEBVIEW = 'Mozilla/5.0 (Linux; Android 16; Pixel 9; wv) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36';
const WINDOWS_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36';

describe('installPlatform (0085)', () => {
  it('recognises Safari on iPhone and iPad, and Chrome on Android', () => {
    expect(installPlatform(IPHONE_SAFARI, 5)).toBe('ios');
    expect(installPlatform(IPAD_DESKTOP_SAFARI, 5)).withContext('iPad asking for the desktop site').toBe('ios');
    expect(installPlatform(ANDROID_CHROME, 5)).toBe('android');
  });

  it('offers nothing in other browsers, in-app views or on computers', () => {
    expect(installPlatform(IPHONE_CHROME, 5)).toBeNull();
    expect(installPlatform(ANDROID_SAMSUNG, 5)).toBeNull();
    expect(installPlatform(ANDROID_WEBVIEW, 5)).toBeNull();
    expect(installPlatform(WINDOWS_CHROME, 0)).toBeNull();
    expect(installPlatform(IPAD_DESKTOP_SAFARI, 0)).withContext('a Mac').toBeNull();
  });
});

describe('InstallHintComponent (0085)', () => {
  let fixture: ComponentFixture<InstallHintComponent>;

  function create(env: InstallEnvironment): void {
    fixture = TestBed.createComponent(InstallHintComponent);
    spyOn(fixture.componentInstance, 'environment').and.returnValue(env);
    fixture.detectChanges();
  }

  const hint = () => fixture.nativeElement.querySelector('.install-hint') as HTMLElement | null;

  beforeEach(async () => {
    window.localStorage.removeItem(InstallHintComponent.DISMISSED_KEY);
    await TestBed.configureTestingModule({ imports: [InstallHintComponent] }).compileComponents();
  });

  afterEach(() => {
    fixture?.destroy();
    window.localStorage.removeItem(InstallHintComponent.DISMISSED_KEY);
  });

  it('shows the iPhone steps after a short delay', fakeAsync(() => {
    create({ agent: IPHONE_SAFARI, maxTouchPoints: 5, standalone: false });
    expect(hint()).toBeNull();

    tick(InstallHintComponent.SHOW_DELAY_MS);
    fixture.detectChanges();

    expect(hint()).not.toBeNull();
    expect(hint()!.textContent).toContain('Add to Home Screen');
    expect(hint()!.textContent).not.toContain('Install app');
  }));

  it('shows the Android steps in Chrome on Android', fakeAsync(() => {
    create({ agent: ANDROID_CHROME, maxTouchPoints: 5, standalone: false });
    tick(InstallHintComponent.SHOW_DELAY_MS);
    fixture.detectChanges();

    expect(hint()!.textContent).toContain('Install app');
  }));

  it('is not shown when opened from the Home Screen, or on a computer', fakeAsync(() => {
    create({ agent: IPHONE_SAFARI, maxTouchPoints: 5, standalone: true });
    tick(InstallHintComponent.SHOW_DELAY_MS);
    fixture.detectChanges();
    expect(hint()).withContext('standalone').toBeNull();
    fixture.destroy();

    create({ agent: WINDOWS_CHROME, maxTouchPoints: 0, standalone: false });
    tick(InstallHintComponent.SHOW_DELAY_MS);
    fixture.detectChanges();
    expect(hint()).withContext('computer').toBeNull();
  }));

  it('hides when dismissed and stays hidden for 30 days', fakeAsync(() => {
    create({ agent: IPHONE_SAFARI, maxTouchPoints: 5, standalone: false });
    tick(InstallHintComponent.SHOW_DELAY_MS);
    fixture.detectChanges();

    (fixture.nativeElement.querySelector('.install-hint__close') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(hint()).toBeNull();
    expect(window.localStorage.getItem(InstallHintComponent.DISMISSED_KEY)).not.toBeNull();
    fixture.destroy();

    create({ agent: IPHONE_SAFARI, maxTouchPoints: 5, standalone: false });
    tick(InstallHintComponent.SHOW_DELAY_MS);
    fixture.detectChanges();
    expect(hint()).withContext('dismissed recently').toBeNull();
  }));
});
