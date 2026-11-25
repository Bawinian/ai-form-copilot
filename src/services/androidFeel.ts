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

const DARK_SURFACE_RE =
  /\b(formbuddy-fab|card-cta-btn|new-chat-btn|composer-send-btn|simple-next-btn|celebrate-btn|fullscreen-exit-pill|mascot-speech-cta|buddy-primary-pill|btn-manual-submit|secure-submit-btn|info-confirm-delete-btn|snackbar-undo-btn)\b/;

/**
 * Fast O(1) class-based contrast check (avoids expensive getComputedStyle on pointerdown).
 */
function isDarkOrVibrantSurface(el: HTMLElement): boolean {
  const cls = typeof el.className === 'string' ? el.className : '';
  if (DARK_SURFACE_RE.test(cls)) return true;
  if (cls.includes('pager-pill') && cls.includes('active')) return true;
  if (cls.includes('number-bubble-pill') && cls.includes('active')) return true;
  if (cls.includes('conflict-btn') && cls.includes('replace')) return true;
  if (cls.includes('action-approval-btn') && cls.includes('approve')) return true;
  if (cls.includes('pii-btn') && cls.includes('primary')) return true;
  return false;
}

let rippleInitialized = false;
let prefersReducedMotionCache: boolean | null = null;

/**
 * Zero-Reflow Global Material 3 Expressive Ink Ripple Engine.
 * Uses pure GPU CSS @keyframes (no forced offsetWidth flush, no getComputedStyle on hot path).
 */
export function initMaterialRippleEngine(): void {
  if (rippleInitialized || typeof document === 'undefined') return;
  rippleInitialized = true;

  const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  prefersReducedMotionCache = Boolean(mq?.matches);
  mq?.addEventListener?.('change', (ev) => {
    prefersReducedMotionCache = ev.matches;
  });

  document.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const rawTarget = e.target as HTMLElement | null;
      if (!rawTarget || typeof rawTarget.closest !== 'function') return;

      if (rawTarget.closest('input, textarea, select, [data-no-ripple]')) return;

      const host = rawTarget.closest<HTMLElement>(RIPPLE_TARGET_SELECTOR);
      if (!host) return;
      if (host.hasAttribute('disabled') || host.getAttribute('aria-disabled') === 'true') return;
      if (host.hasAttribute('data-no-ripple')) return;

      if (host.getAttribute('data-haptic') !== 'custom') {
        hapticTap();
      }

      if (prefersReducedMotionCache) return;

      const rect = host.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      // Only measure position once per element lifetime; never force layout on repeat taps
      if (!host.dataset.m3RippleReady) {
        host.dataset.m3RippleReady = '1';
        const pos = window.getComputedStyle(host).position;
        if (pos === 'static') host.classList.add('m3-ripple-relative');
        host.classList.add('m3-ripple-host');
      }

      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const radius = Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y));
      const size = Math.max(24, Math.ceil(radius * 2));

      const wave = document.createElement('span');
      wave.className = `m3-ripple ${isDarkOrVibrantSurface(host) ? 'm3-ripple-light' : 'm3-ripple-dark'}`;
      wave.style.cssText = `width:${size}px;height:${size}px;left:${x - size / 2}px;top:${y - size / 2}px;`;
      host.appendChild(wave);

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
        }, 280);
      };

      window.addEventListener('pointerup', release, true);
      window.addEventListener('pointercancel', release, true);
      host.addEventListener('pointerleave', release, { passive: true });
      window.setTimeout(release, 550);
    },
    true
  );
}
