/** Recognises commands Taciva carries out on the phone: timers, alarms,
 *  reminders, calendar events, texting or calling someone, and directions
 *  ("set a timer for 10 minutes", "despiértame a las 7", "remind me to buy
 *  milk", "text Ana saying I'm late", "llévame al aeropuerto").
 *
 *  Deliberately strict: only commands count, not questions about the topic
 *  ("how do alarms work?"). Everything is parsed here, with no model
 *  involved; only an event or reminder whose day and time `parseEvent` can't
 *  read goes to the model (llm.extractEvent). */

export type ActionKind = 'timer' | 'alarm' | 'event' | 'reminder' | 'message' | 'call' | 'directions' | 'listAlarms' | 'cancelAlarms';

export interface TimerRequest { kind: 'timer'; seconds: number | null; label: string | null }
export interface AlarmRequest { kind: 'alarm'; at: Date | null; label: string | null }
export interface EventRequest { kind: 'event'; text: string }
/** `due`: a time parsed here; `needsDate`: it names a day the model must read ("on Friday"). */
export interface ReminderRequest { kind: 'reminder'; title: string | null; due: Date | null; needsDate: boolean; text: string }
/** `to`: a name ("mom") or a phone number; null = let the user pick. */
export interface MessageRequest { kind: 'message'; to: string | null; body: string }
export interface CallRequest { kind: 'call'; to: string | null }
export interface DirectionsRequest { kind: 'directions'; place: string }
export interface ListAlarmsRequest { kind: 'listAlarms' }
/** `at`: only the alarm(s) at this time of day; null = all of them. */
export interface CancelAlarmsRequest {
  kind: 'cancelAlarms';
  /** `either`: no am/pm was given, so 7:30 matches 7:30 and 19:30. */
  at: { hour: number; minute: number; either: boolean } | null;
}
export type ActionRequest =
  | TimerRequest | AlarmRequest | EventRequest | ReminderRequest | MessageRequest | CallRequest | DirectionsRequest
  | ListAlarmsRequest | CancelAlarmsRequest;

const MAX_LEN = 220;

// Questions about the topic, not commands.
const QUESTION_RE =
  /^\s*(how|what|why|when|where|which|who|can you explain|is it|are|do|does|should|cómo|como|qué|que es|por ?qué|cuándo|cuál|dónde|quién|debo|es mejor)\b/i;
// "Can you / could you / please" in front of a command is still a command.
const POLITE_RE =
  /^\s*(hey|ok(ay)?|oye|vale)?[,\s]*(can you|could you|would you|will you|please|pls|puedes|podrías|me puedes|por favor)\s+/i;

const TIMER_RE = new RegExp(
  [
    String.raw`\b(set|start|put|make|create|run|begin)\b.{0,40}\btimer\b`,
    String.raw`^\s*(a\s+|an\s+)?[\w.,]+\s*[-\s]?(second|sec|minute|min|hour|hr)s?\s+timer\b`,
    String.raw`^\s*timer\b`,
    String.raw`\b(remind me|ping me)\b.{0,40}\bin\s+(a|an|half|\d)`,
    String.raw`\b(pon|ponme|ponle|configura|activa|inicia|empieza|crea|programa)\b.{0,40}\b(temporizador|timer|cronómetro|cronometro)\b`,
    String.raw`^\s*(temporizador|cronómetro|cronometro)\b`,
    String.raw`\b(recuérdame|recuerdame|avísame|avisame)\b.{0,40}\ben\s+(un|una|media|\d)`,
  ].join('|'),
  'i',
);

const ALARM_RE = new RegExp(
  [
    String.raw`\b(set|create|make|put|add|schedule)\b.{0,40}\balarm\b`,
    String.raw`^\s*alarm\b`,
    String.raw`\bwake me( up)?\b`,
    String.raw`\b(pon|ponme|programa|configura|crea|activa|agrega|añade)\b.{0,40}\balarma\b`,
    String.raw`^\s*alarma\b`,
    String.raw`\b(despiértame|despiertame|levántame|levantame)\b`,
  ].join('|'),
  'i',
);

