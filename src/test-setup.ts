// 0100-CHG: Vitest setup for the Node (jsdom) test environment.

// Jasmine removed every spy after each spec; Vitest keeps a vi.spyOn() spy (and its recorded calls) until it is
// restored, and a later vi.spyOn() on the same method returns that same spy. Restore spies after every test so each
// test starts with the real methods, as under Jasmine. (vi.fn() mocks are unaffected.)
afterEach(() => {
  vi.restoreAllMocks();
});

if (typeof window !== 'undefined') {
  // jsdom implements no window.matchMedia. FragmentComponent calls it without a guard, so provide a stub that never
  // matches: tests then see a tall, wide screen (the AutoHideBar short-screen mode stays off). A spec that needs a
  // particular media query result still replaces matchMedia itself.
  if (typeof window.matchMedia !== 'function') {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (query: string): MediaQueryList => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false,
      }) as MediaQueryList,
    });
  }

  // jsdom implements no ResizeObserver; golden-layout (FragmentComponent) constructs one. jsdom does no layout, so
  // an observer that never reports is accurate.
  if (typeof (globalThis as any).ResizeObserver !== 'function') {
    (globalThis as any).ResizeObserver = class {
      observe(): void { /* no layout in jsdom */ }
      unobserve(): void { /* no layout in jsdom */ }
      disconnect(): void { /* no layout in jsdom */ }
    };
  }

  // jsdom has no navigator.clipboard. Define an empty, configurable getter so specs can replace it with
  // vi.spyOn(navigator, 'clipboard', 'get'), which the afterEach above then restores.
  if (!('clipboard' in navigator)) {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, get: () => undefined });
  }
}
