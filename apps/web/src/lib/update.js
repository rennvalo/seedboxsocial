// After the site is updated, a tab opened earlier still asks for the old
// build's files, which no longer exist. These helpers reload the page once to
// pick up the new build (guarded, so a real outage can't cause a reload loop).

const KEY = 'sbs.updateReload'

/** True if this error means a code file from an older build couldn't load. */
export const isStaleBuildError = err =>
  /dynamically imported module|Importing a module script failed|MIME type|module script|Unable to preload|error loading dynamically/i.test(String(err?.message || err))

/** Reload once to get the new build. Returns false if it just did (avoid loops). */
export function reloadForUpdate () {
  const last = Number(sessionStorage.getItem(KEY) || 0)
  if (Date.now() - last < 60_000) return false
  sessionStorage.setItem(KEY, String(Date.now()))
  sessionStorage.setItem('sbs.updated', '1')
  location.reload()
  return true
}
