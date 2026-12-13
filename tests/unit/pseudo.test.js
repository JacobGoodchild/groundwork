import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { classify, closerFor, isClosed, enter, dedent, shiftLines, backspace, tokens, toHtml } from '../../pseudocode/pseudo.js';

// Applies an edit and returns the text with a | where the caret ends up.
function run(text, edit) {
  if (!edit) return null;
  const out = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
  const caret = edit.caret ?? edit.selStart;
  return out.slice(0, caret) + '|' + out.slice(caret);
}
// Presses Enter at the | in `text`.
function pressEnter(text, opts) {
  const at = text.indexOf('|');
  const t = text.replace('|', '');
  return run(t, enter(t, at, at, opts));
}
function typed(text) {
  const at = text.indexOf('|');
  const t = text.replace('|', '');
  return run(t, dedent(t, at));
}

describe('reading lines', () => {
  test('finds openers, closers and middles in any capitals', () => {
    assert.equal(classify('IF x > 5 THEN').kind, 'open');
    assert.equal(classify('\tfor (x TO WIDTH):').kind, 'open');
    assert.equal(classify('FOREACH (file in files)').block.close, 'ENDFOREACH');
    assert.equal(classify('ENDIF').kind, 'close');
    assert.equal(classify('end if').kind, 'close');
    assert.equal(classify('ELSE IF y THEN').kind, 'middle');
    assert.equal(classify('CATCH SomeException').kind, 'middle');
    assert.equal(classify('PUBLIC FUNCTION Area()').kind, 'open');
    assert.equal(classify('RETURN false'), null);
    assert.equal(classify('IFFY = 3'), null);
    assert.equal(classify('IF x THEN y ENDIF'), null);
    assert.equal(classify('// IF this is a comment'), null);
  });

  test('closers copy the capitals of the opener', () => {
    const c = (line) => { const r = classify(line); return closerFor(r.word, r.block); };
    assert.equal(c('IF x THEN'), 'ENDIF');
    assert.equal(c('if x then'), 'endif');
    assert.equal(c('If x Then'), 'EndIf');
    assert.equal(c('REPEAT'), 'UNTIL');
    assert.equal(c('repeat'), 'until');
    assert.equal(c('While x'), 'EndWhile');
  });

  test('knows when a block is already closed', () => {
    assert.equal(isClosed(['IF a THEN', '\tb', 'ENDIF'], 0), true);
    assert.equal(isClosed(['IF a THEN', '\tb', 'ELSE', '\tc', 'ENDIF'], 0), true);
    assert.equal(isClosed(['IF a THEN', 'b = 1'], 0), false);
    assert.equal(isClosed(['\tIF a THEN', 'ENDFUNCTION'], 0), false);
    assert.equal(isClosed(['IF a THEN', '', '\t', 'ENDIF'], 0), true);
  });
});

describe('Enter', () => {
  test('fills in the closing keyword and indents the line inside', () => {
    assert.equal(pressEnter('IF x > 5 THEN|'), 'IF x > 5 THEN\n\t|\nENDIF');
    assert.equal(pressEnter('\tFOR (x TO W):|'), '\tFOR (x TO W):\n\t\t|\n\tENDFOR');
    assert.equal(pressEnter('repeat|'), 'repeat\n\t|\nuntil');
    assert.equal(pressEnter('FUNCTION Area(w, h)|', { unit: '    ' }), 'FUNCTION Area(w, h)\n    |\nENDFUNCTION');
  });

  test('does not add a second closer', () => {
    assert.equal(pressEnter('IF a THEN|\nENDIF'), 'IF a THEN\n\t|\nENDIF');
    assert.equal(pressEnter('IF a THEN|\n\tb = 1\nENDIF'), 'IF a THEN\n\t|\n\tb = 1\nENDIF');
  });

  test('indents after ELSE and CATCH without adding anything', () => {
    assert.equal(pressEnter('IF a THEN\n\tb\nELSE|\nENDIF'), 'IF a THEN\n\tb\nELSE\n\t|\nENDIF');
    assert.equal(pressEnter('TRY\n\tx\nCATCH|\nENDTRY'), 'TRY\n\tx\nCATCH\n\t|\nENDTRY');
  });

  test('keeps the indentation of an ordinary line', () => {
    assert.equal(pressEnter('\t\tcount++|'), '\t\tcount++\n\t\t|');
    assert.equal(pressEnter('\t\t|'), '\t\t\n\t\t|');
    assert.equal(pressEnter('\tRETURN| x'), '\tRETURN\n\t|x');
  });

  test('splitting an opener in the middle does not add a closer', () => {
    assert.equal(pressEnter('IF a| THEN'), 'IF a\n|THEN');
  });
});

