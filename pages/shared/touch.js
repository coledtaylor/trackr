/**
 * Whether the page is in Floti's phone app, which sets `data-touch` on `<html>`
 * before any of the page's scripts run and never changes it.
 *
 * There a tab is a page pushed over the last one, a finger has no hover, and
 * no drag or keyboard shortcut may be the only way to do a thing. The sheets
 * lay out by width and by the same attribute; what the scripts draw another
 * way asks here.
 */
export function isTouch() {
  return document.documentElement.hasAttribute('data-touch')
}

/**
 * Words with the keys that act on them, like "Title · Enter saves". On a phone
 * the words alone: a button beside the field does it.
 *
 * @param {string} words
 * @param {string} keys
 */
export function withKeys(words, keys) {
  return isTouch() ? words : `${words} · ${keys}`
}
