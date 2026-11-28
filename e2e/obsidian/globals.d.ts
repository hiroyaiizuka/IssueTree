// The slice of Obsidian's runtime `window.app` the suite reads inside
// page.evaluate(). Much of it (plugins, commands) is internal API that
// the public `obsidian` typings do not declare.
interface E2ECommand {
  id: string
  name: string
}

interface E2EFile {
  path: string
}

interface E2EObsidianApp {
  vault: {
    adapter: { basePath: string }
    getName(): string
    getFileByPath(path: string): E2EFile | null
  }
  workspace: {
    layoutReady: boolean
    getLeavesOfType(type: string): unknown[]
    detachLeavesOfType(type: string): void
    getActiveFile(): E2EFile | null
    getLeaf(newLeaf?: boolean): { openFile(file: E2EFile): Promise<void> }
  }
  plugins: {
    isEnabled(): boolean
    plugins: Record<string, unknown>
    disablePlugin(id: string): Promise<void>
  }
  commands: {
    commands: Record<string, E2ECommand>
    executeCommandById(id: string): boolean
  }
}

interface Window {
  app: E2EObsidianApp
  /** Node's require, which Obsidian's renderer exposes (used for Electron's clipboard). */
  require(id: string): unknown
}
