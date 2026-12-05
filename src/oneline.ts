/**
 * Text for one line of a host's notice (P-12, 0.58.2). Hosts show a notice on one line, and a rule's reason written as
 * a YAML block (`reason: |`) would otherwise carry its line breaks into it.
 */

// Line breaks, other control characters, and the zero-width and direction controls that can reorder or hide text
// (U+200D, which joins emoji, is left alone).
const INVISIBLE = '\\u0000-\\u001f\\u007f-\\u009f\\u061c\\u200b\\u200c\\u200e\\u200f\\u202a-\\u202e\\u2060-\\u2064\\u2066-\\u2069\\ufeff';
const FOLD = new RegExp(`[\\s${INVISIBLE}]+`, 'gu');
const BREAK = /\r\n|[\n\r\u000b\u000c\u0085\u2028\u2029]/gu;
const HIDDEN = new RegExp(`[${INVISIBLE}]`, 'gu');

/** Prose (a reason, a rule, a note): every run of whitespace and invisible characters becomes one space; ends trimmed. */
export function oneLine(s: string): string {
  return s.replace(FOLD, ' ').trim();
}

/**
 * A command the person approves: shown on one line, but never silently joined, since a line break separates shell
 * commands and `ls # note` followed by `rm -rf ~` must not read as one `ls`. A line break shows as ⏎, a tab as a
 * space, any other invisible character as its code (`‮`).
 */
export function visibleLine(s: string): string {
  return s.replace(BREAK, ' ⏎ ').replace(/\t/gu, ' ').replace(HIDDEN, (c) => `\\u${c.codePointAt(0)!.toString(16).padStart(4, '0')}`);
}
