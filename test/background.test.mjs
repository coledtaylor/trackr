import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, describe, test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import { WorkStore } from '../service/store.mjs'
import { startService, tempDir } from './helpers.mjs'

/**
 * Trackr's background module as the host runs it at plugin API version 2: a
 * module with `floti` and BroadcastChannel and no window. Here `floti` is a
 * stand-in whose `fetch` reaches a real service process on a trackr.db in the
 * test's own folder, whose `tools.handle` keeps the handlers, whose
 * `badge.set` records each count, and which keeps the links in sessions once
 * it is made a Floti that has them.
 */

/**
 * @typedef {{ tab: string, params: Record<string, unknown>, title: string, note?: string, text?: string }} Page
 * @typedef {{ session: { id: string, name: string, cwd: string }, signal: AbortSignal, link?: (page: Page) => Promise<void> }} Call
 * @typedef {(args: Record<string, unknown>, call: Call) => Promise<unknown>} Handler
 */

/**
 * A stand-in for the host's `floti` in a background module. Every call is
 * recorded by name. The calls that need a window reject as the host's do.
 *
 * @param {{ port: number, token: string }} service
 * @param {typeof fetch} send the real fetch, which the module itself never has
 */
function standInFloti(service, send) {
  /** @type {Map<string, Handler>} */
  const handlers = new Map()
  /** @type {(number | null)[]} */
  const badges = []
  /** @type {string[]} */
  const calls = []
  /** The store methods asked for through `/rpc`. */
  /** @type {string[]} */
  const asked = []
  const events = new EventEmitter()
  const sessionLinks = standInLinks()

  /** @param {string} name */
  const needsClient = (name) => () => {
    calls.push(name)
    return Promise.reject(Object.assign(new Error(`${name}: a background script has no window`), { code: 'unavailable' }))
  }

  const floti = Object.freeze({
    apiVersion: 2,
    context: Object.freeze({ plugin: 'trackr', surface: 'background', name: 'background', params: Object.freeze({}) }),
    visible: false,
    /**
     * @param {string | URL | Request} input
     * @param {RequestInit} [init]
     */
    fetch(input, init = {}) {
      const url = String(input)
      calls.push(`fetch ${url}`)
      if (url === 'service:/rpc') asked.push(JSON.parse(String(init.body)).method)
      if (!url.startsWith('service:/')) return Promise.reject(new Error(`${url} is not in the manifest's network`))
      const headers = new Headers(init.headers)
      headers.set('floti-service-token', service.token)
      return send(`http://127.0.0.1:${service.port}${url.slice('service:'.length)}`, { ...init, headers })
    },
    exec: needsClient('exec'),
    open: needsClient('open'),
    tabs: Object.freeze({ open: needsClient('tabs.open') }),
    surface: Object.freeze({
      setTitle: () => void calls.push('surface.setTitle'),
      keep: () => void calls.push('surface.keep')
    }),
    status: Object.freeze({ set: async () => void calls.push('status.set') }),
    badge: Object.freeze({
      /** @param {number | null} count */
      set: async (count) => {
        calls.push('badge.set')
        badges.push(count)
        events.emit('badge')
      }
    }),
    /** Undefined on a Floti without links. */
    get links() {
      return sessionLinks.on ? sessionLinks.links : undefined
    },
    settings: Object.freeze({ get: async () => (calls.push('settings.get'), {}) }),
    secrets: Object.freeze({ state: async () => (calls.push('secrets.state'), 'missing'), request: needsClient('secrets.request') }),
    sessions: Object.freeze({ start: needsClient('sessions.start'), list: needsClient('sessions.list') }),
    tools: Object.freeze({
      /**
       * @param {string} name
       * @param {Handler} handler
       */
      handle(name, handler) {
        calls.push(`tools.handle ${name}`)
        handlers.set(name, handler)
        return () => handlers.delete(name)
      }
    }),
    on: () => {
      calls.push('on')
      return () => {}
    }
  })

  /**
   * Resolves once the badge has been set to `count`, on the badge being set:
   * polled at each set, never on a timer.
   *
   * @param {number} count
   * @param {number} [from] how many sets to look past, so an earlier count does not answer
   */
  async function badgeBecomes(count, from = 0) {
    while (!badges.slice(from).includes(count)) await once(events, 'badge')
  }

  return { floti, handlers, badges, calls, asked, badgeBecomes, sessionLinks }
}

