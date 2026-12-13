/**
 * FormLaserPointer — 60fps GPU-composited glowing red laser dot with fluid
 * motion-stretch physics locked to exact document coordinates, with smooth
 * camera-follow scrolling for BOTH DemoPortal (.subject-card-scroll) and proxied iframes.
 */
export class FormLaserPointer {
  private doc: Document;
  private dot: HTMLDivElement;
  private ring: HTMLDivElement;
  private currentX: number;
  private currentY: number;
  private hasPlaced = false;
  private destroyed = false;
  private moveSeq = 0;
  private pulseAnim: Animation | null = null;
  private flightAnim: Animation | null = null;
  private idlePingTimer: number | null = null;

  constructor(root: ParentNode) {
    this.doc =
      root instanceof Document
        ? root
        : (root as Element).ownerDocument ?? document;

    const win = this.doc.defaultView ?? window;
    this.currentX = win.scrollX + Math.max(24, win.innerWidth - 54);
    this.currentY = win.scrollY + Math.max(40, win.innerHeight - 64);

    if (this.doc.body) {
      const bodyPos = win.getComputedStyle(this.doc.body).position;
      if (bodyPos === 'static') {
        this.doc.body.style.position = 'relative';
      }
    }

    this.dot = this.doc.createElement('div');
    this.dot.setAttribute('data-formbuddy-laser', 'true');
    Object.assign(this.dot.style, {
      position: 'absolute',
      left: '0px',
      top: '0px',
      width: '13px',
      height: '13px',
      marginLeft: '-6.5px',
      marginTop: '-6.5px',
      borderRadius: '999px',
      background: 'radial-gradient(circle, #ffffff 0%, #c084fc 36%, #8b5cf6 70%, #6d28d9 100%)',
      boxShadow:
        '0 0 10px 3px rgba(139, 92, 246, 0.9), 0 0 24px 7px rgba(124, 58, 237, 0.45)',
      pointerEvents: 'none',
      zIndex: '2147483646',
      transform: `translate3d(${this.currentX}px, ${this.currentY}px, 0) scale(0.4)`,
      opacity: '0',
      willChange: 'transform, opacity',
    });

    this.ring = this.doc.createElement('div');
    this.ring.setAttribute('data-formbuddy-laser', 'true');
    Object.assign(this.ring.style, {
      position: 'absolute',
      left: '0px',
      top: '0px',
      width: '26px',
      height: '26px',
      marginLeft: '-13px',
      marginTop: '-13px',
      borderRadius: '999px',
      border: '2px solid #8b5cf6',
      boxShadow: '0 0 12px rgba(139, 92, 246, 0.65)',
      pointerEvents: 'none',
      zIndex: '2147483645',
      opacity: '0',
      willChange: 'transform, opacity',
    });

    this.doc.body.appendChild(this.ring);
    this.doc.body.appendChild(this.dot);
  }

