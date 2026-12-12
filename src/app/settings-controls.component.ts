import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { CiabTab, CiabTabsComponent } from '@ciabosoftwaresolutions/ui-library';
import { I18nService, LangSetting } from './services/i18n.service';
import { DEFAULT_ASSISTANT_NAME, MAX_NAME_LENGTH, ResponseStyle, SettingsService } from './services/settings.service';
import { ThemeMode, ThemeService } from './services/theme.service';

/** Language, response style and appearance pickers — shared by the Settings
 *  sheet and the welcome dialog. */
@Component({
  selector: 'app-settings-controls',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CiabTabsComponent],
  templateUrl: './settings-controls.component.html',
  styleUrl: './settings-controls.component.scss',
})
export class SettingsControlsComponent {
  protected readonly i18n = inject(I18nService);
  protected readonly settings = inject(SettingsService);
  protected readonly theme = inject(ThemeService);

  protected readonly defaultName = DEFAULT_ASSISTANT_NAME;
  protected readonly maxName = MAX_NAME_LENGTH;

  protected readonly styles = [
    { id: 'concise', label: 'styleShort', hint: 'hintShort' },
    { id: 'balanced', label: 'styleBalanced', hint: 'hintBalanced' },
    { id: 'detailed', label: 'styleDetailed', hint: 'hintDetailed' },
  ] as const satisfies readonly { id: ResponseStyle; label: string; hint: string }[];

  protected readonly themes = [
    { mode: 'system', label: 'themeSystem' },
    { mode: 'light', label: 'themeLight' },
    { mode: 'dark', label: 'themeDark' },
  ] as const satisfies readonly { mode: ThemeMode; label: string }[];

  /** Language names stay in their own language, as is conventional. */
  protected readonly languages: { id: LangSetting; label: string }[] = [
    { id: 'system', label: '' },
    { id: 'en', label: 'English' },
    { id: 'es', label: 'Español' },
  ];

  // Labels follow the app language, so the tab lists are computed.
  protected readonly languageTabs = computed<CiabTab[]>(() =>
    this.languages.map(l => ({ id: l.id, label: l.id === 'system' ? this.i18n.t('langSystem') : l.label })));
  protected readonly languageIndex = computed(() => this.languages.findIndex(l => l.id === this.i18n.setting()));

  protected readonly styleTabs = computed<CiabTab[]>(() => this.styles.map(s => ({ id: s.id, label: this.i18n.t(s.label) })));
  protected readonly styleIndex = computed(() => this.styles.findIndex(s => s.id === this.settings.responseStyle()));

  protected readonly themeTabs = computed<CiabTab[]>(() => this.themes.map(t => ({ id: t.mode, label: this.i18n.t(t.label) })));
  protected readonly themeIndex = computed(() => this.themes.findIndex(t => t.mode === this.theme.mode()));

  protected readonly styleHint = computed(
    () => this.styles.find(s => s.id === this.settings.responseStyle())?.hint ?? 'hintBalanced',
  );
}
