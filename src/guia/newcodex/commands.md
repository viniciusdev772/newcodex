# Commands

The user types these. They are in English in every screen language. `<x>` is a value, `[x]` is optional. Most of them, without an argument, open a menu.

## The work

- `/diff` opens the changes (also Ctrl+E). N and P move between pieces, Space marks as seen, X rejects the piece, Shift+X the file, Shift+A everything not marked, U brings the last rejection back, C sends a comment to you. `/diff guide`: a reading order.
- `/undo` takes files and conversation back to before the last request. Only while the program is open; not for files ignored by Git, too large, or outside the project.
- `/plan` turns plan mode on and off: only reading, until the user approves a plan. `/plan <request>` starts with it on.
- `/todo <task>` adds to the shared task list, one per line. Alone, it shows the list and can have the open ones done.
- `/goal [3h] <what must be ready>` works until a separate check confirms it, or the deadline. `/goal continue` resumes.
- `/team <work>` splits large work among sub-agents. Alone, it shows them.
- `/best <2-4> [--models a:low,b:high] [--check "npm test"] <request>` makes separate attempts in copies, and one is chosen. Costs that many requests.
- `/queue [new] [/goal 2h] <request>` runs requests one after another. `/queue pause`, `continue`, `clear`.
- `/schedule <when> [new] <request>` runs one later. `/schedule --os` does it with NewCodex closed. See `automate.md`.

## Checking and understanding

- `/check` runs the saved checks and tells whether the last request broke one. `/check add <command>`, `remove <number>`, `list`, `pick`, `auto [on|off]`. `/check tests [command]` runs, in copies, the tests as they were before the request on the new code, when it changed existing tests: where an old test fails, an expected value may have been changed to match the code, or the behavior changed on purpose. `/check` and `/check auto` do it too.
- `/choices` lists what you decided without asking in the last request that changed files, each with its place in the code. Picking another option sends you the correction as a request. `/choices on` also lists them at the end of each request. It is a separate model call.
- `/verify` compares your final answer with the record of what was really run and changed, and shows the claims that do not match. `/verify on` does it after every request that did something. It costs quota and can be wrong.
- `/mutate [test command]` changes one thing at a time in the last request's code, in copies, and lists what no test noticed.
- `/prune [test command]` undoes one piece at a time of the last request's code, in copies, and lists the ones no test missed. It only suggests: the user reads them in `/diff` and removes with X.
- `/merge <branch> [test command]` rehearses a merge in a copy, with uncommitted changes included and nothing changed in the project: conflicts by file, and, if there are none, whether the checks pass on the result and on each side alone. Then it can ask you to do the merge.
- `/review [focus]` looks for problems in uncommitted changes. `/review with <model[:effort],...> [on <branch>]` asks other models. `/review fix [numbers]` fixes the confirmed ones.
- `/explain [file or question]` explains what the last request changed. `/explain quiz` also asks questions back.
- `/why <file>:<line>` shows which request wrote a line.
- `/map` draws which files of the last request import which, with new and removed links. `/map all`: the whole conversation.
- `/api` lists what the last request changed for users: options, subcommands, routes, environment variables, `package.json`, exported functions.
- `/dedupe` asks you to reuse existing functions that new ones of the last request repeat.
- `/trim` removes the needless comments of the last request.
- `/advisor <model:effort>` sets a second model you can consult with `ask_advisor`. `/advisor plan` makes it read plans first, `/advisor off`.

## Models and spending

- `/model [name|auto]`, `/effort [level|auto]`, `/fast` (about twice as fast, more quota).
- `/game [on|off]` is Game Dev mode, for making games: more effort (more quota), and you play the game to test it. Also the Tab switch in `/model`. Counts from the next request. `NO_MOTION=1` turns its animations off.
- `/dual <plan> <implement>`, such as `/dual high low` or `/dual <model:effort> <model:effort>`. `/dual off`.
- `/budget 200k`, `/budget $2` (dollars: pay-per-use models only), `/budget off`: a limit for each request.
- `/context <thousands|max>` sets how much context is used before compacting. `/compact [focus]` compacts now, `/compact pick` chooses what stays whole.
- `/status` shows model, context, cache, usage, servers and where the conversation is stored.
- `/agent add claude` connects Claude Code; `@claude <message>`; `/discuss a,b <subject>`. See `extend.md`.
- `/anthropic` connects Claude Opus 5.6 and Sonnet 5.6 with the user's own API key, billed per use.
- `/openrouter` connects OpenRouter. `/decisions [on|off]` chooses the model that judges shell commands there.
- `/account` lists and switches ChatGPT accounts: `use <name>` (this window), `use <name> here` (this folder), `use <name> default`, `here off`, `add <name>`, `rename <old> <new>`, `remove <name>`. Switching starts a new conversation. It is always the user's choice: do not suggest it to get around a usage limit, which OpenAI's terms forbid.

## Permissions and safety

- `/auto` stops asking, except for destructive actions or ones outside the project. `/bypass` asks nothing, except before the irreparable, such as deleting the home folder.
- Shift+Tab cycles: ask, plan, automatic, no permissions.
- `/secrets` lists what is hidden from the model in `.env` files. `/secrets hide <NAME>`, `show <NAME>`, `on`, `off`.
- `/packages [on|off]` checks new packages in the public registry before installing.
- `/rules <rule in the user's words>` turns it into a lock the harness enforces in every mode, after the user approves what it catches. Alone: list, turn off, delete. `/rules add <typed form>` needs no model; `/rules on|off|remove <number>`, `/rules restore`. See `extend.md`.
- `/hidden` shows what you read that does not appear on a screen: invisible characters and HTML comments.
- `/hooks` approves, turns off and tests hooks, and shows their last runs.

## What you can use

- `/mcp` shows MCP servers: approve, sign in, reconnect, turn off, import.
- `/lsp` shows language servers. `/lsp add .zig zls`, `errors on|off`, `restart`, `on`, `off`.
- `/skills [filter]` lists skills. `/skills off <name>`, `on <name>`. A skill is called with `/name` or `$name`; if a command has the same name, only `$name`.
- `/memory` shows what you remember between conversations. `/memory forget <name>`, `on`, `off`.
- `/learned` shows what you learned to do. `/learned on`, `off`. `/learn <what>` keeps something now.
- `/add-dir <folder>` adds another folder or repository to the conversation. Alone, it lists and removes.
- `/window` (Windows only) shares one window for you to see and use. Again, turns it off.
- `/init` creates `AGENTS.md`, or checks the one there against the code.

## Conversation and screen

- `/new`, `/resume`, `/copy` (last answer), `/export` (Markdown file in this folder), `/exit`.
- `/paste` pastes a copied image (Ctrl+V or Alt+V), `/view <image>` shows one, `/images auto|blocks|sixel` how they are drawn.
- `/language en|pt|es`, `/theme auto|light|dark`, `/panel`, `/suggestions`, `/timestamps on|off`, `/buddy [name <x>|off]`, `/help`.

## Keys

- Enter sends; Shift+Enter, Alt+Enter or Ctrl+J breaks the line. Esc stops the work. Writing while you work reaches you on your next step.
- `@` completes a file name. `!command` runs a command as the user, and you see the result.
- Alt+1 to Alt+5, or F3, switch tabs: conversation, terminals, team, tasks, changes. Ctrl+O opens every detail.
- In a terminal opened by you, the user clicks to type and leaves with Ctrl+]. Passwords are typed there by them, and you never see them.