const REMINDER_RE = new RegExp(
  [
    String.raw`^\s*(remind me|ping me)\b`,
    String.raw`\b(create|make|set|add)\b.{0,20}\breminder\b`,
    String.raw`\badd\b.{1,80}\bto my (reminders|to-?do( list)?|todo( list)?|shopping list|grocery list|list)\b`,
    String.raw`^\s*(recuérdame|recuerdame)\b`,
    String.raw`\b(crea|pon|ponme|agrega|añade)\b.{0,20}\brecordatorio\b`,
    String.raw`\b(agrega|añade|apunta|anota)\b.{1,80}\b(a|en) (mis recordatorios|mi lista( de (compras|la compra|pendientes|tareas))?|mis pendientes)\b`,
  ].join('|'),
  'i',
);

const EVENT_RE = new RegExp(
  [
    String.raw`\b(add|put|create|schedule|save|make|book|set up)\b.{0,80}\b(calendar|event|meeting|appointment)\b`,
    String.raw`\bto my calendar\b`,
    String.raw`^\s*schedule\b`,
    String.raw`\b(agrega|agregar|añade|añadir|agenda|agendar|crea|crear|pon|programa|programar|guarda|apunta|anota)\b.{0,80}\b(calendario|evento|reunión|reunion|cita)\b`,
    String.raw`\b(a|en) mi calendario\b`,
    String.raw`^\s*agenda(me)?\b`,
  ].join('|'),
  'i',
);

// "show my alarms", "what timers do I have", "¿qué alarmas tengo?"
const LIST_ALARMS_RE =
  /^\s*(?:(?:show|list|see|check)(?: me)?\s+(?:all\s+)?(?:my|the)\s+(?:alarms?|timers?)(?:\s+and\s+(?:alarms?|timers?))?|(?:what|which|do i have(?: any)?)\s+(?:alarms?|timers?)(?:\s+(?:do i have|are set|have i set|did you set|are on))?|(?:my|any)\s+(?:alarms?|timers?)|(?:muéstrame|muestrame|enséñame|ver)\s+(?:mis|las)\s+(?:alarmas|temporizadores)|(?:qué|que|cuáles|cuales)\s+(?:alarmas|temporizadores)\s+(?:tengo|hay|pusiste)|mis\s+(?:alarmas|temporizadores))\s*[?.!]*\s*$/i;

// Loose fallback, checked after cancel: "sow me my alarms" (typos), "where are my alarms",
// "alarms I have", "mis alarmas por favor" — mentions their alarms and asks for nothing else.
const LIST_ALARMS_LOOSE_RE =
  /^\s*(?!(?:set|add|make|create|put|schedule|start|i|i'm|yo|pon|ponme|programa|crea|agrega|añade)\b)(?:[\p{L}']{1,12}\s+){0,4}(?:my|mis|the|las)\s+(?:alarms?|timers?|alarmas|temporizadores)(?:\s+(?:and|y)\s+(?:my\s+|mis\s+)?(?:alarms?|timers?|alarmas|temporizadores))?(?:\s+(?:please|pls|por favor|i have|do i have|que tengo|tengo|set|are|for me))*\s*[?.!]*\s*$/iu;

// "cancel all my alarms", "turn off the 7:30 alarm", "borra mis alarmas"
const CANCEL_ALARMS_RE =
  /^\s*(?:cancel|delete|remove|clear|turn off|stop|disable|get rid of|cancela|cancelar|elimina|eliminar|borra|borrar|quita|quitar|apaga|apagar|desactiva|desactivar)\s+(?:all\s+(?:of\s+)?|todas?\s+)?(?:my|the|mis|las|los|la|el|mi)?\s*(?:\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?\s+)?(?:alarms?|timers?|alarmas?|temporizador(?:es)?)\b(.*)$/i;
// "cancel all of them", "cancel them", "cancélalas" — only right after alarms were listed or set.
const CANCEL_THEM_RE =
  /^\s*(?:cancel|delete|remove|clear|turn off|stop)\s+(?:all\s+of\s+them|them\s+all|them|all|those|these|everything)|^\s*(?:cancélalas|cancelalas|cancélalos|cancelalos|bórralas|borralas|elimínalas|eliminalas|quítalas|quitalas)(?:\s+todas)?|^\s*(?:cancela|borra|elimina|quita)\s+(?:todas|todo|todos)\b/i;

