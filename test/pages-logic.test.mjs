import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { age, boardColumns, carryOption, conflictNotes, defaultProject, dropBefore, epicGroups, exactIdFirst, fileOpener, linkText, listed, listOrder, liveState, moved, openCount, openableAddress, platformOf, priorityMark, refAction, refName, refSources, refTitleIsTarget, replacementStatus, sequenceLanes, sessionFolder, sessionPhrase, stageToShow, statusOrder, stepInStage, suggestKey, timeLabel, trend } from '../pages/shared/logic.js'

describe('timeLabel', () => {
  const now = new Date(2026, 9, 7, 16, 30)

  it('is the clock alone today', () => {
    assert.equal(timeLabel(new Date(2026, 9, 7, 9, 5).toISOString(), now), '09:05')
  })

  it('adds the day this year, and the year before that', () => {
    assert.equal(timeLabel(new Date(2026, 9, 6, 14, 12).toISOString(), now), 'Oct 6 14:12')
    assert.equal(timeLabel(new Date(2025, 0, 2, 8, 0).toISOString(), now), 'Jan 2 2025 08:00')
  })

  it('is empty for nothing or nonsense', () => {
    assert.equal(timeLabel(null, now), '')
    assert.equal(timeLabel('not a time', now), '')
  })
})

describe('exactIdFirst', () => {
  const items = [{ id: 'TC-3' }, { id: 'TC-12' }, { id: 'TC-120' }]

  it('moves the item the text names to the top', () => {
    assert.deepEqual(exactIdFirst(items, ' tc-120 ').map((item) => item.id), ['TC-120', 'TC-3', 'TC-12'])
  })

  it('reads a leading zero as the same number', () => {
    assert.deepEqual(exactIdFirst(items, 'TC-012').map((item) => item.id), ['TC-12', 'TC-3', 'TC-120'])
  })

  it('keeps the order for text that is not an ID, or names nothing listed', () => {
    assert.equal(exactIdFirst(items, 'break'), items)
    assert.equal(exactIdFirst(items, 'TC-9'), items)
  })
})

describe('openCount', () => {
  it('sums the open tasks of every project', () => {
    const counts = (/** @type {number} */ open) => ({ counts: { open } })
    assert.equal(openCount({ projects: [counts(3), counts(0), counts(4)] }), 7)
    assert.equal(openCount({ projects: [] }), 0)
  })
})

describe('defaultProject', () => {
  const projects = [
    { uid: 1, portfolio: { uid: 10 } },
    { uid: 2, portfolio: { uid: 10 } },
    { uid: 3, portfolio: { uid: 20 } }
  ]

  it('takes the project on screen first', () => {
    assert.equal(defaultProject(projects, [{ kind: 'project', uid: 3 }], 2), 3)
  })

  it('takes the project of an item on screen', () => {
    assert.equal(defaultProject(projects, [{ kind: 'item', uid: 99, project: 2, portfolio: 10 }], null), 2)
  })

  it('takes the first project of a portfolio on screen', () => {
    assert.equal(defaultProject(projects, [{ kind: 'portfolio', uid: 20 }], 1), 3)
  })

  it('follows the most recent view', () => {
    const viewing = [
      { kind: /** @type {const} */ ('item'), uid: 5, project: 2 },
      { kind: /** @type {const} */ ('project'), uid: 3 }
    ]
    assert.equal(defaultProject(projects, viewing, null), 2)
  })

  it('falls back to the last used, then the first', () => {
    assert.equal(defaultProject(projects, [], 2), 2)
    assert.equal(defaultProject(projects, [{ kind: 'project', uid: 42 }], 42), 1)
    assert.equal(defaultProject([], [], 1), null)
  })
})

describe('carryOption', () => {
  const options = [
    { uid: 1, name: 'Backlog', isDefault: true },
    { uid: 2, name: 'In progress', isDefault: false }
  ]

  it('keeps an option of the same name, whatever its case', () => {
    assert.equal(carryOption(options, 'in Progress'), 2)
  })

  it('falls back to the default, then the first', () => {
    assert.equal(carryOption(options, 'Awaiting launch'), 1)
    assert.equal(carryOption(options, null), 1)
    assert.equal(carryOption([{ uid: 7, name: 'Open', isDefault: false }], null), 7)
    assert.equal(carryOption([], null), null)
  })
})