/** The links in sessions, as the host keeps them: each session's, the latest linked first. */
function standInLinks() {
  /** @type {Map<string, Page[]>} */
  const sessions = new Map()
  const events = new EventEmitter()

  /**
   * @param {string} tab
   * @param {Record<string, unknown>} params
   * @returns {(page: Page) => boolean}
   */
  const at = (tab, params) => (page) => page.tab === tab && isDeepStrictEqual(page.params, params)

  const kept = {
    /** Whether this Floti has links. */
    on: false,
    /** The uid of an item whose links cannot be taken away. */
    /** @type {number | null} */
    failing: null,
    links: Object.freeze({
      /**
       * @param {string} tab
       * @param {Record<string, unknown>} params
       * @param {Partial<Page>} change
       */
      update: async (tab, params, change) => {
        for (const pages of sessions.values()) for (const page of pages.filter(at(tab, params))) Object.assign(page, change)
        events.emit('links')
      },
      /**
       * @param {string} tab
       * @param {Record<string, unknown>} params
       */
      remove: async (tab, params) => {
        if (params.uid === kept.failing) throw new Error('Floti could not write the links')
        for (const [session, pages] of sessions) sessions.set(session, pages.filter((page) => !at(tab, params)(page)))
        events.emit('links')
      }
    }),
    /** @param {string} session */
    of: (session) => sessions.get(session) ?? [],
    /**
     * A tool call's `link`.
     *
     * @param {string} session
     * @returns {(page: Page) => Promise<void>}
     */
    linker: (session) => async (page) => {
      sessions.set(session, [{ ...page }, ...kept.of(session).filter((other) => !at(page.tab, page.params)(other))])
      events.emit('links')
    },
    /**
     * Resolves once a session's links read as `titles`, "title · note" each,
     * looked at each time a link is written, never on a timer.
     *
     * @param {string} session
     * @param {string[]} titles
     */
    async become(session, titles) {
      while (!isDeepStrictEqual(kept.of(session).map((page) => `${page.title} · ${page.note}`), titles)) await once(events, 'links')
    }
  }
  return kept
}

/**
 * What the module runs with besides `floti`: BroadcastChannel as the isolate
 * has it, and no localStorage or global fetch, which the isolate does not
 * have either. Every channel it opens is closed by `restore`, so nothing keeps
 * the test process running.
 */
function isolateGlobals() {
  const realFetch = globalThis.fetch
  const RealChannel = globalThis.BroadcastChannel
  /** @type {BroadcastChannel[]} */
  const channels = []
  class TrackedChannel extends RealChannel {
    /** @param {string} name */
    constructor(name) {
      super(name)
      channels.push(this)
    }
  }
  const missing = (/** @type {string} */ name) => ({
    configurable: true,
    get() {
      throw new ReferenceError(`${name} is not defined in a background module`)
    }
  })
  const saved = ['fetch', 'localStorage', 'BroadcastChannel', 'floti'].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)])
  Object.defineProperty(globalThis, 'fetch', missing('fetch'))
  Object.defineProperty(globalThis, 'localStorage', missing('localStorage'))
  Object.defineProperty(globalThis, 'BroadcastChannel', { configurable: true, writable: true, value: TrackedChannel })
  return {
    realFetch,
    RealChannel,
    /** @param {unknown} floti */
    install(floti) {
      Object.defineProperty(globalThis, 'floti', { configurable: true, value: floti })
    },
    restore() {
      for (const channel of channels) channel.close()
      for (const [name, descriptor] of saved) {
        const key = /** @type {string} */ (name)
        if (descriptor) Object.defineProperty(globalThis, key, /** @type {PropertyDescriptor} */ (descriptor))
        else delete (/** @type {any} */ (globalThis))[key]
      }
    }
  }
}