// "text mom saying …", "send a message to Ana: …", "mándale un mensaje a Ana diciendo …"
const MESSAGE_RE =
  /^\s*(?:(?:send\s+)?(?:a\s+)?(?:text|message|sms|imessage)(?:\s+to)?|send\s+(?:a\s+)?(?:text|message)\s+to|write\s+to|(?:envía|envia|envíale|enviale|manda|mándale|mandale)(?:\s+(?:un|el))?\s+(?:mensaje|texto|sms)\s+a|escríbele\s+a|escribele\s+a|escríbe(?:le)?\s+un\s+mensaje\s+a)\s+(.{1,40}?)(?:\s*[:,]\s*|\s+(?:saying|that|to say|telling (?:him|her|them)|diciendo|diciéndole|diciendole|que|para decir(?:le)?)\s+)(.+)$/i;
const MESSAGE_NO_BODY_RE =
  /^\s*(?:(?:send\s+)?(?:a\s+)?(?:text|message)(?:\s+to)?|send\s+(?:a\s+)?(?:text|message)\s+to|(?:envía|envia|envíale|enviale|manda|mándale|mandale)(?:\s+un)?\s+(?:mensaje|texto)\s+a|escríbele\s+a|escribele\s+a)\s+(.{1,40})$/i;
// "call mom", "llama a Ana" — not "call me Nova" / "call yourself …" (renaming).
const CALL_RE =
  /^\s*(?:call|phone|ring|dial|facetime|llama\s+a|llámale\s+a|llamale\s+a|marca\s+a|marcale\s+a|márcale\s+a|llamar\s+a)\s+(?!me\b|yourself\b|you\b|it\b|te\b)(.{1,40}?)\s*[.!]?\s*$/i;
// "directions to …", "take me to …", "navigate to …", "llévame a …", "cómo llego a …"
const DIRECTIONS_RE =
  /^\s*(?:(?:get|give me|show me|find)?\s*directions\s+to|navigate\s+to|take me\s+to|drive me\s+to|route\s+to|(?:dame\s+|muéstrame\s+)?(?:direcciones|indicaciones|la ruta|ruta)\s+(?:a|al|hasta|para ir a)|llévame\s+(?:a|al|hasta)|llevame\s+(?:a|al|hasta)|navega\s+(?:a|al|hasta)|cómo\s+llego\s+(?:a|al)|como\s+llego\s+(?:a|al))\s+(.{2,80}?)\s*[?.!]?\s*$/i;

/** The action a message asks for, or null for an ordinary chat message. */
export function detectAction(text: string, now = new Date(), alarmsInView = false): ActionRequest | null {
  const t = text.trim();
  if (!t || t.length > MAX_LEN) return null;
  const cmd = t.replace(POLITE_RE, '').replace(/^¿\s*/, '');

  // Before the question check: "¿cómo llego al aeropuerto?" asks for directions.
  if (LIST_ALARMS_RE.test(cmd)) return { kind: 'listAlarms' };
  const cancel = cmd.match(CANCEL_ALARMS_RE);
  if (cancel || (alarmsInView && CANCEL_THEM_RE.test(cmd))) {
    const clock = parseClock(cmd, now);
    const either = !/\b(am|pm|a\.m\.|p\.m\.|noon|midnight|mediodía|medianoche)\b|\b(1[3-9]|2[0-3])[:.h]\d{2}|(de la|por la) (mañana|tarde|noche)/i.test(cmd);
    return { kind: 'cancelAlarms', at: clock ? { hour: clock.getHours(), minute: clock.getMinutes(), either } : null };
  }
  if (LIST_ALARMS_LOOSE_RE.test(cmd) && !/\d/.test(cmd)) return { kind: 'listAlarms' };
  const dir = cmd.match(DIRECTIONS_RE);
  if (dir) return { kind: 'directions', place: tidy(dir[1]) };
  if (cmd === t && QUESTION_RE.test(t)) return null;

  const msg = cmd.match(MESSAGE_RE);
  if (msg) return { kind: 'message', to: recipient(msg[1]), body: tidy(msg[2], false).replace(/^que\s+/i, '') };
  const sendX = cmd.match(/^\s*send\s+(.{1,30}?)\s+an?\s+(?:text|message)(?:\s*[:,]\s*|\s+(?:saying|that|to say)\s+)(.+)$/i);
  if (sendX) return { kind: 'message', to: recipient(sendX[1]), body: tidy(sendX[2], false) };
  const msgOnly = cmd.match(MESSAGE_NO_BODY_RE);
  if (msgOnly) {
    // "text mom I'm running late": the name is the first word (or "my …"), the rest is the text.
    const words = msgOnly[1].trim().split(/\s+/);
    if (words.length <= 2) return { kind: 'message', to: recipient(msgOnly[1]), body: '' };
    const n = /^(my|mi)$/i.test(words[0]) ? 2 : 1;
    return { kind: 'message', to: recipient(words.slice(0, n).join(' ')), body: words.slice(n).join(' ') };
  }
  const call = cmd.match(CALL_RE);
  if (call && call[1].split(/\s+/).length <= 4) return { kind: 'call', to: recipient(call[1]) };

  // Events first: "schedule a meeting at 3" mentions a time but isn't an alarm.
  if (EVENT_RE.test(cmd) && !/\b(alarm|alarma|timer|temporizador|reminder|recordatorio)\b/i.test(cmd)) return { kind: 'event', text: t };
  // "Remind me in 20 minutes …" rings, so it's a timer; other reminders go to Reminders.
  if (TIMER_RE.test(cmd)) {
    const seconds = parseDuration(cmd);
    if (seconds || !REMINDER_RE.test(cmd)) return { kind: 'timer', seconds, label: parseLabel(cmd) };
  }
  if (REMINDER_RE.test(cmd)) return parseReminder(cmd, now);
  if (ALARM_RE.test(cmd)) {
    // "Alarm for 2 minutes (from now)", "wake me in 8 hours": a length of
    // time, not a time of day — unless a clock time is also given.
    const seconds = parseDuration(cmd);
    const clock = /\b\d{1,2}[:.]\d{2}\b|\b\d{1,2}\s*(am|pm|a\.m\.|p\.m\.)|\b(at|a las?)\s+\d/i.test(cmd);
    const at = seconds && !clock ? new Date(now.getTime() + seconds * 1000) : parseClock(cmd, now);
    return { kind: 'alarm', at, label: parseLabel(cmd) };
  }
  return null;
}

