import { Injectable, computed, effect, signal } from '@angular/core';
import { Preferences } from '@capacitor/preferences';

export type Lang = 'en' | 'es';
export type LangSetting = 'system' | Lang;

const LANG_KEY = 'taciva-language';

const en = {
  appName: 'Taciva',
  openChats: 'Open chats',
  closeChats: 'Close chats',
  moreOptions: 'More options',

  newChat: 'New chat',
  noChats: 'No saved chats yet.',
  deleteAll: 'Delete all chats',
  storedLocal: 'Stored only on this device.',
  today: 'Today',
  yesterday: 'Yesterday',
  thisWeek: 'This week',
  earlier: 'Earlier',

  menuShare: 'Share chat',
  menuExport: 'Export as file',
  menuSettings: 'Settings',
  menuDelete: 'Delete chat',

  dlTitle: 'One quick download',
  dlBody: 'Taciva uses Gemini Nano, the AI model built into your phone. It needs a one-time download from Google, then it works fully offline.',
  dlButton: 'Download model',
  dlFailed: 'Download failed. Please try again.',
  readyTitle: 'Getting ready…',
  readyBody: "Your device is still preparing its on-device model. This screen will unlock on its own when it's done.",
  unsupportedTitle: 'Apple Intelligence is needed',
  unsupportedBody: 'Taciva runs entirely on Apple Intelligence, the AI built into your device. It works on iPhone 15 Pro, iPhone 15 Pro Max and every iPhone 16 or newer, and on iPads and Macs with an M-series chip.',
  unsupportedHint: 'On a supported device, turn on Apple Intelligence in Settings → Apple Intelligence & Siri. Taciva unlocks on its own once it’s on.',
  iphoneOnlyTitle: 'Taciva is on iPhone for now',
  iphoneOnlyBody: 'Taciva needs on-device AI, which only a few Android phones have so far. It runs on iPhone 15 Pro or newer with Apple Intelligence. Android support will come back as more phones can run it.',
  unsupportedSub: 'You can still read and export your saved chats.',
  readyDialogBody: 'Apple Intelligence is still downloading its models to your device, so Taciva can’t reply just yet.',
  readyHint: 'This usually finishes within a few minutes on Wi-Fi, faster while charging. Taciva unlocks on its own when it’s done.',
  gotIt: 'Got it',

  helloTitle: "What's on your mind?",
  helloBody: 'Private by design. Everything stays on this device, even offline.',
  suggestions: [
    'What can you do?',
    'Explain how rainbows form like I’m five',
    'Give me three ideas for dinner tonight',
    'Write a polite note declining a meeting',
    'Plan a relaxing weekend at home',
  ],

  tryAgain: 'Try again',
  placeholder: 'Message',
  placeholderOff: 'On-device AI unavailable',
  message: 'Message',
  send: 'Send',

  settings: 'Settings',
  responseStyle: 'Response style',
  styleShort: 'Short',
  styleBalanced: 'Balanced',
  styleDetailed: 'Detailed',
  hintShort: 'Quick, to-the-point answers.',
  hintBalanced: 'Clear answers with useful detail.',
  hintDetailed: 'Longer answers with reasoning, examples and context.',
  appearance: 'Appearance',
  themeSystem: 'System',
  themeLight: 'Light',
  themeDark: 'Dark',
  language: 'Language',
  assistantName: 'Assistant name',
  assistantNameHint: 'You can also just tell it in a chat, e.g. “call yourself Nova”.',
  nameSaved: 'Got it, I’m now',
  langSystem: 'System',
  langHint: 'Replies always follow the language you write in.',
  privacy: 'Taciva runs entirely on this device. No account, no servers, no tracking.',

  deleteChatQ: 'Delete this chat?',
  deleteAllQ: 'Delete all chats?',
  cantUndo: "This can't be undone.",
  delete: 'Delete',
  cancel: 'Cancel',
  chatDeleted: 'Chat deleted',
  allDeleted: 'All chats deleted',
  shareFailed: 'Couldn’t share this chat.',
  exportFailed: 'Couldn’t export this chat.',
  shareTitle: 'Share chat',
  exportTitle: 'Export chat',
  exportYou: 'You',
  exportFooter: 'generated on-device with Taciva',

  welcomeTitle: 'Welcome to Taciva',
  welcomeLead: 'A private AI chat that lives entirely on your device.',
  welcomeLlmTitle: 'Your device’s own AI',
  welcomeLlmBody: 'Replies come from the AI model built into your device, not from the cloud.',
  welcomeOfflineTitle: 'Works offline',
  welcomeOfflineBody: 'No internet connection needed, not even a signal.',
  welcomePrivateTitle: 'Stays on this device',
  welcomePrivateBody: 'Chats are stored on your device and are never sent to any server.',
  welcomeContinue: 'Continue',
  setupTitle: 'Make it yours',
  setupLead: 'You can change these any time in Settings.',
  setupStart: 'Start chatting',
  back: 'Back',

  imageMode: 'Create an image',
  imageAlt: 'Image created on this device',
  shareImage: 'Share image',
  savePdf: 'PDF',
  listen: 'Read reply aloud',
  voice: 'Voice',
  voiceAuto: 'Automatic',
  voiceChosen: 'Your chosen voice',
  voiceAutoDetail: 'The best voice on this device',
  voiceNumbered: 'Voice',
  voicePreview: 'Play sample',
  voiceNone: 'No on-device voices are installed for this language.',
  qualityPremium: 'Premium',
  qualityEnhanced: 'Enhanced',
  voiceHintIos: 'Used for Listen. Get more natural voices in Settings → Accessibility → Read & Speak → Voices.',
  voiceHintMac: 'Used for Listen. Get more natural voices in System Settings → Accessibility → Read & Speak.',
  voiceHintAndroid: 'Used for Listen. Download more voices in Settings → Accessibility → Text-to-speech output.',
  voiceBasicTip: 'Only basic voices are installed, which is why reading sounds robotic. A free Premium voice (like Ava or Zoe) sounds far more natural and is picked automatically.',
  voiceHintIosWhere: 'Get one in Settings → Accessibility → Read & Speak → Voices.',
  voiceHintMacWhere: 'Get one in System Settings → Accessibility → Read & Speak → System voice → Manage Voices.',
  voiceHintAndroidWhere: '',
  stopListen: 'Stop reading',
  listenShort: 'Listen',
  stopShort: 'Stop',
  dictate: 'Dictate a message',
  stopDictate: 'Stop dictation',
  dictationDenied: 'To dictate, allow Microphone and Speech Recognition for Taciva in Settings.',
  dictationFailed: 'Voice input couldn’t start. Please try again.',
  saveCsv: 'CSV',
  csvItem: 'Item',
  csvDetail: 'Details',
  csvText: 'Text',
  replyFrom: 'Reply from',
  pdfFooter: 'Created on this device with Taciva',
  saveFailed: 'Couldn’t create the file',
  outputsTitle: 'Images',
  outputsEmpty: 'Images you create in this chat appear here.',
  aiNote: 'Taciva can make mistakes and can’t check facts online. Double-check important information.',
  capabilities:
    'Here’s what I can do, right here on your iPhone and completely offline:\n\n' +
    '- **Answer questions** and explain things simply, from science and history to how-tos.\n' +
    '- **General facts and knowledge.** I can’t look things up online, so I may not know about recent events.\n' +
    '- **Write and edit**: messages, emails, summaries, lists and code.\n' +
    '- **Plan**: meals, trips, workouts or your week.\n' +
    '- **Work with your phone**:\n' +
    '  - Timers: “Set a timer for 10 minutes”\n' +
    '  - Alarms: “Wake me up at 7:30” (“Show my alarms”, “Cancel all my alarms”)\n' +
    '  - Reminders: “Remind me to call the bank tomorrow at 10” or “Add eggs to my shopping list”\n' +
    '  - Calendar: “Add lunch with Ana on Friday at 1 to my calendar”\n' +
    '  - Texts and calls: “Text Ana saying I’m running late” or “Call Mom” (you pick them from your contacts, and you tap Send)\n' +
    '  - Directions: “Take me to the airport” opens Apple Maps\n' +
    '- **Create images** with the image button (Apple’s Image Playground needs an internet connection for this), read replies aloud, and save replies as PDF or CSV.\n\n' +
    'Nothing you write here ever leaves your phone.',
  timerTitle: 'Timer',
  alarmTitle: 'Alarm',
  stop: 'Stop',
  tomorrow: 'tomorrow',
  dayAt: '{day} at {t}',
  timerSet: 'Done. Timer set for {d}; it will ring at {t}.',
  alarmSet: 'Done. Alarm set for {t}.',
  labelNote: '(“{l}”)',
  eventSaved: 'Added “{l}” to your calendar.',
  eventDismissed: 'Okay, nothing was added to your calendar.',
  askDuration: 'How long should the timer be? For example: “Set a timer for 10 minutes”.',
  askTime: 'What time should it ring? For example: “Set an alarm for 7:30 am”.',
  alarmsDenied: 'Taciva isn’t allowed to set alarms. You can allow it for Taciva in the Settings app.',
  actionFailed: 'Couldn’t set that up on this device.',
  cancelFailed: 'Couldn’t cancel it; it’s still set. Try again in a moment.',
  actionCancel: 'Cancel',
  cancelAll: 'Cancel all',
  noAlarms: 'You have no timers or alarms from Taciva coming up.',
  noAlarmAtTime: 'There’s no Taciva alarm at that time. Ask “Show my alarms” to see them.',
  alarmCancelledOne: 'Done. The alarm for {t} is cancelled.',
  alarmsCancelled: 'Done. Cancelled {n} timers and alarms.',
  alarmsList: 'Timers and alarms from Taciva that haven’t rung yet:',
  alarmsListNote: 'They ring just like Clock alarms, but they belong to Taciva, so they don’t appear in the Clock app. Use the buttons below to cancel them.',
  reminderSet: 'Added to Reminders: “{l}”.',
  reminderSetDue: 'Added to Reminders: “{l}”, {t}.',
  askReminder: 'What should I remind you about? For example: “Remind me to call the bank tomorrow at 10”.',
  remindersDenied: 'Taciva isn’t allowed to add reminders. You can allow it for Taciva in the Settings app.',
  messageSent: 'Message sent to {l}.',
  messageNotSent: 'Okay, no message was sent.',
  calling: 'Calling {l}…',
  callNotMade: 'Okay, no call was made.',
  directionsOpened: 'Opening directions to {l} in Apple Maps. Maps uses the internet for this; Taciva itself still sends nothing.',
  actionCancelled: 'Cancelled',
  errImage: 'Couldn’t create that image.',
  errImageUnsupported: 'Image Playground isn’t available right now. Make sure Apple Intelligence is on and you’re connected to the internet.',
  notifChannel: 'Replies',
  notifReadyTitle: 'Your reply is ready',
  notifContinueTitle: 'Open Taciva to continue',
  notifContinueBody: 'Your phone can only finish replies while Taciva is open.',
  notifReturnTitle: 'Return to Taciva to finish your reply',
  notifReturnBody: 'Your phone can only write replies while the app is open. It picks up again when you come back.',
  copy: 'Copy',
  close: 'Close',
  sourceCode: 'Source code',
  copied: 'Copied',
  shareMessage: 'Share',
  errTimeout: 'That took too long. Please try again.',
  errQuota: "You've hit today's on-device AI limit. Try again later.",
  errBusy: 'The model is busy right now. Give it a moment and retry.',
  errNotEnabled: 'Turn on Apple Intelligence in Settings to chat.',
  errGeneric: 'Something went wrong generating a reply. Please try again.',
  /** Fed to the model as the fallback reply language. */
  modelLangName: 'English',
};

