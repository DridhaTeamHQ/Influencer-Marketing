/** The dashboard lives under this path; everything else on the domain (except /r/ and /go/ links) goes to the main site. */
export const ADMIN_BASE = "/dridha";

export const routes = {
  dashboard: ADMIN_BASE,
  influencers: `${ADMIN_BASE}/influencers`,
  influencer: (id: string) => `${ADMIN_BASE}/influencers/${id}`,
  /** Tamada Media's LinkedIn partner link, listed with the influencers. */
  linkedin: `${ADMIN_BASE}/influencers/linkedin`,
  /** Overall, `?store=play` or `?store=apple`. */
  stores: `${ADMIN_BASE}/stores`,
  /** CSV imports, typed-in deletions and store rankings. `?section=` picks the form. */
  storesImport: `${ADMIN_BASE}/import`,
  social: `${ADMIN_BASE}/social`,
  instagram: `${ADMIN_BASE}/social/instagram`,
  facebook: `${ADMIN_BASE}/social/facebook`,
  youtube: `${ADMIN_BASE}/social/youtube`,
  /** Meta and Google ad performance, selected with `?platform=`. */
  ads: `${ADMIN_BASE}/ads`,
  /** Sign-ups in the DailyMattr app per day, iOS and Android, read from the DailyMattr admin API. */
  appUsers: `${ADMIN_BASE}/app-users`,
  /** The linked WhatsApp number, who gets the ads report on it, and when. */
  whatsapp: `${ADMIN_BASE}/whatsapp`,
  /** Dashboard logins and their roles. */
  users: `${ADMIN_BASE}/users`,
  login: `${ADMIN_BASE}/login`,
};

/** Where visitors land when they open any non-dashboard, non-link URL. */
export const PUBLIC_SITE_URL = process.env.PUBLIC_SITE_URL ?? "https://www.dailymattr.com";
