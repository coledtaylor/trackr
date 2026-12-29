/// <reference types="@floti-dev/plugin-sdk/global" />
/**
 * What the epic and task views share: the writes, editors that keep what was
 * typed when the page draws again, and the pieces both views draw (the title,
 * the description, the properties card, the links). The portfolio and project
 * views use the editors and writes for their references.
 *
 * Every write is the person's. `editItem` logs it as "You", the way a
 * session's update is logged with the session's name.
 *
 * A session can write while the person is typing; the page then reads and
 * draws again. An open editor's fields are kept by key and put back, so the
 * text, the focus and the caret survive.
 */

import { TRASH, confirmDanger, openSheet } from '../shared/dialog.js'
import { ICONS, el, lineIcon, priorityGlyph, projectMark, selectFace, statusIcon, statusWord, toast } from '../shared/dom.js'
import { LINK_KINDS, age, fileOpener, linkText, openableAddress, platformOf, priorityMark, timeLabel } from '../shared/logic.js'
import { markdownBlocks, markdownInline } from '../shared/markdown.js'
import { isTouch } from '../shared/touch.js'
import { announceChange, opens, rpc, unlinkItems } from '../shared/work.js'

/** Who the person is in the log. */
export const YOU = 'You'

/**
 * @typedef {import('../shared/types.js').ItemOverview} ItemOverview
 * @typedef {import('../shared/types.js').Item} Item
 * @typedef {import('../shared/types.js').ItemSummary} ItemSummary
 * @typedef {import('../shared/types.js').Link} Link
 * @typedef {import('../shared/markdown.js').Block} Block
 * @typedef {import('../shared/markdown.js').Inline} Inline
 * @typedef {HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement} Field
 * @typedef {ReturnType<typeof createEditing>} Editing
 */

/**
 * @param {number | null} uid the item on screen; null on a page that shows no
 *   item (a portfolio, a project), which writes through `call` only
 * @param {{ reload(): void, deleted?(item: Item): void }} host
 * @param {() => void} redraw draws the view again from what it has
 */