describe('the background module at apiVersion 2', () => {
  const { dir, remove } = tempDir()
  const folder = join(dir, 'tide cast')
  const file = join(dir, 'data dir', 'trackr.db')
  const session = { id: 'sess-1', name: 'saved views', cwd: folder }
  /** @type {Awaited<ReturnType<typeof startService>>} */
  let service
  /** @type {ReturnType<typeof isolateGlobals>} */
  let globals
  /** @type {ReturnType<typeof standInFloti>} */
  let host
  /** A page of the plugin, listening on and posting to the `trackr` channel. */
  /** @type {BroadcastChannel} */
  let page
  /** @type {unknown[]} */
  const heard = []

  before(async () => {
    mkdirSync(folder, { recursive: true })
    const seed = new WorkStore(file)
    seed.createPortfolio({ key: 'TC', name: 'TideCast' })
    seed.createProject({ portfolio: 'TC', name: 'Desktop', folders: [folder] })
    seed.close()
    service = await startService(file)

    globals = isolateGlobals()
    host = standInFloti(service, globals.realFetch)
    globals.install(host.floti)
    page = new globals.RealChannel('trackr')
    page.addEventListener('message', (event) => heard.push(/** @type {MessageEvent} */ (event).data))
    // A path the type check does not follow: the module is a page's file, checked with the pages.
    await import(pathToFileURL(join(import.meta.dirname, '..', 'pages', 'background.js')).href)
    await host.badgeBecomes(0)
  })

  after(async () => {
    page?.close()
    globals?.restore()
    await service?.stop()
    remove()
  })

  /**
   * A tool call as the host makes it.
   *
   * @param {string} name
   * @param {Record<string, unknown>} args
   * @param {string} [by] the session's id
   * @param {Call['link']} [link]
   */
  const call = (name, args, by = session.id, link = host.sessionLinks.on ? host.sessionLinks.linker(by) : undefined) => {
    const handler = host.handlers.get(name)
    assert.ok(handler, `no handler for ${name}`)
    return handler(args, { session: { ...session, id: by }, signal: new AbortController().signal, ...(link && { link }) })
  }

  /**
   * The same call made to the service directly, as the version 1 background
   * page relayed it: what the session would have read.
   *
   * @param {string} name
   * @param {Record<string, unknown>} args
   */
  const direct = async (name, args) => {
    const response = await globals.realFetch(`http://127.0.0.1:${service.port}/tool`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'floti-service-token': service.token },
      body: JSON.stringify({ name, args, session })
    })
    return /** @type {{ text: string }} */ (await response.json()).text
  }

  /**
   * A write as a page makes it, without telling the other pages.
   *
   * @param {string} method
   * @param {...unknown} args
   */
  const rpc = async (method, ...args) => {
    const response = await globals.realFetch(`http://127.0.0.1:${service.port}/rpc`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'floti-service-token': service.token },
      body: JSON.stringify({ method, args })
    })
    assert.equal(response.status, 200)
  }

  test('registers find, get, create and update as it loads, and asks nothing of a window', () => {
    assert.deepEqual([...host.handlers.keys()], ['find', 'get', 'create', 'update'])
    const window = host.calls.filter((name) => /^(open|tabs\.|surface\.|sessions\.|secrets\.request)/.test(name))
    assert.deepEqual(window, [])
    assert.deepEqual(host.badges, [0])
  })

  test('create answers through the service, tells the pages, and the badge counts the task in progress', async () => {
    const before = host.badges.length
    const text = await call('create', { items: [{ title: 'Over the wire', status: 'In progress' }] })
    assert.equal(typeof text, 'string')
    assert.match(/** @type {string} */ (text), /TC-1/)
    await host.badgeBecomes(1, before)
    assert.ok(heard.some((message) => /** @type {any} */ (message)?.type === 'changed'))
  })

  test('get and find answer what the service answers', async () => {
    const got = await call('get', { ids: ['TC-1'] })
    assert.equal(got, await direct('get', { ids: ['TC-1'] }))
    assert.match(/** @type {string} */ (got), /Over the wire/)

    const found = await call('find', {})
    assert.equal(found, await direct('find', {}))
    assert.match(/** @type {string} */ (found), /TC-1 In progress/)
  })

  test('a blocked task is not counted in the badge', async () => {
    let before = host.badges.length
    await call('update', { items: [{ id: 'TC-1', status: 'Blocked' }] })
    await host.badgeBecomes(0, before)
    before = host.badges.length
    await call('update', { items: [{ id: 'TC-1', status: 'In progress' }] })
    await host.badgeBecomes(1, before)
  })

  test('update answers through the service and the badge follows', async () => {
    const before = host.badges.length
    const text = await call('update', { items: [{ id: 'TC-1', status: 'Done' }] })
    assert.match(/** @type {string} */ (text), /^TC-1 In progress -> Done/)
    await host.badgeBecomes(0, before)
    assert.match(await direct('get', { ids: ['TC-1'] }), /Done/)
  })

  test('a refused call fails with the service message', async () => {
    await assert.rejects(call('get', { ids: ['TC-9'] }), { message: 'TC-9 does not exist.' })
  })

  test('a change a page announces recounts the badge', async () => {
    await direct('create', { items: [{ title: 'Made in a tab', status: 'In progress' }] })
    const before = host.badges.length
    page.postMessage({ type: 'changed' })
    await host.badgeBecomes(1, before)
  })

  test('on a Floti without links, no link is asked about', () => {
    assert.deepEqual(new Set(host.asked), new Set(['findItems']))
  })

  test('create and update link the item in the session, once the tool has answered', async () => {
    host.sessionLinks.on = true
    const links = host.sessionLinks
    assert.match(String(await call('create', { items: [{ title: 'Saved views' }] })), /^TC-3 Saved views/)
    await links.become('sess-1', ['TC-3 Saved views · Backlog'])
    assert.deepEqual(links.of('sess-1'), [
      { tab: 'view', params: { kind: 'item', uid: 3 }, title: 'TC-3 Saved views', note: 'Backlog', text: 'TC-3' }
    ])
    await call('update', { items: [{ id: 'TC-1', log: 'Looked at' }] })
    await links.become('sess-1', ['TC-1 Over the wire · Done', 'TC-3 Saved views · Backlog'])
  })

  test('find and get leave no link', async () => {
    const links = host.sessionLinks
    await call('get', { ids: ['TC-1', 'TC-2'] }, 'reader')
    await call('find', {}, 'reader')
    // Links are written in turn: were there one of those, it would be there by now.
    await call('update', { items: [{ id: 'TC-3', log: 'Looked at' }] }, 'reader')
    await links.become('reader', ['TC-3 Saved views · Backlog'])
  })

  test('a link follows its item, changed by another session or in a page', async () => {
    const links = host.sessionLinks
    await call('update', { items: [{ id: 'TC-3', status: 'In progress' }] }, 'sess-2')
    await links.become('sess-1', ['TC-1 Over the wire · Done', 'TC-3 Saved views · In progress'])
    await links.become('reader', ['TC-3 Saved views · In progress'])

    await rpc('editItem', 3, { title: 'Views, saved', status: 'Done' }, 'You')
    page.postMessage({ type: 'changed' })
    await links.become('sess-1', ['TC-1 Over the wire · Done', 'TC-3 Views, saved · Done'])
    await links.become('reader', ['TC-3 Views, saved · Done'])
  })

  test('several items that share nothing are listed in the order they were given', async () => {
    await call('create', { items: ['A', 'B', 'C'].map((title) => ({ title })) }, 'planner')
    await host.sessionLinks.become('planner', ['TC-4 A · Backlog', 'TC-5 B · Backlog', 'TC-6 C · Backlog'])
  })

  test('a link that fails or hangs holds up no answer, and the next one is written', async (t) => {
    const logged = t.mock.method(console, 'error', () => {})
    const links = host.sessionLinks
    /** @type {(reason: Error) => void} */
    let fail = () => {}
    const slow = new Promise((_, reject) => (fail = reject))
    const text = await call('update', { items: [{ id: 'TC-4', status: 'In progress' }] }, 'gone', () => /** @type {Promise<void>} */ (slow))
    assert.match(String(text), /^TC-4 Backlog -> In progress/)
    assert.equal(logged.mock.callCount(), 0)
    fail(new Error('the session of the call is gone'))
    await links.become('planner', ['TC-4 A · In progress', 'TC-5 B · Backlog', 'TC-6 C · Backlog'])
    assert.equal(logged.mock.callCount(), 1)
    assert.deepEqual(links.of('gone'), [])
  })

  test('deleting items in a page takes their links away, and is no error without links or when one fails', async (t) => {
    const links = host.sessionLinks
    /** @type {{ unlinkItems(uids: number[]): Promise<void> }} */
    const work = await import(pathToFileURL(join(import.meta.dirname, '..', 'pages', 'shared', 'work.js')).href)
    links.on = false
    await work.unlinkItems([5])
    assert.equal(links.of('planner').length, 3)
    links.on = true
    await work.unlinkItems([5])
    assert.deepEqual(links.of('planner').map((page) => page.text), ['TC-4', 'TC-6'])

    // A deleted portfolio's: one that cannot be taken away does not keep the rest.
    const logged = t.mock.method(console, 'error', () => {})
    links.failing = 4
    await work.unlinkItems([4, 6])
    links.failing = null
    assert.deepEqual(links.of('planner').map((page) => page.text), ['TC-4'])
    assert.equal(logged.mock.callCount(), 1)
  })

  test('reaches the service only through floti.fetch', () => {
    const fetched = host.calls.filter((name) => name.startsWith('fetch ')).map((name) => name.slice('fetch '.length))
    assert.ok(fetched.length > 0)
    assert.ok(fetched.every((url) => url === 'service:/tool' || url === 'service:/rpc'), fetched.join(', '))
  })
})