/** "my mom" → "mom"; a phone number stays as typed. */
function recipient(raw: string): string | null {
  const r = raw.trim().replace(/^(my|mi|a|al)\s+/i, '').replace(/[.,!?:;]+$/, '').trim();
  return r || null;
}

function tidy(s: string, stripEnd = true): string {
  const t = s.trim().replace(/^["“«']|["”»']$/g, '');
  return stripEnd ? t.replace(/[.!?]+$/, '').trim() : t;
}

// ── Reminders ───────────────────────────────────────────────────

const DAY_WORDS =
  /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|next week|this weekend|on the \d+|lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo|la próxima semana|la proxima semana|este fin de semana|el \d+ de)\b|\b\d{1,2}\/\d{1,2}\b/i;
const HAS_TIME = /\b(at|a las?|by)\s+\d|\b\d{1,2}(:\d{2})?\s*(am|pm|a\.m\.|p\.m\.)|\b(noon|midnight|tonight|mediodía|mediodia|medianoche|esta noche)\b/i;

/** "remind me to call mom at 5" → title "Call mom", due today 17:00;
 *  "add milk to my shopping list" → "Milk", no due date. */
export function parseReminder(text: string, now = new Date()): ReminderRequest {
  let title = text.trim().replace(/[.!?]+$/, '');
  const added = title.match(/\b(?:add|agrega|añade|apunta|anota)\s+(.+?)\s+(?:to|a|en)\s+(?:my|mis|mi)\s+\S.*$/i);
  if (added) title = added[1];
  else {
    title = title
      .replace(/^\s*(?:remind me|ping me|recuérdame|recuerdame)\s*(?:(?:to|that|about|que|de)\b)?\s*/i, '')
      .replace(/^\s*(?:create|make|set|add|crea|pon|ponme|agrega|añade)\s+(?:a|an|un)?\s*(?:reminder|recordatorio)\s*(?:to|for|that|para|de|que)?\s*/i, '');
  }
  // Drop the when-part wherever it sits.
  title = title
    .replace(/\s*\b(?:at|by|a las?|para las?)\s+\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)?(?:\s+(?:de la|por la)\s+(?:mañana|tarde|noche))?/gi, ' ')
    .replace(/\s*\b(?:tomorrow|tonight|today|this (?:morning|afternoon|evening)|in the (?:morning|afternoon|evening)|mañana|esta noche|hoy|esta tarde|noon|at noon|mediodía|al mediodía)\b/gi, ' ')
    .replace(/\s*\b(?:on|el|this|next|este|el próximo|el proximo)?\s*(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|lunes|martes|miércoles|miercoles|jueves|viernes|sábado|sabado|domingo)\b/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/^(to|que|de)\s+/i, '');
  const needsDate = DAY_WORDS.test(text);
  let due: Date | null = null;
  if (!needsDate) {
    if (HAS_TIME.test(text)) due = parseClock(text, now);
    else if (/\btomorrow\b|(?<!de la |por la )\bmañana\b/i.test(text)) {
      due = new Date(now);
      due.setDate(due.getDate() + 1);
      due.setHours(9, 0, 0, 0);
    }
  }
  return {
    kind: 'reminder',
    title: title ? title[0].toUpperCase() + title.slice(1, 80) : null,
    due,
    needsDate,
    text,
  };
}

