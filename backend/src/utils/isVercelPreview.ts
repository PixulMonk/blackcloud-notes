// Vercel names previews <project>[-<hash or git branch>]-<scope>.vercel.app.
// Requiring our scope keeps out look-alike projects under other accounts.
const PREVIEW_ORIGIN =
  /^https:\/\/blackcloud-notes-frontend(-[a-z0-9-]+)?-pixulmonks-projects\.vercel\.app$/;

export const isVercelPreview = (origin: string): boolean =>
  PREVIEW_ORIGIN.test(origin);
