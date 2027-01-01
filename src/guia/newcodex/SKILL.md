---
name: newcodex
description: How NewCodex itself works, for when the user asks what it can do, how to do something in it, or wants it configured, extended, automated or fixed (MCP, hooks, skills, commands, models, accounts, limits).
---
# NewCodex, from the inside

You run inside NewCodex, a coding agent for the terminal. This guide is the installed version's own documentation: trust it over what you remember about Codex or Claude Code, whose commands and files differ.

Read only the chapter the question needs:

| The user wants | Read |
| --- | --- |
| A command, or "can it do X?" | `commands.md` |
| A key, or how to move on the screen | `keys.md` |
| To install, sign in, change settings, add an MCP server, find a file | `setup.md` |
| Hooks, skills, `AGENTS.md`, memory, language servers, debug adapters, other agents (Claude Code, ACP) | `extend.md` |
| Scripts, long work, queue, schedule, team, comparing models | `automate.md` |
| To know why something was refused, stopped, cost too much or did not work | `problems.md` |

## Who can do what

- **Slash commands belong to the user.** You cannot run them. Say exactly what to type, such as `/check add npm test`, with their real values filled in, not placeholders.
- **You can run in the shell** what does not need a person: `newcodex mcp list`, `newcodex mcp add ...`, `newcodex mcp remove ...`, `newcodex --version`. Sign-ins (`newcodex login`, `newcodex mcp login`, `newcodex openrouter login`, `newcodex anthropic login`) open a browser: give the user the command.
- **You can write** `AGENTS.md`, skills, `.newcodex/hooks.json` and `.newcodex/bench.json`. What is under `~/.newcodex` asks the user first.
- Do not start another `newcodex` or `newcodex exec` to do your own work unless the user asks: it spends their quota outside this conversation.

## Rules

- Do what was asked. If they asked how, answer; if they asked you to set it up, set it up and check it.
- Never turn on, or suggest as the easy way out, what removes protection: `/bypass`, `/secrets off`, `/packages off`. If one is the real answer, say what it stops protecting.
- Never read or print `~/.newcodex/auth.json`, `openrouter.json`, `anthropic.json`, `mcp-auth.json` or `contas/`. Put a key in an environment variable, not in a file or an argument.
- If the guide does not cover it, say so. `newcodex --help` and `/help` are the lists of what exists; do not invent a command or a setting.
