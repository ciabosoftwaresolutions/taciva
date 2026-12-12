/**
 * Tiny, safe Markdown → HTML for assistant replies. On-device models format
 * with Markdown (**bold**, bullet lists, headings, code); shown as plain text
 * the symbols leak through. Everything is HTML-escaped first and only a fixed
 * set of tags is ever emitted, so model output can't inject markup.
 *
 * Supported: bold, italic, ~~strikethrough~~, inline code, fenced code blocks
 * (with a language label, a Copy control and light syntax colouring), #
 * headings, -, * and • bullets, 1. numbered items, > quotes, --- rules and
 * | pipe | tables |. Unclosed markers (mid-typewriter) stay as-is — except an
 * unclosed code fence, which already renders as code while it's typed out.
 */
export function renderMarkdown(src: string, copyLabel = 'Copy'): string {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];
  let list: 'ul' | 'ol' | null = null;

  const closeList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trimEnd();

    // ```lang … ``` — kept verbatim, never Markdown-processed.
    const fence = /^\s*(```|~~~)\s*([\w#+.-]*)\s*$/.exec(raw);
    if (fence) {
      closeList();
      const code: string[] = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) code.push(lines[i]);
      out.push(codeBlock(code.join('\n').replace(/\s+$/, ''), fence[2].toLowerCase(), copyLabel));
      continue;
    }

    const line = escapeHtml(raw);
    if (TABLE_ROW.test(line)) {
      closeList();
      const rows: string[][] = [];
      let head = false;
      for (; i < lines.length && TABLE_ROW.test(lines[i]); i++) {
        const l = escapeHtml(lines[i]);
        if (TABLE_RULE.test(l)) head = rows.length === 1;
        else rows.push(l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim()));
      }
      i--;
      const cell = (tag: string) => (c: string) => `<${tag}>${inline(c)}</${tag}>`;
      const body = rows.slice(head ? 1 : 0).map(r => `<tr>${r.map(cell('td')).join('')}</tr>`).join('');
      out.push(`<div class="md-table"><table>${head ? `<thead><tr>${rows[0].map(cell('th')).join('')}</tr></thead>` : ''}<tbody>${body}</tbody></table></div>`);
      continue;
    }

    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      closeList();
      out.push('<hr />');
      continue;
    }

    const quote = /^\s*&gt;\s?(.*)$/.exec(line);
    if (quote) {
      closeList();
      const parts = [quote[1]];
      for (; i + 1 < lines.length && /^\s*>\s?/.test(lines[i + 1]); i++) {
        parts.push(escapeHtml(lines[i + 1].replace(/^\s*>\s?/, '').trimEnd()));
      }
      out.push(`<blockquote>${parts.map(p => (p ? `<p>${inline(p)}</p>` : '')).join('')}</blockquote>`);
      continue;
    }

    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*(\d+)[.)]\s+(.*)$/.exec(line);
    const heading = /^\s*#{1,6}\s+(.*)$/.exec(line);

    if (bullet) {
      if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; }
      out.push(`<li>${inline(bullet[1])}</li>`);
    } else if (numbered) {
      if (list !== 'ol') { closeList(); out.push(`<ol start="${numbered[1]}">`); list = 'ol'; }
      out.push(`<li>${inline(numbered[2])}</li>`);
    } else {
      closeList();
      if (heading) out.push(`<p class="md-h">${inline(heading[1])}</p>`);
      else if (line.trim() === '') out.push('<p class="md-gap"></p>');
      else out.push(`<p>${inline(line)}</p>`);
    }
  }
  closeList();
  return out.join('');
}

/** The code inside each fenced block, in order — for the Copy control (the
 *  rendered version carries highlighting markup). */
export function codeBlocks(src: string): string[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const fence = /^\s*(```|~~~)\s*[\w#+.-]*\s*$/.exec(lines[i]);
    if (!fence) continue;
    const code: string[] = [];
    for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) code.push(lines[i]);
    blocks.push(code.join('\n').replace(/\s+$/, ''));
  }
  return blocks;
}

