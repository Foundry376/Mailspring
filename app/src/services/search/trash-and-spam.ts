// Whether a search query asks for mail in trash or spam.
export function searchesTrashOrSpam(query: string) {
  return /in: ?['"]?(trash|spam)/i.test(query);
}

/**
 * The query the search bar runs for what the user typed: unless it asks for trash or spam, they
 * are left out to keep the results useful.
 */
export function excludingTrashAndSpam(query: string) {
  const trimmed = query.trim();
  return searchesTrashOrSpam(trimmed) ? trimmed : `(${trimmed}) NOT (in:trash OR in:spam)`;
}
