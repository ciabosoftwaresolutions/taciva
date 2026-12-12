import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { isMac } from './services/app-env';
import { I18nService } from './services/i18n.service';
import { SettingsService } from './services/settings.service';
import { SpeechService, VoiceOption } from './services/speech.service';

/** Settings → Voice: the device's on-device voices for the app language,
 *  each with a ▶︎ sample. Collapsed to the current choice until tapped. */
@Component({
  selector: 'app-voice-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="label">{{ i18n.t('voice') }}</p>
    <div class="card">
      <button type="button" class="current" [attr.aria-expanded]="open()" (click)="open.set(!open())">
        <span class="name">{{ current()?.label ?? i18n.t('voiceAuto') }}</span>
        <span class="detail">{{ current() ? (describe(current()!) || i18n.t('voiceChosen')) : i18n.t('voiceAutoDetail') }}</span>
        <svg class="chev" [class.up]="open()" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </button>

      @if (open()) {
        <ul role="radiogroup" [attr.aria-label]="i18n.t('voice')">
          <li>
            <button type="button" role="radio" class="option" [attr.aria-checked]="!chosenUri()" (click)="choose(null)">
              <span class="check" [class.on]="!chosenUri()" aria-hidden="true"></span>
              <span class="text">
                <span class="name">{{ i18n.t('voiceAuto') }}</span>
                <span class="detail">{{ i18n.t('voiceAutoDetail') }}</span>
              </span>
            </button>
          </li>
          @for (v of options(); track v.uri) {
            <li>
              <button type="button" role="radio" class="option" [attr.aria-checked]="chosenUri() === v.uri" (click)="choose(v)">
                <span class="check" [class.on]="chosenUri() === v.uri" aria-hidden="true"></span>
                <span class="text">
                  <span class="name">{{ v.label }}</span>
                  @if (describe(v); as d) { <span class="detail">{{ d }}</span> }
                </span>
              </button>
              <button type="button" class="play" [class.on]="speech.previewing() === v.uri"
                [attr.aria-label]="i18n.t('voicePreview') + ': ' + v.label" (click)="speech.preview(v, lang())">
                @if (speech.previewing() === v.uri) {
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/></svg>
                } @else {
                  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" fill="currentColor"/></svg>
                }
              </button>
            </li>
          } @empty {
            <li class="empty">{{ i18n.t('voiceNone') }}</li>
          }
        </ul>
      }
    </div>
    @if (onlyBasic()) {
      <p class="tip">{{ i18n.t('voiceBasicTip') }} {{ i18n.t(whereKey()) }}</p>
    } @else {
      <p class="hint">{{ i18n.t(hintKey()) }}</p>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: 12px; text-align: left; }

    .label {
      font-size: 0.75rem;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--text-m);
      margin: 6px 0 -4px;
    }

    .hint { font-size: 0.8125rem; color: var(--text-s); margin-top: -4px; }

    .card {
      border: 1px solid var(--border-med);
      background: var(--surf-card);
      border-radius: 16px;
      overflow: hidden;
    }

    button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; text-align: left; }

    .current {
      width: 100%;
      display: grid;
      grid-template-columns: 1fr auto;
      grid-template-rows: auto auto;
      column-gap: 10px;
      padding: 11px 14px;

      .name { grid-column: 1; }
      .detail { grid-column: 1; }
      .chev { grid-column: 2; grid-row: 1 / span 2; align-self: center; color: var(--text-m); transition: transform 200ms; }
      .chev.up { transform: rotate(180deg); }
    }

    .name { font-weight: 600; font-size: 0.9375rem; color: var(--text-p); }
    .detail { font-size: 0.8125rem; color: var(--text-s); }

    ul {
      list-style: none;
      margin: 0;
      padding: 4px 0;
      border-top: 1px solid var(--border-light);
      max-height: 320px;
      overflow-y: auto;
    }

    li { display: flex; align-items: center; }

    .option {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 9px 6px 9px 14px;

      .text { display: flex; flex-direction: column; min-width: 0; }
    }

    .check {
      flex: none;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      border: 2px solid var(--border-med);
      transition: border-color 160ms, background 160ms;

      &.on {
        border-color: var(--iris);
        background: radial-gradient(circle, var(--iris) 0 4px, transparent 5px);
      }
    }

    .play {
      flex: none;
      width: 36px;
      height: 36px;
      margin-right: 8px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      color: var(--iris);
      background: color-mix(in srgb, var(--iris) 10%, transparent);

      &.on { color: #fff; background: var(--iris); }
    }

    .tip {
      font-size: 0.8125rem;
      line-height: 1.4;
      color: var(--text-p);
      margin-top: -4px;
      padding: 10px 12px;
      border-radius: 12px;
      background: color-mix(in srgb, var(--iris) 10%, transparent);
    }

    .empty { padding: 12px 14px; font-size: 0.875rem; color: var(--text-s); }
  `,
})
export class VoicePickerComponent {
  protected readonly i18n = inject(I18nService);
  protected readonly speech = inject(SpeechService);
  private readonly settings = inject(SettingsService);

  protected readonly open = signal(false);
  protected readonly lang = this.i18n.lang;
  protected readonly options = signal<VoiceOption[]>([]);
  protected readonly chosenUri = computed(() => this.settings.voices()[this.lang()] ?? null);
  protected readonly current = computed(() => this.options().find(o => o.uri === this.chosenUri()) ?? null);
  private readonly mac = signal(false);
  /** Apple devices with only the compact voices installed — the main reason
   *  speech sounds robotic. (Android's voice quality isn't labelled.) */
  protected readonly onlyBasic = computed(
    () => Capacitor.getPlatform() !== 'android' && this.options().length > 0 && this.options().every(o => o.quality === 'standard'),
  );
  protected readonly whereKey = computed(() =>
    this.mac() ? 'voiceHintMacWhere' : Capacitor.getPlatform() === 'android' ? 'voiceHintAndroidWhere' : 'voiceHintIosWhere',
  );
  protected readonly hintKey = computed(() =>
    this.mac() ? 'voiceHintMac' : Capacitor.getPlatform() === 'android' ? 'voiceHintAndroid' : 'voiceHintIos',
  );

  constructor() {
    void isMac().then(m => this.mac.set(m));
    effect(() => {
      const lang = this.lang();
      void this.speech.voiceOptions(lang).then(o => this.options.set(o));
    });
  }

  protected choose(v: VoiceOption | null): void {
    this.settings.setVoice(this.lang(), v?.uri ?? null);
  }

  /** Accent only helps tell voices apart when there's more than one. */
  private readonly mixedAccents = computed(() => new Set(this.options().map(o => o.accent)).size > 1);

  protected describe(v: VoiceOption): string {
    const quality = v.quality === 'premium' ? this.i18n.t('qualityPremium') : v.quality === 'enhanced' ? this.i18n.t('qualityEnhanced') : '';
    return [this.mixedAccents() ? v.accent : '', quality].filter(Boolean).join(' · ');
  }
}
