// A small Markdown renderer for test definitions. It has no dependencies and
// never passes HTML through: every character of the source is escaped, and the
// only tags in the output are the ones written here.

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (text) => text.replace(/[&<>"']/g, (c) => ESCAPES[c]);

const SAFE_URL = /^(https?:\/\/|mailto:|#|\/(?!\/)|\.{1,2}\/)/i;
const isSafeUrl = (url) => SAFE_URL.test(url) || !/^[a-z][a-z0-9+.-]*:/i.test(url);

function inlineText(text) {
  let out = escape(text);
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (match, label, url) => {
    const raw = url.replace(/&amp;/g, '&');
    if (/&(lt|gt|quot|#39);/.test(url) || !isSafeUrl(raw)) return match;
    return `<a href="${url}">${label}</a>`;
  });
  out = out.replace(/\*\*([^*\s](?:[^*]*[^*\s])?)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^\w*])\*([^*\s](?:[^*]*[^*\s])?)\*(?![\w*])/g, '$1<em>$2</em>');
  out = out.replace(/(^|[^\w_])_([^_\s](?:[^_]*[^_\s])?)_(?![\w_])/g, '$1<em>$2</em>');
  return out;
}

function inline(text) {
  // Code spans first, so that nothing inside them is read as emphasis or a link.
  const parts = text.split(/(`+)([^`]|[^`].*?[^`])\1(?!`)/);
  let out = '';
  for (let i = 0; i < parts.length; i += 3) {
    out += inlineText(parts[i]);
    if (i + 2 < parts.length) out += `<code>${escape(parts[i + 2].trim())}</code>`;
  }
  return out;
}

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+-]*)\s*$/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+|$)(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const isBlank = (line) => line.trim() === '';
const indentOf = (line) => line.length - line.trimStart().length;

function tableCells(line) {
  let row = line.trim();
  if (row.startsWith('|')) row = row.slice(1);
  if (row.endsWith('|') && !row.endsWith('\\|')) row = row.slice(0, -1);
  return row.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

function renderList(lines) {
  const base = indentOf(lines[0]);
  const ordered = /\d/.test(ITEM.exec(lines[0])[2]);
  const items = [];
  for (const line of lines) {
    const match = ITEM.exec(line);
    if (match && match[1].length <= base) {
      const width = match[1].length + match[2].length + Math.max(match[3].length, 1);
      items.push({ width, lines: [match[4]] });
    } else {
      const item = items[items.length - 1];
      item.lines.push(line.slice(Math.min(indentOf(line), item.width)));
    }
  }
  const tag = ordered ? 'ol' : 'ul';
  const start = ordered ? Number(/\d+/.exec(lines[0])[0]) : 1;
  const body = items.map((item) => {
    let content = renderBlocks(item.lines);
    // A one-paragraph item reads better without the paragraph wrapper.
    if (/^<p>[^]*<\/p>$/.test(content) && content.indexOf('<p>', 1) === -1) {
      content = content.slice(3, -4);
    } else if (content.startsWith('<p>')) {
      const end = content.indexOf('</p>');
      content = content.slice(3, end) + content.slice(end + 4);
    }
    return `<li>${content}</li>`;
  }).join('\n');
  return `<${tag}${start !== 1 ? ` start="${start}"` : ''}>\n${body}\n</${tag}>`;
}

function renderBlocks(lines) {
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (isBlank(line)) {
      i += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const close = new RegExp(`^\\s{0,3}${fence[1][0]}{${fence[1].length},}\\s*$`);
      const body = [];
      i += 1;
      while (i < lines.length && !close.test(lines[i])) {
        body.push(lines[i]);
        i += 1;
      }
      i += 1;
      out.push(`<pre><code>${escape(body.join('\n'))}</code></pre>`);
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      // The page already uses h1 and h2, so a definition's headings start at h3.
      const level = Math.min(heading[1].length + 2, 6);
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (RULE.test(line)) {
      out.push('<hr>');
      i += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const body = [];
      while (i < lines.length && QUOTE.test(lines[i])) {
        body.push(QUOTE.exec(lines[i])[1]);
        i += 1;
      }
      out.push(`<blockquote>${renderBlocks(body)}</blockquote>`);
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && TABLE_RULE.test(lines[i + 1])
      && lines[i + 1].includes('-')) {
      const head = tableCells(line);
      const rows = [];
      i += 2;
      while (i < lines.length && !isBlank(lines[i]) && lines[i].includes('|')) {
        rows.push(tableCells(lines[i]));
        i += 1;
      }
      const headHtml = head.map((cell) => `<th>${inline(cell)}</th>`).join('');
      const rowsHtml = rows.map((row) => `<tr>${
        head.map((_, c) => `<td>${inline(row[c] ?? '')}</td>`).join('')}</tr>`).join('\n');
      out.push(`<table>\n<thead><tr>${headHtml}</tr></thead>\n<tbody>\n${rowsHtml}\n</tbody>\n</table>`);
      continue;
    }

    if (ITEM.test(line)) {
      const base = indentOf(line);
      const body = [];
      while (i < lines.length) {
        const current = lines[i];
        if (isBlank(current)) {
          // A blank line stays in the list only if the list goes on after it.
          let next = i + 1;
          while (next < lines.length && isBlank(lines[next])) next += 1;
          const after = lines[next];
          if (after === undefined) break;
          const continues = indentOf(after) > base || (ITEM.test(after) && indentOf(after) === base);
          if (!continues) break;
          body.push('');
          i += 1;
          continue;
        }
        const isItem = ITEM.test(current);
        if (indentOf(current) < base) break;
        if (indentOf(current) === base && !isItem) {
          if (HEADING.test(current) || FENCE.test(current) || lines[i - 1] === undefined
            || isBlank(lines[i - 1])) break;
        }
        if (isItem && indentOf(current) === base && RULE.test(current)) break;
        body.push(current);
        i += 1;
      }
      out.push(renderList(body));
      continue;
    }

    const paragraph = [];
    while (i < lines.length && !isBlank(lines[i]) && !FENCE.test(lines[i]) && !HEADING.test(lines[i])
      && !QUOTE.test(lines[i]) && !(paragraph.length > 0 && ITEM.test(lines[i]))
      && !(paragraph.length > 0 && RULE.test(lines[i]))) {
      paragraph.push(lines[i].trim());
      i += 1;
    }
    out.push(`<p>${inline(paragraph.join('\n'))}</p>`);
  }
  return out.join('\n');
}

export function renderMarkdown(source) {
  return renderBlocks(String(source ?? '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n'));
}
