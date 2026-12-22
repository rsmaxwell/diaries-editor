/**
 * 0085-FEAT: the Reader's auto-hiding top bar, for the Editor. On a short screen
 * (max-height 30rem, e.g. a phone in landscape) the bar is hidden to leave the room to the
 * panels; a plain tap (not a drag, a swipe or a tap on a control) shows it for about 4 s, a
 * second tap hides it again. It stays while its menu is open or it has keyboard focus, and is
 * shown briefly when the page opens so that it is known to be there.
 */
export interface AutoHideBarOptions {
  /** The bar's host element. */
  bar: HTMLElement;
  /** Called whenever `auto` or `visible` changes. */
  changed: (state: { auto: boolean; visible: boolean }) => void;
  query?: MediaQueryList | null;
  area?: Document | HTMLElement;
}

export class AutoHideBar {
  static readonly SHORT_SCREEN = '(max-height: 30rem)';
  static readonly SHOW_MS = 4000;
  /** A tap: short and still. */
  static readonly TAP_MAX_MS = 300;
  static readonly TAP_MAX_PX = 10;
  /** Taps here are not "show the bar" taps. */
  static readonly IGNORE = 'a, button, summary, input, select, textarea, label, [role="button"], [role="link"], '
    + '[role="menuitem"], [contenteditable="true"], .ql-editor, .marquee-target, .selected-outline, '
    + '.cdk-overlay-container, app-install-hint';

  auto = false;
  visible = false;

  private menuOpen = false;
  private focusWithin = false;
  private timer?: ReturnType<typeof setTimeout>;
  private tapStart: { x: number; y: number; time: number } | null = null;
  private readonly query: MediaQueryList | null;
  private readonly area: Document | HTMLElement;

  private readonly onQueryChange = (): void => this.update(true);
  private readonly onDown = (event: PointerEvent): void => {
    const target = event.target as Element | null;
    this.tapStart = this.auto && !this.options.bar.contains(target as Node) && !target?.closest?.(AutoHideBar.IGNORE)
      ? { x: event.clientX, y: event.clientY, time: event.timeStamp }
      : null;
  };
  private readonly onUp = (event: PointerEvent): void => {
    const start = this.tapStart;
    this.tapStart = null;
    if (!start || !this.auto) return;
    if (Math.hypot(event.clientX - start.x, event.clientY - start.y) >= AutoHideBar.TAP_MAX_PX) return;
    if (event.timeStamp - start.time >= AutoHideBar.TAP_MAX_MS) return;
    this.toggle();
  };
  private readonly onFocusIn = (): void => { this.focusWithin = true; if (this.auto) this.show(); };
  private readonly onFocusOut = (event: FocusEvent): void => {
    if (this.options.bar.contains(event.relatedTarget as Node | null)) return;
    this.focusWithin = false;
    if (this.auto && this.visible) this.show();
  };

  constructor(private readonly options: AutoHideBarOptions) {
    this.query = options.query !== undefined ? options.query
      : (typeof window.matchMedia === 'function' ? window.matchMedia(AutoHideBar.SHORT_SCREEN) : null);
    this.area = options.area ?? document;
  }

  start(): void {
    this.query?.addEventListener('change', this.onQueryChange);
    this.area.addEventListener('pointerdown', this.onDown as EventListener);
    this.area.addEventListener('pointerup', this.onUp as EventListener);
    this.options.bar.addEventListener('focusin', this.onFocusIn);
    this.options.bar.addEventListener('focusout', this.onFocusOut);
    this.update(true);
  }

  stop(): void {
    clearTimeout(this.timer);
    this.query?.removeEventListener('change', this.onQueryChange);
    this.area.removeEventListener('pointerdown', this.onDown as EventListener);
    this.area.removeEventListener('pointerup', this.onUp as EventListener);
    this.options.bar.removeEventListener('focusin', this.onFocusIn);
    this.options.bar.removeEventListener('focusout', this.onFocusOut);
  }

  /** Show for a few seconds (no effect when the bar is not hiding). */
  show(): void {
    if (!this.auto) return;
    this.set(true);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (!this.menuOpen && !this.focusWithin) this.set(false);
    }, AutoHideBar.SHOW_MS);
  }

  toggle(): void {
    if (!this.auto) return;
    if (this.visible && !this.menuOpen) {
      clearTimeout(this.timer);
      this.set(false);
    } else {
      this.show();
    }
  }

  menuOpened(): void {
    this.menuOpen = true;
    clearTimeout(this.timer);
    if (this.auto) this.set(true);
  }

  menuClosed(): void {
    this.menuOpen = false;
    this.show();
  }

  private update(showBriefly: boolean): void {
    const auto = !!this.query?.matches;
    if (auto === this.auto) return;
    this.auto = auto;
    clearTimeout(this.timer);
    this.visible = false;
    this.options.changed({ auto: this.auto, visible: this.visible });
    if (auto && showBriefly) this.show();
  }

  private set(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    this.options.changed({ auto: this.auto, visible: this.visible });
  }
}
