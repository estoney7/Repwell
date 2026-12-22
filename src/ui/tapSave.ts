import { flushSync } from 'react-dom';

const FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=search]), textarea';

/**
 * iPhone leaves a text box active when you tap a button, so a typed number or note, which
 * saves when its box loses focus, was still unsaved when that button ran: Save, Close or
 * Finish could go ahead without it (2.46). This ends the typing first, for every button,
 * link and tap beside a sheet, and lets the screen take in the value before the button acts.
 */
export function installTapSave() {
  document.addEventListener(
    'click',
    (e) => {
      const field = document.activeElement;
      const tapped = e.target;
      if (!(field instanceof HTMLElement) || !(tapped instanceof Element) || !field.matches(FIELD)) return;
      if (field.contains(tapped)) return;
      const onControl = tapped.closest('button, a, summary, select, [role=button]') || tapped.matches('.sheet-backdrop, .sheet-dim, .stp-backdrop');
      if (onControl) flushSync(() => field.blur());
    },
    true
  );
}
