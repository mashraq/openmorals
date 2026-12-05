/**
 * One plain line for a host's notice (P-12): every run of whitespace or control characters, line breaks included,
 * becomes one space, and the ends are trimmed. Hosts show a reason on one line, and a rule's reason written as a
 * YAML block (`reason: |`) would otherwise carry its line breaks into the notice.
 */
export function oneLine(s: string): string {
  return s.replace(/[\s\u0000-\u001f\u007f-\u009f]+/gu, ' ').trim();
}
