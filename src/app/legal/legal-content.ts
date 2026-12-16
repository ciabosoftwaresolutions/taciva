/**
 * Taciva's Privacy Policy and Terms of Use (EULA), in English and Spanish.
 *
 * Bundled so the app can show them offline. The public copies (the URLs
 * given to App Store Connect and the Play Console, software.ciabo.co/apps/
 * taciva/privacy and /terms) live in Central Auth's app_privacy_policies and
 * app_terms_of_use tables, edited in the admin portal (first loaded by
 * Ciabo-Auth-Api/backend/scripts/seed/taciva-public-pages.sql). Keep both in
 * step and bump LEGAL_UPDATED.
 */

export type LegalDocId = 'privacy' | 'terms';
export type LegalLang = 'en' | 'es';

export interface LegalSection {
  heading: string;
  paragraphs: string[];
}

export interface LegalDoc {
  title: string;
  updatedLabel: string;
  intro: string;
  sections: LegalSection[];
}

export const LEGAL_UPDATED: Record<LegalLang, string> = {
  en: 'December 16, 2026',
  es: '16 de diciembre de 2026',
};

export const LEGAL_CONTACT = 'info.software@ciabo.co';
export const LEGAL_URLS: Record<LegalLang, Record<LegalDocId, string>> = {
  en: { privacy: 'https://software.ciabo.co/apps/taciva/privacy', terms: 'https://software.ciabo.co/apps/taciva/terms' },
  es: { privacy: 'https://software.ciabo.co/es/apps/taciva/privacy', terms: 'https://software.ciabo.co/es/apps/taciva/terms' },
};

