/// <reference types="@floti-dev/plugin-sdk/global" />
/**
 * The background module: answers the tools the manifest offers Claude Code
 * sessions, keeps the rail badge at the number of tasks in progress, and
 * links the items a session works on beside its chat.
 *
 * The host runs it in an isolate of its own, with `floti` and
 * BroadcastChannel and no window: no DOM, no localStorage and no tabs. It
 * imports only Trackr's own files, by relative path.
 *
 * The tools themselves run in the service, next to the database; this module
 * hands each call over with the session that made it and returns the
 * service's text as the reply. After a call that writes, it tells the pages
 * the data changed, recounts the badge, and links the items the service says
 * the call worked on.
 */

import { announceChange, itemParams, listen, rpc } from './shared/work.js'

/**
 * @typedef {import('./shared/types.js').ItemSummary} ItemSummary
 * @typedef {Pick<ItemSummary, 'uid' | 'id' | 'title' | 'status'>} Linked
 * @typedef {import('@floti-dev/plugin-sdk').ToolCall['link']} Link
 */

/**
 * The pages and this module are checked as one program, where the global
 * `floti` is a page's bridge. Here it is the background's, which has no
 * window to open anything in.
 */
const host = /** @type {import('@floti-dev/plugin-sdk').FlotiBackground} */ (/** @type {unknown} */ (floti))

const TOOLS = ['find', 'get', 'create', 'update']
const WRITES = new Set(['create', 'update'])

// Registered as the module starts, before anything it awaits: a session can
// call as soon as the plugin is up.
for (const name of TOOLS) {
  host.tools.handle(name, async (args, call) => {
    const { session, signal } = call
    const response = await host.fetch('service:/tool', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, args, session: { id: session.id, name: session.name, cwd: session.cwd } }),
      signal
    })
    let body = null
    try {
      body = await response.json()
    } catch {
      // Reported below with the status.
    }
    if (!response.ok || typeof body?.text !== 'string') {
      throw new Error(body?.error?.message ?? `The Trackr service answered ${response.status}.`)
    }
    if (WRITES.has(name)) {
      announceChange()
      void updateBadge()
      // Not awaited: the answer does not wait for the links, or fail with them.
      void leaveLinks(call.link, body.items)
      void followChanges()
    }
    return body.text
  })
}

let badgeSeq = 0

/** The badge is the number of tasks the panel lists under In Flight: active and not blocked, across every portfolio. */
async function updateBadge() {
  const seq = ++badgeSeq
  try {
    const { total } = /** @type {{ total: number }} */ (await rpc('findItems', { groups: ['active'], blocked: false, kind: 'task', limit: 1 }))
    if (seq === badgeSeq) await host.badge.set(total)
  } catch (error) {
    console.error('trackr: could not count the tasks in progress', error)
  }
}

/**
 * The links are written one after another, so what is said last of an item is
 * what the service said last.
 */
let linking = Promise.resolve()

/**
 * @param {() => Promise<void>} write
 */
function inTurn(write) {
  linking = linking.then(write).catch((error) => console.error('trackr: could not write the links in sessions', error))
  return linking
}

/** @param {Linked} item */
function said(item) {
  return { title: `${item.id} ${item.title}`, note: item.status.name }
}

/**
 * Links the items a call worked on in the session that made it. The last one
 * linked is listed first, so the first of them goes last. A Floti without
 * links has no `link`.
 *
 * @param {Link} link
 * @param {Linked[]} items
 */
async function leaveLinks(link, items) {
  if (typeof link !== 'function') return
  await inTurn(async () => {
    for (const item of items.toReversed()) await link({ tab: 'view', params: itemParams(item.uid), ...said(item), text: item.id })
  })
}

/** Up to when the links say what the items do: an item's `updatedAt`. */
let followed = new Date().toISOString()

/**
 * Says anew, in every session that has a link to it, what each item changed
 * since the last time is: whoever changed it, in a page or by a tool. Which
 * items have a link only Floti knows, and one without is no error.
 */
async function followChanges() {
  const { links } = host
  if (links === undefined) return
  await inTurn(async () => {
    const changed = /** @type {ItemSummary[]} */ (await rpc('changedItems', followed))
    for (const item of changed) {
      await links.update('view', itemParams(item.uid), said(item))
      followed = item.updatedAt
    }
  })
}

listen((message) => {
  if (message.type !== 'changed') return
  void updateBadge()
  void followChanges()
})

void updateBadge()