type Strings = typeof en;

const es: Strings = {
  appName: 'Taciva',
  openChats: 'Abrir chats',
  closeChats: 'Cerrar chats',
  moreOptions: 'Más opciones',

  newChat: 'Nuevo chat',
  noChats: 'Aún no hay chats guardados.',
  deleteAll: 'Eliminar todos los chats',
  storedLocal: 'Guardado solo en este dispositivo.',
  today: 'Hoy',
  yesterday: 'Ayer',
  thisWeek: 'Esta semana',
  earlier: 'Anteriores',

  menuShare: 'Compartir chat',
  menuExport: 'Exportar como archivo',
  menuSettings: 'Ajustes',
  menuDelete: 'Eliminar chat',

  dlTitle: 'Una descarga rápida',
  dlBody: 'Taciva usa Gemini Nano, el modelo de IA integrado en tu teléfono. Necesita una descarga única de Google y después funciona totalmente sin conexión.',
  dlButton: 'Descargar modelo',
  dlFailed: 'La descarga falló. Inténtalo de nuevo.',
  readyTitle: 'Preparándose…',
  readyBody: 'Tu dispositivo aún está preparando su modelo local. Esta pantalla se desbloqueará sola cuando termine.',
  unsupportedTitle: 'Se necesita Apple Intelligence',
  unsupportedBody: 'Taciva funciona por completo con Apple Intelligence, la IA integrada en tu dispositivo. Funciona en iPhone 15 Pro, iPhone 15 Pro Max y cualquier iPhone 16 o posterior, y en iPad y Mac con chip de la serie M.',
  unsupportedHint: 'En un dispositivo compatible, activa Apple Intelligence en Ajustes → Apple Intelligence y Siri. Taciva se desbloqueará sola cuando esté activado.',
  iphoneOnlyTitle: 'Taciva está en iPhone por ahora',
  iphoneOnlyBody: 'Taciva necesita IA local, y por ahora solo la tienen unos pocos Android. Funciona en iPhone 15 Pro o posterior con Apple Intelligence. Android volverá cuando más teléfonos puedan usarla.',
  unsupportedSub: 'Aún puedes leer y exportar tus chats guardados.',
  readyDialogBody: 'Apple Intelligence todavía está descargando sus modelos en tu dispositivo, así que Taciva aún no puede responder.',
  readyHint: 'Suele terminar en unos minutos con Wi-Fi, y antes si está cargando. Taciva se desbloqueará sola cuando acabe.',
  gotIt: 'Entendido',

  helloTitle: '¿Qué tienes en mente?',
  helloBody: 'Privado por diseño. Todo se queda en este dispositivo, incluso sin conexión.',
  suggestions: [
    '¿Qué puedes hacer?',
    'Explícame cómo se forma el arcoíris como si tuviera cinco años',
    'Dame tres ideas para cenar esta noche',
    'Escribe una nota amable para rechazar una reunión',
    'Planea un fin de semana tranquilo en casa',
  ],

  tryAgain: 'Reintentar',
  placeholder: 'Escribe a',
  placeholderOff: 'IA local no disponible',
  message: 'Mensaje',
  send: 'Enviar',

  settings: 'Ajustes',
  responseStyle: 'Estilo de respuesta',
  styleShort: 'Breve',
  styleBalanced: 'Equilibrado',
  styleDetailed: 'Detallado',
  hintShort: 'Respuestas rápidas y directas.',
  hintBalanced: 'Respuestas claras con detalles útiles.',
  hintDetailed: 'Respuestas más largas, con razonamiento, ejemplos y contexto.',
  appearance: 'Apariencia',
  themeSystem: 'Sistema',
  themeLight: 'Claro',
  themeDark: 'Oscuro',
  language: 'Idioma',
  assistantName: 'Nombre del asistente',
  assistantNameHint: 'También puedes decírselo en un chat, p. ej. “te llamaré Nova”.',
  nameSaved: 'Entendido, ahora me llamo',
  langSystem: 'Sistema',
  langHint: 'Las respuestas siempre siguen el idioma en que escribes.',
  privacy: 'Taciva funciona por completo en este dispositivo. Sin cuenta, sin servidores, sin rastreo.',

  deleteChatQ: '¿Eliminar este chat?',
  deleteAllQ: '¿Eliminar todos los chats?',
  cantUndo: 'Esta acción no se puede deshacer.',
  delete: 'Eliminar',
  cancel: 'Cancelar',
  chatDeleted: 'Chat eliminado',
  allDeleted: 'Todos los chats eliminados',
  shareFailed: 'No se pudo compartir este chat.',
  exportFailed: 'No se pudo exportar este chat.',
  shareTitle: 'Compartir chat',
  exportTitle: 'Exportar chat',
  exportYou: 'Tú',
  exportFooter: 'generado en el dispositivo con Taciva',

  welcomeTitle: 'Bienvenido a Taciva',
  welcomeLead: 'Un chat de IA privado que vive por completo en tu dispositivo.',
  welcomeLlmTitle: 'La IA de tu propio dispositivo',
  welcomeLlmBody: 'Las respuestas vienen del modelo de IA integrado en tu dispositivo, no de la nube.',
  welcomeOfflineTitle: 'Funciona sin conexión',
  welcomeOfflineBody: 'No necesitas internet, ni siquiera cobertura.',
  welcomePrivateTitle: 'Se queda en este dispositivo',
  welcomePrivateBody: 'Los chats se guardan en tu dispositivo y nunca se envían a ningún servidor.',
  welcomeContinue: 'Continuar',
  setupTitle: 'Hazlo tuyo',
  setupLead: 'Puedes cambiarlo cuando quieras en Ajustes.',
  setupStart: 'Empezar a chatear',
  back: 'Atrás',

  imageMode: 'Crear una imagen',
  imageAlt: 'Imagen creada en este dispositivo',
  shareImage: 'Compartir imagen',
  savePdf: 'PDF',
  listen: 'Leer la respuesta en voz alta',
  voice: 'Voz',
  voiceAuto: 'Automática',
  voiceChosen: 'La voz que elegiste',
  voiceAutoDetail: 'La mejor voz de este dispositivo',
  voiceNumbered: 'Voz',
  voicePreview: 'Reproducir muestra',
  voiceNone: 'No hay voces locales instaladas para este idioma.',
  qualityPremium: 'Premium',
  qualityEnhanced: 'Mejorada',
  voiceHintIos: 'Se usa para Escuchar. Consigue voces más naturales en Ajustes → Accesibilidad → Leer y hablar → Voces.',
  voiceHintMac: 'Se usa para Escuchar. Consigue voces más naturales en Ajustes del Sistema → Accesibilidad → Leer y hablar.',
  voiceHintAndroid: 'Se usa para Escuchar. Descarga más voces en Ajustes → Accesibilidad → Salida de texto a voz.',
  voiceBasicTip: 'Solo hay voces básicas instaladas; por eso la lectura suena robótica. Una voz Premium gratuita (como Mónica o Paulina) suena mucho más natural y se elige automáticamente.',
  voiceHintIosWhere: 'Descárgala en Ajustes → Accesibilidad → Leer y hablar → Voces.',
  voiceHintMacWhere: 'Descárgala en Ajustes del Sistema → Accesibilidad → Leer y hablar → Voz del sistema → Gestionar voces.',
  voiceHintAndroidWhere: '',
  stopListen: 'Detener lectura',
  listenShort: 'Escuchar',
  stopShort: 'Detener',
  dictate: 'Dictar un mensaje',
  stopDictate: 'Detener dictado',
  dictationDenied: 'Para dictar, permite el Micrófono y el Reconocimiento de voz para Taciva en Ajustes.',
  dictationFailed: 'No se pudo iniciar la entrada de voz. Inténtalo de nuevo.',
  saveCsv: 'CSV',
  csvItem: 'Elemento',
  csvDetail: 'Detalles',
  csvText: 'Texto',
  replyFrom: 'Respuesta de',
  pdfFooter: 'Creado en este dispositivo con Taciva',
  saveFailed: 'No se pudo crear el archivo',
  outputsTitle: 'Imágenes',
  outputsEmpty: 'Las imágenes que crees en este chat aparecerán aquí.',
  aiNote: 'Taciva puede equivocarse y no puede comprobar datos en internet. Verifica la información importante.',
  capabilities:
    'Esto es lo que puedo hacer, aquí en tu iPhone y totalmente sin conexión:\n\n' +
    '- **Responder preguntas** y explicar las cosas de forma sencilla, desde ciencia e historia hasta guías prácticas.\n' +
    '- **Datos y cultura general.** No puedo buscar en internet, así que puede que no sepa de acontecimientos recientes.\n' +
    '- **Escribir y editar**: mensajes, correos, resúmenes, listas y código.\n' +
    '- **Planificar**: comidas, viajes, entrenamientos o tu semana.\n' +
    '- **Usar tu teléfono**:\n' +
    '  - Temporizadores: “Pon un temporizador de 10 minutos”\n' +
    '  - Alarmas: “Despiértame a las 7:30” (“Muéstrame mis alarmas”, “Cancela todas mis alarmas”)\n' +
    '  - Recordatorios: “Recuérdame llamar al banco mañana a las 10” o “Agrega huevos a mi lista de compras”\n' +
    '  - Calendario: “Agrega una cita con el dentista el lunes a las 10 a mi calendario”\n' +
    '  - Mensajes y llamadas: “Mándale un mensaje a Ana diciendo que llego tarde” o “Llama a mamá” (eliges el contacto y tú tocas Enviar)\n' +
    '  - Direcciones: “Llévame al aeropuerto” abre Apple Maps\n' +
    '- **Crear imágenes** con el botón de imagen (Image Playground de Apple necesita conexión a internet para esto), leer las respuestas en voz alta y guardarlas como PDF o CSV.\n\n' +
    'Nada de lo que escribes aquí sale de tu teléfono.',
  timerTitle: 'Temporizador',
  alarmTitle: 'Alarma',
  stop: 'Detener',
  tomorrow: 'mañana',
  dayAt: '{day} a las {t}',
  timerSet: 'Listo. Temporizador de {d}; sonará a las {t}.',
  alarmSet: 'Listo. Alarma puesta para {t}.',
  labelNote: '(«{l}»)',
  eventSaved: 'Agregué «{l}» a tu calendario.',
  eventDismissed: 'De acuerdo, no se agregó nada a tu calendario.',
  askDuration: '¿De cuánto tiempo quieres el temporizador? Por ejemplo: «Pon un temporizador de 10 minutos».',
  askTime: '¿A qué hora debe sonar? Por ejemplo: «Pon una alarma a las 7:30».',
  alarmsDenied: 'Taciva no tiene permiso para poner alarmas. Puedes permitirlo para Taciva en la app Ajustes.',
  actionFailed: 'No se pudo configurar en este dispositivo.',
  cancelFailed: 'No se pudo cancelar; sigue puesta. Inténtalo de nuevo en un momento.',
  actionCancel: 'Cancelar',
  cancelAll: 'Cancelar todas',
  noAlarms: 'No tienes temporizadores ni alarmas de Taciva pendientes.',
  noAlarmAtTime: 'No hay ninguna alarma de Taciva a esa hora. Pide «Muéstrame mis alarmas» para verlas.',
  alarmCancelledOne: 'Listo. Cancelé la alarma de {t}.',
  alarmsCancelled: 'Listo. Cancelé {n} temporizadores y alarmas.',
  alarmsList: 'Temporizadores y alarmas de Taciva que aún no han sonado:',
  alarmsListNote: 'Suenan igual que las alarmas del Reloj, pero pertenecen a Taciva, así que no aparecen en la app Reloj. Usa los botones de abajo para cancelarlas.',
  reminderSet: 'Agregado a Recordatorios: «{l}».',
  reminderSetDue: 'Agregado a Recordatorios: «{l}», {t}.',
  askReminder: '¿Qué quieres que te recuerde? Por ejemplo: «Recuérdame llamar al banco mañana a las 10».',
  remindersDenied: 'Taciva no tiene permiso para agregar recordatorios. Puedes permitirlo para Taciva en la app Ajustes.',
  messageSent: 'Mensaje enviado a {l}.',
  messageNotSent: 'De acuerdo, no se envió ningún mensaje.',
  calling: 'Llamando a {l}…',
  callNotMade: 'De acuerdo, no se hizo ninguna llamada.',
  directionsOpened: 'Abriendo cómo llegar a {l} en Apple Maps. Maps usa internet para esto; Taciva sigue sin enviar nada.',
  actionCancelled: 'Cancelado',
  errImage: 'No se pudo crear esa imagen.',
  errImageUnsupported: 'Image Playground no está disponible ahora. Asegúrate de que Apple Intelligence esté activado y de tener conexión a internet.',
  notifChannel: 'Respuestas',
  notifReadyTitle: 'Tu respuesta está lista',
  notifContinueTitle: 'Abre Taciva para continuar',
  notifContinueBody: 'Tu teléfono solo puede terminar respuestas con Taciva abierta.',
  notifReturnTitle: 'Vuelve a Taciva para terminar tu respuesta',
  notifReturnBody: 'Tu teléfono solo puede escribir respuestas con la app abierta. Continuará cuando vuelvas.',
  copy: 'Copiar',
  close: 'Cerrar',
  sourceCode: 'Código fuente',
  copied: 'Copiado',
  shareMessage: 'Compartir',
  errTimeout: 'Tardó demasiado. Inténtalo de nuevo.',
  errQuota: 'Has alcanzado el límite diario de IA local. Inténtalo más tarde.',
  errBusy: 'El modelo está ocupado. Espera un momento y reintenta.',
  errNotEnabled: 'Activa Apple Intelligence en Ajustes para chatear.',
  errGeneric: 'Algo salió mal al generar la respuesta. Inténtalo de nuevo.',
  modelLangName: 'Spanish',
};

const DICTS: Record<Lang, Strings> = { en, es };

export type StringKey = { [K in keyof Strings]: Strings[K] extends string ? K : never }[keyof Strings];

@Injectable({ providedIn: 'root' })
export class I18nService {
  readonly setting = signal<LangSetting>('system');
  readonly lang = computed<Lang>(() => {
    const s = this.setting();
    if (s !== 'system') return s;
    return (navigator.language || 'en').toLowerCase().startsWith('es') ? 'es' : 'en';
  });
  readonly strings = computed(() => DICTS[this.lang()]);
  private hydrated = false;

  constructor() {
    this.hydrate();
    effect(() => {
      document.documentElement.lang = this.lang();
      if (this.hydrated) void Preferences.set({ key: LANG_KEY, value: this.setting() });
    });
  }

  t(key: StringKey): string {
    return this.strings()[key];
  }

  private async hydrate(): Promise<void> {
    try {
      const { value } = await Preferences.get({ key: LANG_KEY });
      if (value === 'system' || value === 'en' || value === 'es') this.setting.set(value);
    } catch {
      /* ignore */
    } finally {
      this.hydrated = true;
    }
  }
}
