import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { StatusBar, Style } from '@capacitor/status-bar';

const HAPTICS_STORAGE_KEY = 'formbuddy_haptics_enabled_v1';

export function isHapticsEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(HAPTICS_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setHapticsEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(HAPTICS_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

function vibrateWebFallback(pattern: number | number[]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore
  }
}

export function hapticTap(): void {
  if (!isHapticsEnabled()) return;
  if (Capacitor.isNativePlatform()) {
    void Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
  } else {
    vibrateWebFallback(8);
  }
}

export function hapticSnap(): void {
  if (!isHapticsEnabled()) return;
  if (Capacitor.isNativePlatform()) {
    void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => {});
  } else {
    vibrateWebFallback(14);
  }
}

export function hapticSuccess(): void {
  if (!isHapticsEnabled()) return;
  if (Capacitor.isNativePlatform()) {
    void Haptics.notification({ type: NotificationType.Success }).catch(() => {});
  } else {
    vibrateWebFallback([12, 40, 18]);
  }
}

export function hapticWarning(): void {
  if (!isHapticsEnabled()) return;
  if (Capacitor.isNativePlatform()) {
    void Haptics.notification({ type: NotificationType.Warning }).catch(() => {});
  } else {
    vibrateWebFallback([20, 30, 20]);
  }
}

export function initAndroidStatusBar(): void {
  if (!Capacitor.isNativePlatform()) return;
  void StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
  void StatusBar.setBackgroundColor({ color: '#F4F2EE' }).catch(() => {});
  void StatusBar.setStyle({ style: Style.Light }).catch(() => {});
}

export function syncFullScreenStatusBar(isFullScreen: boolean): void {
  if (!Capacitor.isNativePlatform()) return;
  if (isFullScreen) {
    void StatusBar.hide().catch(() => {});
  } else {
    void StatusBar.show().catch(() => {});
    void StatusBar.setBackgroundColor({ color: '#F4F2EE' }).catch(() => {});
    void StatusBar.setStyle({ style: Style.Light }).catch(() => {});
  }
}

const RIPPLE_TARGET_SELECTOR = [
  'button',
  '[role="button"]',
  '.thread-row',
  '.drawer-item',
  '.pager-pill',
  '.number-bubble-pill',
  '.mirrored-choice-pill',
  '.tray-chip',
  '.field-suggest-pill',
  '.info-copy-btn',
  '.mascot-speech-bubble',
  '.formbuddy-fab',
  '.card-cta-btn',
  '.fullscreen-exit-pill',
  '.starter-pill',
  '.chat-chip-btn',
  '.docked-mini-card',
  '.action-approval-btn',
  '.snackbar-undo-btn',
].join(', ');

function isDarkOrVibrantSurface(el: HTMLElement): boolean {
  const cls = el.className && typeof el.className === 'string' ? el.className : '';
  if (
    /\b(formbuddy-fab|card-cta-btn|new-chat-btn|composer-send-btn|simple-next-btn|celebrate-btn|fullscreen-exit-pill|mascot-speech-cta|buddy-primary-pill|btn-manual-submit|secure-submit-btn|pii-btn\s+primary)\b/.test(
      cls
    )
  ) {
    return true;
  }
  if (cls.includes('pager-pill') && cls.includes('active')) return true;
  if (cls.includes('number-bubble-pill') && cls.includes('active')) return true;
  if (cls.includes('conflict-btn') && cls.includes('replace')) return true;
  if (cls.includes('action-approval-btn') && cls.includes('approve')) return true;

  try {
    const bg = window.getComputedStyle(el).backgroundColor;
    const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (!match) return false;
    const alpha = match[4] !== undefined ? parseFloat(match[4]) : 1;
    if (alpha < 0.25) return false;
    const r = Number(match[1]);
    const g = Number(match[2]);
    const b = Number(match[3]);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminance < 0.58;
  } catch {
    return false;
  }
}

let rippleInitialized = false;

/**
 * Global Material 3 Expressive Ink Ripple Engine.
 * Attaches a single lightweight capture listener at document level — zero per-button boilerplate.
 */
export function initMaterialRippleEngine(): void {
  if (rippleInitialized || typeof document === 'undefined') return;
  rippleInitialized = true;

  document.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const rawTarget = e.target as HTMLElement | null;
      if (!rawTarget || typeof rawTarget.closest !== 'function') return;

      // Never hijack text inputs/selects
      if (rawTarget.closest('input, textarea, select, [data-no-ripple]')) return;

      const host = rawTarget.closest<HTMLElement>(RIPPLE_TARGET_SELECTOR);
      if (!host) return;
      if (host.hasAttribute('disabled') || host.getAttribute('aria-disabled') === 'true') return;
      if (host.hasAttribute('data-no-ripple')) return;

      // Subtle tactile click feedback unless button handles its own semantic haptic
      if (host.getAttribute('data-haptic') !== 'custom') {
        hapticTap();
      }

      // Skip animation if user prefers reduced motion
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const computedPos = window.getComputedStyle(host).position;
      if (computedPos === 'static') {
        host.classList.add('m3-ripple-relative');
      }
      host.classList.add('m3-ripple-host');

      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const maxX = Math.max(x, rect.width - x);
      const maxY = Math.max(y, rect.height - y);
      const radius = Math.hypot(maxX, maxY);
      const size = Math.max(24, Math.ceil(radius * 2));

      const wave = document.createElement('span');
      wave.className = `m3-ripple ${isDarkOrVibrantSurface(host) ? 'm3-ripple-light' : 'm3-ripple-dark'}`;
      wave.style.width = `${size}px`;
      wave.style.height = `${size}px`;
      wave.style.left = `${x - size / 2}px`;
      wave.style.top = `${y - size / 2}px`;
      host.appendChild(wave);

      // Force layout so the scale(0 -> 1) transition fires smoothly
      void wave.offsetWidth;
      wave.classList.add('m3-ripple-expand');

      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        window.removeEventListener('pointerup', release, true);
        window.removeEventListener('pointercancel', release, true);
        host.removeEventListener('pointerleave', release);

        wave.classList.add('m3-ripple-fade');
        window.setTimeout(() => {
          wave.remove();
        }, 360);
      };

      window.addEventListener('pointerup', release, true);
      window.addEventListener('pointercancel', release, true);
      host.addEventListener('pointerleave', release, { passive: true });
      // Hard safety cleanup in case pointerup never fires
      window.setTimeout(release, 650);
    },
    true
  );
}
