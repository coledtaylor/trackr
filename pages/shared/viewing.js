/**
 * What the plugin's tabs on screen show, as the panel hears it from them.
 *
 * A tab says when it goes off screen, but not reliably when it closes: Floti
 * ends its way to the other pages along with it, and a page on another device
 * can stop at any time. So the panel keeps asking, and a tab that leaves
 * `MISSED_ASKS` asks in a row unanswered is taken as closed.
 */

/**
 * @typedef {import('./logic.js').Viewing} Viewing
 * @typedef {Viewing & { at: number }} TabView `at` is when the tab came on screen
 */

/** How often the panel asks. */
export const ASK_EVERY_MS = 2000

/** More than one, so that a slow answer from another device does not drop its tab. */
export const MISSED_ASKS = 2

export class ViewingTabs {
  /** @type {Map<string, { view: TabView, unanswered: number }>} */
  #tabs = new Map()

  get size() {
    return this.#tabs.size
  }

  /**
   * Takes what a tab said it shows, or that it is off screen.
   *
   * @param {string} tab
   * @param {TabView | null} view null when it is off screen
   * @returns {boolean} whether what is marked as on screen may have changed
   */
  heard(tab, view) {
    if (view === null) return this.#tabs.delete(tab)
    const known = this.#tabs.get(tab)?.view
    this.#tabs.set(tab, { view, unanswered: 0 })
    return known === undefined || known.kind !== view.kind || known.uid !== view.uid
  }

  /**
   * Counts an ask that is about to be sent to every tab, and drops the tabs
   * that left the ones before it unanswered.
   *
   * @returns {boolean} whether a tab was dropped
   */
  asking() {
    let dropped = false
    for (const [tab, entry] of this.#tabs) {
      if (entry.unanswered >= MISSED_ASKS) {
        this.#tabs.delete(tab)
        dropped = true
      } else {
        entry.unanswered += 1
      }
    }
    return dropped
  }

  /**
   * @param {Viewing['kind']} kind
   * @param {number} uid
   */
  shows(kind, uid) {
    for (const { view } of this.#tabs.values()) if (view.kind === kind && view.uid === uid) return true
    return false
  }

  /** What the tabs show, the most recently shown first. */
  latestFirst() {
    return [...this.#tabs.values()].map((entry) => entry.view).sort((a, b) => b.at - a.at)
  }
}
