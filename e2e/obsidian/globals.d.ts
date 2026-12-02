// The slice of Obsidian's runtime `window.app` the suite reads inside
// page.evaluate(). Much of it (plugins, commands) is internal API that
// the public `obsidian` typings do not declare.
interface E2ECommand {
  id: string
  name: string
  /** For commands registered with checkCallback: true when the palette would offer it. */
  checkCallback?(checking: boolean): boolean | void
}

interface E2EFile {
  path: string
}

interface E2EObsidianApp {
  vault: {
    adapter: { basePath: string }
    getName(): string
    getFileByPath(path: string): E2EFile | null
    getMarkdownFiles(): E2EFile[]
    create(path: string, data: string): Promise<E2EFile>
    modify(file: E2EFile, data: string): Promise<void>
    createFolder(path: string): Promise<unknown>
    delete(file: E2EFile): Promise<void>
    getConfig(key: string): unknown
  }
  metadataCache: {
    getFileCache(file: E2EFile): { frontmatter?: Record<string, unknown>; frontmatterLinks?: { key: string; link: string }[] } | null
    getFirstLinkpathDest(linkpath: string, sourcePath: string): E2EFile | null
  }
  fileManager: {
    renameFile(file: E2EFile, newPath: string): Promise<void>
    trashFile(file: E2EFile): Promise<void>
    processFrontMatter(file: E2EFile, fn: (frontmatter: Record<string, unknown>) => void): Promise<void>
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
    /** Returns true for a checkCallback command even when the callback declines, so check offered() first. */
    executeCommandById(id: string): boolean
    findCommand(id: string): E2ECommand | undefined
  }
}

interface Window {
  app: E2EObsidianApp
  /** Node's require, which Obsidian's renderer exposes (used for Electron's clipboard). */
  require(id: string): unknown
}
