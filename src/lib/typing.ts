/** Covered by the keyboard: more than browser bars or a rounding gap. */
const KEYBOARD_PX = 80;
/** A typing session that ends without the keyboard reporting that it closed. */
const LONGEST_WAIT_MS = 1500;

const FIELD = 'input:not([type=checkbox]):not([type=file]), textarea';
const isField = (t: EventTarget | null) => t instanceof HTMLElement && t.matches(FIELD);
const keyboardUp = () => {
  const vv = window.visualViewport;
  return !!vv && vv.scale < 1.05 && window.innerHeight - vv.height > KEYBOARD_PX;
};

/**
 * Hides the tab bar while typing (body.typing), so it does not sit on top of the iPhone
 * keyboard. It comes back only once the keyboard is really gone (3.3.1): iPhone moves bars
 * that are fixed to the bottom while the keyboard slides away, and showing the tab bar on
 * a timer let it appear part way up the screen.
 */
export function watchTyping(): () => void {
  let timer = 0;
  const onIn = (e: Event) => {
    if (!isField(e.target)) return;
    clearTimeout(timer);
    document.body.classList.add('typing');
  };
  const onOut = (e: Event) => {
    if (!isField(e.target)) return;
    clearTimeout(timer);
    const since = Date.now();
    // The first wait also keeps a tap on a button just above the bar from being caught by it.
    const check = () => {
      if (isField(document.activeElement)) return;
      if (keyboardUp() && Date.now() - since < LONGEST_WAIT_MS) {
        timer = window.setTimeout(check, 100);
        return;
      }
      document.body.classList.remove('typing');
      // iOS 26 can leave fixed bars a little out of place after the keyboard closes; the
      // smallest scroll makes it work out their place again. Not while the page is held still.
      if (document.body.style.position !== 'fixed') {
        const y = window.scrollY;
        window.scrollTo(0, y > 0 ? y - 1 : 1);
        window.scrollTo(0, y);
      }
    };
    timer = window.setTimeout(check, 350);
  };
  addEventListener('focusin', onIn);
  addEventListener('focusout', onOut);
  return () => {
    clearTimeout(timer);
    removeEventListener('focusin', onIn);
    removeEventListener('focusout', onOut);
  };
}