describe('age', () => {
  const now = new Date('2026-10-14T12:00:00Z')
  const ago = (/** @type {number} */ ms) => new Date(now.getTime() - ms).toISOString()
  const MIN = 60_000
  const HOUR = 60 * MIN
  const DAY = 24 * HOUR

  it('reads as a list column does', () => {
    assert.deepEqual(
      [ago(20_000), ago(5 * MIN), ago(2 * HOUR), ago(3 * DAY), ago(15 * DAY), ago(70 * DAY), ago(800 * DAY)].map((iso) => age(iso, now)),
      ['now', '5m', '2h', '3d', '2w', '2mo', '2y']
    )
    assert.equal(age('nonsense', now), '')
  })
})

describe('priorityMark', () => {
  it('draws the default four as urgent, three bars, two, one', () => {
    assert.deepEqual([1, 2, 3, 4].map((rank) => priorityMark(rank, 4)), [
      { urgent: true, bars: 0 },
      { urgent: false, bars: 3 },
      { urgent: false, bars: 2 },
      { urgent: false, bars: 1 }
    ])
  })

  it('spreads other counts over one to three bars, and draws nothing for one priority', () => {
    assert.deepEqual([2, 3].map((rank) => priorityMark(rank, 3).bars), [3, 2])
    assert.deepEqual([2, 3, 4, 5, 6].map((rank) => priorityMark(rank, 6).bars), [3, 2, 2, 1, 1])
    assert.deepEqual(priorityMark(1, 1), { urgent: false, bars: 0 })
  })
})

describe('listOrder', () => {
  const s = (/** @type {string} */ name, /** @type {any} */ group) => ({ name, group })
  it('puts work under way first, then the not-started status nearest to started, then finished', () => {
    const statuses = [s('Backlog', 'not-started'), s('Planning', 'not-started'), s('To do', 'not-started'), s('In progress', 'active'), s('In review', 'active'), s('Blocked', 'active'), s('Done', 'done'), s('Awaiting launch', 'done'), s('Cancelled', 'closed')]
    assert.deepEqual(listOrder(statuses).map((status) => status.name), ['In progress', 'In review', 'Blocked', 'To do', 'Planning', 'Backlog', 'Done', 'Awaiting launch', 'Cancelled'])
  })
})

describe('boardColumns', () => {
  const statuses = [
    { uid: 1, name: 'Backlog', group: 'not-started', isDefault: true },
    { uid: 2, name: 'Planning', group: 'not-started', isDefault: false },
    { uid: 3, name: 'To do', group: 'not-started', isDefault: false },
    { uid: 4, name: 'In progress', group: 'active', isDefault: false },
    { uid: 5, name: 'In review', group: 'active', isDefault: false },
    { uid: 6, name: 'Done', group: 'done', isDefault: false },
    { uid: 7, name: 'Cancelled', group: 'closed', isDefault: false }
  ]
  it('always has somewhere to park, start, work and finish', () => {
    assert.deepEqual(boardColumns(statuses, new Set()).map((status) => status.name), ['Backlog', 'To do', 'In progress', 'Done'])
  })
  it('adds every status something is in, in workflow order', () => {
    assert.deepEqual(boardColumns(statuses, new Set([5, 7])).map((status) => status.name), ['Backlog', 'To do', 'In progress', 'In review', 'Done', 'Cancelled'])
  })
})

describe('trend', () => {
  it('says how the open count moved over the series', () => {
    assert.equal(trend([38, 37, 32]), 'down 6 in 3 days')
    assert.equal(trend([2, 5]), 'up 3 in 2 days')
    assert.equal(trend([4, 4]), 'no change in 2 days')
    assert.equal(trend([4]), '')
  })
})

