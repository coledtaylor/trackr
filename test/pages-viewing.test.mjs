import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { MISSED_ASKS, ViewingTabs } from '../pages/shared/viewing.js'

/**
 * @param {number} uid
 * @param {number} [at]
 * @returns {import('../pages/shared/viewing.js').TabView}
 */
const item = (uid, at = 1) => ({ kind: 'item', uid, at })

describe('ViewingTabs', () => {
  it('marks what a tab shows until the tab goes off screen', () => {
    const tabs = new ViewingTabs()
    assert.equal(tabs.heard('a', item(8)), true)
    assert.equal(tabs.shows('item', 8), true)
    assert.equal(tabs.shows('project', 8), false)
    assert.equal(tabs.heard('a', null), true)
    assert.equal(tabs.shows('item', 8), false)
  })

  it('reports no change for an answer that says the same, or a tab it never had', () => {
    const tabs = new ViewingTabs()
    tabs.heard('a', item(8))
    assert.equal(tabs.heard('a', item(8)), false)
    assert.equal(tabs.heard('b', null), false)
    assert.equal(tabs.heard('a', item(9)), true)
  })

  it('drops a tab that stops answering, and only that one', () => {
    const tabs = new ViewingTabs()
    tabs.heard('closed', item(8))
    tabs.heard('open', item(9))
    for (let ask = 0; ask < MISSED_ASKS; ask++) {
      assert.equal(tabs.asking(), false)
      tabs.heard('open', item(9))
    }
    assert.equal(tabs.asking(), true)
    assert.equal(tabs.shows('item', 8), false)
    assert.equal(tabs.shows('item', 9), true)
  })

  it('keeps a row marked while another tab shows the same thing', () => {
    const tabs = new ViewingTabs()
    tabs.heard('a', item(8))
    tabs.heard('b', item(8))
    tabs.heard('a', null)
    assert.equal(tabs.shows('item', 8), true)
  })

  it('lists the most recently shown first', () => {
    const tabs = new ViewingTabs()
    tabs.heard('a', item(8, 10))
    tabs.heard('b', item(9, 30))
    tabs.heard('c', item(7, 20))
    assert.deepEqual(tabs.latestFirst().map((view) => view.uid), [9, 7, 8])
  })
})
