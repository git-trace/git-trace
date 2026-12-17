// English copy of the site. vi.ts has the same shape.
export const en = {
  meta: {
    homeTitle: 'Git Trace: free Git GUI and commit graph for Orca and VS Code',
    homeDesc:
      'Free, open-source Git GUI for Orca and VS Code: a fast commit graph, branches, staging and commit, stashes, worktrees, a three-way merge editor, diff and blame.',
    /** What people search for to find a tool like this one; Bing and Cốc Cốc still read it. */
    keywords:
      'git trace, git-trace, git gui, git client, git graph, commit graph, git log graph, git panel, vs code git extension, orca plugin, git merge tool, three-way merge editor, merge conflicts, git blame, git worktree, git stash, open source git client',
    docsTitle: 'Install and use Git Trace',
    docsDesc:
      'Install Git Trace in Orca or VS Code, then its commands, keyboard shortcuts and settings.',
    changelogTitle: 'Git Trace changelog',
    changelogDesc: 'What each release of Git Trace added.',
  },
  nav: {
    home: 'Home',
    features: 'Features',
    install: 'Install',
    faq: 'Questions',
    docs: 'Docs',
    changelog: 'Changelog',
    sponsor: 'Sponsor',
    github: 'GitHub',
    starsLabel: 'GitHub, {count} stars',
    languageLabel: 'Language',
    otherLanguage: 'Tiếng Việt',
    primary: 'Site',
  },
  hero: {
    lead: 'A Git panel for Orca and VS Code. *Browse* the history, *commit* from the sidebar, *watch* every worktree and *resolve* merges in three columns.',
    action: 'Install Git Trace',
    source: 'Source on GitHub',
    meta: 'Free and MIT-licensed · Orca 1.4.291+ · VS Code 1.90+',
  },
  demo: {
    chaptersLabel: 'Chapters of the demo',
    chapters: {
      log: 'Log and graph',
      blame: 'Blame',
      changes: 'Changes and commit',
      worktrees: 'Worktree board',
      switcher: 'Switcher',
      merge: 'Merge conflict',
    },
    videoLabel: 'Git Trace demo: log, blame, commit, worktree board, switcher and a merge conflict',
  },
  features: {
    title: 'One panel, three tabs',
    intro:
      "Log, Changes and Worktrees share one view, in Orca's right sidebar or VS Code's activity bar. Diffs, blame and merges open as editor tabs beside your code.",
    docsLink: 'Every command and setting',
    items: {
      log: {
        title: 'Log and graph',
        text: 'Lanes, branch and tag badges, filters by text, branch, author and date, and commit details with the branches that contain them. The log reads 500 commits a page as you scroll.',
        alt: 'The Git Trace log: a commit graph with branch and tag badges',
      },
      board: {
        title: 'Worktree board',
        text: 'Every worktree as a card: its branch, ahead and behind, uncommitted files, and the files it would conflict on when merged into its base, found by a trial merge that touches nothing.',
        alt: 'The Worktrees board: four worktrees, one of them warning that it may conflict with main',
      },
      merge: {
        title: 'Three-way merge',
        text: 'When a merge, rebase, cherry-pick or revert stops, open the conflict as a tab: Yours, Result and Theirs side by side. Take » or « each change, edit the result, press F7 for the next conflict, then Apply.',
        alt: 'The three-way merge tab: Yours, Result and Theirs side by side with one conflict marked',
      },
      changes: {
        title: 'Changes and commit',
        text: 'Stage, unstage and roll back by file, stash, then commit, amend, or commit and push. The sparkle button has Claude Code, Codex or, in VS Code, Copilot write the message.',
        alt: 'The Changes tab: staged files, changed files and a stash',
      },
      blame: {
        title: 'Blame and history',
        text: 'Who last changed each line, shaded by age, and every commit that touched the file, renames followed.',
        alt: 'The Blame tab: each line of code beside the commit and author that last changed it',
      },
      diff: {
        title: 'Diffs in a tab',
        text: 'Syntax colours and the changed span of each line marked. Working-tree diffs stay current as files change.',
        alt: 'A diff tab: removed and added lines with the changed spans marked',
      },
      switcher: {
        title: 'Project switcher',
        text: 'Ctrl/Cmd+K finds a project, worktree or branch. Enter shows its Git in the panel, Shift+Enter also opens it in Orca, or let the panel follow the workspace Orca has open.',
        alt: 'The project switcher: a search box and the four worktrees of git-trace',
      },
    },
  },
  details: {
    title: 'Small, quick and local',
    intro:
      'Git Trace is plain TypeScript with its own worker running the git on your machine. Orca loads it as it is; the VS Code extension runs the same code.',
    items: [
      {
        title: 'No dependencies',
        text: "No packages at run time: Orca loads the plugin's files as they are and the VS Code extension bundles the same files into one. The panel draws with plain DOM.",
      },
      {
        title: 'Long histories',
        text: 'The log and blame are virtual lists that draw only the rows on screen, so tens of thousands of commits scroll smoothly.',
      },
      {
        title: 'Keyboard first',
        text: 'Ctrl/Cmd+K switches worktree, F7 moves to the next conflict, Ctrl/Cmd+Enter commits or applies a merge.',
      },
      {
        title: 'WSL',
        text: 'Workspaces under \\\\wsl.localhost run git inside the distro: no slow file access across systems, no "dubious ownership" errors.',
      },
      {
        title: 'Stays current',
        text: 'A background fetch every 15 minutes, a note when the upstream moves, and a refresh when files change outside the editor.',
      },
      {
        title: 'Stays on your machine',
        text: 'Besides your own remotes, author pictures are the one network call made on its own, and one setting turns it off. A commit message goes to an AI only when you press its button.',
      },
    ],
  },
  open: {
    title: 'Open source, paid for by donations',
    text: 'Git Trace is MIT-licensed and every feature is free: there is no paid plan. If it saves you time, a monthly or one-time donation on GitHub Sponsors keeps it maintained.',
    sponsor: 'Sponsor on GitHub',
    star: 'Star on GitHub',
    commitsLabel: 'Latest commits',
    you: 'You',
    youText: 'Your issue or pull request comes next.',
    youLink: 'Open an issue',
  },
  install: {
    title: 'Install in Orca or VS Code',
    intro: 'Both need git on the PATH; git 2.38 or newer gives exact conflict checks.',
    orca: {
      name: 'Orca',
      needs: '1.4.291 or newer',
      steps: [
        'Run the command in a terminal on the machine where Orca runs.',
        'The first run stops with approval_required and lists what the plugin may do. Run it again with the --approve fingerprint it prints.',
        "Open Git Trace in Orca's right sidebar, or from the command palette.",
      ],
      fromClone: 'Or from a clone, as a development plugin that reloads when its files change:',
    },
    vscode: {
      name: 'VS Code',
      needs: '1.90 or newer',
      steps: [
        'Search for Git Trace in the Extensions view and install it, or run the command below.',
        'In VSCodium, Cursor and other editors that use Open VSX, install it from there.',
        'Open Git Trace from its icon in the activity bar. Drag the view to the secondary side bar for more room.',
      ],
      marketplace: 'Visual Studio Marketplace',
      openVsx: 'Open VSX',
    },
    docsLink: 'Full install guide',
    copy: 'Copy',
    copied: 'Copied',
    copyLabel: 'Copy the install command',
    copyVscodeLabel: 'Copy the VS Code install command',
    copyBuildLabel: 'Copy the build and install commands',
  },
  faq: {
    title: 'Questions',
    items: [
      {
        q: 'Is Git Trace free?',
        a: 'Yes. It is MIT-licensed and nothing is held back for a paid plan. Its development is paid for by donations on GitHub Sponsors.',
      },
      {
        q: 'Does it work in VS Code?',
        a: "Yes. The VS Code extension runs the Orca plugin's code unchanged, so the features and settings are the same; in VS Code the settings are under gitTrace. Install it from the Visual Studio Marketplace, or from Open VSX in VSCodium and Cursor; its view has its own icon in the activity bar.",
      },
      {
        q: 'What do I need?',
        a: 'Orca 1.4.291 or newer, or VS Code 1.90 or newer, and git on the PATH of the machine the editor runs on (inside the distro for WSL workspaces). git 2.38 or newer gives exact conflict predictions on the Worktrees board.',
      },
      {
        q: 'Does it send my code anywhere?',
        a: "Not on its own. Git runs on your machine and the panel talks only to the plugin's worker. Besides fetch and push to your own remotes, the one network call made on its own is for author pictures: the author's email (its SHA-256 hash for Gravatar) goes to GitHub, your GitLab server or Gravatar; turn off authorAvatars to send nothing. Code leaves only when you press the sparkle button: the staged diff and the last 12 commit subjects go to the AI you picked, under your own account.",
      },
      {
        q: 'How does it predict conflicts between worktrees?',
        a: "With git 2.38 or newer, the board does a trial merge of each worktree's commits into the base branch without touching any files. With older git it lists the files both sides changed and marks the result approximate.",
      },
      {
        q: 'Does it work with WSL?',
        a: 'Yes. Workspaces that Orca opens as \\\\wsl.localhost\\<Distro>\\… run git inside that distro, which avoids slow file access and "dubious ownership" errors.',
      },
      {
        q: 'How do I resolve a merge conflict?',
        a: 'When a merge, rebase, cherry-pick or revert stops, a banner offers Resolve conflicts. Pick a file and choose Merge… to open the three-way tab; F7 moves to the next conflict and Ctrl/Cmd+Enter applies the result.',
      },
      {
        q: 'Can diffs open inside the panel?',
        a: 'Yes. Set diffOpen to "Within this panel". By default diffs share one editor tab; Ctrl/Cmd+click a file to open its diff in a new one.',
      },
      {
        q: 'How long a history can it show?',
        a: 'The log is a virtual list read in pages as you scroll, 500 commits a page by default (logPageSize, 50 to 5000), so tens of thousands of commits scroll without loading them all.',
      },
    ],
  },
  footer: {
    statement: 'A free, open-source Git panel for Orca and VS Code.',
    legal: '© 2026 duknd · MIT licence',
    product: 'Product',
    project: 'Project',
    docs: 'Docs',
    issues: 'Issues',
    version: 'Version',
    sourceNote: 'git-trace/git-trace',
  },
  docs: {
    title: 'Install and use Git Trace',
    intro:
      'Needs Orca 1.4.291 or newer or VS Code 1.90 or newer, and git on the PATH (inside the distro for WSL workspaces). git 2.38 or newer gives exact conflict predictions.',
    installOrca: 'In Orca',
    installVscode: 'In VS Code',
    installVscodeBody:
      'Install it from the Visual Studio Marketplace, from Open VSX in VSCodium and Cursor, or with the code command:',
    installVscodeSource:
      'Or build it from a clone, with Node 20.6 or newer and pnpm 9, and install the .vsix it writes:',
    vscodeOpenNote:
      'Git Trace has its own icon in the activity bar. Drag its view to the secondary side bar or the panel for more room; diffs, blame and merges open as editor tabs.',
    settingsVscodeNote:
      'In VS Code the same settings are under gitTrace. in the Settings editor, for example gitTrace.pullMode.',
    contents: 'On this page',
    installTitle: 'Install',
    installCatalog:
      "From Orca's community catalog, or search for Git Trace under Settings › Plugins:",
    installLocal: 'From a local clone, as a development plugin that reloads when its files change:',
    approvalTitle: 'First run',
    approvalBody:
      'Git Trace runs its own worker (it starts git), so Orca asks for approval the first time: the command stops with approval_required, lists what the plugin is granted, and prints the command to run again with --approve <fingerprint>.',
    openNote:
      "Open the Git Trace panel from Orca's right sidebar, or run one of the commands below from the command palette.",
    commandsTitle: 'Commands',
    commandsNote:
      "Fetch, Update and Push act on the repository you are working in. Mod+Shift+U is Orca's keybinding; the VS Code extension adds none.",
    keyboardTitle: 'Keyboard',
    settingsTitle: 'Settings',
    avatarsNote:
      "Author pictures are fetched by the worker, never by the panel. Each lookup sends the author's email address (its SHA-256 hash to Gravatar) to that server; turn authorAvatars off to send nothing.",
    aiNote:
      "A commit message is written only when you press the sparkle button. Git Trace runs the agent's own CLI (claude -p or codex exec) with no tools and no hooks, or in VS Code asks Copilot first, and sends it the staged diff (every tracked change when nothing is staged) and the last 12 commit subjects. They reach that AI under your own account; Git Trace keeps no key. Set commitMessageAi to off to hide the button.",
    colCommand: 'Command',
    colKey: 'Keybinding',
    colWhere: 'Where',
    colKeys: 'Keys',
    colAction: 'Action',
    colSetting: 'Setting',
    colDefault: 'Default',
    colWhat: 'What it does',
    commands: [
      { name: 'Git Trace: Show Log', key: '' },
      { name: 'Git Trace: Show Changes', key: '' },
      { name: 'Git Trace: Show Worktrees', key: '' },
      { name: 'Git Trace: Switch Project or Worktree', key: '' },
      { name: 'Git Trace: Resolve Conflicts', key: '' },
      { name: 'Git Trace: Fetch', key: 'Click the status bar item' },
      { name: 'Git Trace: Update (Pull)', key: 'Mod+Shift+U' },
      { name: 'Git Trace: Push', key: '' },
      { name: 'Git Trace: Checkout to…', key: 'Mod+Shift+B' },
      { name: 'Git Trace: Pull from…', key: '' },
    ],
    keyboard: [
      { where: 'Panel', keys: 'Ctrl/Cmd+K', action: 'Open the project and worktree switcher' },
      {
        where: 'Switcher',
        keys: 'Enter / Shift+Enter',
        action: 'Show that Git here / also open it in Orca',
      },
      {
        where: 'Branch picker',
        keys: 'Type, ↑ ↓, Enter / Escape',
        action: 'Filter, move, pick / close',
      },
      { where: 'Log', keys: '↑ ↓ PageUp PageDown Home End', action: 'Move the selection' },
      { where: 'Log text filter', keys: 'Enter / Escape', action: 'Apply / clear the filter' },
      { where: 'Changed files', keys: 'Ctrl/Cmd+click', action: 'Open the diff in a new tab' },
      { where: 'Commit message', keys: 'Ctrl/Cmd+Enter', action: 'Commit' },
      { where: 'Commit message', keys: 'Ctrl/Cmd+Shift+Enter', action: 'Commit and push' },
      { where: 'Merge editor', keys: 'F7 / Shift+F7', action: 'Next / previous conflict' },
      {
        where: 'Merge editor',
        keys: 'Ctrl/Cmd+Z (outside the Result)',
        action: 'Undo the last decision',
      },
      { where: 'Merge editor', keys: 'Ctrl/Cmd+Enter', action: 'Apply the result' },
    ],
    settings: [
      { key: 'autoFetchMinutes', def: '15', what: 'Background fetch interval; 0 turns it off' },
      {
        key: 'statusRefreshSeconds',
        def: '30',
        what: 'How often the status bar re-reads the branch; 0 only on changes',
      },
      {
        key: 'notifyBehind',
        def: 'true',
        what: 'Notify when a fetch finds new commits on the upstream',
      },
      { key: 'pullMode', def: 'merge', what: 'ff-only, merge or rebase' },
      { key: 'logPageSize', def: '500', what: 'Commits read per page of the log (50 to 5000)' },
      {
        key: 'diffOpen',
        def: 'tab',
        what: "Where a file's diff opens: an editor tab, or inside the panel",
      },
      {
        key: 'authorAvatars',
        def: 'true',
        what: 'Author pictures from GitLab, GitHub or Gravatar; off shows initials',
      },
      {
        key: 'commitMessageAi',
        def: 'auto',
        what: 'Who writes a commit message: auto, claude, codex or off',
      },
    ],
  },
  changelog: {
    title: 'Changelog',
    intro: 'What each release of Git Trace added. The full history is in the repository.',
    current: 'Current release',
    releases: [
      {
        version: '0.1.0',
        notes: [
          'Commit log with a graph, branch and tag badges, and filters by text, branch, author and date, read in pages as you scroll.',
          'Branch tree with folders and favourites: checkout, create, rename, delete, merge, rebase, pull and push.',
          'Changes with stage, unstage and rollback; commit, amend, and commit and push; stashes; a banner while a merge, rebase, cherry-pick or revert is in progress.',
          'Merge, diff and blame as editor tabs, with syntax colours, a heat of line age in blame, and file history that follows renames.',
          'A Worktrees board with conflict prediction, a project and worktree switcher, a status bar item with background fetch, and WSL support.',
          'Author pictures from GitHub, GitLab or Gravatar, behind the authorAvatars setting.',
          'Commit messages written by Claude Code, Codex or, in VS Code, Copilot, behind the commitMessageAi setting.',
          'A VS Code extension that runs the same code, with the same features and settings.',
        ],
      },
    ],
  },
  notFound: {
    metaTitle: 'Page not found · Git Trace',
    title: 'Page not found',
    text: 'Nothing lives at this address. The home page has the demo and the install commands; the docs have every command and setting.',
    home: 'Back to the home page',
    docs: 'Install guide',
  },
}

export type Dictionary = typeof en
