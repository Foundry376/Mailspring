/**
 * Percent-escapes the characters of a URI that need it and keeps the escapes it already has, for
 * links that arrive unescaped or only partially escaped. `encodeURI(decodeURI(uri))` isn't
 * equivalent: decodeURI keeps the escapes of reserved characters, so "%3A" would become "%253A".
 */
export function escapeURIOnce(uri: string) {
  return encodeURI(uri).replace(/%25(?=[0-9a-f]{2})/gi, '%');
}
