// The pseudocode editor's rules, with no DOM, so they can be unit-tested (tests/unit/pseudo.test.js).
//
// Each function that changes the text returns an edit: { from, to, insert, caret } meaning
// "replace the characters from..to with insert, then put the caret at caret" (or null for no change).
// The page applies edits through the browser so that Ctrl+Z still undoes them.
//
// Nothing here changes the capitals someone types: a closing keyword copies the case of its opener.

// Blocks the editor knows. `middle` words sit level with the opener and start a new indented part.
export const BLOCKS = [
  { open: 'IF', close: 'ENDIF', middle: ['ELSE', 'ELSEIF'] },
  { open: 'FOR', close: 'ENDFOR' },
  { open: 'FOREACH', close: 'ENDFOREACH' },
  { open: 'WHILE', close: 'ENDWHILE' },
  { open: 'REPEAT', close: 'UNTIL' },
  { open: 'FUNCTION', close: 'ENDFUNCTION' },
  { open: 'PROCEDURE', close: 'ENDPROCEDURE' },
  { open: 'SUBROUTINE', close: 'ENDSUBROUTINE' },
  { open: 'TRY', close: 'ENDTRY', middle: ['CATCH', 'FINALLY'] },
  { open: 'USING', close: 'ENDUSING' },
  { open: 'SWITCH', close: 'ENDSWITCH' },
  { open: 'CLASS', close: 'ENDCLASS' },
  { open: 'RECORD', close: 'ENDRECORD' },
  { open: 'STRUCT', close: 'ENDSTRUCT' },
];

// Words that may come before FUNCTION, PROCEDURE, CLASS and so on, e.g. "PUBLIC FUNCTION Area()".
const MODIFIERS = new Set(['PUBLIC', 'PRIVATE', 'PROTECTED', 'STATIC', 'ABSTRACT', 'VIRTUAL', 'OVERRIDE', 'ASYNC']);

const byOpen = new Map(BLOCKS.map((b) => [b.open, b]));
const byClose = new Map(BLOCKS.map((b) => [b.close, b]));
const byMiddle = new Map(BLOCKS.flatMap((b) => (b.middle ?? []).map((m) => [m, b])));

export const KEYWORDS = new Set([
  ...BLOCKS.flatMap((b) => [b.open, b.close, ...(b.middle ?? [])]),
  ...MODIFIERS,
  'THEN', 'TO', 'STEP', 'IN', 'DO', 'RETURN', 'AND', 'OR', 'NOT', 'XOR', 'MOD', 'DIV',
  'OUTPUT', 'INPUT', 'TRUE', 'FALSE', 'NULL', 'CALL', 'BREAK', 'CONTINUE', 'NEW', 'IS',
  'CONSTANT', 'BYREF', 'BYVAL', 'END', 'OTHERWISE', 'DEFAULT', 'INHERITS', 'THROW', 'OF',
]);

const words = (line) => line.trim().split(/[^A-Za-z]+/).filter(Boolean);