/** "What can you do?" and the like: answered with a fixed list of what
 *  Taciva can do, so the answer is always complete and correct. */
export function isCapabilitiesQuestion(text: string): boolean {
  return /^\s*[¿¡]?\s*(what (else )?can you do|what are you (able to do|capable of|good at)|what can i (do|ask)( with you| you)?|what do you do|what are your (features|capabilities)|help|qué puedes hacer|que puedes hacer|qué más puedes hacer|qué sabes hacer|que sabes hacer|en qué me puedes ayudar|en que me puedes ayudar|qué haces|ayuda)\s*[?!.]*\s*$/i.test(text);
}

// ── Durations ───────────────────────────────────────────────────

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, fifty: 50, sixty: 60, ninety: 90,
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
  once: 11, doce: 12, quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, noventa: 90,
};

const UNIT_SECONDS: [RegExp, number][] = [
  [/^(s|sec|secs|second|seconds|seg|segs|segundo|segundos)$/i, 1],
  [/^(m|min|mins|minute|minutes|minuto|minutos)$/i, 60],
  [/^(h|hr|hrs|hour|hours|hora|horas)$/i, 3600],
];

/** "1 hour 30 minutes", "half an hour", "media hora", "10 min" → seconds. */
export function parseDuration(text: string): number | null {
  let t = text.toLowerCase();
  let total = 0;
  // Counted here, then removed so the loop doesn't count "an hour" again.
  const phrases: [RegExp, number][] = [
    [/\b(an|one|1) hour and a half\b|\b(una|1) hora y media\b/g, 5400],
    [/\bhalf an hour\b|\bmedia hora\b/g, 1800],
  ];
  for (const [re, secs] of phrases) {
    t = t.replace(re, () => { total += secs; return ' '; });
  }
  const re = /(\d+(?:[.,]\d+)?|[a-zñ-]+)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|segundos?|segs?|minutos?|horas?|s|m|h)\b/g;
  for (const match of t.matchAll(re)) {
    const [, n, unit] = match;
    const value = /\d/.test(n) ? parseFloat(n.replace(',', '.')) : NUMBER_WORDS[n];
    const per = UNIT_SECONDS.find(([u]) => u.test(unit))?.[1];
    if (value === undefined || per === undefined) continue;
    total += value * per;
  }
  return total > 0 && total <= 24 * 3600 ? Math.round(total) : null;
}

// ── Clock times ─────────────────────────────────────────────────

/** "7", "7:30", "7.30pm", "19:00", "noon", "a las 7 de la tarde" → the next
 *  time that matches, today or tomorrow. A bare "7" is whichever of 7:00
 *  and 19:00 comes first ("wake me at 7" at night → 7 am). */
