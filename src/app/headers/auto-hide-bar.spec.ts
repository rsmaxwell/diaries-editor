import { AutoHideBar } from './auto-hide-bar';

describe('AutoHideBar (0085)', () => {
  let bar: HTMLElement;
  let area: HTMLElement;
  let content: HTMLElement;
  let query: { matches: boolean; listeners: Array<() => void> };
  let controller: AutoHideBar;
  let state: { auto: boolean; visible: boolean };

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
    jasmine.clock().install();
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
    jasmine.clock().uninstall();
  });

  it('on a short screen hides the bar, after showing it briefly when the page opens', () => {
    expect(state).toEqual({ auto: true, visible: true });
    jasmine.clock().tick(AutoHideBar.SHOW_MS);
    expect(state).toEqual({ auto: true, visible: false });
  });

  it('a plain tap shows the bar for a few seconds; a second tap hides it', () => {
    jasmine.clock().tick(AutoHideBar.SHOW_MS);
    tap(content);
    expect(state.visible).toBeTrue();
    tap(content);
    expect(state.visible).toBeFalse();
    tap(content);
    jasmine.clock().tick(AutoHideBar.SHOW_MS);
    expect(state.visible).withContext('hides itself again').toBeFalse();
  });

  it('a drag, or a tap on a control or in the text, does not show the bar', () => {
    jasmine.clock().tick(AutoHideBar.SHOW_MS);
    tap(content, 40);
    expect(state.visible).withContext('drag/swipe').toBeFalse();
    const button = document.createElement('button');
    content.appendChild(button);
    tap(button);
    expect(state.visible).withContext('button').toBeFalse();
    const text = document.createElement('div');
    text.className = 'ql-editor';
    content.appendChild(text);
    tap(text);
    expect(state.visible).withContext('text').toBeFalse();
  });

  it('stays while its menu is open', () => {
    controller.menuOpened();
    jasmine.clock().tick(AutoHideBar.SHOW_MS * 3);
    expect(state.visible).toBeTrue();
    controller.menuClosed();
    jasmine.clock().tick(AutoHideBar.SHOW_MS);
    expect(state.visible).toBeFalse();
  });

  it('stays in place when the screen is tall enough', () => {
    query.matches = false;
    query.listeners.forEach(l => l());
    expect(state).toEqual({ auto: false, visible: false });
    tap(content);
    expect(state.visible).toBeFalse();
  });
});
