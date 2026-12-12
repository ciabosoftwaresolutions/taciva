import { ChangeDetectionStrategy, Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { CiabGlassCapabilityService, CiabGlassLayerComponent } from '@ciabosoftwaresolutions/ui-library';

/**
 * A 44px round glass button built to be pixel-identical to the collapsed
 * ciab-morph-menu trigger (.ciab-mm__surface): same ciab-glass-layer with the
 * morph menu's default refraction params, same tint gradient and shadow, and
 * the same fallback (backdrop blur + rim borders) on devices that fail the
 * liquid-glass capability probe. Used for the header hamburger so both header
 * controls match exactly.
 */
@Component({
  selector: 'app-glass-icon-button',
  standalone: true,
  imports: [CiabGlassLayerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" class="gib" [class.gib--glass]="useGlass" [attr.aria-label]="ariaLabel"
            [attr.aria-expanded]="expanded" (click)="pressed.emit()">
      @if (useGlass) {
        <ciab-glass-layer [refraction]="100" [frequency]="0.008" [blurPx]="2"
                          [saturation]="1.9" [tintOpacity]="0.30" [tintDark]="tintDark" />
      }
      <span class="gib__icon"><ng-content /></span>
    </button>
  `,
  styles: `
    :host { display: inline-flex; }

    .gib {
      position: relative;
      isolation: isolate;
      width: 44px;
      height: 44px;
      padding: 0;
      display: grid;
      place-items: center;
      border-radius: 999px;
      cursor: pointer;
      color: var(--ciab-mm-trigger-color, var(--ciab-text-p, #1C0A00));
      -webkit-tap-highlight-color: transparent;

      // ciabo-ui glass.liquid-glass($blur: 5px), as .ciab-mm__surface uses
      background: linear-gradient(160deg,
        color-mix(in srgb, var(--ciab-surface, #ffffff) 50%, transparent) 0%,
        color-mix(in srgb, var(--ciab-surface, #ffffff) 36%, transparent) 100%);
      backdrop-filter:         var(--ciab-glass-blur, blur(5px) saturate(1.6));
      -webkit-backdrop-filter: var(--ciab-glass-blur, blur(5px) saturate(1.6));
      border-top:    1px solid rgba(255, 255, 255, 0.66);
      border-left:   1px solid rgba(255, 255, 255, 0.34);
      border-right:  1px solid rgba(255, 255, 255, 0.22);
      border-bottom: 1px solid rgba(255, 255, 255, 0.28);
      box-shadow: var(--ciab-mm-shadow-collapsed,
        0 2px 8px rgba(0, 0, 0, 0.16),
        inset 0 1.5px 0 rgba(255, 255, 255, 0.35));
      transition: transform 200ms cubic-bezier(0.34, 1.56, 0.64, 1);

      &:active { transform: scale(0.92); }

      // Same override as .ciab-mm__surface.ciab-liquid-glass-active: the
      // inset highlight moves onto the glass layer, above the refraction,
      // so it isn't bent into stray lines (ciabo-ui --ciab-glass-sheen).
      &--glass {
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
        border-color: transparent;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.16);
        > ciab-glass-layer { --ciab-glass-sheen: inset 0 1.5px 0 rgba(255, 255, 255, 0.35); }
      }
    }

    .gib__icon { display: grid; place-items: center; }
  `,
})
export class GlassIconButtonComponent {
  @Input() ariaLabel = '';
  @Input() expanded: boolean | null = null;
  @Input() tintDark = false;
  @Output() pressed = new EventEmitter<void>();

  protected readonly useGlass = inject(CiabGlassCapabilityService).isCapable();
}
