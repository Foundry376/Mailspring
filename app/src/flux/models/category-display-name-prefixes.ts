// The IMAP root names Category.displayName drops from a path, with the delimiter after them.
//
// Local search matches on them too, and flux/attributes loads local search. Importing a model
// here would load Model, which needs flux/attributes, before flux/attributes is ready.
export const DisplayNamePrefixes = [
  'INBOX',
  '[Gmail]',
  '[Google Mail]',
  '[Mailspring]',
  'Mailspring',
];
