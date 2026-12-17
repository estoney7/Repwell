// A short buzz on iPhone. Safari has no vibration API, but since iOS 18 toggling a
// switch style checkbox gives a light tap of haptic feedback. It only works inside a
// tap handler, so this is for taps (ticking a set), not for timers ending.
let sw: HTMLLabelElement | null = null;

export function haptic() {
  try {
    if (navigator.vibrate) {
      navigator.vibrate(15);
      return;
    }
    if (!sw) {
      sw = document.createElement('label');
      sw.setAttribute('aria-hidden', 'true');
      sw.style.cssText = 'position:fixed;left:-100px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      input.tabIndex = -1;
      sw.appendChild(input);
      document.body.appendChild(sw);
    }
    sw.click();
  } catch {
    /* no haptics here */
  }
}
