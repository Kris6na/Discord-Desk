// A link button is stored as "label | url | emoji". A literal | is written as \|
export const escapeButtonPart = (v) => String(v || '').replace(/\|/g, '\\|');

export const splitButtonLine = (line) =>
  String(line || '')
    .replace(/\\\|/g, '\u0001')
    .split('|')
    .map((x) => x.replace(/\u0001/g, '|').trim());
