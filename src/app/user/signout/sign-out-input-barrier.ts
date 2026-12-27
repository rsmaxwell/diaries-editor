/** Temporarily prevent new user interaction with the Editor. The confirmation
 * dialog is rendered outside app-root by the CDK dialog overlay and must use the
 * dedicated sign-out-confirmation marker. Existing pointer release/cancel
 * events remain available so an already-started drag can finish.
 */
export function suspendEditorInput(document: Document): () => void {
  const root = document.querySelector<HTMLElement>('app-root');
  const previousInert = root?.inert ?? false;
  const target = document.defaultView ?? document;
  const events = ['click', 'dblclick', 'auxclick', 'contextmenu', 'pointerdown',
    'mousedown', 'touchstart', 'keydown', 'keypress', 'keyup', 'beforeinput',
    'input', 'change', 'paste', 'cut', 'drop', 'dragstart', 'submit'];
  const block = (event: Event) => {
    const allowed = event.composedPath().some(node =>
      (node as Element).classList?.contains('sign-out-confirmation'));
    if (allowed) return;
    if (event.cancelable) event.preventDefault();
    event.stopImmediatePropagation();
  };
  if (root) root.inert = true;
  for (const name of events) target.addEventListener(name, block, { capture: true, passive: false });
  return () => {
    for (const name of events) target.removeEventListener(name, block, true);
    if (root) root.inert = previousInert;
  };
}