export function parseClock(text: string, now = new Date()): Date | null {
  const t = text.toLowerCase();
  let hour: number | null = null;
  let minute = 0;
  let meridiem: 'am' | 'pm' | null = null;

  if (/\b(noon|midday|mediodía|mediodia)\b/.test(t)) hour = 12;
  else if (/\b(midnight|medianoche)\b/.test(t)) hour = 0;
  else {
    // Prefer a number right after "at / for / a las", else any clock-like number.
    const m =
      t.match(/\b(?:at|for|by|a las|a la|para las|para la|de las|de la)\s+(\d{1,2})(?:[:.h](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?/) ??
      t.match(/\b(\d{1,2})(?:[:.](\d{2}))\s*(a\.?\s?m\.?|p\.?\s?m\.?)?/) ??
      t.match(/\b(\d{1,2})\s*(a\.?\s?m\.?|p\.?\s?m\.?)(?=\s|$|[,.!?])/);
    if (m) {
      hour = parseInt(m[1], 10);
      // The third pattern has no minutes group.
      if (m.length === 4) {
        minute = m[2] ? parseInt(m[2], 10) : 0;
        meridiem = m[3] ? (m[3].startsWith('p') ? 'pm' : 'am') : null;
      } else {
        meridiem = m[2].startsWith('p') ? 'pm' : 'am';
      }
    }
  }
  if (hour === null || hour > 23 || minute > 59) return null;

  if (!meridiem) {
    if (/\b(de la|por la) (tarde|noche)\b|\b(tonight|this evening|in the evening|in the afternoon)\b/.test(t)) meridiem = 'pm';
    else if (/\b(de la|por la) (mañana|madrugada)\b|\bin the morning\b/.test(t)) meridiem = 'am';
    // Being woken up is a morning thing unless they said otherwise.
    else if (/\bwake me\b|\b(despiértame|despiertame|levántame|levantame)\b/.test(t) && hour >= 1 && hour <= 11) meridiem = 'am';
  }
  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;

  const tomorrow = /\btomorrow\b/.test(t) || /(?<!de la |por la )\bmañana\b/.test(t);
  const candidates: Date[] = [];
  for (const dayOffset of [0, 1, 2]) {
    const hours = meridiem || hour > 12 || hour === 0 ? [hour] : [hour === 12 ? 12 : hour, hour === 12 ? 0 : hour + 12];
    for (const h of hours) {
      const d = new Date(now);
      d.setDate(d.getDate() + dayOffset);
      d.setHours(h, minute, 0, 0);
      candidates.push(d);
    }
  }
  const startOfTomorrow = new Date(now);
  startOfTomorrow.setHours(24, 0, 0, 0);
  const pick = candidates
    .filter(d => d.getTime() > now.getTime() + 30_000 && (!tomorrow || d >= startOfTomorrow))
    .sort((a, b) => a.getTime() - b.getTime())[0];
  return pick ?? null;
}

// ── Labels ──────────────────────────────────────────────────────

/** "remind me in 10 minutes to check the oven" → "Check the oven";
 *  "pasta timer" → "Pasta". */
export function parseLabel(text: string): string | null {
  const t = text.trim().replace(/[.!?]+$/, '');
  const m =
    t.match(/\b(?:to|for)\s+((?!\d|a\s+\d|an?\s+(hour|minute)|half|noon|midnight|tomorrow|tonight)[a-z][^,]{2,60})$/i) ??
    t.match(/\b(?:para|que)\s+((?!las?\s+\d|\d|un[ao]?\s|media|mañana|mediodía)[a-zñáéíóú][^,]{2,60})$/i) ??
    t.match(/\b(?:called|named|labeled|llamad[ao])\s+["“]?([^"”,]{2,40})/i) ??
    t.match(/\b(?:recuérdame|recuerdame|avísame|avisame)\b.*?\b(?:segundos?|minutos?|horas?|hora y media|media hora|a las? \d{1,2}(?:[:.]\d{2})?(?:\s*(?:de la|por la) (?:mañana|tarde|noche))?)\s+(?:que\s+|de\s+)?([a-zñáéíóú][^,]{2,60})$/i);
  let label = m?.[1]?.trim() ?? null;
  if (!label) {
    const pre = t.match(/^(?:set\s+)?(?:an?\s+)?([a-z]{3,20})\s+timer\b/i)?.[1];
    if (pre && !/^(the|my|new|quick|\d+|second|minute|hour|one|two|three|five|ten)$/i.test(pre)) label = pre;
  }
  if (!label) return null;
  // Drop a trailing time the label regex can swallow ("call mom at 5").
  label = label.replace(/\s+(at|a las|in|en)\s+.*$/i, '').trim();
  return label ? label[0].toUpperCase() + label.slice(1) : null;
}

/** "10 min", "1 h 30 min", "45 s" for messages. */
export function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const parts: string[] = [];
  if (h) parts.push(`${h} h`);
  if (m) parts.push(`${m} min`);
  if (s) parts.push(`${s} s`);
  return parts.join(' ');
}

// ── Event dates ─────────────────────────────────────────────────

