/** Only a path on this site, never another website (//host or /\host). */
export function safeNext(value: string | null | undefined, fallback = "/dashboard") {
  return value && /^\/(?![/\\])/.test(value) ? value : fallback;
}
