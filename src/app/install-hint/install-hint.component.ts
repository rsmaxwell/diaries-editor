import { Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';

export type InstallPlatform = 'ios' | 'android';

/**
 * 0085-FEAT: which "Add to Home Screen" steps apply, as in the Reader: Safari on iPhone/iPad,
 * or Chrome itself on Android (not Edge, Samsung Internet, Opera, Firefox or an in-app WebView).
 * Other browsers and computers get no hint.
 */
export function installPlatform(agent: string, maxTouchPoints: number): InstallPlatform | null {
  const appleTouch = /iPhone|iPad|iPod/.test(agent) || (/Macintosh/.test(agent) && maxTouchPoints > 1);
  const safari = /Safari\//.test(agent) && !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(agent);
  const androidChrome = /Android/.test(agent) && /Chrome\//.test(agent)
    && !/EdgA|SamsungBrowser|OPR|Firefox|YaBrowser|; wv\)/.test(agent);
  return appleTouch && safari ? 'ios' : (androidChrome ? 'android' : null);
}

export interface InstallEnvironment {
  agent: string;
  maxTouchPoints: number;
  /** Already opened from the Home Screen. */
  standalone: boolean;
}

/**
 * 0085-FEAT: suggests adding the Editor to the Home Screen, where it opens without the
 * browser's bars (more room on a phone). Shown after a short delay, only when the browser
 * supports it and the Editor was not opened from the Home Screen; a dismissal is remembered
 * for 30 days on this device. Same wording and behaviour as the Reader's hint.
 */
@Component({
  selector: 'app-install-hint',
  standalone: true,
  templateUrl: './install-hint.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './install-hint.component.scss'
})
export class InstallHintComponent implements OnInit, OnDestroy {
  static readonly DISMISSED_KEY = 'diaries-editor-install-hint-dismissed';
  static readonly DISMISS_DAYS = 30;
  static readonly SHOW_DELAY_MS = 1500;

  platform: InstallPlatform | null = null;
  visible = false;

  private timer?: ReturnType<typeof setTimeout>;
  private readonly onInstalled = (): void => { this.visible = false; };

  ngOnInit(): void {
    const env = this.environment();
    this.platform = installPlatform(env.agent, env.maxTouchPoints);
    if (!this.platform || env.standalone || this.recentlyDismissed()) return;
    window.addEventListener('appinstalled', this.onInstalled);
    this.timer = setTimeout(() => { this.visible = true; }, InstallHintComponent.SHOW_DELAY_MS);
  }

  ngOnDestroy(): void {
    if (this.timer) clearTimeout(this.timer);
    window.removeEventListener('appinstalled', this.onInstalled);
  }

  dismiss(): void {
    this.visible = false;
    try {
      window.localStorage.setItem(InstallHintComponent.DISMISSED_KEY, String(Date.now()));
    } catch { /* storage unavailable: the dismissal lasts for this page only */ }
  }

  /** Overridable in tests. */
  environment(): InstallEnvironment {
    const nav = navigator as Navigator & { standalone?: boolean };
    const media = (query: string) => typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
    return {
      agent: nav.userAgent || '',
      maxTouchPoints: nav.maxTouchPoints || 0,
      standalone: nav.standalone === true
        || media('(display-mode: standalone)') || media('(display-mode: fullscreen)')
    };
  }

  private recentlyDismissed(): boolean {
    try {
      const dismissed = Number(window.localStorage.getItem(InstallHintComponent.DISMISSED_KEY) || 0);
      return Date.now() - dismissed < InstallHintComponent.DISMISS_DAYS * 24 * 60 * 60 * 1000;
    } catch {
      return false;
    }
  }
}
