// Test only: the Worker never imports this. The one way a test may send a real request: to a
// server the test started itself on this machine (127.0.0.1), and nowhere else. It is what lets
// the tile relay's tests see what a real `fetch` does with a redirect and with a time limit.
//
// Import this file before lib/testdb.ts: that one puts a guard in `fetch`'s place, and this
// keeps the real one from before.

const real = globalThis.fetch;

/** A `fetch` that sends whatever it is given (the headers, the signal, the redirect mode) to one
 *  path of a server on this machine, whatever address it was asked for. */
export const toThisMachine = (port: number, path: string): typeof fetch =>
  ((_url: unknown, init?: RequestInit) => real(`http://127.0.0.1:${port}${path.startsWith('/') ? path : `/${path}`}`, init)) as typeof fetch;
