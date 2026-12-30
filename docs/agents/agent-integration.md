# Claude Code and Pi integration

Read when: starting, configuring or diagnosing Claude Code or Pi in this checkout — hooks, the Pi extension, archive capture, MCP registration, the allow list, skills, personal agent settings, the Pi pipeline roles and workflow templates.

## Pi

- After project trust, Pi started in this checkout loads `.pi/extensions/mypi.ts`
  (the entry point; its logic lives in `.pi/extensions/mypi-lib/`, which Pi does not
  load as a separate extension) and the skills in `.pi/skills`. Start with `mise exec -- pi` so `node` on PATH is
  Node 24; the extension needs a built engine (`mise exec -- pnpm build`). At each
  session start it registers the `mypi` MCP server with the session id in
  `PI_SESSION_ID` and runs `mypi warmup`; it first registers the session
  (`mypi session register --agent pi`) and passes the registered key to the
  warmup, and unregisters the process when Pi quits; the output is the
  `mypi_context` system-prompt section of every turn. It also appends one codemode
  tool guideline to every turn: `searchTools()`, `describeTool()` and
  `describeNamespace()` return Promises and must be awaited; Pi shows it in the
  prompt rules only while codemode is active. The key is the one saved for
  this conversation, else `MYPI_SCOPE`, else `global`. In remote mode, after its event
  socket is registered, the extension runs `mypi session subscribe --pid` and stops it
  on `session_shutdown` ([sessions, Remote mode](sessions.md#session-registry-and-open)).
  On every `input` with
  `source: "interactive"` (the engineer's own prompt, not socket messages or RPC)
  it waits for the short call `mypi session prompt --agent pi --native-id <id>
  --no-deliver` (2 s), which makes this session the active one of its key and
  prints the switch pointer line or nothing; with the line it returns `transform`
  (the line before the text, at the end for input starting with `/`), else it
  continues the input unchanged. Then it starts `mypi session prompt --agent pi
  --native-id <id>` without waiting for it; that call takes the waiting events of
  the key to its own socket, where they arrive as a follow-up after the engineer's
  input.
  It also registers the /open command (`/open <key...> [--message text]`, the
  rest of the line after --message is the text), which runs mypi open
  and suggests keys while its arguments are typed (the session's project and its
  open tasks in a project or task chat, the organization's projects and their open
  tasks in an organization chat, all projects and open tasks in the main chat; loaded through the CLI and reused for 15 s; none for flags or after
  --message), the /inbox command, which runs the inbox skill as /skill:inbox, the
  /flow command, which runs the Pi-only flow skill as /skill:flow, the /epic
  command, which runs the Pi-only epic skill as /skill:epic, and the /grill command,
  which runs the shared grill skill as /skill:grill. It registers the tool
  `mypi_ask` (direct, run sequentially): `question` and 2–4 `options`, the recommended
  one first; in the TUI a temporary panel takes the editor's place below the conversation.
  Under the «Вопрос» heading, the question preserves paragraphs and line breaks, wraps
  to the available width and scrolls with ←/→ or PgUp/PgDn when it does not fit. The list
  and keyboard hint stay visible while the question scrolls if there is room. In very short
  terminals the panel drops spacing and the heading first; if not all options fit, ↑/↓
  move through the list and keep the selected option in view, even when nothing else fits.
  The conversation stays above the panel; the list does not repeat the assistant's message.
  Tab is the default shortcut from the list to the visible text before the tool call in
  the current assistant message. If there is none, the reader shows the latest earlier
  assistant message with visible text on the current branch. Tool output does not count.
  Alt+M from the draft opens the same view if that binding is free; in the draft Tab
  belongs to the editor. If there is no such text, neither view nor reading shortcut is
  available. The view opens in the same panel at the first line. By default, ↑/↓ scroll
  by one line and PgUp/PgDn by one page. Nothing in the reader submits an answer. Pi's
  selection cancel binding (Escape by default) returns to where reading started: the
  same option and question scroll position, or the draft with its text, cursor and
  focus restored even after resizing. In multi-select the reader shows the available
  scrolling and return bindings and cannot open without a return binding. Reading does
  not scroll the question.
  The first option is marked «(рекомендую)», followed by the other choices, «Не понимаю
  вопрос — поясни», and «Свой ответ» last. Only the last row opens Pi's multiline editor
  in the panel, even if an ordinary option has the same label. Draft text wraps to fit
  the screen; wrapping does not add line breaks to the answer. Pi's configured newline
  and submit bindings apply (by default Shift+Enter or Ctrl+J for a newline and Enter to
  submit). Pasting paragraphs does not submit them. In this TUI field only, Pi's
  `app.editor.external` binding (Ctrl+G by default) opens the whole draft, with pasted
  text expanded and no question or context, in a private temporary file. On Linux and
  macOS the command comes from the first nonblank value of `externalEditor`, `VISUAL`,
  and `EDITOR`, or defaults to `nano`. Use simple space-separated arguments; Pi's
  extension does not run a shell or interpret quoting, pipes, or substitutions.
  Saving changed text updates only the draft and places the cursor at the end. Saving an
  empty file clears the draft. Leaving without saving keeps the original text and cursor.
  An editor failure or a save containing unsafe terminal controls keeps them and shows a
  brief warning. If the temporary draft cannot be removed, Pi keeps the original draft
  and warns in the same field. If the question was cancelled during editing, cleanup
  failure is reported as an error after terminal restoration, with no answer recorded.
  While the question is open, focus returns to the same field and Alt+M still opens the
  context when the binding is free. Only an explicit submit in the field sends the answer.
  Submission trims outer whitespace and keeps internal line breaks; blank input leaves
  the editor open. Escape from the editor returns to the list without answering;
  the list's cancellation key (Escape by default) cancels the question.
  Omit `multiSelect` or pass `false` for single choice: the confirmation key (Enter by
  default) submits the current option. Outside the panel, single choice uses a select
  and a separate input for «Свой ответ». When labels collide, only the display of the
  conflicting ordinary options is qualified with ` (вариант N)`; the result uses the
  original option text. Cancelling either dialog or submitting blank text in that
  separate input cancels the question.
  Use `multiSelect: true` only for compatible options in the Pi TUI, not for approvals.
  Nothing is marked initially, including the recommendation. The `›` shows the current
  row. The hint shows the key that toggles `[ ]` / `[x]` on ordinary options: Space if
  free, otherwise the first free key of `x` and `v`. If all three are assigned to other
  list actions, marking is unavailable. Movement and question scrolling take priority,
  then cancellation, then confirmation and reading. If the same input matches both
  confirmation and reading, it opens the reader only when a separate configured
  confirmation key works. If the reader's list binding (Tab by default) is enabled but
  taken, free Alt+M can open it instead. Disabled list actions stay disabled; no extra
  confirmation or cancellation keys are added.
  The configured confirmation key (Enter by default) on an ordinary row submits the
  nonempty set in option order without adding the current row or merging duplicate
  labels. An empty set leaves the question open. Reading, resizing, editing the draft
  externally and returning to the list keep the marks; Space in the draft types a space.
  The two action rows have no marks: confirm «Не понимаю вопрос — поясни» to request an
  explanation, or confirm «Свой ответ» to open the draft. Submitting the draft replaces
  the whole set with the typed answer.
  It returns `{answers,custom:false}` for manually marked options and `{answer,custom}`
  for a single or typed answer. «Не понимаю вопрос — поясни» returns
  `{"answer":null,"explain":true}`; the agent rephrases just the question in plain words,
  keeping the original options, order and `multiSelect` setting. Cancelling returns
  `{"answer":null,"cancelled":true}` and the agent stops. Without a UI the tool
  returns an error with `{"answer":null,"error":"no-ui"}` before the question check.
  If an explicit multi-select still needs an answer after the check but the Pi TUI panel
  is unavailable, the error is `{"answer":null,"error":"multi-select-unsupported"}`
  before any dialog or waiting signal.
  While a question is open (the panel or the select and «Свой ответ» input) the tool emits
  `herdr:blocked` `{active:true,label:"mypi_ask"}` on the Pi extension event bus (`pi.events`)
  and `{active:false}` when the question ends, however it ends; Herdr's Pi extension shows
  the tab as blocked meanwhile. For a manual answer in a session with a key, the extension
  runs one `mypi journal add --kind decision --data <{by: engineer, question, options,
  chosen, session}> -s <the key's scope>` and ignores its failure. Only a manually marked
  set stores a JSON array encoded in the `chosen` string; single and typed answers keep
  their original string format. «Не понимаю вопрос — поясни» and a cancel record nothing.
  Before showing a question, in a session with a key, the tool runs `mypi ask check --agent
  pi --native-id <id> --call <tool call id> --question … --options <JSON> [--file <session>]`
  (20 s). On `{"ask":false,…}` it returns `{answer,custom:false,decidedBy:"question-check",reason}`
  or `{answers,custom:false,decidedBy:"question-check",reason}` with a one-element array
  in multi-select mode. It does not show the question, emit `herdr:blocked` or run
  `journal add`; the check already journaled the original string with its reason.
  A failed check falls through to the interactive path. Unless the project sets
  `questionCheckThreshold` below 1, the check answers `{"ask":true}` at once and Jev is
  not called. The call right after «Не понимаю вопрос — поясни» skips the check and opens
  a fresh question when the requested UI is available. On interactive input that starts with `/`
  or equals «принято» the delivering `session prompt` call gets `--command <text>`, which
  journals a `command`.
  On `agent_before_settle`, when the session has a file and a registered key and the
  turn has not been continued for it yet, the extension runs
  `mypi turn check --agent pi --file <that file> --key <key> --since <leaf entry id>`
  (the leaf at the last `agent_settled` or `session_start`) with a 5-second limit. The
  command reads the turn's `write`, `edit` and `bash` calls and the calls inside
  `codemode` (`nestedCalls`; a large write without recorded arguments, a call list
  Pi did not record completely, and old sessions
  without `nestedCalls`, by a literal `/tmp/….md|.html` path in the code) and applies the
  same check as the Claude Stop hook. On a `reason` the extension appends one
  `custom_message` (`customType` `mypi-save-check`, shown in the TUI, not in the archive
  or `input`) and requests one continuation; a nonzero exit, a timeout or unparsable
  output does nothing. An aborted turn skips the boundary; the flag resets on
  `agent_settled`.
  On every `agent_settled`, after the [event emit](sessions.md#events-and-session-messages),
  in a session with a key and a file, it runs `mypi turn record --agent pi --native-id
  <id> --file <that file> [--since <the previous settle's leaf>]` (5 s, result ignored):
  the CLI reads the full last reply from the file and journals it as a `stop`, with the
  turn's home files and derive links as `artifact` records. Then,
  when its session has a file (`getSessionFile()`; none under `--no-session`) it runs
  `mypi archive capture --agent pi --file <that file>` with a 5-second limit and ignores
  its result: the file is recorded into the conversation archive from its saved offset
  and bound to a key by the session's `sessions` row, else by its `session_info` name
  (`--name <key>` from /open); user messages that start with a mypi frame are stored
  with origin `frame` and hidden from archive search.
  A same-name server in a Pi `mcp.json` overrides the registration, including
  `enabled: false`; `pi -ne` starts without extensions. Shell `pi mcp list` does
  not load extension servers. After updating/rebuilding, reload or restart Pi.
  Inspect diagnostics before claiming an integration works.
- Pi pipeline resources: the tracked `.pi/settings.json` sets pi-subagents'
  `defaultExtensions: []` (children start without ambient extensions, mypi
  included) and `agentScanDirs` to `integrations/pi-flow` and `home/pi-flow`,
  resolved from the engine root, where Pi starts. `integrations/pi-flow/` holds
  the engine's roles (`*.md`) and workflow templates (`*.js`), `home/pi-flow/` the
  engineer's own for all projects; subfolders are scanned too. pi-subagents reads
  only `*.md`, so the templates are not roles; `subagent({ action: "list" })`
  lists the roles. In a Pi session started in the engine root the engine roles
  `scout` and `reviewer` shadow pi-subagents' builtin roles of the same names, also
  inside its builtin `/parallel-review` and `/review-loop`.
- A role file: frontmatter of flat `key: value` lines, then the body. `name`
  equals the file's base name; `description` is one line, and the planner picks a
  role by it (a role for one project says so); `tools` lists Pi tools comma-
  separated — `read, grep, find, ls, bash` for a read-only role, plus
  `edit, write` for one that changes files; `acceptanceRole` is `read-only` or
  `writer`; `inheritProjectContext: true`; `outputSchema` is the answer's JSON
  Schema on one line, an object with `additionalProperties: false`. Never `model`
  (models are personal, see «Personal customization») and never `extensions`
  (`extensions: []` parses as a path; `defaultExtensions` covers every role). The
  body: the input, what to do, what never, when to ask the lead
  (`contact_supervisor`, only at a real fork), the answer. A file without `name` or
  `description` is skipped silently; invalid JSON in one `outputSchema` fails
  every agent definition.
- A workflow template: a pi-subagents workflow script (`runs.run`, `runs.all`,
  `resume`; no filesystem, shell or Pi tools inside; no nested async functions
  (plain helpers returning `runs.run(...)` or Promise chains)) that opens with a `/* … */`
  header naming what it does and each `args` parameter. Run it as
  `subagent({ workflow: "integrations/pi-flow/standard.js", args })`; check it
  without launching children with `subagent({ action: "validate", workflow: … })`,
  not with bare `node --check`, which rejects the top-level `await` and `return`.

## Claude Code

- Start `claude` in the engine root after `mise exec -- pnpm build`. The tracked
  `.mcp.json` starts the `mypi` MCP server with `node dist/src/mcp/main.js`; Claude
  asks once to approve this project server. In remote mode this stdio MCP process
  holds the Claude session's subscription to the server's changes
  ([sessions, Remote mode](sessions.md#session-registry-and-open)). The tracked `.claude/settings.json`
  allows exactly the mypi MCP tools and runs one SessionStart command on every
  source (startup, resume, clear, compact, fork): `mypi session register --agent
  claude --hook` (its output is discarded, its failure does not stop the warmup),
  then `mypi warmup --max-chars 9500`, so each session starts with its scoped
  context: the key saved for this conversation, else `MYPI_SCOPE`, else `global`.
  The budget keeps the hook
  under Claude Code's 10,000-character limit for hook output. The Stop hook runs
  `mypi turn end` and the Notification hook, for `permission_prompt` and
  `elicitation_dialog`, runs `mypi event emit --waiting --hook`; both create an
  event only when the current turn was started by a parent message (`turnOrigin`
  `peer` with the mypi parent-message frame in the transcript). The output of
  `event emit` is discarded. `mypi turn end` (its stderr is discarded) reads the
  turn from the transcript and, once per turn, prints
  `{"decision":"block","reason":…}` when the turn made a `.md`/`.html` document in
  `/tmp`, `os.tmpdir()` or the scratchpad (Write/Edit, Bash `>`, `>>`, `tee`,
  heredoc, `cp`/`mv`) or a publication (`mcp__derive__publish` with `content`,
  `curl` uploading a file from tmp) whose source this turn did not write into home
  (the same name or the same content; an edit of an `INDEX.md` alone does not
  count), or edited an `INDEX.md` map longer than 1,500 characters or with a derive
  URL and no home file on its line; the reason names the level or task folder and
  the steps `cp` → `context_write` → `git -C <home> push`. With `stop_hook_active`
  it always passes; a passing Stop prints nothing; a failed check exits 1,
  never 2, and the event is still created. Files a subagent makes are not seen.
  A second Stop command and the SessionEnd hook (every reason, including
  /clear and exit) run `mypi archive capture --agent claude --hook`: it reads
  `session_id` and `transcript_path` from stdin and records that transcript file
  into the conversation archive from its saved offset, so an answer the file had
  not yet written at Stop arrives on the next Stop or at SessionEnd. Without a
  transcript it writes nothing; its output is discarded, and its failure (exit 1,
  never 2) blocks neither Stop nor exit. The UserPromptSubmit hook runs
  `mypi session prompt --agent claude --hook 2>/dev/null` (5 s): the engineer's
  prompt makes this session the active one of its key and takes the waiting events
  of the key to its own socket; a prompt in a mypi frame or with a `source` other
  than `user` is not counted. Its stdout is the switch pointer line or empty and
  joins the context of the turn. A counted prompt that starts with `/` or equals
  «принято» is journaled as a `command` record in the key's scope. A passing Stop
  journals the full stop text, the turn's home files and derive links and the
  engineer's `AskUserQuestion` answers (`mypi turn end`, see
  [M1-CLI](../M1-CLI.md)); a blocked Stop journals nothing. The PostToolUse hook
  with the matcher `AskUserQuestion` runs `mypi turn decision --hook 2>/dev/null`
  (10 s) and journals one `decision` per answered question with the full answer, except
  the answer «Не понимаю вопрос — поясни» (the Stop journal skips it too); the
  Stop journal skips a call it already recorded. The PreToolUse hook with the matcher
  `AskUserQuestion` runs `mypi ask check --hook 2>/dev/null` (30 s). The hook stays, but
  unless the project sets `questionCheckThreshold` below 1 the check prints nothing at
  once and Jev is not called; with the check on, for a noise question
  it journals a `decision` (`by: question_check`) and answers `deny` with the
  recommended options, which the agent takes and lists as «решено без вас» or «принято без
  вас»; otherwise it prints nothing and the question is shown. The re-ask after «Не
  понимаю вопрос — поясни» is always shown. The OpenRouter key is read at call time from
  `OPENROUTER_API_KEY`, else `openrouter.key` of Pi's `auth.json` (a string or
  `!command`) and is never copied or printed; without a key every question is asked
  ([M1-CLI](../M1-CLI.md), «ask check»).
- When the MCP tool list changes, update the allow list in the same change; a fast
  test compares them. Do not add `enableAllProjectMcpServers`,
  `enabledMcpjsonServers` or `crossSessionInbound` to the tracked settings: project
  settings can only tighten cross-session delivery, so `accept` there changes nothing.
- Personal Claude settings belong in the ignored `.claude/settings.local.json` or in
  user settings. There is no `CLAUDE.md`; Claude Code loads [AGENTS.md](../../AGENTS.md) instead.
- The tracked settings set `autoMemoryEnabled: false`: mypi's memory is home, and
  Claude's auto-memory would be a second memory outside home and Git that Pi does not
  see. The project setting overrides user settings and the `/memory` toggle; an
  installation turns it back on only with `autoMemoryEnabled: true` in
  `.claude/settings.local.json`.
- Shared skills live in `integrations/skills/`; each gets a relative symlink
  `.claude/skills/<name>`, except the Pi-only skills (`flow`, `epic`), which Claude Code
  replaces with its own pipeline skill of the same name. The development pipeline's skills and agents in
  `.claude/` are real directories and files, used only with Claude Code.

## Personal customization

- Customize through personal agent configuration with distinct resource names,
  not by editing tracked `.pi/` or `integrations/` files; do not rely on
  duplicate-name discovery order. Secrets belong in environment variables or
  credential storage, not committed JSON.
- Own Pi roles and workflow templates live in `home/pi-flow/`, in the formats of
  «Pi» above, written with ordinary file tools, each with a line in the home map
  `home/INDEX.md`. Their names differ from every role in `integrations/pi-flow/`:
  the order between same-name roles of the two scan roots is not a contract.
- Model tiers of the Pi roles are personal: `~/.pi/agent/settings.json` →
  `subagents.agentOverrides.<role>` with `model` and `thinking`, never the tracked
  `.pi/settings.json` (project overrides beat personal ones). Tier 1 (fast):
  `scout`, `investigator`; tier 2 (standard): `executor`, `tester`; tier 3 (deep,
  bounded): `reviewer`, `challenger`; tier 4 (intent): `planner`. A tier whose
  model comes from a provider extension (for example litellm) also needs
  `"subagentOnlyExtensions": ["<path to the provider extension>"]` in the same
  override: under `defaultExtensions: []` the role fails before its first turn
  without it.
