import { AutoHideBar } from './auto-hide-bar';

describe('AutoHideBar (0085)', () => {
  let bar: HTMLElement;
  let area: HTMLElement;
  let content: HTMLElement;
  let query: { matches: boolean; listeners: Array<() => void> ; };
  let controller: AutoHideBar;
  let state: { auto: boolean; visible: boolean ; };

  const fakeQuery = () => ({
    get matches() { return query.matches; },
    media: AutoHideBar.SHORT_SCREEN,
    addEventListener: (_: string, l: () => void) => query.listeners.push(l),
    removeEventListener: (_: string, l: () => void) => { query.listeners = query.listeners.filter(x => x !== l); }
  } as unknown as MediaQueryList);

  function tap(target: Element, dx = 0): void {
    target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100 }));
    target.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 100 + dx, clientY: 100 }));
  }

  beforeEach(() => {
    vi.useFakeTimers();
    area = document.createElement('div');
    bar = document.createElement('header');
    bar.appendChild(document.createElement('button'));
    content = document.createElement('div');
    area.append(bar, content);
    document.body.appendChild(area);
    query = { matches: true, listeners: [] };
    state = { auto: false, visible: false };
    controller = new AutoHideBar({ bar, area, query: fakeQuery(), changed: s => (state = { ...s }) });
    controller.start();
  });

  afterEach(() => {
    controller.stop();
    area.remove();
    vi.useRealTimers();
  });

  it('on a short screen hides the bar, after showing it briefly when the page opens', () => {
    expect(state).toEqual({ auto: true, visible: true });
    vi.advanceTimersByTime(AutoHideBar.SHOW_MS);
    expect(state).toEqual({ auto: true, visible: false });
  });

  it('a plain tap shows the bar for a few seconds; a second tap hides it', () => {
    vi.advanceTimersByTime(AutoHideBar.SHOW_MS);
    tap(content);
    expect(state.visible).toBe(true);
    tap(content);
    expect(state.visible).toBe(false);
    tap(content);
    vi.advanceTimersByTime(AutoHideBar.SHOW_MS);
    expect(state.visible, 'hides itself again').toBe(false);
  });

  it('a drag, or a tap on a control or in the text, does not show the bar', () => {
    vi.advanceTimersByTime(AutoHideBar.SHOW_MS);
    tap(content, 40);
    expect(state.visible, 'drag/swipe').toBe(false);
    const button = document.createElement('button');
    content.appendChild(button);
    tap(button);
    expect(state.visible, 'button').toBe(false);
    const text = document.createElement('div');
    text.className = 'ql-editor';
    content.appendChild(text);
    tap(text);
    expect(state.visible, 'text').toBe(false);
  });

  it('stays while its menu is open', () => {
    controller.menuOpened();
    vi.advanceTimersByTime(AutoHideBar.SHOW_MS * 3);
    expect(state.visible).toBe(true);
    controller.menuClosed();
    vi.advanceTimersByTime(AutoHideBar.SHOW_MS);
    expect(state.visible).toBe(false);
  });

  it('stays in place when the screen is tall enough', () => {
    query.matches = false;
    query.listeners.forEach(l => l());
    expect(state).toEqual({ auto: false, visible: false });
    tap(content);
    expect(state.visible).toBe(false);
  });
});