const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_RULE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function inline(s: string): string {
  return s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+?)__/g, '<strong>$1</strong>')
    .replace(/~~([^~]+?)~~/g, '<s>$1</s>')
    .replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s.,;:!?)]|$)/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\s][^_]*?)_(?=[\s.,;:!?)]|$)/g, '$1<em>$2</em>');
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ── Code blocks ────────────────────────────────────────────────

const LANG_NAMES: Record<string, string> = {
  js: 'JavaScript', javascript: 'JavaScript', ts: 'TypeScript', typescript: 'TypeScript', py: 'Python',
  python: 'Python', sh: 'Shell', bash: 'Bash', zsh: 'Shell', shell: 'Shell', html: 'HTML', css: 'CSS',
  scss: 'SCSS', json: 'JSON', yaml: 'YAML', yml: 'YAML', sql: 'SQL', swift: 'Swift', kotlin: 'Kotlin',
  kt: 'Kotlin', java: 'Java', c: 'C', cpp: 'C++', 'c++': 'C++', cs: 'C#', csharp: 'C#', go: 'Go',
  rust: 'Rust', rs: 'Rust', ruby: 'Ruby', rb: 'Ruby', php: 'PHP', xml: 'XML', md: 'Markdown', dart: 'Dart',
};

/** Languages whose line comments start with # rather than //. */
const HASH_COMMENTS = new Set(['py', 'python', 'sh', 'bash', 'zsh', 'shell', 'yaml', 'yml', 'ruby', 'rb', 'r', 'toml', 'dockerfile', 'makefile']);

const KEYWORDS = new Set((
  'def class return if else elif for while do import from as function const let var new public private ' +
  'protected static void int float double bool boolean string char func fn struct enum true false True False ' +
  'None null nil undefined try catch except finally throw throws raise async await in of export default ' +
  'interface type extends implements package use self this super lambda with yield break continue switch ' +
  'case pass print println echo val override guard where match impl pub mut final abstract select insert ' +
  'update delete join on group order by limit and or not is'
).split(' '));

/**
 * `<div class="md-code">` with a language bar, a Copy control and the code.
 * The Copy control is a `role="button"` span: Angular's [innerHTML]
 * sanitiser strips real buttons, and the app handles the click.
 */
function codeBlock(code: string, lang: string, copyLabel: string): string {
  const label = LANG_NAMES[lang] ?? (lang || 'Code');
  return (
    `<div class="md-code"><div class="md-code__bar"><span class="md-code__lang">${escapeHtml(label)}</span>` +
    `<span class="md-code__copy" role="button" tabindex="0">${escapeHtml(copyLabel)}</span></div>` +
    `<pre><code>${highlight(code, lang)}</code></pre></div>`
  );
}

/** Light syntax colouring: comments, strings, numbers and common keywords.
 *  Tokenised on the raw code, escaped per token. */
function highlight(code: string, lang: string): string {
  const lineComment = HASH_COMMENTS.has(lang) ? '#' : lang === 'sql' ? '--' : '//';
  const lc = lineComment.replace(/[/#-]/g, c => `\\${c}`);
  const token = new RegExp(
    String.raw`(\/\*[\s\S]*?\*\/|${lc}[^\n]*)` + // comments
      String.raw`|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|` + '`(?:\\\\.|[^`\\\\])*`)' + // strings
      String.raw`|(\b\d+(?:\.\d+)?\b)` + // numbers
      String.raw`|([A-Za-z_$][\w$]*)`, // words
    'g',
  );
  let out = '';
  let last = 0;
  for (let m = token.exec(code); m; m = token.exec(code)) {
    out += escapeHtml(code.slice(last, m.index));
    const [text, comment, str, num, word] = m;
    if (comment) out += `<span class="tok-c">${escapeHtml(text)}</span>`;
    else if (str) out += `<span class="tok-s">${escapeHtml(text)}</span>`;
    else if (num) out += `<span class="tok-n">${text}</span>`;
    else if (word && KEYWORDS.has(word)) out += `<span class="tok-k">${text}</span>`;
    else out += escapeHtml(text);
    last = m.index + text.length;
  }
  return out + escapeHtml(code.slice(last));
}
