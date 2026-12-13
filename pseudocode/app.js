// The pseudocode editor page. The rules for Enter, Tab, closing keywords, find and replace are in
// pseudo.js; this file wires them to the textarea, draws the coloured text and saves the work.
//
// Three layers sit on top of each other and wrap long lines the same way:
//   #backdrop  the coloured text (in the normal flow, so it sets the editor's height)
//   #marks     find matches, see-through
//   #code      the textarea that is actually typed in, with its own text invisible

import {
  BLOCKS, enter, dedent, shiftLines, backspace, tokens, toHtml,
  findMatches, followCase, replaceAll, duplicateLines,
} from './pseudo.js';
import { EXAMPLE } from './example.js';
import { setupSettingsMenu } from '../assets/settings-menu.js';

const $ = (id) => document.getElementById(id);
const ui = {
  code: $('code'), gutter: $('gutter'), backdrop: $('backdrop'), marks: $('marks'), slot: $('slot'),
  copy: $('copy'), download: $('download'), clear: $('clear'), duplicate: $('duplicate'), message: $('message'),
  indentUnit: $('indent-unit'), tabWidth: $('tab-width'), colours: $('colours'), copyAs: $('copy-as'),
  blockList: $('block-list'), editor: document.querySelector('.pseudo-editor'),
  findOpen: $('find-open'), findBar: $('find-bar'), findInput: $('find-input'), replaceInput: $('replace-input'),
  findCount: $('find-count'), findPrev: $('find-prev'), findNext: $('find-next'), findClose: $('find-close'),
  findCase: $('find-case'), findWord: $('find-word'), findScope: $('find-scope'),
  replaceOne: $('replace-one'), replaceAllButton: $('replace-all'),
};

const STORAGE_KEY = 'groundwork.pseudocode';
const SLOT_COUNT = 6;

const state = {
  slot: 0,
  slots: Array(SLOT_COUNT).fill(''),
  settings: { indent: 'tab', tabWidth: 4, colours: 'on', copyAs: 'plain' },
  escaped: false, // Esc was pressed, so the next Tab leaves the editor
  applying: false, // an automatic change is being made
};

const find = {
  open: false,
  matches: [],
  current: -1,
  scope: null, // { start, end } when "In selection" is ticked
};

// ---------- Saving ----------

// localStorage can be missing or blocked (private windows); the editor still works without it.
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved) return false;
    if (Array.isArray(saved.slots)) {
      state.slots = Array.from({ length: SLOT_COUNT }, (_, i) => (typeof saved.slots[i] === 'string' ? saved.slots[i] : ''));
    }
    if (Number.isInteger(saved.slot) && saved.slot >= 0 && saved.slot < SLOT_COUNT) state.slot = saved.slot;
    Object.assign(state.settings, saved.settings ?? {});
    return true;
  } catch {
    return false;
  }
}

function save() {
  state.slots[state.slot] = ui.code.value;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ slot: state.slot, slots: state.slots, settings: state.settings }));
  } catch { /* nothing to do */ }
  renderSlots();
}

let saveTimer = null;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 300);
}

function slotName(i) {
  const first = state.slots[i].split('\n').find((l) => l.trim())?.trim();
  if (!first) return `Slot ${i + 1} · empty`;
  return `Slot ${i + 1} · ${first.length > 24 ? first.slice(0, 23) + '…' : first}`;
}

function renderSlots() {
  if (ui.slot.options.length !== SLOT_COUNT) {
    ui.slot.replaceChildren(...Array.from({ length: SLOT_COUNT }, (_, i) => new Option('', String(i))));
  }
  for (let i = 0; i < SLOT_COUNT; i += 1) {
    const name = slotName(i);
    if (ui.slot.options[i].text !== name) ui.slot.options[i].text = name;
  }
  ui.slot.value = String(state.slot);
}

// ---------- Drawing ----------

