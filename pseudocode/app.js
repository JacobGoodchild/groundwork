// The pseudocode editor page. The rules for Enter, Tab and closing keywords are in pseudo.js;
// this file wires them to the textarea, draws the coloured text and saves the work.

import { BLOCKS, enter, dedent, shiftLines, backspace, tokens, toHtml } from './pseudo.js';
import { EXAMPLE } from './example.js';
import { setupSettingsMenu } from '../assets/settings-menu.js';

const $ = (id) => document.getElementById(id);
const ui = {
  code: $('code'), gutter: $('gutter'), backdrop: $('backdrop'), slot: $('slot'),
  copy: $('copy'), download: $('download'), clear: $('clear'), message: $('message'),
  indentUnit: $('indent-unit'), tabWidth: $('tab-width'), colours: $('colours'), copyAs: $('copy-as'),
  blockList: $('block-list'), editor: document.querySelector('.pseudo-editor'),
};

const STORAGE_KEY = 'groundwork.pseudocode';
const SLOT_COUNT = 6;

const state = {
  slot: 0,
  slots: Array(SLOT_COUNT).fill(''),
  settings: { indent: 'tab', tabWidth: 4, colours: 'on', copyAs: 'plain' },
  escaped: false, // Esc was pressed, so the next Tab leaves the editor
  applying: false,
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
  const line = caretLine();
  if (text !== drawnText) {
    const lines = text.split('\n');
    const gutter = [];
    const back = [];
    lines.forEach((l, i) => {
      const g = document.createElement('div');
      g.textContent = i + 1;
      gutter.push(g);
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
      back.push(b);
    });
    ui.gutter.replaceChildren(...gutter);
    ui.backdrop.replaceChildren(...back);
    drawnText = text;
    drawnCaretLine = -1;
  }
  if (line !== drawnCaretLine) {
    ui.backdrop.children[drawnCaretLine]?.classList.remove('is-caret');
    ui.backdrop.children[line]?.classList.add('is-caret');
    drawnCaretLine = line;
  }
  syncScroll();
}

function syncScroll() {
  ui.gutter.scrollTop = ui.code.scrollTop;
  ui.backdrop.scrollTop = ui.code.scrollTop;
  ui.backdrop.scrollLeft = ui.code.scrollLeft;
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
  state.applying = true;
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
    const edit = enter(value, start, end, opts());
    apply(edit);
    keepCaretVisible();
    return;
  }
  if (e.key === 'Backspace' && start === end) {
    const edit = backspace(value, start, opts());
    if (edit) { e.preventDefault(); apply(edit); }
  }
});

ui.code.addEventListener('input', (e) => {
  if (!state.applying && e.inputType === 'insertText') {
    const edit = dedent(ui.code.value, ui.code.selectionStart);
    if (edit) apply(edit);
  }
  render();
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

function keepCaretVisible() {
  const lineHeight = parseFloat(getComputedStyle(ui.code).lineHeight) || 22;
  const top = caretLine() * lineHeight;
  const view = ui.code.clientHeight - 2 * lineHeight;
  if (top > ui.code.scrollTop + view) ui.code.scrollTop = top - view;
  syncScroll();
}

ui.code.addEventListener('scroll', syncScroll);
document.addEventListener('selectionchange', () => { if (document.activeElement === ui.code) render(); });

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

ui.clear.addEventListener('click', () => {
  if (!ui.code.value) return;
  ui.code.focus();
  apply({ from: 0, to: ui.code.value.length, insert: '', caret: 0 });
  save();
  say('Cleared. Ctrl+Z brings it back.');
});

ui.slot.addEventListener('change', () => {
  const chosen = Number(ui.slot.value);
  save();
  state.slot = chosen;
  ui.code.value = state.slots[state.slot];
  ui.code.scrollTop = 0;
  ui.code.setSelectionRange(0, 0);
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
