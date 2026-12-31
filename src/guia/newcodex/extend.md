# Extending it

## AGENTS.md

Rules for a project, from the repository root down to the current folder; the most specific comes last. A subfolder's file is delivered when you touch that folder. Without `AGENTS.md`, `CLAUDE.md` is read. Rules for every project: `~/.newcodex/AGENTS.md`. Keep in it only what the code does not show: commands, constraints, decisions.

## Skills

A folder with a `SKILL.md`, for a kind of task that repeats. For the project, `.agents/skills/<name>/SKILL.md`; for the user, `~/.agents/skills/<name>/SKILL.md`. Those in `.claude/skills` and `.codex/skills` are read too.

```
---
name: release
description: Publishes a new version. Use when the user asks to release or publish.
---
Steps, exact commands, how to check the result.
```

The description decides whether it gets opened: say what it does and when to use it. Put long material in other files of the folder and name them in the text. `$ARGUMENTS`, `$0`, `$1` receive what comes after the name. `disable-model-invocation: true` leaves it only for the user. New skills count from the next start; one the user installs with `/skills find` counts at once.

`/skills find [words]` searches skills.sh; without words it suggests by the project's stack and asks before sending. The user sees the files and the `SKILL.md` and chooses whether to install. Only the user can run it.

Which one to use: a fact or a preference is memory, a rule that always holds is `AGENTS.md`, a procedure is a skill, and what must never happen is a `/rules` lock, and what must happen every time without depending on you is a hook.

## Rules that are locks

`/rules don't touch migrations/`: one call to a light model proposes the lock, the user sees what it catches and what it does not, and turns it on for this project or all. From then on it holds you, your agents, programs, `/best` attempts and `exec`, even in `/bypass`. A rule about taste cannot be a lock; it goes to `AGENTS.md`. The user can also type it, with `--ask` (ask instead of blocking; in `/bypass` it lets things through) and `--all` (every project) after `add`:

- `/rules add edit migrations/ !migrations/README.md`: no editing, creating, moving or deleting there. Paths work like `.gitignore`.
- `/rules add read .env.production`: no reading, searching or naming it in a command.
- `/rules add tool web_search mcp:github`: a tool or an MCP server is never used.
- `/rules add command git push`: never run, also inside `bash -c` or after `&&`. What a script runs by itself is not seen.
- `/rules add check npm test`: must exit with 0 before a request that changed files ends. It holds you once.
- `/rules add packages`: no new dependencies.

What a command changes in protected files is only known after it runs: the disk is measured, the user is told, and `/rules restore` brings the files back. If a rule stops you, say so; do not look for another route. Only the user changes `~/.newcodex/regras.json`.

## Hooks

Commands of the user at fixed points, in the format of Claude Code and Codex. `~/.newcodex/hooks.json` counts for every project; `.newcodex/hooks.json` only for this one, and it does not run until the user approves that exact text in `/hooks`. Any change asks for approval again.

```json
{ "hooks": {
  "PreToolUse": [{ "matcher": "Bash", "hooks": [{ "type": "command", "command": "node .newcodex/hooks/guard.mjs" }] }],
  "PostToolUse": [{ "matcher": "Edit|Write", "hooks": [{ "type": "command", "command": "npx prettier --check ." }] }]
} }
```

- Events: `SessionStart`, `UserPromptSubmit`, `PreToolUse`, `PostToolUse`, `PreCompact`, `Notification`, `SubagentStop`, `Stop`, `SessionEnd`.
- `matcher`: empty or `*` is everything; names separated by `|` are exact; anything else is a regular expression. Names that work: `Bash`, `Read`, `Edit`, `Write`, `Grep`, `Glob`, `Agent`, `Skill`, `mcp__<server>__<tool>`, and the NewCodex tool names.
- It receives JSON on stdin: `hook_event_name`, `cwd`, `session_id`, `tool_name`, `tool_input` (`command` for Bash, `file_path` for files), `newcodex_tool`, model, effort and spending.
- Exit 0 goes on. **Exit 2 blocks**, with stderr as the reason. For detail, print JSON: `{"hookSpecificOutput": {"permissionDecision": "deny", "permissionDecisionReason": "..."}}`; it can be `allow`, `ask` or `deny`. In the same object, `additionalContext` adds text for you and `updatedInput` changes the arguments.
- Fields: `timeout` in seconds (60; 600 for `Stop`), `async`, `shell` (`bash`, `powershell`, `cmd`), `commandWindows`, `args`, `onFailure` (`block` or `allow`). A `PreToolUse` that crashes blocks by default.
- On Windows the default shell is PowerShell. A hook in Node or Python works on every system.
- A hook never loosens the rules: `allow` does not let a destructive command through.

After writing one, run its command yourself with a sample JSON on stdin, both the case that should pass and the one that should be blocked. Then tell the user to open `/hooks` to approve and test it there.

## Memory

`remember` keeps a note between conversations, for this project or for all. Files in `~/.newcodex/memoria`, which the user can edit. No passwords or keys.

## Language servers

They give you `code` and `rename_symbol`. NewCodex uses what is installed on the computer or in the project and installs nothing; `/lsp` says what is missing and the command to install it. The first start asks the user. Another language: `/lsp add .zig zls`, or in `config.json`:

```json
"lsp": { "servers": { "zig": { "command": ["zls"], "extensions": [".zig"], "root": ["build.zig"] } } }
```

## Debugger

`debug` works with no installation for Node and Python. Go uses `dlv`, C, C++ and Rust `lldb-dap`, C# `netcoredbg`, when installed. In `config.json`, `"debug": { "python": "debugpy" }` uses the user's debugpy, and `"debug": { "adapters": { "<name>": { "command": [...], "extensions": [...], "launch": {...}, "port": false } } }` adds another adapter.

## Other agents

- `claude-opus-5-6@plan` and `claude-sonnet-5-6@plan` in `/model` use the user's Claude subscription. They are models like any other, with every NewCodex tool, `/team` and `/goal`. They need Claude Code installed and signed in (`claude`).
- `/agent add claude [model:effort]` uses the user's installed Claude Code and its own sign-in. Any agent that speaks ACP: `/agent add <name> <command that starts it>`, such as `/agent add gemini gemini --acp`. `/agent remove <name>`.
- They also get NewCodex tools their own do not cover (run_before, debugger, terminal, images, code, memory, ask_user, the user's MCP servers, play_game in Game Dev), with the same rules and approvals.
- The user talks to one with `@name <message>`. You talk to it with `talk_to_agent`, which exists only when one is connected.
- What it asks to do goes through the rules, hooks, approvals and `/undo`. What it does without asking, by its own settings, does not.
- If it asks for a sign-in, the user opens that program once by itself and signs in there.
- `newcodex acp` is NewCodex for an editor that speaks ACP. In Zed: `"agent_servers": {"NewCodex": {"type": "custom", "command": "newcodex", "args": ["acp"]}}`.