  /**
   * Finds the true scrollable container (either .subject-card-scroll in DemoPortal
   * or the iframe's window) and smoothly scrolls it so the camera follows the laser.
   */
  private scrollCameraTo(el: HTMLElement, instant: boolean): void {
    const win = this.doc.defaultView ?? window;
    const behavior: ScrollBehavior = instant ? 'auto' : 'smooth';

    // Check for an explicit scrollable ancestor (e.g. .subject-card-scroll in DemoPortal)
    let parent: HTMLElement | null = el.parentElement;
    while (parent && parent !== this.doc.body && parent !== this.doc.documentElement) {
      const style = win.getComputedStyle(parent);
      const canScrollY =
        (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
        parent.scrollHeight > parent.clientHeight + 8;
      if (canScrollY) {
        const pRect = parent.getBoundingClientRect();
        const eRect = el.getBoundingClientRect();
        const targetTop = Math.max(
          0,
          parent.scrollTop + (eRect.top - pRect.top) - parent.clientHeight * 0.38
        );
        parent.scrollTo({ top: targetTop, behavior });
        return;
      }
      parent = parent.parentElement;
    }

    // Otherwise scroll the iframe / document window itself
    const rect = el.getBoundingClientRect();
    const targetScrollY = Math.max(0, win.scrollY + rect.top - win.innerHeight * 0.38);
    win.scrollTo({ top: targetScrollY, behavior });
  }

  private getExactTargetPoint(el: HTMLElement): { x: number; y: number } {
    const win = this.doc.defaultView ?? window;
    const rect = el.getBoundingClientRect();
    const docLeft = rect.left + win.scrollX;
    const docTop = rect.top + win.scrollY;

    return {
      x: docLeft + Math.min(22, Math.max(10, rect.width * 0.2)),
      y: docTop + Math.min(18, Math.max(10, rect.height * 0.5)),
    };
  }

  isAlive(): boolean {
    return !this.destroyed && this.dot.isConnected;
  }

  private stopPulse(): void {
    if (this.idlePingTimer !== null) {
      window.clearInterval(this.idlePingTimer);
      this.idlePingTimer = null;
    }
    if (this.flightAnim) {
      try {
        this.flightAnim.cancel();
      } catch {
        // ignore
      }
      this.flightAnim = null;
    }
    if (this.pulseAnim) {
      try {
        this.pulseAnim.cancel();
      } catch {
        // ignore
      }
      this.pulseAnim = null;
    }
  }

  async moveToElement(el: HTMLElement, options?: { scroll?: boolean }): Promise<boolean> {
    if (this.destroyed) return false;
    const seq = ++this.moveSeq;
    this.stopPulse();

    const win = this.doc.defaultView ?? window;
    const reducedMotion = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    // Follow the laser smoothly with the page camera unless explicitly skipped
    if (options?.scroll !== false) {
      this.scrollCameraTo(el, Boolean(reducedMotion));
    }

    const { x: targetX, y: targetY } = this.getExactTargetPoint(el);

    if (!this.hasPlaced) {
      this.hasPlaced = true;
      this.currentX = Math.max(16, targetX + 90);
      this.currentY = Math.max(16, targetY - 40);
    }

    if (reducedMotion) {
      this.currentX = targetX;
      this.currentY = targetY;
      this.dot.style.opacity = '1';
      this.dot.style.transform = `translate3d(${targetX}px, ${targetY}px, 0) scale(1)`;
      return true;
    }

    const dx = targetX - this.currentX;
    const dy = targetY - this.currentY;
    const dist = Math.hypot(dx, dy);
    const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    const stretchX = Math.min(4.0, Math.max(1.45, dist / 38));
    const midX = this.currentX + dx * 0.52;
    const midY = this.currentY + dy * 0.52;

    // Commit base style right away so cancelling mid-flight never leaves the dot invisible
    this.dot.style.opacity = '1';

    try {
      const flight = this.dot.animate(
        [
          {
            transform: `translate3d(${this.currentX}px, ${this.currentY}px, 0) rotate(${angleDeg}deg) scale(1, 1)`,
            opacity: 1,
          },
          {
            transform: `translate3d(${midX}px, ${midY}px, 0) rotate(${angleDeg}deg) scale(${stretchX}, 0.54)`,
            opacity: 1,
            offset: 0.48,
          },
          {
            transform: `translate3d(${targetX}px, ${targetY}px, 0) rotate(${angleDeg}deg) scale(1.24, 0.86)`,
            opacity: 1,
            offset: 0.86,
          },
          {
            transform: `translate3d(${targetX}px, ${targetY}px, 0) rotate(0deg) scale(1, 1)`,
            opacity: 1,
          },
        ],
        {
          duration: 185,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'forwards',
        }
      );
      this.flightAnim = flight;

      await flight.finished.catch(() => {});
      if (this.flightAnim === flight) this.flightAnim = null;
    } catch {
      this.dot.style.opacity = '1';
      this.dot.style.transform = `translate3d(${targetX}px, ${targetY}px, 0) scale(1)`;
    }

    if (this.destroyed || seq !== this.moveSeq) return false;

    this.currentX = targetX;
    this.currentY = targetY;
    this.dot.style.opacity = '1';
    this.dot.style.transform = `translate3d(${targetX}px, ${targetY}px, 0) scale(1)`;

    try {
      this.ring.animate(
        [
          {
            transform: `translate3d(${targetX}px, ${targetY}px, 0) scale(0.5)`,
            opacity: 0.92,
          },
          {
            transform: `translate3d(${targetX}px, ${targetY}px, 0) scale(2.2)`,
            opacity: 0,
          },
        ],
        {
          duration: 240,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
          fill: 'forwards',
        }
      );
    } catch {
      // ignore if unsupported
    }

    await new Promise((r) => window.setTimeout(r, 45));
    return !this.destroyed && seq === this.moveSeq;
  }

  /**
   * Glides to the target element and leaves the purple laser softly pulsing on it
   * as a living guide (race-safe even when moving rapidly between fields).
   */
  async restOnElement(el: HTMLElement, options?: { scroll?: boolean }): Promise<void> {
    const completed = await this.moveToElement(el, options);
    if (!completed || this.destroyed) return;
    const seq = this.moveSeq;

    const win = this.doc.defaultView ?? window;
    const reducedMotion = win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      this.dot.style.opacity = '1';
      this.dot.style.transform = `translate3d(${this.currentX}px, ${this.currentY}px, 0) scale(1)`;
      return;
    }

    try {
      this.pulseAnim = this.dot.animate(
        [
          {
            transform: `translate3d(${this.currentX}px, ${this.currentY}px, 0) scale(0.95)`,
            opacity: 0.92,
          },
          {
            transform: `translate3d(${this.currentX}px, ${this.currentY}px, 0) scale(1.22)`,
            opacity: 1,
          },
          {
            transform: `translate3d(${this.currentX}px, ${this.currentY}px, 0) scale(0.95)`,
            opacity: 0.92,
          },
        ],
        {
          duration: 1350,
          easing: 'ease-in-out',
          iterations: Infinity,
        }
      );

      // Playful "I'm right here!" attention radar ping + little hop every 2 idle seconds
      this.idlePingTimer = window.setInterval(() => {
        if (this.destroyed || seq !== this.moveSeq || !this.dot.isConnected) {
          this.stopPulse();
          return;
        }
        try {
          this.ring.animate(
            [
              {
                transform: `translate3d(${this.currentX}px, ${this.currentY}px, 0) scale(0.55)`,
                opacity: 0.88,
              },
              {
                transform: `translate3d(${this.currentX}px, ${this.currentY}px, 0) scale(2.45)`,
                opacity: 0,
              },
            ],
            {
              duration: 460,
              easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
              fill: 'forwards',
            }
          );
          this.dot.animate(
            [
              { transform: `translate3d(${this.currentX}px, ${this.currentY}px, 0) scale(1)` },
              {
                transform: `translate3d(${this.currentX}px, ${this.currentY - 5}px, 0) scale(1.32)`,
                offset: 0.38,
              },
              {
                transform: `translate3d(${this.currentX}px, ${this.currentY + 1}px, 0) scale(0.92)`,
                offset: 0.72,
              },
              { transform: `translate3d(${this.currentX}px, ${this.currentY}px, 0) scale(1)` },
            ],
            {
              duration: 380,
              easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
            }
          );
        } catch {
          // ignore
        }
      }, 2000);
    } catch {
      this.dot.style.opacity = '1';
      this.dot.style.transform = `translate3d(${this.currentX}px, ${this.currentY}px, 0) scale(1)`;
    }
  }

  hide(): void {
    if (this.destroyed) return;
    this.stopPulse();
    this.dot.style.opacity = '0';
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopPulse();
    try {
      const fade = this.dot.animate(
        [
          { opacity: 1, transform: `translate3d(${this.currentX}px, ${this.currentY}px, 0) scale(1)` },
          { opacity: 0, transform: `translate3d(${this.currentX}px, ${this.currentY}px, 0) scale(0.2)` },
        ],
        { duration: 140, fill: 'forwards' }
      );
      void fade.finished
        .catch(() => {})
        .finally(() => {
          this.dot.remove();
          this.ring.remove();
        });
    } catch {
      this.dot.remove();
      this.ring.remove();
    }
  }
}
