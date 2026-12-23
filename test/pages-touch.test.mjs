import assert from 'node:assert/strict'
import { afterEach, before, describe, it } from 'node:test'
import { isTouch, withKeys } from '../pages/shared/touch.js'

/**
 * What the pages do another way in Floti's phone app, which sets `data-touch`
 * on `<html>`. Here `document` and `floti` are stand-ins with only what these
 * functions touch.
 */

/** @type {any} */
const globals = globalThis

/** @param {boolean} touch */
function page(touch) {
  globals.document = { documentElement: { hasAttribute: (/** @type {string} */ name) => touch && name === 'data-touch' } }
}

afterEach(() => {
  delete globals.document
})

describe('withKeys', () => {
  it('names the keys on a desktop, and only the words on a phone', () => {
    page(false)
    assert.equal(isTouch(), false)
    assert.equal(withKeys('Title', 'Enter saves'), 'Title · Enter saves')
    page(true)
    assert.equal(isTouch(), true)
    assert.equal(withKeys('Title', 'Enter saves'), 'Title')
  })
})

describe('opening an item', () => {
  /** @type {typeof import('../pages/shared/work.js')} */
  let work
  /** @type {{ params: unknown, preview: boolean }[]} */
  let opened = []

  const item = { uid: 8, id: 'TC-8', title: 'Forecast card' }

  before(async () => {
    // work.js opens its channel as it loads; a real one would hold the test process open.
    const channel = globals.BroadcastChannel
    globals.BroadcastChannel = class {}
    globals.floti = {
      surface: { keep() {} },
      tabs: {
        open: async (/** @type {string} */ _tab, /** @type {unknown} */ params, /** @type {{ preview: boolean }} */ options) => {
          opened.push({ params, preview: options.preview })
        }
      }
    }
    work = await import('../pages/shared/work.js')
    globals.BroadcastChannel = channel
  })

  afterEach(() => {
    opened = []
  })

  it('previews on a click and stays on a double click, on a desktop', async () => {
    page(false)
    const on = work.opens((how) => work.openItem(item, how))
    assert.deepEqual(Object.keys(on).sort(), ['click', 'dblclick'])
    on.click()
    on.dblclick()
    assert.deepEqual(opened, [
      { params: { kind: 'item', uid: 8 }, preview: true },
      { params: { kind: 'item', uid: 8 }, preview: false }
    ])
  })

  it('opens on a tap, once and never as a preview, on a phone', () => {
    page(true)
    const on = work.opens((how) => work.openItem(item, how))
    assert.deepEqual(Object.keys(on), ['click'])
    on.click()
    assert.deepEqual(opened, [{ params: { kind: 'item', uid: 8 }, preview: false }])
    // Find's Enter asks for a preview by name.
    void work.openItem(item, { preview: true })
    assert.equal(opened[1].preview, false)
  })
})