describe('epicGroups', () => {
  const projects = [{ uid: 1 }, { uid: 2 }, { uid: 3 }]
  const task = (/** @type {number} */ project, /** @type {string} */ group) => ({ project: { uid: project }, status: { group } })
  it('puts home first, skips empty projects, and does not count cancelled tasks', () => {
    const groups = epicGroups([task(1, 'done'), task(3, 'active'), task(3, 'closed'), task(3, 'not-started')], projects, 3)
    assert.deepEqual(
      groups.map((group) => [group.project.uid, group.home, group.tasks.length, group.done, group.active, group.total]),
      [
        [3, true, 3, 0, 1, 2],
        [1, false, 1, 1, 0, 1]
      ]
    )
  })
})

describe('linkText', () => {
  it('shows a label over the kind and value, else the value over the kind', () => {
    assert.deepEqual(linkText({ kind: 'pr', value: '#412', label: 'Soft-delete views' }), { text: 'Soft-delete views', meta: 'Pull request · #412', mono: false })
    assert.deepEqual(linkText({ kind: 'branch', value: 'feat/x', label: '' }), { text: 'feat/x', meta: 'Branch', mono: true })
    assert.deepEqual(linkText({ kind: 'url', value: 'https://x', label: '' }), { text: 'https://x', meta: 'Link', mono: false })
  })
})

describe('refName', () => {
  it("shows the title, else the address without its scheme or the file's path", () => {
    assert.deepEqual(refName({ kind: 'artifact', target: 'https://claude.ai/artifact/abc', title: 'Mockup' }), { text: 'Mockup', mono: false })
    assert.deepEqual(refName({ kind: 'url', target: 'https://x.dev/a', title: 'https://x.dev/a' }), { text: 'x.dev/a', mono: false })
    assert.deepEqual(refName({ kind: 'file', target: 'C:\\code\\docs\\a.md', title: 'docs/a.md' }), { text: 'docs/a.md', mono: true })
    assert.deepEqual(refName({ kind: 'file', target: '/code/docs/a.md', title: '/code/docs/a.md' }), { text: '/code/docs/a.md', mono: true })
    assert.deepEqual(refName({ kind: 'file', target: '/code/docs/a.md', title: 'a.md notes' }), { text: 'a.md notes', mono: false })
    assert.equal(refTitleIsTarget({ kind: 'file', target: '/code/docs/a.md', title: 'docs/a.md' }), true)
    assert.equal(refTitleIsTarget({ kind: 'file', target: '/code/docs/a.md', title: '/other/docs/a.md' }), false)
  })
})

describe('refAction', () => {
  it('opens an https address in the browser and a file with the system, and copies the rest', () => {
    assert.deepEqual(refAction({ kind: 'artifact', target: 'https://claude.ai/artifact/abc' }, false), { via: 'browser', target: 'https://claude.ai/artifact/abc' })
    assert.deepEqual(refAction({ kind: 'doc', target: 'https://www.notion.so/x' }, false), { via: 'browser', target: 'https://www.notion.so/x' })
    assert.deepEqual(refAction({ kind: 'url', target: 'http://intranet/wiki' }, false), { via: 'copy', target: 'http://intranet/wiki' })
    assert.deepEqual(refAction({ kind: 'file', target: 'C:\\code\\docs\\a.md' }, false), { via: 'system', target: 'C:\\code\\docs\\a.md' })
  })

  it('copies a file that is gone', () => {
    assert.deepEqual(refAction({ kind: 'file', target: 'C:\\code\\docs\\a.md' }, true), { via: 'copy', target: 'C:\\code\\docs\\a.md' })
  })

  it('copies a file from a page on another computer or a phone, and opens an address there', () => {
    assert.deepEqual(refAction({ kind: 'file', target: 'C:\\code\\docs\\a.md' }, false, false), { via: 'copy', target: 'C:\\code\\docs\\a.md' })
    assert.deepEqual(refAction({ kind: 'doc', target: 'https://www.notion.so/x' }, false, false), { via: 'browser', target: 'https://www.notion.so/x' })
  })
})

