import { ChangeDetectionStrategy, Component, HostListener, input, output } from '@angular/core';

/**
 * Centred modal panel for the Mac, where a bottom sheet can't be swiped
 * down: a title bar with a close button, a scrolling body, and Esc or a
 * click outside to dismiss. Phones keep ciab-bottom-sheet.
 */
@Component({
  selector: 'app-panel',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (open()) {
      <div class="scrim" (click)="closed.emit()"></div>
      <section class="panel" role="dialog" aria-modal="true" [attr.aria-label]="title()">
        <header>
          <h2>{{ title() }}</h2>
          <button type="button" class="close" [attr.aria-label]="closeLabel()" (click)="closed.emit()">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>
            </svg>
          </button>
        </header>
        <div class="body"><ng-content /></div>
      </section>
    }
  `,
  styles: `
    .scrim {
      position: fixed;
      inset: 0;
      z-index: 1200;
      background: rgba(0, 0, 0, 0.35);
      backdrop-filter: blur(3px);
      -webkit-backdrop-filter: blur(3px);
      animation: fade 180ms ease both;
    }

    .panel {
      position: fixed;
      z-index: 1210;
      left: 50%;
      top: 50%;
      transform: translate(-50%, -50%);
      width: min(560px, calc(100vw - 48px));
      max-height: min(760px, calc(100dvh - 96px));
      display: flex;
      flex-direction: column;
      border-radius: 22px;
      background: var(--ciab-sheet-bg, var(--surf-card));
      backdrop-filter: blur(32px) saturate(1.8);
      -webkit-backdrop-filter: blur(32px) saturate(1.8);
      border: 1px solid var(--border-med);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.28), 0 4px 14px rgba(0, 0, 0, 0.12);
      overflow: hidden;
      animation: pop 200ms cubic-bezier(0.2, 0.9, 0.3, 1.1) both;
    }

    header {
      flex: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 16px 16px 12px 22px;
      border-bottom: 1px solid var(--border-light);

      h2 {
        margin: 0;
        font-family: var(--font-d);
        font-size: 1.25rem;
        font-weight: 700;
        color: var(--text-p);
      }
    }

    .close {
      flex: none;
      width: 30px;
      height: 30px;
      display: grid;
      place-items: center;
      border: 0;
      border-radius: 50%;
      color: var(--text-s);
      background: var(--border-light);
      cursor: pointer;
      transition: background 150ms, color 150ms;

      &:hover { color: var(--text-p); background: var(--border-med); }
    }

    .body {
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      overscroll-behavior: contain;
      padding: 16px 22px 24px;
    }

    @keyframes fade { from { opacity: 0; } }
    @keyframes pop { from { opacity: 0; transform: translate(-50%, -48%) scale(0.97); } }
  `,
})
export class PanelComponent {
  readonly open = input(false);
  readonly title = input('');
  readonly closeLabel = input('Close');
  readonly closed = output<void>();

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.open()) this.closed.emit();
  }
}
