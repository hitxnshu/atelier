/** Replaces share-link tokens in a URL path, so request logs never hold a working link. */
export function redactShareTokens(url: string | undefined): string | undefined {
  return url?.replace(/(\/share\/)[^/?#]+/g, '$1[token]');
}