const unit = () => (state.settings.indent === 'tab' ? '\t' : ' '.repeat(Number(state.settings.indent)));
const opts = () => ({ unit: unit(), tabWidth: state.settings.tabWidth });

let drawnText = null;
let drawnCaretLine = -1;

function caretLine() {
  return ui.code.value.slice(0, ui.code.selectionStart).split('\n').length - 1;
}

function render() {
  const text = ui.code.value;
  if (text !== drawnText) {
    const back = text.split('\n').map((l) => {
      const b = document.createElement('div');
      for (const t of tokens(l, opts())) {
        if (t.type === 'text' || t.type === 'number') {
          b.append(t.text);
        } else {
          const span = document.createElement('span');
          span.className = `tok-${t.type}`;
          span.textContent = t.text;
          b.append(span);
        }
      }
      return b;
    });
    ui.backdrop.replaceChildren(...back);
    drawnText = text;
    drawnCaretLine = -1;
    renderGutter();
    if (find.open) updateFind({ keepCurrent: true });
  }
  const line = caretLine();
  if (line !== drawnCaretLine) {
    ui.backdrop.children[drawnCaretLine]?.classList.remove('is-caret');
    ui.backdrop.children[line]?.classList.add('is-caret');
    drawnCaretLine = line;
  }
  ui.code.scrollTop = 0;
}

// One number per line; a line that wraps onto several rows gets a taller gutter row to match.
function renderGutter() {
  const rows = ui.backdrop.children;
  if (ui.gutter.children.length !== rows.length) {
    ui.gutter.replaceChildren(...Array.from(rows, (_, i) => {
      const g = document.createElement('div');
      g.textContent = i + 1;
      return g;
    }));
  }
  const heights = Array.from(rows, (r) => r.offsetHeight);
  heights.forEach((h, i) => {
    const want = `${h}px`;
    if (ui.gutter.children[i].style.height !== want) ui.gutter.children[i].style.height = want;
  });
}

new ResizeObserver(() => renderGutter()).observe(ui.backdrop);

// The page scrolls, not the editor, so keep the caret's line on screen.
function keepCaretVisible() {
  const row = ui.backdrop.children[caretLine()];
  if (!row) return;
  const rect = row.getBoundingClientRect();
  const margin = 48;
  if (rect.bottom > window.innerHeight - 8) window.scrollBy(0, rect.bottom - window.innerHeight + margin);
  else if (rect.top < 8) window.scrollBy(0, rect.top - margin);
}

function applySettings() {
  const s = state.settings;
  ui.indentUnit.value = s.indent;
  ui.tabWidth.value = String(s.tabWidth);
  ui.colours.value = s.colours;
  ui.copyAs.value = s.copyAs;
  ui.editor.style.setProperty('--tab-width', s.tabWidth);
  ui.backdrop.classList.toggle('plain', s.colours === 'off');
  drawnText = null;
  render();
}

// ---------- Editing ----------

// Makes a change through the browser's own editing, so Ctrl+Z undoes it like typing.
function apply(edit, selStart = edit.caret, selEnd = selStart) {
  const returnTo = document.activeElement !== ui.code ? document.activeElement : null;
  state.applying = true;
  ui.code.focus({ preventScroll: true });
  ui.code.setSelectionRange(edit.from, edit.to);
  let done = false;
  try {
    done = edit.insert === ''
      ? document.execCommand('delete', false)
      : document.execCommand('insertText', false, edit.insert);
  } catch { done = false; }
  if (!done) {
    ui.code.setRangeText(edit.insert, edit.from, edit.to, 'end');
    ui.code.dispatchEvent(new Event('input', { bubbles: true }));
  }
  ui.code.setSelectionRange(selStart, selEnd);
  state.applying = false;
  render();
  returnTo?.focus({ preventScroll: true });
}