describe('closing keywords line up by themselves', () => {
  test('ENDIF, ELSE and UNTIL move back to their block', () => {
    assert.equal(typed('IF a THEN\n\tb\n\tENDIF|'), 'IF a THEN\n\tb\nENDIF|');
    assert.equal(typed('\tIF a THEN\n\t\tb\n\t\tELSE|'), '\tIF a THEN\n\t\tb\n\tELSE|');
    assert.equal(typed('REPEAT\n\tx\n\tUNTIL|'), 'REPEAT\n\tx\nUNTIL|');
    assert.equal(typed('FOR a\n\tFOR b\n\t\tc\n\tENDFOR\n\tENDFOR|'), 'FOR a\n\tFOR b\n\t\tc\n\tENDFOR\nENDFOR|');
  });

  test('leaves lines alone that are already right or are not keywords', () => {
    assert.equal(typed('IF a THEN\n\tb\nENDIF|'), null);
    assert.equal(typed('IF a THEN\n\tcount|'), null);
    assert.equal(typed('IF a THEN\n\tENDIF x|'), null);
  });
});

describe('Tab and Shift+Tab', () => {
  test('indent and un-indent every selected line', () => {
    const text = 'a\nb\n\nc';
    const e = shiftLines(text, 0, text.length, 1);
    assert.equal(text.slice(0, e.from) + e.insert + text.slice(e.to), '\ta\n\tb\n\n\tc');
    const back = '\ta\n    b\nc';
    const f = shiftLines(back, 0, back.length, -1);
    assert.equal(f.insert, 'a\nb\nc');
  });

  test('Shift+Tab with no selection moves the caret with the line', () => {
    const text = '\t\tx = 1';
    const e = shiftLines(text, 4, 4, -1);
    assert.equal(e.insert, '\tx = 1');
    assert.equal(e.selStart, 3);
  });

  test('Backspace removes a whole level of spaces', () => {
    assert.equal(run('        ', backspace('        ', 8, { unit: '    ' })), '    |');
    assert.equal(backspace('\t\t', 2, { unit: '\t' }), null);
    assert.equal(backspace('  x', 3, { unit: '    ' }), null);
  });
});

describe('colours and copying', () => {
  test('splits a line into keywords, strings, comments and indentation', () => {
    const t = tokens('\tIF name = "Ann" THEN // check');
    assert.deepEqual(t.map((x) => x.type), ['indent', 'keyword', 'text', 'text', 'text', 'string', 'text', 'keyword', 'text', 'comment']);
    assert.equal(t.map((x) => x.text).join(''), '\tIF name = "Ann" THEN // check');
  });

  test('every character of a line is kept', () => {
    for (const line of ['    x = “curly” + ‘q’', 'a[1, 2] = 3.5', '  odd', 'FOR i = 0 TO 9']) {
      assert.equal(tokens(line).map((x) => x.text).join(''), line);
    }
  });

  test('HTML for pasting keeps tabs and escapes symbols', () => {
    const html = toHtml('IF a < b THEN\n\tx\n');
    assert.match(html, /IF a &lt; b THEN/);
    assert.match(html, /\tx/);
    assert.match(html, /white-space:pre-wrap/);
    assert.equal((html.match(/<p /g) || []).length, 3);
  });
});

import { findMatches, followCase, replaceAll, duplicateLines } from '../../pseudocode/pseudo.js';

describe('find and replace', () => {
  const text = 'FOREACH city In Cities\n\tcityName = Names[city.X]\n\tmax = x';

  test('finds every match, ignoring case unless asked', () => {
    assert.equal(findMatches(text, 'city').length, 3); // not inside "Cities"
    assert.equal(findMatches(text, 'City', { matchCase: true }).length, 0);
    assert.equal(findMatches(text, 'x', { wholeWord: true }).length, 2); // the X in city.X, and x; not max
    assert.equal(findMatches(text, 'x').length, 3);
    assert.deepEqual(findMatches('a.b', '.'), [{ start: 1, end: 2 }]);
    assert.deepEqual(findMatches(text, ''), []);
  });

  test('only looks inside the given range', () => {
    const second = text.indexOf('\n') + 1;
    assert.equal(findMatches(text, 'city', { from: second }).length, 2);
  });

  test('a lower-case replacement follows the capitals it replaces', () => {
    assert.equal(followCase('town', 'city'), 'town');
    assert.equal(followCase('town', 'City'), 'Town');
    assert.equal(followCase('town', 'CITY'), 'TOWN');
    assert.equal(followCase('tOWn', 'city'), 'tOWn');
    assert.equal(followCase('town', 'City', true), 'town');
  });

  test('replace all is one edit and keeps capitals', () => {
    const { edit, count } = replaceAll(text, 'city', 'town');
    assert.equal(count, 3);
    const out = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
    assert.equal(out, 'FOREACH town In Cities\n\ttownName = Names[town.X]\n\tmax = x');
    assert.equal(replaceAll(text, 'zzz', 'y').edit, null);
  });

  test('duplicate copies the selected lines underneath and selects the copy', () => {
    const t = 'a\n\tFOREACH e\n\t\tx\n\tENDFOREACH\nb';
    const s = t.indexOf('\tFOREACH');
    const e = t.indexOf('ENDFOREACH') + 3;
    const d = duplicateLines(t, s, e);
    const out = t.slice(0, d.from) + d.insert + t.slice(d.to);
    assert.equal(out, 'a\n\tFOREACH e\n\t\tx\n\tENDFOREACH\n\tFOREACH e\n\t\tx\n\tENDFOREACH\nb');
    assert.equal(out.slice(d.selStart, d.selEnd), '\tFOREACH e\n\t\tx\n\tENDFOREACH');
  });
});