export const LEGAL: Record<LegalLang, Record<LegalDocId, LegalDoc>> = {
  en: {
    privacy: {
      title: 'Privacy Policy',
      updatedLabel: 'Last updated',
      intro:
        'Taciva is a private AI chat app made by Ciabo Software Solutions ("we", "us"). It runs entirely on your ' +
        'device. In short: we do not collect, store, sell or share any of your personal data, because nothing you ' +
        'do in Taciva is ever sent to us.',
      sections: [
        {
          heading: 'What we collect',
          paragraphs: [
            'Nothing. Taciva has no account or sign-up, no servers of its own, no analytics, no advertising and no ' +
              'tracking of any kind. We never receive your messages, images, settings or any information about you ' +
              'or your device.',
          ],
        },
        {
          heading: 'What stays on your device',
          paragraphs: [
            'To work, Taciva saves the following only in its private storage on your phone: your chats, images you ' +
              'create, and your preferences (assistant name, language, response style and appearance).',
            'This data never leaves your device through Taciva. It is deleted when you delete a chat, use "Delete ' +
              'all chats", or uninstall the app. Depending on your device settings, it may be included in your own ' +
              'iCloud or Google device backups, which are handled by Apple or Google under their privacy policies.',
          ],
        },
        {
          heading: 'How the AI works',
          paragraphs: [
            'Replies and images are produced by AI models built into your phone\'s operating system: Apple ' +
              'Intelligence (including Image Playground) on iPhone, and Gemini Nano on supported Android phones. ' +
              'Taciva runs them on-device and works offline; it does not send your conversations to the internet.' +
              ' Image Playground is the one exception to working offline: Apple requires an internet connection to create images, and that connection is made by Apple under its own privacy policy, not by Taciva.',
            'These system features are provided by Apple and Google and are also covered by their own terms and ' +
              'privacy policies. On Android, Gemini Nano may need a one-time download, which is handled by Google ' +
              'Play services.',
          ],
        },
        {
          heading: 'Sharing and exporting',
          paragraphs: [
            'If you choose to share or export a chat, a reply (including as a PDF or CSV file) or an image, it is ' +
              'created on your device and passed to the app or service you pick in your device\'s share sheet (for ' +
              'example Messages, Mail or Files). What happens next is governed by that app or service. Taciva never ' +
              'shares anything on its own.',
          ],
        },
        {
          heading: 'Voice',
          paragraphs: [
            'Read aloud uses your device\'s built-in voices to speak a reply. The speech is generated on your device.',
            'Dictation turns what you say into text using your device\'s on-device speech recognition only — Taciva ' +
              'never uses a cloud speech service, and if your device can\'t recognise a language locally, dictation is ' +
              'simply not offered for it. The microphone is used only while you are dictating, the audio is not ' +
              'recorded or stored, and neither your voice nor the text leaves your device. The text appears in the ' +
              'message box so you can review it before sending.',
          ],
        },
        {
          heading: 'Phone features',
          paragraphs: [
            'When you ask, Taciva can set timers and alarms, add reminders and calendar events, start a text message or a call, and open directions. It uses your device\'s own system features for this and does only what you asked.',
            'Timers and alarms are scheduled on your device by the system\'s alarm service; on iPhone you are asked for permission the first time. Reminders are added to your Reminders app (you are asked for access the first time); Taciva writes only the reminder you asked for and never reads your other reminders. Calendar events open in the system\'s New Event screen: nothing is saved unless you tap Add, and Taciva cannot see your calendar.',
            'For texts and calls you choose the person in the system\'s contact picker, and Taciva receives only the phone number you tap, never your contacts. You send the text yourself in Messages, and calls are made by the Phone app. Directions open in Apple Maps, which uses the internet under Apple\'s own privacy policy; Taciva itself sends nothing. None of this is ever sent to us.',
          ],
        },
        {
          heading: 'Permissions',
          paragraphs: [
            'Taciva does not ask for access to your contacts, location, camera or photos, and on Android it does not ' +
              'even have permission to use the internet. It asks for the microphone (and, on iPhone, iPad and Mac, ' +
              'speech recognition) only when you first use dictation, and only for the purpose described under Voice. On iPhone it also asks to schedule alarms and to add to your Reminders, each only the first time you ask for one, and only for the purposes described under Phone features. On Android it also uses vibration (for haptic ' +
              'feedback) and reads network status, which comes from Google\'s on-device AI library and cannot send any ' +
              'data.',
            'If you allow notifications, Taciva uses them only to tell you a reply is ready, or that the app needs to be ' +
              'open to finish one. They are created on your device and contain nothing that leaves it.',
          ],
        },
        {
          heading: 'Children',
          paragraphs: [
            'Taciva is not directed at children under 13, and we do not knowingly collect information from anyone, ' +
              'including children.',
          ],
        },
        {
          heading: 'Your rights',
          paragraphs: [
            'Because we hold no data about you, there is nothing for us to access, correct, export or delete on your ' +
              'behalf. You stay in full control: you can delete any chat, or all of them, at any time in the app.',
          ],
        },
        {
          heading: 'Changes',
          paragraphs: [
            'If this policy changes, we will update this page and the date above. If Taciva ever begins to collect ' +
              'any data, we will say so clearly here and in the app before it happens.',
          ],
        },
        {
          heading: 'Contact',
          paragraphs: [`Questions about privacy? Email us at ${LEGAL_CONTACT}.`],
        },
      ],
    },
    terms: {
      title: 'Terms of Use (EULA)',
      updatedLabel: 'Last updated',
      intro:
        'These Terms of Use form the end-user license agreement ("Terms") between you and Ciabo Software ' +
        'Solutions ("we", "us") for the Taciva app. By installing or using Taciva, you agree to these Terms. If you ' +
        'don\'t agree, please don\'t use the app.',
      sections: [
        {
          heading: 'License',
          paragraphs: [
            'We grant you a personal, non-exclusive, non-transferable, revocable license to use Taciva on devices you ' +
              'own or control, for your own purposes and in line with these Terms and the rules of the store you got ' +
              'it from. You may not copy, modify, reverse-engineer, resell or redistribute the app, except where the ' +
              'law allows it.',
          ],
        },
        {
          heading: 'AI-generated content',
          paragraphs: [
            'Taciva\'s replies and images are generated automatically by AI models on your device. They can be wrong, ' +
              'incomplete, outdated or inappropriate, and they do not represent our views.',
            'Do not rely on Taciva for medical, legal, financial, safety or other professional advice. Check anything ' +
              'important with a reliable source or a qualified professional. You are responsible for how you use what ' +
              'Taciva generates.',
          ],
        },
        {
          heading: 'Acceptable use',
          paragraphs: [
            'Don\'t use Taciva to break the law, to create or share content that is illegal, harmful, harassing, ' +
              'deceptive or infringes anyone\'s rights, or to harm the app or others. The AI features are provided by ' +
              'Apple and Google, and their own usage policies also apply (for Apple Intelligence and Image Playground, ' +
              'and for Google\'s generative AI).',
          ],
        },
        {
          heading: 'Your content',
          paragraphs: [
            'Your chats and images belong to you and stay on your device (see our Privacy Policy). We don\'t back them ' +
              'up, so you are responsible for keeping copies of anything you want to keep, for example by exporting it.',
          ],
        },
        {
          heading: 'Availability',
          paragraphs: [
            'Taciva depends on AI features that only some devices and operating system versions offer, and that Apple ' +
              'or Google may change or remove. Taciva is free, and we may change, update or discontinue it at any time.',
          ],
        },
        {
          heading: 'Intellectual property',
          paragraphs: [
            'The app, its design and the Taciva name belong to Ciabo Software Solutions. Apple, Apple Intelligence and ' +
              'Image Playground are trademarks of Apple Inc.; Google and Gemini are trademarks of Google LLC.',
          ],
        },
        {
          heading: 'No warranty',
          paragraphs: [
            'Taciva is provided "as is" and "as available", without warranties of any kind, express or implied, ' +
              'including merchantability, fitness for a particular purpose, accuracy and non-infringement, to the ' +
              'fullest extent permitted by law.',
          ],
        },
        {
          heading: 'Limitation of liability',
          paragraphs: [
            'To the fullest extent permitted by law, we are not liable for any indirect, incidental, special or ' +
              'consequential damages, or for any loss of data, arising from your use of Taciva or of content it ' +
              'generates. Nothing in these Terms limits rights you have as a consumer that cannot be limited by law.',
          ],
        },
        {
          heading: 'Apple App Store terms',
          paragraphs: [
            'If you downloaded Taciva from the Apple App Store: these Terms are between you and us only, not Apple, ' +
              'and we, not Apple, are solely responsible for the app and its content. Apple has no obligation to ' +
              'provide maintenance or support for it.',
            'If the app fails to conform to any applicable warranty, you may notify Apple and Apple will refund the ' +
              'purchase price (if any); to the maximum extent permitted by law, Apple has no other warranty obligation ' +
              'for the app. We, not Apple, are responsible for addressing any claims about the app, including product ' +
              'liability, failure to meet legal or regulatory requirements, consumer protection and intellectual ' +
              'property claims.',
            'You confirm that you are not located in a country subject to a U.S. Government embargo or designated as ' +
              'a "terrorist supporting" country, and that you are not on any U.S. Government list of prohibited or ' +
              'restricted parties. Apple and its subsidiaries are third-party beneficiaries of these Terms and may ' +
              'enforce them against you.',
          ],
        },
        {
          heading: 'Ending these Terms',
          paragraphs: [
            'You can stop using Taciva at any time by deleting it. Your license ends automatically if you break these ' +
              'Terms.',
          ],
        },
        {
          heading: 'Changes',
          paragraphs: [
            'We may update these Terms. We will update this page and the date above, and continuing to use Taciva ' +
              'after a change means you accept the updated Terms.',
          ],
        },
        {
          heading: 'Contact',
          paragraphs: [`Questions or support requests: ${LEGAL_CONTACT}.`],
        },
      ],
    },
  },

  es: {
    privacy: {
      title: 'Política de privacidad',
      updatedLabel: 'Última actualización',
      intro:
        'Taciva es una app de chat con IA privada creada por Ciabo Software Solutions ("nosotros"). Funciona por ' +
        'completo en tu dispositivo. En resumen: no recopilamos, guardamos, vendemos ni compartimos ninguno de tus ' +
        'datos personales, porque nada de lo que haces en Taciva se nos envía.',
      sections: [
        {
          heading: 'Qué recopilamos',
          paragraphs: [
            'Nada. Taciva no tiene cuenta ni registro, ni servidores propios, ni analíticas, ni publicidad, ni ' +
              'seguimiento de ningún tipo. Nunca recibimos tus mensajes, imágenes, ajustes ni información sobre ti o ' +
              'tu dispositivo.',
          ],
        },
        {
          heading: 'Qué se queda en tu dispositivo',
          paragraphs: [
            'Para funcionar, Taciva guarda lo siguiente solo en su almacenamiento privado de tu teléfono: tus chats, ' +
              'las imágenes que creas y tus preferencias (nombre del asistente, idioma, estilo de respuesta y ' +
              'apariencia).',
            'Estos datos nunca salen de tu dispositivo a través de Taciva. Se borran cuando eliminas un chat, usas ' +
              '"Eliminar todos los chats" o desinstalas la app. Según los ajustes de tu dispositivo, pueden incluirse ' +
              'en tus copias de seguridad de iCloud o Google, que gestionan Apple o Google según sus políticas de ' +
              'privacidad.',
          ],
        },
        {
          heading: 'Cómo funciona la IA',
          paragraphs: [
            'Las respuestas y las imágenes las generan modelos de IA integrados en el sistema operativo de tu ' +
              'teléfono: Apple Intelligence (incluido Image Playground) en iPhone y Gemini Nano en los Android ' +
              'compatibles. Taciva los usa en el dispositivo y funciona sin conexión; no envía tus conversaciones a ' +
              'internet.' +
              ' Image Playground es la única excepción a funcionar sin conexión: Apple exige conexión a internet para crear imágenes, y esa conexión la hace Apple según su propia política de privacidad, no Taciva.',
            'Estas funciones del sistema las proporcionan Apple y Google, y también se rigen por sus propios términos ' +
              'y políticas de privacidad. En Android, Gemini Nano puede requerir una descarga única, gestionada por ' +
              'los servicios de Google Play.',
          ],
        },
        {
          heading: 'Compartir y exportar',
          paragraphs: [
            'Si decides compartir o exportar un chat, una respuesta (también como archivo PDF o CSV) o una imagen, se ' +
              'crea en tu dispositivo y se envía a la app o servicio que elijas en el menú de compartir (por ejemplo, ' +
              'Mensajes, Mail o Archivos). Lo que ocurra después depende de esa app o servicio. Taciva nunca comparte ' +
              'nada por su cuenta.',
          ],
        },
        {
          heading: 'Voz',
          paragraphs: [
            'Escuchar usa las voces integradas de tu dispositivo para leer una respuesta. La voz se genera en tu ' +
              'dispositivo.',
            'El dictado convierte lo que dices en texto usando únicamente el reconocimiento de voz local de tu ' +
              'dispositivo: Taciva nunca usa un servicio de voz en la nube y, si tu dispositivo no puede reconocer un ' +
              'idioma de forma local, el dictado simplemente no se ofrece para ese idioma. El micrófono solo se usa ' +
              'mientras dictas, el audio no se graba ni se guarda, y ni tu voz ni el texto salen de tu dispositivo. El ' +
              'texto aparece en el cuadro de mensaje para que lo revises antes de enviarlo.',
          ],
        },
        {
          heading: 'Funciones del teléfono',
          paragraphs: [
            'Cuando se lo pides, Taciva puede poner temporizadores y alarmas, añadir recordatorios y eventos al calendario, empezar un mensaje de texto o una llamada y abrir indicaciones. Para ello usa las funciones del sistema de tu dispositivo y solo hace lo que le pediste.',
            'Los temporizadores y alarmas los programa en tu dispositivo el servicio de alarmas del sistema; en iPhone se te pide permiso la primera vez. Los recordatorios se añaden a tu app Recordatorios (se te pide acceso la primera vez); Taciva solo escribe el recordatorio que pediste y nunca lee los demás. Los eventos se abren en la pantalla Nuevo evento del sistema: no se guarda nada a menos que toques Añadir, y Taciva no puede ver tu calendario.',
            'Para mensajes y llamadas eliges a la persona en el selector de contactos del sistema, y Taciva solo recibe el número que tocas, nunca tus contactos. El mensaje lo envías tú desde Mensajes y las llamadas las hace la app Teléfono. Las indicaciones se abren en Apple Maps, que usa internet según la política de privacidad de Apple; Taciva no envía nada. Nada de esto nos llega nunca.',
          ],
        },
        {
          heading: 'Permisos',
          paragraphs: [
            'Taciva no pide acceso a tus contactos, ubicación, cámara ni fotos, y en Android ni siquiera tiene permiso ' +
              'para usar internet. Solo pide el micrófono (y, en iPhone, iPad y Mac, el reconocimiento de voz) la ' +
              'primera vez que usas el dictado, y solo para lo descrito en Voz. En iPhone también pide poder programar alarmas y añadir a tus Recordatorios, cada uno solo la primera vez que pides algo así, y solo para lo descrito en Funciones del teléfono. En Android también usa la vibración (para la respuesta háptica) y ' +
              'consulta el estado de la red, que proviene de la librería de IA local de Google y no puede enviar ningún ' +
              'dato.',
            'Si permites las notificaciones, Taciva solo las usa para avisarte de que una respuesta está lista o de que ' +
              'necesita estar abierta para terminarla. Se crean en tu dispositivo y no contienen nada que salga de él.',
          ],
        },
        {
          heading: 'Menores',
          paragraphs: [
            'Taciva no está dirigida a menores de 13 años y no recopilamos conscientemente información de nadie, ' +
              'incluidos los menores.',
          ],
        },
        {
          heading: 'Tus derechos',
          paragraphs: [
            'Como no tenemos datos sobre ti, no hay nada que podamos consultar, corregir, exportar o eliminar en tu ' +
              'nombre. Tienes el control total: puedes eliminar cualquier chat, o todos, en cualquier momento desde la ' +
              'app.',
          ],
        },
        {
          heading: 'Cambios',
          paragraphs: [
            'Si esta política cambia, actualizaremos esta página y la fecha indicada arriba. Si Taciva llegara a ' +
              'recopilar algún dato, lo diremos claramente aquí y en la app antes de que ocurra.',
          ],
        },
        {
          heading: 'Contacto',
          paragraphs: [`¿Preguntas sobre privacidad? Escríbenos a ${LEGAL_CONTACT}.`],
        },
      ],
    },
    terms: {
      title: 'Términos de uso (EULA)',
      updatedLabel: 'Última actualización',
      intro:
        'Estos Términos de uso son el acuerdo de licencia de usuario final ("Términos") entre tú y Ciabo Software ' +
        'Solutions ("nosotros") para la app Taciva. Al instalar o usar Taciva, aceptas estos Términos. Si no estás ' +
        'de acuerdo, no uses la app.',
      sections: [
        {
          heading: 'Licencia',
          paragraphs: [
            'Te concedemos una licencia personal, no exclusiva, intransferible y revocable para usar Taciva en ' +
              'dispositivos que poseas o controles, para tus propios fines y de acuerdo con estos Términos y las ' +
              'normas de la tienda de la que la descargaste. No puedes copiar, modificar, aplicar ingeniería inversa, ' +
              'revender ni redistribuir la app, salvo cuando la ley lo permita.',
          ],
        },
        {
          heading: 'Contenido generado por IA',
          paragraphs: [
            'Las respuestas e imágenes de Taciva las generan automáticamente modelos de IA en tu dispositivo. Pueden ' +
              'ser incorrectas, incompletas, desactualizadas o inapropiadas, y no representan nuestras opiniones.',
            'No confíes en Taciva para obtener asesoramiento médico, legal, financiero, de seguridad u otro ' +
              'profesional. Verifica todo lo importante con una fuente fiable o un profesional cualificado. Eres ' +
              'responsable de cómo usas lo que genera Taciva.',
          ],
        },
        {
          heading: 'Uso aceptable',
          paragraphs: [
            'No uses Taciva para infringir la ley, para crear o compartir contenido ilegal, dañino, acosador, ' +
              'engañoso o que vulnere los derechos de otros, ni para perjudicar la app o a otras personas. Las ' +
              'funciones de IA las proporcionan Apple y Google, y también se aplican sus propias políticas de uso ' +
              '(para Apple Intelligence e Image Playground, y para la IA generativa de Google).',
          ],
        },
        {
          heading: 'Tu contenido',
          paragraphs: [
            'Tus chats e imágenes te pertenecen y se quedan en tu dispositivo (consulta nuestra Política de ' +
              'privacidad). No hacemos copias de seguridad, así que eres responsable de guardar copia de lo que ' +
              'quieras conservar, por ejemplo exportándolo.',
          ],
        },
        {
          heading: 'Disponibilidad',
          paragraphs: [
            'Taciva depende de funciones de IA que solo ofrecen algunos dispositivos y versiones del sistema ' +
              'operativo, y que Apple o Google pueden cambiar o retirar. Taciva es gratuita y podemos cambiarla, ' +
              'actualizarla o dejar de ofrecerla en cualquier momento.',
          ],
        },
        {
          heading: 'Propiedad intelectual',
          paragraphs: [
            'La app, su diseño y el nombre Taciva pertenecen a Ciabo Software Solutions. Apple, Apple Intelligence e ' +
              'Image Playground son marcas de Apple Inc.; Google y Gemini son marcas de Google LLC.',
          ],
        },
        {
          heading: 'Sin garantía',
          paragraphs: [
            'Taciva se ofrece "tal cual" y "según disponibilidad", sin garantías de ningún tipo, expresas o ' +
              'implícitas, incluidas las de comerciabilidad, idoneidad para un fin concreto, exactitud y no ' +
              'infracción, en la máxima medida permitida por la ley.',
          ],
        },
        {
          heading: 'Limitación de responsabilidad',
          paragraphs: [
            'En la máxima medida permitida por la ley, no somos responsables de daños indirectos, incidentales, ' +
              'especiales o consecuentes, ni de la pérdida de datos, derivados del uso de Taciva o del contenido que ' +
              'genera. Nada en estos Términos limita los derechos que tengas como consumidor y que la ley no permita ' +
              'limitar.',
          ],
        },
        {
          heading: 'Términos de la App Store de Apple',
          paragraphs: [
            'Si descargaste Taciva de la App Store de Apple: estos Términos son solo entre tú y nosotros, no con ' +
              'Apple, y nosotros, no Apple, somos los únicos responsables de la app y su contenido. Apple no tiene ' +
              'ninguna obligación de ofrecer mantenimiento ni soporte para ella.',
            'Si la app no cumple alguna garantía aplicable, puedes notificarlo a Apple y Apple te reembolsará el ' +
              'precio de compra (si lo hubiera); en la máxima medida permitida por la ley, Apple no tiene ninguna otra ' +
              'obligación de garantía respecto a la app. Nosotros, no Apple, somos responsables de atender cualquier ' +
              'reclamación sobre la app, incluidas las de responsabilidad por productos, incumplimiento de requisitos ' +
              'legales o normativos, protección del consumidor y propiedad intelectual.',
            'Confirmas que no te encuentras en un país sujeto a embargo del Gobierno de EE. UU. ni designado como ' +
              'país que "apoya el terrorismo", y que no figuras en ninguna lista de partes prohibidas o restringidas ' +
              'del Gobierno de EE. UU. Apple y sus filiales son terceros beneficiarios de estos Términos y pueden ' +
              'hacerlos valer frente a ti.',
          ],
        },
        {
          heading: 'Fin de estos Términos',
          paragraphs: [
            'Puedes dejar de usar Taciva en cualquier momento eliminándola. Tu licencia termina automáticamente si ' +
              'incumples estos Términos.',
          ],
        },
        {
          heading: 'Cambios',
          paragraphs: [
            'Podemos actualizar estos Términos. Actualizaremos esta página y la fecha indicada arriba, y seguir ' +
              'usando Taciva después de un cambio significa que aceptas los Términos actualizados.',
          ],
        },
        {
          heading: 'Contacto',
          paragraphs: [`Preguntas o soporte: ${LEGAL_CONTACT}.`],
        },
      ],
    },
  },
};