describe('platformOf', () => {
  it('reads the platform from the user agent', () => {
    assert.equal(platformOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Electron/38.0.0'), 'windows')
    assert.equal(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36'), 'mac')
    assert.equal(platformOf('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36'), 'linux')
  })
})

describe('fileOpener', () => {
  it('opens a document with the system on each platform', () => {
    assert.deepEqual(fileOpener('C:\\code\\docs\\design.md', 'windows'), { program: 'explorer', args: ['C:\\code\\docs\\design.md'], reveals: false })
    assert.deepEqual(fileOpener('/code/docs/design.md', 'mac'), { program: 'open', args: ['/code/docs/design.md'], reveals: false })
    assert.deepEqual(fileOpener('/code/docs/design.md', 'linux'), { program: 'xdg-open', args: ['/code/docs/design.md'], reveals: false })
  })

  it('shows a program or script in its folder instead of running it', () => {
    assert.deepEqual(fileOpener('C:\\tools\\Setup.EXE', 'windows'), { program: 'explorer', args: ['/select,', 'C:\\tools\\Setup.EXE'], reveals: true })
    assert.deepEqual(fileOpener('/code/build.sh', 'mac'), { program: 'open', args: ['-R', '/code/build.sh'], reveals: true })
    assert.deepEqual(fileOpener('/code/build.sh', 'linux'), { program: 'xdg-open', args: ['/code'], reveals: true })
    assert.deepEqual(fileOpener('/run.sh', 'linux'), { program: 'xdg-open', args: ['/'], reveals: true })
  })

  it('opens a folder or a file with no extension, and a dotfile', () => {
    assert.equal(fileOpener('C:\\code\\docs', 'windows').reveals, false)
    assert.equal(fileOpener('/code/.sh', 'linux').reveals, false)
  })
})

describe('refSources', () => {
  it('groups inherited references by where they come from, nearest first', () => {
    const epic = { level: 'epic', uid: 7, name: 'TC-7' }
    const project = { level: 'project', uid: 2, name: 'Desktop' }
    const refs = [
      { uid: 1, from: epic },
      { uid: 2, from: epic },
      { uid: 3, from: project }
    ]
    assert.deepEqual(refSources(refs), [
      { from: epic, refs: [refs[0], refs[1]] },
      { from: project, refs: [refs[2]] }
    ])
    assert.deepEqual(refSources([]), [])
  })
})

describe('suggestKey', () => {
  it('takes the capitals of a joined name, the initials of words, or the start of one word', () => {
    assert.equal(suggestKey('TideCast'), 'TC')
    assert.equal(suggestKey('Plugin SDK'), 'PS')
    assert.equal(suggestKey('Floti'), 'FLOT')
    assert.equal(suggestKey('warband'), 'WARB')
    assert.equal(suggestKey('Ma'), 'MA')
  })

  it('starts with a letter and keeps to four', () => {
    assert.equal(suggestKey('2026 House build'), 'HB')
    assert.equal(suggestKey('One Two Three Four Five'), 'OTTF')
    assert.equal(suggestKey('  '), '')
    assert.equal(suggestKey('42'), '')
  })
})

describe('statusOrder', () => {
  const statuses = [
    { uid: 1, group: 'not-started' },
    { uid: 2, group: 'not-started' },
    { uid: 3, group: 'active' },
    { uid: 9, group: 'not-started' },
    { uid: 4, group: 'done' }
  ]

  it('moves one inside its group and lays the groups end to end', () => {
    assert.deepEqual(statusOrder(statuses, 'not-started', 2, 0), [9, 1, 2, 3, 4])
    assert.deepEqual(statusOrder(statuses, 'active', 0, 0), [1, 2, 9, 3, 4])
  })

  it('ignores a move outside the group', () => {
    assert.deepEqual(statusOrder(statuses, 'not-started', 0, 7), [1, 2, 9, 3, 4])
  })
})

describe('moved', () => {
  it('moves down and up without touching the original', () => {
    const list = ['a', 'b', 'c', 'd']
    assert.deepEqual(moved(list, 0, 2), ['b', 'c', 'a', 'd'])
    assert.deepEqual(moved(list, 3, 1), ['a', 'd', 'b', 'c'])
    assert.deepEqual(list, ['a', 'b', 'c', 'd'])
  })
})

describe('replacementStatus', () => {
  const statuses = [
    { uid: 1, group: 'not-started', isDefault: true },
    { uid: 2, group: 'not-started', isDefault: false },
    { uid: 3, group: 'active', isDefault: false },
    { uid: 4, group: 'done', isDefault: false },
    { uid: 5, group: 'done', isDefault: false }
  ]

  it('is the next in the group, then the one before', () => {
    assert.equal(replacementStatus(statuses, 4)?.uid, 5)
    assert.equal(replacementStatus(statuses, 5)?.uid, 4)
  })

  it('falls back to the default when the group has no other', () => {
    assert.equal(replacementStatus(statuses, 3)?.uid, 1)
  })
})

describe('liveState', () => {
  /** @param {string} id @param {'running' | 'ended'} state @param {any} [activity] */
  const listed = (id, state, activity = null) => ({ id, state, activity })

  it('is null when Floti could not list its sessions', () => {
    assert.equal(liveState('a', null), null)
  })

  it('is running, with what it is doing, while the session runs', () => {
    assert.deepEqual(liveState('a', [listed('a', 'running', 'busy')]), { running: true, activity: 'busy' })
  })

  it('is not running once it ended, or when Floti does not list it', () => {
    assert.deepEqual(liveState('a', [listed('a', 'ended')]), { running: false })
    assert.deepEqual(liveState('a', [listed('b', 'running', 'idle')]), { running: false })
    assert.deepEqual(liveState('a', []), { running: false })
  })

  it('takes the latest entry for an id', () => {
    assert.deepEqual(liveState('a', [listed('a', 'ended'), listed('a', 'running', 'waiting')]), { running: true, activity: 'waiting' })
  })
})

describe('sessionPhrase', () => {
  it('says what a running session is doing', () => {
    assert.equal(sessionPhrase({ running: true, activity: 'busy' }, '14:12'), 'working')
    assert.equal(sessionPhrase({ running: true, activity: 'waiting' }, ''), 'waiting for you')
    assert.equal(sessionPhrase({ running: true, activity: null }, ''), 'running')
  })

  it('says one that stopped is not running', () => {
    assert.equal(sessionPhrase({ running: false }, '14:12'), 'not running')
  })

  it('falls back to when it last wrote when Floti could not say', () => {
    assert.equal(sessionPhrase(null, '14:12'), 'last active 14:12')
    assert.equal(sessionPhrase(null, ''), '')
  })
})

describe('sessionFolder', () => {
  it('is the first folder, or null', () => {
    assert.equal(sessionFolder({ folders: ['C:\work\api', 'C:\work\web'] }), 'C:\work\api')
    assert.equal(sessionFolder({ folders: [] }), null)
  })
})

describe('openableAddress', () => {
  it('takes an https address', () => {
    assert.equal(openableAddress(' https://github.com/coledtaylor/trackr/pull/3 '), 'https://github.com/coledtaylor/trackr/pull/3')
  })

  it('refuses what floti.open would', () => {
    assert.equal(openableAddress('http://example.com'), null)
    assert.equal(openableAddress('feat/x'), null)
    assert.equal(openableAddress('https://user:pass@example.com'), null)
    assert.equal(openableAddress(`https://example.com/${'a'.repeat(2048)}`), null)
    assert.equal(openableAddress('https://'), null)
  })
})

describe('sequenceLanes', () => {
  const project = (/** @type {number} */ uid) => ({ uid, name: `P${uid}`, colour: 'blue' })
  const task = (/** @type {string} */ id, /** @type {string | null} */ epic, uid = 1) => ({ id, kind: 'task', epic: epic === null ? null : { id: epic }, project: project(uid) })
  const epic = (/** @type {string} */ id) => ({ id, kind: 'epic', epic: null, project: project(1) })
  const initiative = {
    owner: { kind: 'initiative' },
    epics: [{ id: 'E-1' }, { id: 'E-2' }, { id: 'E-3' }],
    stages: [{ items: [task('T-1', 'E-2'), epic('E-1')] }, { items: [task('T-2', 'E-2'), task('T-3', 'E-1')] }]
  }

  it('lays an initiative out by epic, in the order their work starts', () => {
    const lanes = sequenceLanes(initiative)
    assert.deepEqual(lanes.map((lane) => lane.key), ['epic E-2', 'epic E-1'])
    assert.deepEqual(lanes[0].cells.map((cell) => cell.map((entry) => entry.id)), [['T-1'], ['T-2']])
    assert.deepEqual(lanes[1].cells.map((cell) => cell.map((entry) => entry.id)), [['E-1'], ['T-3']])
    assert.deepEqual(lanes[1].epic, { id: 'E-1' })
  })

  it('draws one epic’s lane alone, even with nothing in a stage', () => {
    assert.deepEqual(sequenceLanes(initiative, 'E-1').map((lane) => lane.key), ['epic E-1'])
    const empty = sequenceLanes(initiative, 'E-3')
    assert.deepEqual(empty.map((lane) => [lane.key, lane.cells]), [['epic E-3', [[], []]]])
  })

  it('lays an epic out by project', () => {
    const plan = { owner: { kind: 'epic' }, epics: [], stages: [{ items: [task('T-1', 'E-1', 2), task('T-2', 'E-1', 1)] }] }
    assert.deepEqual(sequenceLanes(plan).map((lane) => [lane.key, lane.project?.name]), [['project 2', 'P2'], ['project 1', 'P1']])
  })
})

describe('conflictNotes', () => {
  it('notes each side of a wait the order puts the wrong way round', () => {
    const notes = conflictNotes([{ item: 'T-1', stage: 1, waitsOn: 'T-2', waitsOnStage: 3 }])
    assert.deepEqual(Object.fromEntries(notes), { 'T-1': ['Waits on T-2, in stage 3'], 'T-2': ['T-1 waits on it from stage 1'] })
  })
})

describe('dropBefore', () => {
  const items = [
    { uid: 1, top: 0, height: 40 },
    { uid: 2, top: 44, height: 40 },
    { uid: 3, top: 88, height: 40 }
  ]

  it('goes before the first item whose middle is below the pointer, else last', () => {
    assert.equal(dropBefore(items, 10, 9), 1)
    assert.equal(dropBefore(items, 30, 9), 2)
    assert.equal(dropBefore(items, 120, 9), null)
  })

  it('never goes before the item being dragged', () => {
    assert.equal(dropBefore(items, 50, 2), 3)
  })
})

describe('stageToShow', () => {
  const stages = [
    { uid: 11, n: 1 },
    { uid: 12, n: 2 },
    { uid: 13, n: 3 }
  ]

  it('is the one the person went to, while it is there', () => {
    assert.equal(stageToShow(stages, 1, [11], 13)?.uid, 13)
    assert.equal(stageToShow(stages, 1, [11], 99)?.uid, 11)
  })

  it('is else the one under way, when it holds any of the work shown', () => {
    assert.equal(stageToShow(stages, 2, [11, 12], null)?.uid, 12)
  })

  it('is else the first that holds any of it', () => {
    assert.equal(stageToShow(stages, 1, [12, 13], null)?.uid, 12)
    assert.equal(stageToShow(stages, null, [13], null)?.uid, 13)
  })

  it('is the one under way, or the first, when nothing is in a stage', () => {
    assert.equal(stageToShow(stages, 2, [], null)?.uid, 12)
    assert.equal(stageToShow(stages, null, [], null)?.uid, 11)
    assert.equal(stageToShow([], null, [], null), null)
  })
})

describe('stepInStage', () => {
  it('goes up before the one over it, and down by bringing the one under it before it', () => {
    assert.deepEqual(stepInStage([1, 2, 3], 2, -1), { item: 2, before: 1 })
    assert.deepEqual(stepInStage([1, 2, 3], 2, 1), { item: 3, before: 2 })
  })

  it('stops at the ends, and for an item that is not there', () => {
    assert.equal(stepInStage([1, 2, 3], 1, -1), null)
    assert.equal(stepInStage([1, 2, 3], 3, 1), null)
    assert.equal(stepInStage([1, 2, 3], 9, 1), null)
  })
})

describe('listed', () => {
  it('joins words the way a sentence does', () => {
    assert.equal(listed([]), '')
    assert.equal(listed(['2']), '2')
    assert.equal(listed(['2', '3']), '2 and 3')
    assert.equal(listed(['2', '3', '5']), '2, 3 and 5')
  })
})