// What a line does to the block structure:
// { kind: 'open' | 'close' | 'middle', block, word } or null for an ordinary line.
// `word` is the keyword as typed, so its capitals can be copied.
export function classify(line) {
  const w = words(line);
  if (!w.length || /^\s*(\/\/|#)/.test(line)) return null;
  let i = 0;
  while (i < w.length - 1 && MODIFIERS.has(w[i].toUpperCase())) i += 1;
  const first = w[i];
  const up = first.toUpperCase();
  const next = (w[i + 1] ?? '').toUpperCase();

  // "END IF" written as two words.
  if (up === 'END' && byClose.has('END' + next)) return { kind: 'close', block: byClose.get('END' + next), word: first };
  if (byClose.has(up)) return { kind: 'close', block: byClose.get(up), word: first };
  // "ELSE IF" counts as ELSE.
  if (byMiddle.has(up)) return { kind: 'middle', block: byMiddle.get(up), word: first };
  if (byOpen.has(up)) {
    const block = byOpen.get(up);
    // A block opened and closed on one line, e.g. "IF x THEN y ENDIF", opens nothing.
    const closer = new RegExp(`\\b(${block.close}|END\\s+${block.open})\\b`, 'i');
    if (closer.test(line.slice(line.toUpperCase().indexOf(up) + up.length))) return null;
    return { kind: 'open', block, word: first };
  }
  return null;
}

// The closing keyword for an opener, in the same capitals: IF -> ENDIF, if -> endif, If -> EndIf.
export function closerFor(word, block) {
  if (word === word.toUpperCase()) return block.close;
  if (word === word.toLowerCase()) return block.close.toLowerCase();
  if (block.close === 'UNTIL') return 'Until';
  return 'End' + word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
}

export const leading = (line) => line.match(/^[ \t]*/)[0];

// How far a line's indentation reaches, in columns.
export function indentWidth(ws, tabWidth = 4) {
  let col = 0;
  for (const ch of ws) col = ch === '\t' ? col + tabWidth - (col % tabWidth) : col + 1;
  return col;
}

// Is the opener on line `index` already closed further down? Looks for its closer at the same
// indentation, stepping over deeper lines, blank lines, and middles such as ELSE.
export function isClosed(lines, index, tabWidth = 4) {
  const opener = classify(lines[index]);
  if (!opener || opener.kind !== 'open') return true;
  const width = indentWidth(leading(lines[index]), tabWidth);
  for (let j = index + 1; j < lines.length; j += 1) {
    if (!lines[j].trim()) continue;
    const w = indentWidth(leading(lines[j]), tabWidth);
    if (w > width) continue;
    if (w < width) return false;
    const c = classify(lines[j]);
    if (c && c.block === opener.block && c.kind === 'close') return true;
    if (c && c.block === opener.block && c.kind === 'middle') continue;
    return false;
  }
  return false;
}

function lineBounds(text, pos) {
  const start = text.lastIndexOf('\n', pos - 1) + 1;
  let end = text.indexOf('\n', pos);
  if (end === -1) end = text.length;
  return { start, end };
}

// Enter: keep the indentation, go one deeper after a line that opens a block (or after ELSE),
// and add the closing keyword underneath if the block isn't closed yet.
export function enter(text, selStart, selEnd, { unit = '\t', tabWidth = 4 } = {}) {
  const { start: lineStart } = lineBounds(text, selStart);
  const { end: lineEnd } = lineBounds(text, selEnd);
  const before = text.slice(lineStart, selStart);
  const after = text.slice(selEnd, lineEnd);
  const indent = leading(before);
  const c = classify(before);

  if (c && (c.kind === 'open' || c.kind === 'middle') && !after.trim()) {
    const inner = indent + unit;
    if (c.kind === 'open') {
      // Check the text as it will be, with the selection and the rest of the line gone.
      const joined = text.slice(0, selStart) + text.slice(lineEnd);
      const lines = joined.split('\n');
      const index = text.slice(0, selStart).split('\n').length - 1;
      if (!isClosed(lines, index, tabWidth)) {
        const insert = '\n' + inner + '\n' + indent + closerFor(c.word, c.block);
        return { from: selStart, to: lineEnd, insert, caret: selStart + 1 + inner.length };
      }
    }
    return { from: selStart, to: lineEnd, insert: '\n' + inner, caret: selStart + 1 + inner.length };
  }

  // Ordinary line: same indentation. Spaces or tabs at the start of the moved text are dropped
  // so the new line lines up.
  const skip = leading(after).length;
  return { from: selStart, to: selEnd + skip, insert: '\n' + indent, caret: selStart + 1 + indent.length };
}

// After typing: if the line is now just a closing or middle keyword (ENDIF, ELSE, CATCH, UNTIL…),
// move it back to line up with the block it belongs to.
export function dedent(text, caret) {
  const { start, end } = lineBounds(text, caret);
  const line = text.slice(start, end);
  if (text.slice(caret, end).trim()) return null;
  const typed = line.trim();
  if (!/^[A-Za-z]+( [A-Za-z]+)?$/.test(typed)) return null;
  const c = classify(line);
  if (!c || c.kind === 'open') return null;
  const up = typed.toUpperCase().replace(/\s+/g, '');
  if (!(byClose.has(up) || byMiddle.has(up) || up === 'ELSEIF')) return null;

  const lines = text.slice(0, start).split('\n');
  lines.pop(); // the part of the current line before it (empty)
  let depth = 0;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const d = classify(lines[i]);
    if (!d) continue;
    if (d.kind === 'close') depth += 1;
    else if (d.kind === 'open') {
      if (depth === 0) {
        const target = leading(lines[i]);
        const current = leading(line);
        if (target === current) return null;
        return { from: start, to: start + current.length, insert: target, caret: caret - current.length + target.length };
      }
      depth -= 1;
    }
  }
  return null;
}

// Tab with several lines selected, or Shift+Tab: indent or un-indent every line the selection touches.
// Returns the edit plus the new selection, which covers the same lines.
export function shiftLines(text, selStart, selEnd, direction, { unit = '\t', tabWidth = 4 } = {}) {
  const { start } = lineBounds(text, selStart);
  // A selection that ends at the very start of a line doesn't include that line.
  const endPos = selEnd > selStart && text[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const { end } = lineBounds(text, endPos);
  const lines = text.slice(start, end).split('\n');
  let firstChange = 0;
  const changed = lines.map((line, i) => {
    let out = line;
    if (direction > 0) {
      if (line.trim() || lines.length === 1) out = unit + line;
    } else if (line.startsWith('\t')) {
      out = line.slice(1);
    } else {
      const spaces = line.match(/^ */)[0].length;
      out = line.slice(Math.min(spaces, unit === '\t' ? tabWidth : unit.length));
    }
    if (i === 0) firstChange = out.length - line.length;
    return out;
  });
  const insert = changed.join('\n');
  if (insert === text.slice(start, end)) return null;
  const lineOffset = selStart - start;
  const newStart = Math.max(start, selStart + firstChange);
  const newEnd = selEnd + (insert.length - (end - start));
  return {
    from: start, to: end, insert,
    selStart: selStart === selEnd ? Math.max(start, start + lineOffset + firstChange) : newStart,
    selEnd: selStart === selEnd ? Math.max(start, start + lineOffset + firstChange) : Math.max(newStart, newEnd),
  };
}

// Backspace inside space indentation removes one level, not one space.
export function backspace(text, caret, { unit = '\t' } = {}) {
  if (unit === '\t') return null;
  const { start } = lineBounds(text, caret);
  const before = text.slice(start, caret);
  if (!before.length || /[^ ]/.test(before)) return null;
  const remove = before.length % unit.length || unit.length;
  return { from: caret - remove, to: caret, insert: '', caret: caret - remove };
}

// Splits a line into pieces for colouring: { type: 'indent' | 'keyword' | 'string' | 'comment' | 'number' | 'text', text }.
// Indentation is split into one piece per level so the page can draw guides.
export function tokens(line, { tabWidth = 4 } = {}) {
  const out = [];
  const ws = leading(line);
  let i = 0;
  while (i < ws.length) {
    if (ws[i] === '\t') { out.push({ type: 'indent', text: '\t' }); i += 1; continue; }
    const run = ws.slice(i).match(/^ */)[0].slice(0, tabWidth);
    out.push({ type: run.length === tabWidth ? 'indent' : 'text', text: run });
    i += run.length;
  }
  const rest = line.slice(ws.length);
  const re = /(\/\/.*|#.*)|("[^"]*"?|“[^”]*”?|'[^']*'?|‘[^’]*’?)|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|([^A-Za-z0-9_"'“‘/#]+|.)/g;
  let m;
  while ((m = re.exec(rest))) {
    if (m[1]) out.push({ type: 'comment', text: m[1] });
    else if (m[2]) out.push({ type: 'string', text: m[2] });
    else if (m[3]) out.push({ type: 'number', text: m[3] });
    else if (m[4]) out.push({ type: KEYWORDS.has(m[4].toUpperCase()) ? 'keyword' : 'text', text: m[4] });
    else out.push({ type: 'text', text: m[5] });
  }
  return out;
}

// HTML for pasting into a word processor in a code font, keeping tabs and blank lines.
export function toHtml(text, font = "'Courier New', monospace") {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const style = `font-family:${font.replace(/"/g, "'")};white-space:pre-wrap`;
  return text.split('\n')
    .map((line) => `<p style="margin:0"><span style="${style}">${line ? esc(line) : '<br>'}</span></p>`)
    .join('');
}

// ---------- Find and replace ----------

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Every place `query` appears in text[from..to], as { start, end }. Matches never overlap.
// wholeWord: only where the match isn't part of a longer name (so "x" doesn't match inside "max").
export function findMatches(text, query, { matchCase = false, wholeWord = false, from = 0, to = text.length } = {}) {
  if (!query) return [];
  let source = escapeRegExp(query);
  if (wholeWord) source = `(?<![A-Za-z0-9_])${source}(?![A-Za-z0-9_])`;
  const re = new RegExp(source, matchCase ? 'g' : 'gi');
  const part = text.slice(from, to);
  const out = [];
  let m;
  while ((m = re.exec(part))) {
    out.push({ start: from + m.index, end: from + m.index + m[0].length });
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return out;
}

// When case doesn't matter, a replacement typed in lower case follows the capitals of what it
// replaces: city -> town turns "City" into "Town" and "CITY" into "TOWN".
export function followCase(replacement, found, matchCase = false) {
  if (matchCase || replacement !== replacement.toLowerCase()) return replacement;
  const letters = found.replace(/[^A-Za-z]/g, '');
  if (letters.length > 1 && letters === letters.toUpperCase()) return replacement.toUpperCase();
  if (/^[A-Z]/.test(found)) return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  return replacement;
}

// Replace every match between from and to. Returns one edit covering the first to the last match
// (so a single Ctrl+Z undoes it all), how many were replaced, and how much longer the text got.
export function replaceAll(text, query, replacement, opts = {}) {
  const matches = findMatches(text, query, opts);
  if (!matches.length) return { edit: null, count: 0, delta: 0 };
  const from = matches[0].start;
  const to = matches[matches.length - 1].end;
  let insert = '';
  let pos = from;
  for (const m of matches) {
    insert += text.slice(pos, m.start) + followCase(replacement, text.slice(m.start, m.end), opts.matchCase);
    pos = m.end;
  }
  return { edit: { from, to, insert, caret: from + insert.length }, count: matches.length, delta: insert.length - (to - from) };
}

// Copies the lines the selection touches and puts the copy straight underneath, selected,
// ready to change with find and replace.
export function duplicateLines(text, selStart, selEnd) {
  const { start } = lineBounds(text, selStart);
  const endPos = selEnd > selStart && text[selEnd - 1] === '\n' ? selEnd - 1 : selEnd;
  const { end } = lineBounds(text, endPos);
  const block = text.slice(start, end);
  return { from: end, to: end, insert: '\n' + block, selStart: end + 1, selEnd: end + 1 + block.length };
}
