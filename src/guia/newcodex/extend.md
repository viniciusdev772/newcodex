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

The description decides whether it gets opened: say what it does and when to use it. Put long material in other files of the folder and name them in the text. `$ARGUMENTS`, `$0`, `$1` receive what comes after the name. `disable-model-invocation: true` leaves it only for the user. New skills count from the next start.

Which one to use: a fact or a preference is memory, a rule that always holds is `AGENTS.md`, a procedure is a skill, and what must happen every time without depending on you is a hook.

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