ui.code.addEventListener('keydown', (e) => {
  if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
  const { value, selectionStart: start, selectionEnd: end } = ui.code;

  if (e.key === 'Escape') { state.escaped = true; return; }
  if (e.key === 'Tab') {
    if (state.escaped) { state.escaped = false; return; } // let focus move on
    e.preventDefault();
    if (e.shiftKey || value.slice(start, end).includes('\n')) {
      const edit = shiftLines(value, start, end, e.shiftKey ? -1 : 1, opts());
      if (edit) apply(edit, edit.selStart, edit.selEnd);
    } else {
      const u = unit();
      apply({ from: start, to: end, insert: u, caret: start + u.length });
    }
    return;
  }
  state.escaped = false;

  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    apply(enter(value, start, end, opts()));
    keepCaretVisible();
    return;
  }
  if (e.key === 'Backspace' && start === end) {
    const edit = backspace(value, start, opts());
    if (edit) { e.preventDefault(); apply(edit); }
  }
});

ui.code.addEventListener('input', (e) => {
  if (!state.applying) {
    if (e.inputType === 'insertText') {
      const edit = dedent(ui.code.value, ui.code.selectionStart);
      if (edit) apply(edit);
    }
    // Typing changes where things are, so "In selection" no longer knows its lines.
    if (find.scope) setScope(null);
  }
  render();
  keepCaretVisible();
  saveSoon();
});

// Copying with Ctrl+C also uses the "Copy as" setting.
ui.code.addEventListener('copy', (e) => {
  if (state.settings.copyAs !== 'code') return;
  const text = ui.code.value.slice(ui.code.selectionStart, ui.code.selectionEnd);
  if (!text) return;
  e.preventDefault();
  e.clipboardData.setData('text/plain', text);
  e.clipboardData.setData('text/html', toHtml(text));
});

// The textarea is exactly as tall as its text, so it should never scroll itself.
ui.code.addEventListener('scroll', () => { ui.code.scrollTop = 0; ui.code.scrollLeft = 0; });

let lastCaretLine = -1;
document.addEventListener('selectionchange', () => {
  if (document.activeElement !== ui.code) return;
  render();
  const line = caretLine();
  if (line !== lastCaretLine) { lastCaretLine = line; keepCaretVisible(); }
});

function duplicate() {
  const { value, selectionStart, selectionEnd } = ui.code;
  const edit = duplicateLines(value, selectionStart, selectionEnd);
  apply(edit, edit.selStart, edit.selEnd);
  ui.code.focus({ preventScroll: true });
  if (find.open) setScope({ start: edit.selStart, end: edit.selEnd });
  keepCaretVisible();
}

// ---------- Find and replace ----------

const findOptions = () => ({
  matchCase: ui.findCase.checked,
  wholeWord: ui.findWord.checked,
  from: find.scope?.start ?? 0,
  to: find.scope?.end ?? ui.code.value.length,
});

function setScope(scope) {
  find.scope = scope && scope.end > scope.start ? scope : null;
  ui.findScope.checked = Boolean(find.scope);
  if (find.open) updateFind({ keepCurrent: true });
}

function updateFind({ keepCurrent = false } = {}) {
  find.matches = findMatches(ui.code.value, ui.findInput.value, findOptions());
  if (!find.matches.length) find.current = -1;
  else if (keepCurrent && find.current >= 0) find.current = Math.min(find.current, find.matches.length - 1);
  else {
    // The first match at or after the caret.
    const at = Math.min(ui.code.selectionStart, ui.code.selectionEnd);
    const i = find.matches.findIndex((m) => m.start >= at);
    find.current = i === -1 ? 0 : i;
  }
  renderMarks();
  renderCount();
  if (!keepCurrent) ui.marks.querySelector('mark.is-current')?.scrollIntoView({ block: 'nearest' });
}

function renderCount() {
  if (!ui.findInput.value) ui.findCount.textContent = '';
  else if (!find.matches.length) ui.findCount.textContent = 'No matches';
  else ui.findCount.textContent = `${find.current + 1} of ${find.matches.length}`;
}