export function createEditing(uid, host, redraw) {
  /** The item on screen, for the writes that change it. */
  function shown() {
    if (uid === null) throw new Error('This page shows no item to change.')
    return uid
  }
  /** @type {Set<string>} */
  const open = new Set()
  /** @type {Map<string, Field>} */
  const fields = new Map()

  /**
   * One write, then the other pages are told and this one reads again.
   *
   * @param {string} method
   * @param {unknown[]} args
   * @returns {Promise<unknown>} the result, or undefined when it was refused (the reason is shown)
   */
  async function write(method, args) {
    let result
    try {
      result = await rpc(method, ...args)
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error))
      return undefined
    }
    announceChange()
    host.reload()
    return result ?? true
  }

  return {
    /**
     * Changes this item. Resolves true when it landed.
     *
     * @param {Record<string, unknown>} patch as the service's `editItem` takes it
     */
    async edit(patch) {
      return (await write('editItem', [shown(), patch, YOU])) !== undefined
    },

    /**
     * Changes another item, as the person.
     *
     * @param {number} other
     * @param {Record<string, unknown>} patch
     */
    async editOther(other, patch) {
      return (await write('editItem', [other, patch, YOU])) !== undefined
    },

    /**
     * Any other store method the pages may call. Resolves with its result,
     * or undefined when it was refused.
     *
     * @param {string} method
     * @param {...unknown} args
     */
    call(method, ...args) {
      return write(method, args)
    },

    /** @param {string} key */
    isOpen(key) {
      return open.has(key)
    },

    /**
     * Opens an editor and puts the caret in it.
     *
     * @param {string} key
     * @param {string} [focus] the field to focus; the editor's own key by default
     */
    start(key, focus = key) {
      open.add(key)
      redraw()
      const field = fields.get(focus)
      if (field) {
        field.focus()
        if (!(field instanceof HTMLSelectElement)) field.setSelectionRange(field.value.length, field.value.length)
      }
    },

    /**
     * Closes an editor and forgets its fields: its own key and `key.*`.
     *
     * @param {string} key
     */
    close(key) {
      open.delete(key)
      for (const name of [...fields.keys()]) if (name === key || name.startsWith(`${key}.`)) fields.delete(name)
      redraw()
    },

    /**
     * The field kept under `key`, made by `create` the first time.
     *
     * @template {Field} F
     * @param {string} key
     * @param {() => F} create
     * @returns {F}
     */
    field(key, create) {
      let field = fields.get(key)
      if (field === undefined) {
        field = create()
        fields.set(key, field)
      }
      return /** @type {F} */ (field)
    },

    /**
     * Deletes the item on screen, once the person confirms it in a dialog
     * that says what goes with it.
     *
     * @param {Item} item
     */
    async remove(item) {
      const ran = await confirmDanger({
        title: `Delete ${item.id}`,
        lines: deleteLines(item),
        confirm: `Delete ${item.kind}`,
        run: () => rpc('deleteItem', shown())
      })
      if (!ran) return
      host.deleted?.(item)
      void unlinkItems([item.uid])
      announceChange()
      host.reload()
    },

    /**
     * A write the person confirms first in a dialog that says what it does,
     * like deleting a stage. Resolves true when it ran.
     *
     * @param {{ title: string, lines: (Node | string)[], confirm: string }} options
     * @param {string} method
     * @param {...unknown} args
     */
    async confirmCall(options, method, ...args) {
      const ran = await confirmDanger({ ...options, run: () => rpc(method, ...args) })
      if (!ran) return false
      announceChange()
      host.reload()
      return true
    },

    /**
     * @param {string} text
     * @param {string} what said in the toast: "Copied TC-123"
     */
    async copy(text, what) {
      try {
        await navigator.clipboard.writeText(text)
        toast(`Copied ${what}`)
      } catch (error) {
        toast(`Could not copy: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }
}

/**
 * What a delete takes with it, and who it leaves.
 *
 * @param {Item} item
 */
function deleteLines(item) {
  /** @type {(Node | string)[]} */
  const lines = [
    el('p', { class: 'work-dialog-text' }, [el('strong', { text: item.title })]),
    item.kind === 'initiative'
      ? (item.epics?.length ?? 0) === 0
        ? `${item.title} has no epics. Its sequence goes with it.`
        : `Its ${item.epics?.length === 1 ? 'epic stays' : `${item.epics?.length} epics stay`}, without an initiative. Its sequence goes with it.`
      : item.kind === 'epic'
        ? (item.tasks?.length ?? 0) === 0
          ? `${item.title} has no tasks.`
          : `Its ${item.tasks?.length === 1 ? 'task stays' : `${item.tasks?.length} tasks stay`}, without an epic.`
        : 'Its criteria, links, where it stands and its log go with it.'
  ]
  if (item.blocks.length > 0) {
    const ids = item.blocks.map((other) => other.id)
    lines.push(`${ids.join(', ')} ${ids.length === 1 ? 'waits' : 'wait'} on it, and will stop waiting.`)
  }
  if (item.session) lines.push(`${item.session.name} is on it. The session keeps running; its next update to ${item.id} will fail.`)
  lines.push('It cannot be undone. To keep it on record, set it to Cancelled instead.')
  return lines
}

// ---------------------------------------------------------------------------
// Small pieces

/**
 * A 24px icon button. With `word`, a phone draws that word in its place: its
 * tooltip is not there to say what the icon means.
 *
 * @param {string} label
 * @param {string} icon path data
 * @param {(event: MouseEvent) => void} onClick
 * @param {string} [extraClass]
 * @param {string | null} [word]
 */
export function iconButton(label, icon, onClick, extraClass = '', word = null) {
  if (word !== null && isTouch()) {
    return el('button', { class: `floti-button it-button it-word ${extraClass}`.trim(), text: word, attrs: { type: 'button', 'aria-label': label, 'data-variant': 'ghost' }, on: { click: onClick } })
  }
  return el(
    'button',
    { class: `floti-icon-button it-icon-button ${extraClass}`.trim(), title: label, attrs: { type: 'button', 'aria-label': label }, on: { click: onClick } },
    [lineIcon(icon, 13, 1.8)]
  )
}

/**
 * What can be done to a row. `touchOnly` is what a desktop does another way:
 * by pressing the row's text, or by dragging it.
 *
 * @typedef {{ label: string, icon: string, run: () => unknown, danger?: boolean, touchOnly?: boolean, refused?: string | null }} RowAction
 */

/**
 * The buttons at the end of a row: an icon each, or on a phone one button that
 * opens a sheet with all of them in words.
 *
 * @param {string} title the row's thing, over the sheet
 * @param {RowAction[]} actions
 * @param {{ extraClass?: string, detail?: (string | null)[] }} [options] `detail` is what the row's tooltip says, for the sheet
 * @returns {HTMLButtonElement[]}
 */
export function rowActions(title, actions, options = {}) {
  if (!isTouch()) {
    return actions.filter((action) => !action.touchOnly).map((action) => iconButton(action.label, action.icon, () => void action.run(), options.extraClass))
  }
  return [
    moreButton(title, () => [{ rows: actions.map((action) => ({ label: action.label, mark: lineIcon(action.icon, 18, 1.8), danger: action.danger, refused: action.refused, run: action.run })) }], options.detail)
  ]
}

/**
 * The button that opens a row's or a page's sheet on a phone.
 *
 * @param {string} title
 * @param {() => import('../shared/dialog.js').SheetGroup[]} groups
 * @param {(string | null)[]} [detail]
 */
export function moreButton(title, groups, detail) {
  return iconButton(`More for ${title}`, ICONS.more, () => openSheet({ title, detail, groups: groups() }), 'it-more-button')
}

/**
 * Takes something away that cannot be put back as it was. A desktop does it at
 * once: its button shows only on the row under the pointer. A phone asks
 * first, since a thumb lands on the wrong row.
 *
 * @param {{ title: string, text: string, run: () => unknown }} options
 */
export async function takeAway({ title, text, run }) {
  if (!isTouch() || (await confirmDanger({ title, lines: [text], confirm: 'Remove', run: async () => undefined }))) await run()
}

/**
 * A button with an icon and words.
 *
 * @param {string} text
 * @param {string | null} icon
 * @param {() => void} onClick
 * @param {'primary' | 'ghost' | 'danger' | null} [variant]
 */
export function button(text, icon, onClick, variant = null) {
  return el('button', { class: 'floti-button it-button', attrs: { type: 'button', 'data-variant': variant }, on: { click: onClick } }, [
    icon ? lineIcon(icon, 12, 1.8) : null,
    text
  ])
}

/**
 * Markdown as blocks: a description or a handoff.
 *
 * @param {string} text
 * @param {string} className
 */
export function richText(text, className) {
  return el('div', { class: `it-md ${className}` }, markdownBlocks(text).map(blockNode))
}

/**
 * One run of Markdown, in an element of its own. Inside a button, links are
 * drawn as text: a link cannot sit in a button.
 *
 * @param {'span' | 'div'} tag
 * @param {string} text
 * @param {string} className
 * @param {{ links?: boolean }} [options]
 */
export function inlineText(tag, text, className, options = {}) {
  return el(tag, { class: className }, inlineNodes(markdownInline(text), options.links ?? true))
}

/** Markdown's six levels under the page's h1 and its sections' h2. */
const HEADING_TAGS = /** @type {const} */ (['h3', 'h4', 'h5', 'h6', 'h6', 'h6'])

/**
 * @param {Block} block
 * @returns {Node}
 */
function blockNode(block) {
  switch (block.type) {
    case 'paragraph':
      return el('p', {}, inlineNodes(block.children, true))
    case 'heading':
      return el(HEADING_TAGS[block.level - 1], { class: `it-md-h it-md-h${block.level}` }, inlineNodes(block.children, true))
    case 'code':
      return el('pre', { class: 'it-md-pre' }, [el('code', { text: block.text })])
    case 'quote':
      return el('blockquote', { class: 'it-md-quote' }, block.children.map(blockNode))
    case 'rule':
      return el('hr', { class: 'it-md-rule' })
    case 'list':
      return listNode(block)
    case 'table':
      return tableNode(block)
  }
}

/** @param {Extract<Block, { type: 'list' }>} list */
function listNode(list) {
  const items = list.items.map((item) =>
    item.checked === null
      ? el('li', {}, item.children.map(blockNode))
      : el('li', { class: 'it-md-task' }, [
          el('span', { class: 'it-md-check', attrs: { role: 'img', 'aria-label': item.checked ? 'Done' : 'Not done', 'data-checked': item.checked } }, [
            item.checked ? lineIcon('M5 12.5l4.5 4.5L19 7.5', 9, 3.4) : null
          ]),
          el('div', { class: 'it-md-task-body' }, item.children.map(blockNode))
        ])
  )
  const props = { class: list.loose ? 'it-md-list is-loose' : 'it-md-list' }
  return list.ordered ? el('ol', { ...props, attrs: { start: list.start === 1 ? null : list.start } }, items) : el('ul', props, items)
}

/** @param {Extract<Block, { type: 'table' }>} table */
function tableNode(table) {
  /**
   * @param {'th' | 'td'} tag
   * @param {Inline[]} cell
   * @param {number} column
   */
  const cellNode = (tag, cell, column) => el(tag, { style: table.align[column] ? { 'text-align': table.align[column] } : {} }, inlineNodes(cell, true))
  return el('div', { class: 'it-md-table' }, [
    el('table', {}, [
      el('thead', {}, [el('tr', {}, table.head.map((cell, column) => cellNode('th', cell, column)))]),
      table.rows.length === 0 ? null : el('tbody', {}, table.rows.map((row) => el('tr', {}, row.map((cell, column) => cellNode('td', cell, column)))))
    ])
  ])
}

/**
 * @param {Inline[]} nodes
 * @param {boolean} links
 * @returns {(Node | string)[]}
 */
function inlineNodes(nodes, links) {
  return nodes.map((node) => inlineNode(node, links))
}

/**
 * @param {Inline} node
 * @param {boolean} links
 * @returns {Node | string}
 */
function inlineNode(node, links) {
  switch (node.type) {
    case 'text':
      return node.text
    case 'break':
      return el('br')
    case 'code':
      return el('code', { class: 'it-code', text: node.text })
    case 'strong':
    case 'em':
    case 'del':
      return el(node.type, {}, inlineNodes(node.children, links))
    case 'link':
      return linkNode(node, links)
  }
}

/**
 * A link that opens in Floti's Browser tab. An address Floti cannot open (not
 * `https`, a path, a branch) is drawn as its text, with the address in the
 * tooltip.
 *
 * @param {Extract<Inline, { type: 'link' }>} link
 * @param {boolean} links
 */
function linkNode(link, links) {
  const address = links ? openableAddress(link.href) : null
  const children = inlineNodes(link.children, false)
  if (address === null) return el('span', { title: link.href }, children)
  return el(
    'a',
    {
      class: 'it-md-link',
      title: address,
      attrs: { href: address },
      on: {
        click: (/** @type {MouseEvent} */ event) => {
          event.preventDefault()
          void openLink(address)
        },
        auxclick: (/** @type {MouseEvent} */ event) => event.preventDefault()
      }
    },
    children
  )
}

/**
 * A section heading with things after it.
 *
 * @param {string} title
 * @param {(Node | string | null | false)[]} [after]
 */
export function sectionHead(title, after = []) {
  return el('div', { class: 'it-sec-head' }, [el('h2', { class: 'it-h2', text: title }), ...after])
}

/**
 * A pill in the header. A link when it opens something.
 *
 * @param {(Node | string | null)[]} children
 * @param {{ onOpen?: import('../shared/work.js').Opener, title?: string, extraClass?: string }} [options]
 */
export function chip(children, options = {}) {
  const props = { class: `it-chip ${options.extraClass ?? ''}`.trim(), title: options.title }
  return options.onOpen
    ? el('button', { ...props, attrs: { type: 'button' }, on: opens(options.onOpen) }, children)
    : el('span', props, children)
}

/**
 * The status in the header. On a phone pressing it changes it: the properties
 * card is a long way down.
 *
 * @param {ItemOverview} data
 * @param {Editing} editing
 */
export function statusChip(data, editing) {
  const status = data.item.status
  const face = [statusIcon(status, 13), status.name]
  if (!isTouch()) return chip(face, { title: 'Status' })
  return pickChip('Status', face, () =>
    data.portfolio.statuses.map((option) => ({
      label: option.name,
      mark: statusIcon(option, 18),
      current: option.uid === status.uid,
      run: () => (option.uid === status.uid ? undefined : editing.edit({ status: option.uid }))
    }))
  )
}

/**
 * The priority in the header, changed there on a phone.
 *
 * @param {ItemOverview} data
 * @param {Editing} editing
 */
export function priorityChip(data, editing) {
  const priorities = data.portfolio.priorities
  const { priority } = data.item
  const glyph = (/** @type {number} */ uid, /** @type {string} */ name) => {
    const rank = priorities.find((option) => option.uid === uid)?.rank ?? priorities.length
    return priorityGlyph(priorityMark(rank, priorities.length), name)
  }
  const face = [glyph(priority.uid, priority.name), priority.name]
  if (!isTouch()) return chip(face, { title: 'Priority' })
  return pickChip('Priority', face, () =>
    priorities.map((option) => ({
      label: option.name,
      mark: glyph(option.uid, option.name),
      current: option.uid === priority.uid,
      run: () => (option.uid === priority.uid ? undefined : editing.edit({ priority: option.uid }))
    }))
  )
}

/**
 * A chip that opens the values it can take in a sheet.
 *
 * @param {string} label
 * @param {(Node | string)[]} face
 * @param {() => import('../shared/dialog.js').SheetRow[]} rows
 */
function pickChip(label, face, rows) {
  return el('button', { class: 'it-chip it-chip-pick', attrs: { type: 'button', 'aria-haspopup': 'dialog' }, on: { click: () => openSheet({ title: label, groups: [{ rows: rows() }] }) } }, [
    ...face,
    lineIcon(ICONS.chevronDown, 11, 2)
  ])
}

/**
 * What the header has beside the title: Copy ID. On a phone a menu of what
 * is done to the item as a whole.
 *
 * @param {Editing} editing
 * @param {Item} item
 */
export function headAction(editing, item) {
  const copy = () => void editing.copy(item.id, item.id)
  if (!isTouch()) return button('Copy ID', ICONS.copy, copy)
  return moreButton(item.id, () => [
    {
      rows: [
        { label: 'Rename', mark: lineIcon(ICONS.pencil, 18, 1.8), run: () => editing.start('title') },
        { label: 'Copy ID', mark: lineIcon(ICONS.copy, 18, 1.8), run: copy },
        { label: `Delete ${item.id}`, mark: lineIcon(TRASH, 18, 1.8), danger: true, run: () => editing.remove(item) }
      ]
    }
  ])
}

/**
 * The foot of the column: "Created Sep 28 by saved views s3 · updated 2h
 * ago", and Delete, which a phone has in the header's menu.
 *
 * @param {Editing} editing
 * @param {Item} item
 */
export function stamp(editing, item) {
  const ago = age(item.updatedAt)
  const created = `Created ${timeLabel(item.createdAt)}${item.createdBy ? ` by ${item.createdBy}` : ''}`
  return el('div', { class: 'it-foot' }, [
    el('p', { class: 'it-stamp', text: `${created} · updated ${ago === 'now' ? 'just now' : `${ago} ago`}` }),
    isTouch()
      ? null
      : el(
          'button',
          { class: 'floti-button it-delete', title: `Delete ${item.id}`, attrs: { type: 'button', 'data-variant': 'danger' }, on: { click: () => void editing.remove(item) } },
          [lineIcon(TRASH, 12, 1.8), 'Delete']
        )
  ])
}

// ---------------------------------------------------------------------------
// Editors

/**
 * Save and Cancel, with the keys that do the same. A phone has only the
 * buttons and what `note` says.
 *
 * @param {() => void} onSave
 * @param {() => void} onCancel
 * @param {string} keys
 * @param {string} [note] said before the keys
 */
export function editorActions(onSave, onCancel, keys, note = '') {
  const hint = isTouch() ? note : [note, keys].filter(Boolean).join(' ')
  return el('div', { class: 'it-editor-actions' }, [
    button('Save', null, onSave, 'primary'),
    button('Cancel', null, onCancel, 'ghost'),
    hint === '' ? null : el('span', { class: 'it-hint', text: hint })
  ])
}

/**
 * A text area kept across draws. Ctrl Enter saves and Escape cancels.
 *
 * @param {Editing} editing
 * @param {string} key
 * @param {{ value: string, label: string, placeholder?: string, rows?: number, onSave: () => void, onCancel: () => void }} options
 */
export function textArea(editing, key, options) {
  return editing.field(key, () => {
    const area = el('textarea', {
      class: 'floti-textarea it-textarea',
      attrs: { 'aria-label': options.label, placeholder: options.placeholder ?? '', rows: options.rows ?? 4 }
    })
    area.value = options.value
    area.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault()
        options.onSave()
      } else if (event.key === 'Escape') {
        event.preventDefault()
        options.onCancel()
      }
    })
    return area
  })
}

/**
 * A one-line field kept across draws: Enter runs `onEnter`, Escape `onEscape`.
 *
 * @param {Editing} editing
 * @param {string} key
 * @param {{ value?: string, label: string, placeholder?: string, className?: string, onEnter: () => void, onEscape?: () => void, onInput?: () => void }} options
 */
export function lineField(editing, key, options) {
  return editing.field(key, () => {
    const input = el('input', {
      class: options.className ?? 'floti-input it-input',
      attrs: { type: 'text', 'aria-label': options.label, placeholder: options.placeholder ?? '', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'done' }
    })
    input.value = options.value ?? ''
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        options.onEnter()
      } else if (event.key === 'Escape' && options.onEscape) {
        event.preventDefault()
        options.onEscape()
      }
    })
    if (options.onInput) input.addEventListener('input', options.onInput)
    return input
  })
}

/**
 * The title, renamed in place: pressing it opens a field the same size.
 * Enter saves, Escape cancels; leaving it unchanged closes it. On a phone the
 * header's menu opens the field, and Save and Cancel stand under it.
 *
 * @param {Editing} editing
 * @param {Item} item
 */
export function titleBlock(editing, item) {
  if (!editing.isOpen('title')) {
    if (isTouch()) return el('h1', { class: 'it-title' }, [el('span', { class: 'it-title-text', text: item.title })])
    return el('h1', { class: 'it-title' }, [
      el('button', { class: 'it-title-text', text: item.title, title: 'Rename', attrs: { type: 'button' }, on: { click: () => editing.start('title') } })
    ])
  }
  const save = async () => {
    const title = editing.field('title', () => el('textarea')).value.replace(/\s+/g, ' ').trim()
    if (title === '') {
      toast('A title cannot be empty.')
      return
    }
    if (title === item.title) {
      editing.close('title')
      return
    }
    if (await editing.edit({ title })) editing.close('title')
  }
  const area = editing.field('title', () => {
    const node = el('textarea', { class: 'it-title-input', attrs: { 'aria-label': 'Title', rows: 1, maxlength: 300, spellcheck: 'true', enterkeyhint: 'done' } })
    node.value = item.title
    node.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault()
        void save()
      } else if (event.key === 'Escape') {
        event.preventDefault()
        editing.close('title')
      }
    })
    node.addEventListener('blur', () => {
      if (node.isConnected && node.value.trim() === item.title) editing.close('title')
    })
    return node
  })
  return el('div', { class: 'it-title-edit' }, [
    area,
    isTouch() ? editorActions(() => void save(), () => editing.close('title'), '') : el('span', { class: 'it-hint', text: 'Enter saves · Esc cancels' })
  ])
}

/**
 * The description, with a pencil that turns it into a text area.
 *
 * @param {Editing} editing
 * @param {Item} item
 */
export function descriptionSection(editing, item) {
  const editingNow = editing.isOpen('description')
  const head = sectionHead('Description', [
    el('span', { class: 'it-grow' }),
    // A phone's empty one says "Add a description" under it: once is enough.
    editingNow || (isTouch() && item.description.trim() === '') ? null : iconButton('Edit the description', ICONS.pencil, () => editing.start('description'), '', 'Edit')
  ])
  if (editingNow) {
    const save = async () => {
      const area = /** @type {HTMLTextAreaElement} */ (editing.field('description', () => el('textarea')))
      if (area.value === item.description) {
        editing.close('description')
        return
      }
      if (await editing.edit({ description: area.value })) editing.close('description')
    }
    const cancel = () => editing.close('description')
    return el('section', { class: 'it-section' }, [
      head,
      textArea(editing, 'description', { value: item.description, label: 'Description', rows: 8, onSave: () => void save(), onCancel: cancel }),
      editorActions(() => void save(), cancel, 'Ctrl Enter saves · Esc cancels')
    ])
  }
  return el('section', { class: 'it-section' }, [
    head,
    item.description.trim()
      ? richText(item.description, 'it-prose')
      : el('button', { class: 'it-empty-add', text: 'Add a description', attrs: { type: 'button' }, on: { click: () => editing.start('description') } })
  ])
}

/**
 * A select in the properties card. Changing it writes at once.
 *
 * @param {string} label
 * @param {[string, string][]} options value and words
 * @param {string} value
 * @param {(value: string) => void} onChange
 */
export function propertySelect(label, options, value, onChange) {
  const select = el(
    'select',
    { class: 'floti-select it-select', attrs: { 'aria-label': label }, on: { change: () => onChange(select.value) } },
    [selectFace(), ...options.map(([key, text]) => el('option', { text, attrs: { value: key, selected: key === value } }))]
  )
  select.value = value
  return select
}

/**
 * The card of fields edited by picking: status, priority, project, for a
 * task its epic, for an epic its initiative, and for either the stage of
 * the sequence it is in. A phone has the status and the priority in the
 * header alone.
 *
 * @param {Editing} editing
 * @param {ItemOverview} data
 */
export function propertiesCard(editing, data) {
  const { item, portfolio, projects } = data
  const isTask = item.kind === 'task'
  /** @type {[string, Node][]} */
  const inHeader = [
    [
      'Status',
      propertySelect(
        'Status',
        portfolio.statuses.map((status) => [String(status.uid), status.name]),
        String(item.status.uid),
        (value) => void editing.edit({ status: Number(value) })
      )
    ],
    [
      'Priority',
      propertySelect(
        'Priority',
        portfolio.priorities.map((priority) => [String(priority.uid), priority.name]),
        String(item.priority.uid),
        (value) => void editing.edit({ priority: Number(value) })
      )
    ]
  ]
  /** @type {[string, Node][]} */
  const rows = [
    ...(isTouch() ? [] : inHeader),
    [
      isTask ? 'Project' : 'Home',
      propertySelect(
        isTask ? 'Project' : 'Home project',
        projects.map((project) => [String(project.uid), project.name]),
        String(item.project.uid),
        (value) => void editing.edit({ project: Number(value) })
      )
    ]
  ]
  if (isTask) {
    const epicId = item.epic?.id ?? ''
    rows.push([
      'Epic',
      propertySelect(
        'Epic',
        [['', 'None'], ...data.epics.map((epic) => /** @type {[string, string]} */ ([epic.id, `${epic.id} ${epic.title}`]))],
        epicId,
        (value) => void editing.edit({ epic: value === '' ? null : value })
      )
    ])
  }
  if (item.kind === 'epic') {
    rows.push([
      'Initiative',
      propertySelect(
        'Initiative',
        [['', 'None'], ...data.initiatives.map((initiative) => /** @type {[string, string]} */ ([initiative.id, `${initiative.id} ${initiative.title}`]))],
        item.initiative?.id ?? '',
        (value) => void editing.edit({ initiative: value === '' ? null : value })
      )
    ])
  }
  const placement = data.placement
  if (placement !== null && placement.stages.length > 0) {
    const viaEpic = placement.stage?.viaEpic ? placement.stage : null
    rows.push([
      'Stage',
      propertySelect(
        'Stage',
        [
          ['', viaEpic ? `With its epic: ${viaEpic.n} ${viaEpic.title}` : 'None'],
          ...placement.stages.map((stage) => /** @type {[string, string]} */ ([String(stage.uid), `${stage.n} ${stage.title}`]))
        ],
        item.stage ? String(item.stage.uid) : '',
        (value) => void editing.edit({ stage: value === '' ? null : Number(value) })
      )
    ])
  }
  return el(
    'div',
    { class: 'it-card it-props' },
    rows.flatMap(([label, control]) => [el('span', { class: 'it-prop-label', text: label }), control])
  )
}

/** @type {Record<string, string>} */
const LINK_ICONS = { branch: ICONS.branch, pr: ICONS.pr, commit: ICONS.commit, file: ICONS.file, url: ICONS.external }

/**
 * The links, and a form to add one: what the work produced. An `https`
 * address opens in Floti's Browser tab when pressed and has a button to copy
 * it; anything else (a branch, a commit, a file) is copied when pressed. What
 * the work follows is in the References card.
 *
 * @param {Editing} editing
 * @param {Item} item
 */
export function linksCard(editing, item) {
  const rows = item.links.map((link) => linkRow(editing, link, linkText(link)))
  const adding = editing.isOpen('link')
  return el('div', { class: 'it-card it-links' }, [
    el('h2', { class: 'it-h2 it-card-title', text: 'Links' }),
    ...rows,
    rows.length === 0 && !adding ? el('p', { class: 'it-none', text: 'No links yet.' }) : null,
    adding ? linkForm(editing) : el('button', { class: 'it-add-row', attrs: { type: 'button' }, on: { click: () => editing.start('link', 'link.value') } }, [lineIcon(ICONS.plus, 12, 1.8), 'Add a link'])
  ])
}

/**
 * @param {Editing} editing
 * @param {Link} link
 * @param {{ text: string, meta: string, mono: boolean }} text
 */
function linkRow(editing, link, text) {
  const address = openableAddress(link.value)
  const copy = () => void editing.copy(link.value, link.value)
  return el('div', { class: 'it-link' }, [
    el(
      'button',
      {
        class: 'it-link-main',
        title: `${link.value}\n${address === null ? 'Press to copy' : 'Press to open in the Browser tab'}`,
        attrs: { type: 'button' },
        on: { click: address === null ? copy : () => void openLink(address) }
      },
      [
        el('span', { class: 'it-link-icon' }, [lineIcon(LINK_ICONS[link.kind] ?? ICONS.external, 12, 2)]),
        el('span', { class: 'it-link-text' }, [
          el('span', { class: text.mono ? 'work-ellip it-mono' : 'work-ellip', text: text.text }),
          text.meta ? el('span', { class: 'work-ellip it-link-meta', text: text.meta }) : null
        ])
      ]
    ),
    ...rowActions(
      text.text,
      [
        ...(address === null ? [] : [{ label: 'Copy the address', icon: ICONS.copy, run: copy }]),
        {
          label: 'Remove this link',
          icon: ICONS.close,
          danger: true,
          run: () => takeAway({ title: 'Remove this link', text: link.value, run: () => editing.edit({ links: { remove: [link.uid] } }) })
        }
      ],
      { extraClass: 'it-remove' }
    )
  ])
}

/**
 * Opens an address in Floti's Browser tab. Called from the click: Floti takes
 * it only from one. A second press within the second Floti allows is dropped.
 *
 * @param {string} address
 */
export async function openLink(address) {
  try {
    await floti.open(address)
  } catch (error) {
    if (/** @type {{ code?: string }} */ (error).code === 'busy') return
    toast(`Could not open ${address}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Opens a file with the program the computer opens it with, or shows a file
 * that would run in its folder (logic.js fileOpener). Explorer answers 1 even
 * when it worked, so on Windows only a failure to start counts.
 *
 * @param {string} path absolute
 */
export async function openFile(path) {
  const { program, args } = fileOpener(path, platformOf(navigator.userAgent))
  try {
    const result = await floti.exec(program, args, { timeoutMs: 15_000 })
    if (program !== 'explorer' && result.exitCode !== 0) toast(`Could not open ${path}: ${result.stderr.trim() || `${program} answered ${result.exitCode}`}`)
  } catch (error) {
    toast(`Could not open ${path}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/** @param {Editing} editing */
function linkForm(editing) {
  const save = async () => {
    const kind = /** @type {HTMLSelectElement} */ (editing.field('link.kind', () => el('select'))).value
    const value = editing.field('link.value', () => el('input')).value.trim()
    const label = editing.field('link.label', () => el('input')).value.trim()
    if (value === '') {
      toast('Write the branch, PR, file or address.')
      return
    }
    if (await editing.edit({ links: { add: [{ kind, value, label }] } })) editing.close('link')
  }
  const cancel = () => editing.close('link')
  const kind = editing.field('link.kind', () => {
    const select = el(
      'select',
      { class: 'floti-select it-select', attrs: { 'aria-label': 'Kind' } },
      LINK_KINDS.map(([key, text]) => el('option', { text, attrs: { value: key } }))
    )
    return select
  })
  return el('div', { class: 'it-link-form' }, [
    kind,
    lineField(editing, 'link.value', { label: 'Value', placeholder: 'feat/saved-views, #412, a path or address', onEnter: () => void save(), onEscape: cancel }),
    lineField(editing, 'link.label', { label: 'Label', placeholder: 'Label, if it needs one', onEnter: () => void save(), onEscape: cancel }),
    editorActions(() => void save(), cancel, 'Enter adds')
  ])
}

/**
 * A row for another item: its status, ID and title, and its project's colour
 * when it is not this item's (the name is in the tooltip: the column is too
 * narrow for both, but for a phone's, which is the page's width). `on` says what pressing it does: opening it, or picking it.
 *
 * @param {ItemSummary} other
 * @param {number} project this item's project
 * @param {import('../shared/dom.js').Props['on']} on
 */
export function otherItem(other, project, on) {
  return el('button', { class: 'it-other', title: `${other.id} ${other.title} · ${other.status.name} · ${other.project.name}`, attrs: { type: 'button' }, on }, [
    statusIcon(other.status, 13),
    el('span', { class: 'it-mono it-other-id', text: other.id }),
    statusWord(other.status),
    el('span', { class: 'work-ellip it-other-title', text: other.title }),
    other.project.uid === project
      ? null
      : el('span', { class: 'it-other-project', title: other.project.name }, projectMark(other.project))
  ])
}
