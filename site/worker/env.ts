// Bindings the Worker runs with. DB comes from wrangler.jsonc; the secrets are set
// with `wrangler secret put` and never appear in the repo. Three are needed: SITE_PASSWORD,
// SESSION_SECRET and INGEST_TOKEN (index.ts `configured`).

export interface Env {
  DB: D1Database;
  /** The site's own address, https://…, and the address its mail comes from: variables, no secrets (lib/site-address.ts). */
  SITE_URL?: string;
  MAIL_FROM?: string;
  /** Which deploy runs (wrangler.jsonc version_metadata): lib/cache.ts keeps each number under it. Not set in the tests. */
  BUILD?: { id: string };
  /** His login password. */
  SITE_PASSWORD: string;
  /** Signs session cookies and keys every secret comparison. */
  SESSION_SECRET: string;
  /** The bearer token the run presents on /api/*. */
  INGEST_TOKEN: string;
  /** The ntfy topic his phone is subscribed to. Optional: without it no push goes by ntfy, and the
   *  owner's go by the app alone, as everyone else's do (push.ts `doorOf`). */
  NTFY_TOPIC?: string;
  /** An ntfy access token (tk_…) of his account, when the topic is one he reserved: only it may
   *  publish there. Optional: without it a push goes out as before, to a topic anyone who knows
   *  its name could read and write. */
  NTFY_TOKEN?: string;
  /** Another ntfy server than ntfy.sh: a stand-in when the Worker is run locally. Not set in production. */
  NTFY_URL?: string;
  NTFY_WAIT_MS?: string;   // ms a batch waits for one push, a whole number up to 10000; 4000 when not set
  /** The site's own key for its pushes to the app (VAPID, RFC 8292): a P-256 private key as JWK,
   *  made once on the Mac and piped into `wrangler secret put`, never printed and never in the
   *  repo. Optional: without it the site offers no notifications, and ntfy, when it is set, carries
   *  every push. */
  VAPID_KEY?: string;
  /** 'off': no night, pushes go out at any hour (push.ts `night`). For the tests and a local
   *  Worker, whose clocks are not his night. Never set live. */
  QUIET_NIGHT?: string;
  /** The mail provider, for the sign-in code mail (mail.ts speaks its API): an OAuth client, its
   *  refresh token and the mail account it sends from. Optional, all four or none: without them the
   *  sign-in page is the owner's password form (signin.ts). */
  ZOHO_CLIENT_ID?: string;
  ZOHO_CLIENT_SECRET?: string;
  ZOHO_REFRESH_TOKEN?: string;
  ZOHO_ACCOUNT_ID?: string;
}