function renderMarks() {
  if (!find.open) { ui.marks.replaceChildren(); return; }
  const text = ui.code.value;
  const rows = [];
  let offset = 0;
  let k = 0;
  for (const line of text.split('\n')) {
    const row = document.createElement('div');
    const lineEnd = offset + line.length;
    if (find.scope && lineEnd >= find.scope.start && offset < find.scope.end) row.className = 'in-scope';
    let pos = offset;
    while (k < find.matches.length && find.matches[k].start < lineEnd) {
      const m = find.matches[k];
      row.append(text.slice(pos, m.start));
      const mark = document.createElement('mark');
      if (k === find.current) mark.className = 'is-current';
      mark.textContent = text.slice(m.start, m.end);
      row.append(mark);
      pos = m.end;
      k += 1;
    }
    row.append(text.slice(pos, lineEnd));
    rows.push(row);
    offset = lineEnd + 1;
  }
  ui.marks.replaceChildren(...rows);
}

function goTo(index) {
  if (!find.matches.length) return;
  find.current = (index + find.matches.length) % find.matches.length;
  const m = find.matches[find.current];
  ui.code.setSelectionRange(m.start, m.end);
  renderMarks();
  renderCount();
  ui.marks.querySelector('mark.is-current')?.scrollIntoView({ block: 'nearest' });
}

function openFind({ replace = false } = {}) {
  const { value, selectionStart: s, selectionEnd: e } = ui.code;
  const selected = value.slice(s, e);
  const startsLine = s === 0 || value[s - 1] === '\n';
  const endsLine = e === value.length || value[e] === '\n';
  find.open = true;
  ui.findBar.hidden = false;
  ui.findOpen.setAttribute('aria-expanded', 'true');
  if (selected && (selected.includes('\n') || (startsLine && endsLine))) {
    // Several lines selected (for example a block just duplicated): look only inside them.
    setScope({ start: s, end: e });
  } else if (selected) {
    setScope(null);
    ui.findInput.value = selected;
  }
  updateFind();
  const box = replace && ui.findInput.value ? ui.replaceInput : ui.findInput;
  box.focus();
  box.select();
}

function closeFind() {
  find.open = false;
  ui.findBar.hidden = true;
  ui.findOpen.setAttribute('aria-expanded', 'false');
  find.scope = null;
  ui.findScope.checked = false;
  renderMarks();
  const m = find.matches[find.current];
  ui.code.focus();
  if (m) ui.code.setSelectionRange(m.start, m.end);
}

function replaceCurrent() {
  const m = find.matches[find.current];
  if (!m) return;
  const text = ui.code.value;
  const insert = followCase(ui.replaceInput.value, text.slice(m.start, m.end), ui.findCase.checked);
  const index = find.current;
  apply({ from: m.start, to: m.end, insert, caret: m.start + insert.length });
  if (find.scope) find.scope.end += insert.length - (m.end - m.start);
  updateFind({ keepCurrent: true });
  // The replaced text may itself still match (e.g. replacing "a" with "ab"), so move past it.
  const next = find.matches.findIndex((x) => x.start >= m.start + insert.length);
  if (find.matches.length) goTo(next === -1 ? 0 : next);
  else find.current = index;
  saveSoon();
}

function replaceEvery() {
  const { edit, count, delta } = replaceAll(ui.code.value, ui.findInput.value, ui.replaceInput.value, findOptions());
  if (!edit) return;
  apply(edit);
  if (find.scope) find.scope.end += delta;
  updateFind();
  say(`Replaced ${count}.`);
  saveSoon();
}

