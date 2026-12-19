/**
 * Sent by the server, as a Hocuspocus stateless message, just before it closes a connection
 * whose access changed. WHY a message as well as the close: the proxy in front of Render held
 * browsers' sockets open for about 17 seconds after the server dropped them, so the browser kept
 * typing into a dead connection. Data messages get through at once; the browser then reconnects
 * and the server decides afresh. Clients cannot broadcast stateless messages to each other.
 */
export const ACCESS_CHANGED_SIGNAL = 'access-changed';

/** Broadcast to a document's open editors when its comments change, so they refetch. */
export const COMMENTS_CHANGED_SIGNAL = 'comments-changed';