const WEEKDAYS: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  domingo: 0, lunes: 1, martes: 2, miércoles: 3, miercoles: 3, jueves: 4, viernes: 5, sábado: 6, sabado: 6,
};
const MONTHS: Record<string, number> = {
  january: 0, february: 1, march: 2, april: 3, may: 4, june: 5, july: 6, august: 7, september: 8, october: 9, november: 10, december: 11,
  jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
  enero: 0, febrero: 1, marzo: 2, abril: 3, mayo: 4, junio: 5, julio: 6, agosto: 7, septiembre: 8, setiembre: 8, octubre: 9, noviembre: 10, diciembre: 11,
};
const WEEKDAY_RE = new RegExp(String.raw`\b(?:(?:on|this|next|coming|el|este|el próximo|el proximo|próximo|proximo)\s+)*(${Object.keys(WEEKDAYS).join('|')})(?:\s+(?:que viene|próximo|proximo))?\b`, 'i');
const MONTH_NAMES = Object.keys(MONTHS).join('|');
// "December 20", "Dec 20th", "on the 20th of December", "20 de diciembre", "el 20"
const MONTH_DAY_RE = new RegExp(String.raw`\b(?:on\s+)?(${MONTH_NAMES})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b`, 'i');
const DAY_MONTH_RE = new RegExp(String.raw`\b(?:on\s+)?(?:the\s+|el\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+|de\s+)?(${MONTH_NAMES})\b`, 'i');
const DAY_ONLY_RE = /\b(?:on the|el día|el dia|el)\s+(\d{1,2})(?:st|nd|rd|th)?\b(?!\s*(?:[:.]\d|am|pm|a\.m|p\.m|de la|h\b))/i;
// "at 1", "at 1:30 pm", "1pm", "13:00", "a la 1", "a las 3 de la tarde", "noon"
const EVENT_TIME_RE =
  /\b(?:at|from|a las?|de las?|desde las?)\s+(\d{1,2})(?:[:.h](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?|\b(\d{1,2})[:.](\d{2})\s*(a\.?\s?m\.?|p\.?\s?m\.?)?|\b(\d{1,2})\s*(a\.?\s?m\.?|p\.?\s?m\.?)(?=\s|$|[,.!?])|\b(?:at\s+|al\s+|a\s+)?(noon|midday|mediodía|mediodia|midnight|medianoche)\b/i;
const EVENT_DURATION_RE =
  /\bfor\s+((?:an?|one|two|three|half an|\d+(?:[.,]\d+)?)\s*(?:and a half\s+)?(?:hours?|hrs?|h|minutes?|mins?)(?:\s+and a half)?)\b|\b(?:por|durante)\s+((?:una?|dos|tres|media|\d+(?:[.,]\d+)?)\s*(?:horas?|h|minutos?|min)(?:\s+y media)?)\b/i;

export interface ParsedEvent { title: string; start: Date; minutes: number; allDay: boolean }

/** Reads the day, time, length and title of "add lunch with Ana on Friday
 *  at 1 to my calendar" without the model. Null when it names neither a day
 *  nor a time (then the model gets a go). */
export function parseEvent(text: string, now = new Date()): ParsedEvent | null {
  const t = text.trim();
  const low = t.toLowerCase();
  let rest = t;
  const cut = (re: RegExp) => { rest = rest.replace(re, ' '); };

  // ── Day
  let day: Date | null = null;
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const addDays = (n: number) => { const d = new Date(base); d.setDate(d.getDate() + n); return d; };
  let m: RegExpMatchArray | null;
  if (/\b(?:the day after tomorrow|pasado mañana|pasado manana)\b/i.test(low)) {
    day = addDays(2); cut(/\b(?:the day after tomorrow|pasado mañana|pasado manana)\b/gi);
  } else if (/\btomorrow\b/i.test(low) || /(?<!de la |por la |\d )\bmañana\b/i.test(low)) {
    day = addDays(1); cut(/\btomorrow\b|(?<!de la |por la )\bmañana\b/gi);
  } else if (/\b(today|tonight|this (?:morning|afternoon|evening)|hoy|esta noche|esta tarde)\b/i.test(low)) {
    day = addDays(0); cut(/\b(?:today|hoy)\b/gi);
  } else if ((m = t.match(MONTH_DAY_RE)) || (m = t.match(DAY_MONTH_RE))) {
    const [monthWord, dayNum] = /\d/.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]];
    const d = new Date(now.getFullYear(), MONTHS[monthWord.toLowerCase()], +dayNum);
    if (d < base) d.setFullYear(d.getFullYear() + 1);
    day = d; cut(new RegExp(m[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  } else if ((m = t.match(WEEKDAY_RE))) {
    const want = WEEKDAYS[m[1].toLowerCase()];
    let diff = (want - now.getDay() + 7) % 7;
    if (diff === 0) diff = 7;
    day = addDays(diff); cut(WEEKDAY_RE);
  } else if ((m = t.match(DAY_ONLY_RE))) {
    const d = new Date(now.getFullYear(), now.getMonth(), +m[1]);
    if (d < base) d.setMonth(d.getMonth() + 1);
    day = d; cut(DAY_ONLY_RE);
  }

  // ── Time
  let hour: number | null = null;
  let minute = 0;
  const tm = t.match(EVENT_TIME_RE);
  if (tm) {
    let mer: string | undefined;
    if (tm[9]) hour = /mid(night)|medianoche/i.test(tm[9]) ? 0 : 12;
    else if (tm[1]) { hour = +tm[1]; minute = tm[2] ? +tm[2] : 0; mer = tm[3]; }
    else if (tm[4]) { hour = +tm[4]; minute = +tm[5]; mer = tm[6]; }
    else if (tm[7]) { hour = +tm[7]; mer = tm[8]; }
    if (hour !== null && !tm[9]) {
      if (mer) {
        const pm = /^p/i.test(mer);
        if (pm && hour < 12) hour += 12;
        if (!pm && hour === 12) hour = 0;
      } else if (/\b(?:de la|por la)\s+(?:tarde|noche)\b|\b(?:tonight|in the (?:afternoon|evening)|this (?:afternoon|evening)|esta (?:tarde|noche))\b/i.test(low)) {
        if (hour < 12) hour += 12;
      } else if (/\b(?:de la|por la)\s+mañana\b|\b(?:in the|this) morning\b/i.test(low)) {
        if (hour === 12) hour = 0;
      } else if (hour >= 1 && hour <= 7) {
        hour += 12; // "lunch at 1", "dinner at 7": events at 1–7 without am/pm are afternoon ones
      }
    }
    if (hour !== null && (hour > 23 || minute > 59)) hour = null;
    if (hour !== null) cut(new RegExp(tm[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
  }
  cut(/\s*\b(?:de la|por la)\s+(?:mañana|tarde|noche)\b/gi);
  cut(/\b(?:tonight|this (?:morning|afternoon|evening)|in the (?:morning|afternoon|evening)|esta (?:noche|tarde)|en la (?:mañana|tarde|noche))\b/gi);

  if (!day && hour === null) return null;

  // ── Length
  let minutes = 60;
  const dm = t.match(EVENT_DURATION_RE);
  if (dm) {
    const secs = parseDuration(dm[1] ?? dm[2]);
    if (secs) { minutes = Math.min(Math.max(Math.round(secs / 60), 5), 24 * 60); cut(EVENT_DURATION_RE); }
  }

  let start: Date;
  if (hour === null) start = new Date(day!);
  else {
    start = new Date(day ?? base);
    start.setHours(hour, minute, 0, 0);
    // A time with no day that has already passed today means tomorrow.
    if (!day && start.getTime() < now.getTime()) start.setDate(start.getDate() + 1);
  }
  return { title: eventTitle(rest), start, minutes, allDay: hour === null };
}

/** "add lunch with Ana to my calendar" → "Lunch with Ana". */
export function eventTitle(text: string): string {
  const t = text
    .replace(/^\s*(?:hey|ok(?:ay)?|oye)?[,\s]*(?:please|can you|could you|would you|por favor|puedes|podrías|me puedes)\s+/i, '')
    .replace(/^\s*(?:add|put|create|schedule|save|make|book|set up|agrega|añade|agenda|agéndame|agendame|crea|pon|programa|guarda|apunta|anota)\b\s*(?:me\s+)?(?:(?:an?|una?|el|la)\s+)?/i, '')
    .replace(/\s*\b(?:to|in|on|into|a|en|al)\s+(?:my|mi|the|el)\s+(?:calendar|calendario|agenda)\b/gi, ' ')
    .replace(/^\s*(?:an?\s+)?(?:(?:event|evento)\s+(?:for|called|named|para|llamado)?|(?:appointment|cita)\s+(?:called|named|llamada))\s*/i, '')
    .replace(/\s*\b(?:event|evento)\b\s*$/i, '')
    .replace(/\s+\b(?:on|at|for|from|el|a|para|de)\s*$/i, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s,.!?]+$/, '')
    .trim();
  return t ? t[0].toUpperCase() + t.slice(1, 80) : 'Event';
}
