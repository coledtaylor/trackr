/**
 * Links to a plugin's pages in sessions, which @floti-dev/plugin-sdk 2.1.0
 * does not describe. Delete this file, and the line in work.js that names it,
 * when the SDK in package.json has `ToolCall.link`. All of it is optional: an
 * older Floti has none.
 */
import type { PluginParams } from '@floti-dev/plugin-sdk'

interface SessionLinks {
  /** Changes what a link says, in every session that has it. No error when none has. */
  update(tab: string, params: PluginParams | undefined, change: { title?: string; note?: string | null }): Promise<void>
  /** Takes a link out of every session that has it. */
  remove(tab: string, params?: PluginParams): Promise<void>
}

declare module '@floti-dev/plugin-sdk' {
  interface ToolCall {
    /** Leaves a link in the session that calls, first in its list; `text` is what the page is called in the chat. */
    link?(page: { tab: string; params?: PluginParams; title: string; note?: string; text?: string }): Promise<void>
  }
  interface FlotiBridge {
    links?: SessionLinks
  }
  interface FlotiBackground {
    links?: SessionLinks
  }
}
