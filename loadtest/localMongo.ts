/**
 * True only for mongodb:// with no credentials and every host on this machine. A prefix check
 * is not enough: "mongodb://localhost:27017,db.example.net/x" lists a second host, and in
 * "mongodb://localhost:pw@db.example.net/x" "localhost" is a user name.
 */
export function isLocalMongo(uri: string): boolean {
  const match = /^mongodb:\/\/([^/?#]*)/.exec(uri);
  if (!match?.[1] || match[1].includes('@')) return false;
  return match[1]
    .split(',')
    .every((host) => /^(127\.0\.0\.1|localhost|\[::1\])(:\d{1,5})?$/.test(host));
}