ui.findOpen.addEventListener('click', () => (find.open ? closeFind() : openFind()));
ui.findClose.addEventListener('click', closeFind);
ui.findNext.addEventListener('click', () => goTo(find.current + 1));
ui.findPrev.addEventListener('click', () => goTo(find.current - 1));
ui.replaceOne.addEventListener('click', replaceCurrent);
ui.replaceAllButton.addEventListener('click', replaceEvery);
ui.findInput.addEventListener('input', () => updateFind());
ui.findCase.addEventListener('change', () => updateFind());
ui.findWord.addEventListener('change', () => updateFind());
ui.findScope.addEventListener('change', () => {
  if (!ui.findScope.checked) { setScope(null); return; }
  const { selectionStart: s, selectionEnd: e } = ui.code;
  if (e > s) setScope({ start: s, end: e });
  else {
    ui.findScope.checked = false;
    ui.findCount.textContent = 'Select some lines first';
  }
});
for (const box of [ui.findInput, ui.replaceInput]) {
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeFind(); return; }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (box === ui.replaceInput) {
      if (e.ctrlKey || e.metaKey) replaceEvery(); else replaceCurrent();
    } else {
      goTo(find.current + (e.shiftKey ? -1 : 1));
    }
  });
}

document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const key = e.key.toLowerCase();
  if (key === 'f' || key === 'h') { e.preventDefault(); openFind({ replace: key === 'h' }); }
  else if (key === 'd' && e.shiftKey) { e.preventDefault(); duplicate(); }
});

// ---------- Tool bar ----------

let messageTimer = null;
function say(text) {
  ui.message.textContent = text;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => { ui.message.textContent = ''; }, 2500);
}

ui.copy.addEventListener('click', async () => {
  const text = ui.code.value;
  const lines = text.split('\n').length;
  try {
    if (state.settings.copyAs === 'code' && window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([toHtml(text)], { type: 'text/html' }),
      })]);
    } else {
      await navigator.clipboard.writeText(text);
    }
    say(`Copied ${lines} ${lines === 1 ? 'line' : 'lines'}.`);
  } catch {
    ui.code.focus();
    ui.code.select();
    say('Press Ctrl+C to copy.');
  }
});

ui.download.addEventListener('click', () => {
  const first = ui.code.value.match(/\b(?:FUNCTION|PROCEDURE|SUBROUTINE|CLASS)\s+([A-Za-z_]\w*)/i)?.[1];
  const name = `${first ?? `pseudocode-slot-${state.slot + 1}`}.txt`;
  const url = URL.createObjectURL(new Blob([ui.code.value], { type: 'text/plain' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

ui.duplicate.addEventListener('click', duplicate);

ui.clear.addEventListener('click', () => {
  if (!ui.code.value) return;
  apply({ from: 0, to: ui.code.value.length, insert: '', caret: 0 });
  ui.code.focus();
  save();
  say('Cleared. Ctrl+Z brings it back.');
});

ui.slot.addEventListener('change', () => {
  const chosen = Number(ui.slot.value);
  save();
  state.slot = chosen;
  ui.code.value = state.slots[state.slot];
  ui.code.setSelectionRange(0, 0);
  if (find.scope) setScope(null);
  save();
  render();
});

setupSettingsMenu($('settings-toggle'), $('settings-menu'));
ui.indentUnit.addEventListener('change', () => { state.settings.indent = ui.indentUnit.value; save(); applySettings(); });
ui.tabWidth.addEventListener('change', () => { state.settings.tabWidth = Number(ui.tabWidth.value); save(); applySettings(); });
ui.colours.addEventListener('change', () => { state.settings.colours = ui.colours.value; save(); applySettings(); });
ui.copyAs.addEventListener('change', () => { state.settings.copyAs = ui.copyAs.value; save(); });

window.addEventListener('pagehide', save);

// ---------- Start ----------

ui.blockList.replaceChildren(...BLOCKS.map((b) => {
  const li = document.createElement('li');
  li.textContent = [b.open, ...(b.middle ?? []), b.close].join(' … ');
  return li;
}));

if (!load()) state.slots[0] = EXAMPLE;
ui.code.value = state.slots[state.slot];
renderSlots();
applySettings();
