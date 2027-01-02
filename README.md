# NewCodex

[<kbd>🇧🇷 Leia em português</kbd>](https://github.com/viniciusdev772/newcodex/blob/main/README.pt-BR.md)

A coding agent for the terminal that runs on your ChatGPT plan and, if you want, on OpenRouter models.

![The NewCodex screen on the Terminals tab: two commands running with live output, one of them from a sub-agent, and the counters of the other tabs](https://raw.githubusercontent.com/viniciusdev772/newcodex/main/docs/screen.png)

> Independent project, not affiliated with OpenAI. It uses the public sign-in flow for open source apps, which is in preview and may change. **The interface speaks English, Portuguese and Spanish**; the agent answers in the language you write in. Built and tested on Windows 11 with Windows Terminal; not yet tested on macOS or Linux.

```
npm install -g newcodex
```

When you open a conversation, it checks npm and the tags on GitHub for a new version, installs it and reopens on it. If npm cannot deliver it yet, the code comes from GitHub. With no internet, it just opens. `exec` never updates itself, so a script cannot change versions halfway, and neither does a clone linked with `npm link`. To turn it off, set `"atualizar": false` in `~/.newcodex/config.json`. With `"atualizar": "main"` it follows the code on GitHub instead: every commit on `main` that passed the tests, before it becomes a version. Newer, and less proven.

**Portable .exe (Windows, no Node needed).** Download `newcodex.exe` and `newcodex.exe.sha256` from the [latest release](https://github.com/viniciusdev772/newcodex/releases/latest) and run it from any folder, or build it with `npm run portatil` (Windows, Node 24+; it lands in `dist/`). It is not signed, so SmartScreen warns you: check that `(Get-FileHash .\newcodex.exe).Hash` matches the `.sha256` file, then choose **More info → Run anyway**. The first run unpacks to `%LOCALAPPDATA%\newcodex-portatil\`, one folder per version. It does not update itself; it tells you when there is a new one. The Node inside is only for NewCodex: Git, `npx` for MCP servers and other tools you use must still be installed. To remove it, delete the .exe and that folder (your settings and conversations are in `~/.newcodex`).

It needs Node 24 or newer and two packages: [highlight.js](https://github.com/highlightjs/highlight.js) (BSD-3-Clause), which colors the code, and [xterm.js](https://github.com/xtermjs/xterm.js) (MIT), the terminal of the [hub](#hub) page. `/undo` needs Git installed, even if your project does not use it.
```
newcodex                       # conversation (the first run welcomes you: language and account)
newcodex resume                # continue the last conversation in this folder
newcodex exec "request"        # do one request and exit; accepts piped text
newcodex hub [folder]          # several NewCodex side by side in the browser, linked to each other
newcodex --auto                # ask only for destructive actions or ones outside the project
newcodex openrouter login      # connect OpenRouter
newcodex anthropic login       # connect Claude with an API key
newcodex bench                 # compare models on tasks from your own project
newcodex setup                 # the welcome screen again: language and account
newcodex --help                # every option
```

To work on the code: clone, `npm install`, `npm link` and `npm test`.

To release: `npm version patch` (or `minor`) with everything committed. Any push to `main` with a version that is not on npm yet is a release: GitHub Actions runs the tests on Windows, publishes to npm and creates the tag, with no token and with [provenance](https://docs.npmjs.com/generating-provenance-statements).

## The screen

| Key | What it does |
| --- | --- |
| Mouse wheel, PgUp, PgDn | scrolls the conversation; Ctrl+Home and Ctrl+End go to the start and the end |
| Click an action | shows its content; click the title to collapse it. Ctrl+O opens or collapses everything |
| Drag the mouse | copies the text on release, without indentation, decoration or on-screen line breaks |
| Drag the mouse over what you are writing, Shift with the arrows, or Ctrl+A | selects. Ctrl+C copies, Ctrl+X cuts, and typing or pasting replaces the selection; a click puts the cursor there |
| Ctrl+E, or click a file | opens the edits: file list and numbered diff (← → switches, Esc goes back) |
| Enter / Shift+Enter, Alt+Enter or Ctrl+J | sends / breaks the line (Shift+Enter depends on the terminal) |
| Tab, with a suggestion in the box | accepts the suggested request without sending it; ↓ shows another, Esc dismisses it |
| ↑ with an empty box | takes back a message the agent has not read yet; otherwise brings earlier requests |
| Click a tab, Alt+1 to Alt+5, or F3 | switches tabs; F3 goes to the next one (in VS Code, Alt+number usually belongs to the editor) and Esc goes back to the conversation |
| Shift+Tab | switches the permission: ask → plan → automatic → [no permissions](#security) |
| Esc or Ctrl+C | interrupts the agent |
| `/` | lists the commands; F1 shows every key |
| `@name` | completes the path of a project file |
| `!command` | you run the command, and the agent sees the result |
| Ctrl+V | pastes text or an image; Alt+V if your terminal does not let the image through |

You can write while the agent works: it reads the message on its next step.

The tabs at the top give each subject the whole screen, with counters always in sight:

- **Conversation**.
- **Terminals**: every command, from the agent, the team and you, with its output live. The running ones come first; click to open or collapse.
- **Team**: what each sub-agent is doing or delivered, its time and tokens. Click one to see its conversation and write to it.
- **Tasks**: the task list, where a click checks an item off, and the plan you approved.
- **Changes**: the files changed, with diffs.

When the agent needs an approval or an answer, the screen goes back to the conversation by itself, and then returns to your tab. `/panel` shows a summary of all this next to the conversation, from 100 columns.

Each action takes one summary line, always with the file name or the command. While the model writes a file, the line shows how many lines have arrived, and clicking it shows the text coming in. Consecutive reads become one line. Reasoning appears in the activity line; Ctrl+O shows its text in the conversation.

Code is colored in answers, in files written and read, while the model writes, and in diffs: 190 languages, plus close relatives (`.shader`, `.usf`, `.vue`, `.gd`, `.unity`...). Above 300 thousand characters, no colors.

When the agent finishes, the box suggests up to three next requests. The model of the conversation reads your requests, the code written, the command output, what you denied and the last answer, and writes the way you do. It is a separate call of 2 to 6 thousand tokens that stays out of the conversation. Typing the start of a suggestion completes it too. `/suggestions` turns it off.

Colors follow the terminal background, if it answers the question; `/theme` sets them by hand.

The edits show everything that changed in the files since the first action of the conversation, including what you changed yourself.

## Commands

Type `/` for the list. The names are in English in every language.

| Command | What it does |
| --- | --- |
| `/undo` | takes files and conversation back to before the last request |
| `/diff` | what changed in the files (Ctrl+E); [reject a piece](#review-and-understand), or `/diff guide` for a reading order |
| `/explain`, `/why` | [explains the changes](#review-and-understand); which request wrote a line |
| `/review`, `/advisor` | reviews your uncommitted changes, also [with other models](#review-and-understand); a second model to consult |
| `/rules`, `/hidden` | [your rules as locks](#rules-that-hold), and [text you cannot see](#hidden-text) |
| `/game` | [Game Dev mode](#game-dev-mode): turns it on and off |
| `/choices`, `/verify` | [what it decided alone](#check-the-agent), and whether its answer matches what it did |
| `/dedupe`, `/api`, `/map` | [repeated code, what changed for users](#what-the-change-did), and a map of it |
| `/prune`, `/merge` | [what the tests do not need](#did-it-break-something), and a merge rehearsal |
| `/check`, `/mutate` | [does what worked still work?](#did-it-break-something) and would your tests notice a bug |
| `/best` | [several attempts](#compare-models-and-attempts) at one request, keeping one |
| `/lsp` | [language servers](#understanding-the-code) |
| `/queue`, `/schedule` | [requests one after another, or at a set time](#queue-and-schedule) |
| `/add-dir` | [another folder](#several-folders) in the conversation |
| `/secrets`, `/hooks`, `/packages` | [hidden secrets](#secrets), [your own commands](#hooks) at fixed points, [new packages](#packages-and-rehearsal) |
| `/model`, `/effort`, `/fast` | model, reasoning effort and fast mode |
| `/plan`, `/dual` | [plan mode](#plan-with-one-model-implement-with-another), and one model to plan with another to implement |
| `/goal` | [works for hours](#work-that-takes-hours) until it is done |
| `/team` | [splits the work](#teams-of-sub-agents) among sub-agents |
| `/todo` | the [task list](#questions-and-tasks) |
| `/budget` | [spending limit](#spending) per request |
| `/compact`, `/context` | frees context, or limits how much is used; `/compact pick` lets you [choose what stays](#context-and-compaction) |
| `/init` | creates `AGENTS.md`, or checks the one you have against the code |
| `/trim` | removes the [needless comments](#needless-comments) of the last request |
| `/new`, `/resume` | starts a conversation, or opens an earlier one: `/resume all` lists every folder, and with some text it searches what was said |
| `/github` | issues, pull requests and CI of the repository, through your [`gh`](https://cli.github.com): hands one to the agent to solve, review or fix |
| `/music` | free full tracks (Audius), live shows (Internet Archive), radio from the whole world and your own files: `/music lofi`, `/music radio jazz`. `/music working` plays only while the agent works. Windows plays by itself; on macOS and Linux it needs mpv, ffmpeg or VLC |
| `/news`, `/errors` | what changed in each version, which also shows after an update; the errors of NewCodex, kept only on your computer, with a report to copy |
| `/rename`, `/pin`, `/delete` | names this conversation, keeps it at the top of `/resume`, or deletes it from the disk |
| `/skills`, `/memory`, `/learned`, `/learn` | [skills](#skills), [memory](#memory) and [what it learned](#learns-from-what-worked) |
| `/agent`, `/discuss` | [talks to Claude Code and other agents](#other-agents), and has models discuss a subject |
| `/anthropic` | [Claude](#anthropic) with your API key |
| `/mcp`, `/openrouter`, `/decisions` | [MCP](#mcp) servers, [OpenRouter](#openrouter) and who approves commands |
| `/opencode` | the models of your [OpenCode](https://opencode.ai) accounts in `/model`: Copilot, SuperGrok, OpenCode Go and others. Needs OpenCode 2, signed in with `opencode auth login`; it is only the engine, with the tools, permissions and `/undo` from here, and NewCodex never sees its sign-ins |
| `/window` | lets the agent [use a window](#see-and-use-a-window) |
| `/paste`, `/view`, `/images` | [images](#images): paste, show, and how to draw them |
| `/auto`, `/bypass` | asks less, or [asks nothing](#security) |
| `/copy`, `/export` | copies the last answer; saves the conversation as Markdown |
| `/status` | context, cache, usage and servers |
| `/usage` | how much of each subscription is used, when it comes back, whether it runs out first at the current pace, and balances: Claude, ChatGPT (through the installed Codex), OpenRouter and the accounts of OpenCode. It asks each program with its own sign-in and spends no quota |
| `/account` | [several accounts](#several-accounts), such as personal and work |
| `/language`, `/theme`, `/panel`, `/suggestions`, `/timestamps`, `/buddy` | the screen; `/buddy` is an optional companion beside the box that reacts to tests and questions, with no model involved |
| `/help`, `/exit` | every key; quits |

A skill is called with `/name` or `$name`. If its name is also a command, as `review` or `plan`, use `$name`.

## Languages

![The welcome screen: the NewCodex logo, the three steps and the choice of language](https://raw.githubusercontent.com/viniciusdev772/newcodex/main/docs/welcome.png)

The screen follows your system's language: English, Portuguese or Spanish, and English for the rest. `/language` changes it, `newcodex --lang en` changes it for one run. The choice made in the welcome screen or with `/language` is kept.

The old Portuguese command names (`/desfazer`, `/compactar`, `--plano`...) still work, but are no longer listed.

The first time, a welcome screen asks for the language and the account, in three steps. It copies or reopens the sign-in address, can be cancelled at any point, and over SSH it shows the tunnel to open or asks for the code. The animation stops by itself; `NO_MOTION=1` turns it off.

To add a language: one line in `src/idioma.mjs` and one file in `src/idiomas/`. The tests point out what is left to translate.

## The harness

Each rule answers a recurring complaint in the openai/codex issues.

| Complaint | What NewCodex does |
| --- | --- |
| Stops halfway or says "done" without testing | Before finishing, it is held once to each of: an open step in the task list, code changed with no command run afterwards, an empty or progress-only answer. If you wrote to it while it worked, what you said counts: only the empty answer is held |
| Stuck while a build or a server runs | It puts the command in the background, goes on with other work and is told when it ends. If one is still running at the end, it has to wait for it, stop it or tell you. Esc stops the ones of the current request; closing the conversation stops all |
| No `/undo` or `/rewind` | `/undo` restores files and conversation, including what the shell deleted, and keeps what you changed later |
| Destructive actions nobody asked for | `rm -rf`, `git reset --hard`, `taskkill` and the like ask even in automatic mode; only [`/bypass`](#security) lets them through |
| Silent model switch | Warns when the server reports a model other than the one you chose |
| Subfolder `AGENTS.md` ignored | Handed to the model when it touches that folder |
| Erases what someone else changed | A file that changed on disk after the agent read it, by you, another agent or another NewCodex, cannot be overwritten or deleted until it is read again. Targeted edits go through |
| Two agents in the same folder | Tells you when another NewCodex is open in the folder, and once per file that both edit within 10 minutes. Nothing is blocked |
| Keeps trying the same thing | Warns the model on the 3rd identical repeat and stops on the 8th |
| Quota usage | Short prompt and tools, parallel reads, long output kept in a file instead of the context, and [one program](#programs-that-call-tools) in place of many calls |

### Proof, not promises

Agents say "all tests pass" after skipping one, or "that was already failing" without looking. NewCodex measures it, with no model involved, from the exit codes and from the snapshot it already keeps for `/undo`:

- **Weakened tests.** At the end of a request it compares the tests with how they were: cases or assertions removed, commented out, skipped, focused with `.only`, or that can never fail. You see it at the end of the request.
- **The old code as a witness.** `run_before` runs a command on a temporary copy of the code from before the request. It tells an old failure from a new one, and shows whether a new test really fails without the fix. Your project is not touched; dependencies are shared, not copied.
- **The last test or build.** Whether it passed, failed, also fails on the old code, or ran before the last change.
- **A pipe is not a pass.** `npm test | tail` hides a failure, so it does not count as passed.

The summary of each request ends with what was measured, for example:

```
✓ npm test passed, and the same test fails on the code from before this request
! skipped tests: 1 in cart.test.js
```

This only informs you: recognizing a test by its text is a guess, so it never holds or interrupts the model. The limits: it recognizes the usual test tools and file names, an expected value swapped for a wrong one only shows with [`/check tests`](#did-it-break-something), and a check run by a sub-agent does not count as the main agent's.

### Needless comments

When at least 8 of the new lines, and a quarter of the new code, are only comments, the summary of the request says so. The count uses the grammar of each language, so a `#` inside a string or a `//` in an address does not count, nor does a comment that only moved.

`/trim` asks the agent to remove the ones that restate the code and keep the ones that explain a why, licenses, documentation and tool directives, without changing code. `/undo` reverts it. Until you run it, the model is told nothing.

## Review and understand

In `/diff`, N and P move between the pieces of the change. Space marks one as seen, **X rejects it**, Shift+X rejects the file, Shift+A rejects everything not marked, U brings the last rejection back and C sends a comment to the agent. A rejection only touches a file that is still what you were looking at, and restores it byte for byte. The agent is told what you rejected, so it does not do it again.

- `/diff guide` suggests an order to read in, why each piece matters and where the risk is. It is one call to a light model.
- `/explain` says what changed in behavior, why, and what could break. `/explain quiz` also checks whether you understood.
- `/why src/a.js:42` shows which request wrote that line, in this conversation or an earlier one, with no model involved.
- `/review with a:high,b on main` sends the change to up to four models in parallel, which can only read. The main model checks each finding in the code and tells you only the confirmed ones, and who found them. `/review fix` fixes them. Different models find different bugs; none of them is a guarantee.
- `/advisor <model:effort>` adds a second opinion on the decisions that matter, up to 3 per request. The main model keeps the conversation and its cache. `/advisor plan` has it read each plan before you do.

You confirm once before your code goes to a company other than the one of your main model.

## Did it break something?

`/check add npm test` saves a check for the project, and `/check` runs them all again. When one fails, it also runs on the code from before the request, in a copy, and you learn whether **this request broke it**, it already failed, or it is unstable. `/check auto` does this after every request that changes code; the agent is told only about a measured break.

`/mutate` changes one thing at a time in the code the agent just wrote, in a temporary copy, and lists what no test noticed. The altered code runs with your permissions: if your tests touch a database or files outside the project, that is real.

`/check tests` runs the tests **as they were before the request** on the new code, when it changed existing ones. Where an old test fails, you see the lines: the expected value was changed to match the code, or the behavior changed on purpose. That is for you to judge.

`/prune` undoes one piece of the change at a time, in copies, and shows the ones no test noticed. You remove them with X in `/diff`. "No test noticed" is not "useless": in [one study](https://arxiv.org/abs/2611.34875), only 46% of the code a method like this removed was really unneeded.

`/merge main` rehearses a merge with your uncommitted changes and touches nothing in the repository. It lists the conflicts and, when there are none, runs your check on the result: two sides can pass alone and fail together.

## Rules that hold

`/rules don't touch migrations/` turns your sentence into a lock. Before turning it on you see what it catches and what it does not. From then on NewCodex holds it, not the model, in every mode, `/bypass`, sub-agents and `/best` included. A lock can cover editing, reading, a tool, a command, new packages, or a command that must pass before the request ends. In [20,574 real sessions](https://aclanthology.org/2026.emnlp-main.1011.pdf), breaking an explicit instruction was the most common failure.

- It also works with no model: `/rules add edit migrations/`, `/rules add command git push`, `/rules add check npm test`.
- "Write clean code" cannot be a lock. It says so, and offers to put the line in your instructions file.
- What a command changes is only known afterwards: the disk is measured, you are told, and `/rules restore` brings the files back. It is not a sandbox, and it does not see what a script runs inside.

## Check the agent

Both are off by default. Each is one call to a light model, about 5 thousand tokens for a common request (estimate), and can be wrong.

- `/choices` lists what the agent decided without asking you, each tied to a line of the change or a sentence of the answer. Picking another option sends the correction.
- `/verify` compares the final answer with the record of commands, exit codes and changes, and shows what does not match, such as `says "all tests pass"; npm test exited with code 1`. In [one study](https://arxiv.org/abs/2611.25760), 37% of the agents' reports had at least one false or unsupported claim.

`/choices on` and `/verify on` do it at the end of each request.

## What the change did

Measured from the code, with no model, in JavaScript, TypeScript, Python, Go, Java, C#, PHP, Ruby, Rust and C/C++.

- **Repeated code.** The summary tells you when a new function repeats one the project already had, even with other names. `/dedupe` asks the agent to reuse it.
- **What changed for users.** `/api` lists options, commands, routes, environment variables and exported functions that were added, removed or changed.
- **Map.** `/map` draws which of the changed files use which, marks new links, and points out folders that had never depended on each other. Click a file to see its changes.

## Compare models and attempts

`newcodex bench add <commit>` turns a past fix into a task: it starts from before the commit, hides its tests from the agent and proves, without a model, that the check tells right from wrong. `newcodex bench --models a:low,b:high` runs the tasks and compares success, time and spending. The exit code of the check decides, never what the model says, and it warns when the sample is too small. Tasks live in `.newcodex/bench.json`, and it shows their commands and asks before running anything.

`/best 3 <request>` makes 2 to 4 attempts, each in its own copy, and only the chosen one enters the project. It costs about as much as making the request that many times.

The copies have no Git remote, history, MCP or memory. They are not a sandbox: a script that builds the real path by itself still reaches the project.

## Understanding the code

With a language server on your computer or in the project, the agent goes straight to a definition, finds every use, sees types and errors, and renames a symbol across the project, showing the whole diff first. `/lsp` lists what was found. NewCodex installs nothing, and the first start asks you, because a server can run code of the project. After an edit, the agent learns only the errors that edit created; `/lsp errors off` turns that off.

The agent has a real debugger too: on the command you already use (npm scripts, jest, vitest, pytest, TypeScript through source maps), it records expressions each time a line runs, stops where an exception was thrown with its variables, and shows where a stuck program is. Node and Python need nothing installed; Go uses `dlv`, C, C++ and Rust use `lldb-dap`, and C# uses `netcoredbg`, if you have them.

The agent can also run programs that need a terminal: `npm init`, `git rebase -i`, vim, a Python console. There is no native module: ConPTY on Windows, `python3` or `script` elsewhere. When a program hides what is typed, **you** type the password straight into it, and the model never sees it. In the Terminals tab you watch it live; click to type, Ctrl+] to leave.

## Queue and schedule

`/queue <request>` runs whole requests one after another. If the plan limit is reached and the server says when it resets, it waits and goes on. It stops when something fails or needs you, and survives closing the program. `/queue new` uses a fresh conversation.

`/schedule in 30m`, `18:30`, `every 1h` or `every day 9:00`, followed by the request, runs it with NewCodex open. `/schedule --os` runs it with NewCodex closed, through the Windows Task Scheduler, launchd or cron, after showing exactly what will be registered. Repetitions stop after 20 times unless you renew them.

## Several folders

`/add-dir ../api`, or `--add-dir ../api`, makes another folder or repository part of the conversation: same permissions, search, `@`, `AGENTS.md`, `/diff` and `/undo`. Commands still start in the project folder, and the skills, hooks and MCP servers of the other folder are not loaded. `/timestamps on` shows when each message was sent.

## Several accounts

`newcodex login --account work` adds an account, and `/account` lists and switches them. `/account use work here` makes a folder always open with that one, and `--account work` applies to one run. Each account has its own sign-in, conversations and OpenRouter key; memory, learned skills and MCP sign-ins are shared.

Switching starts a new conversation, because the model's stored reasoning belongs to the other account, and `/resume` reopens the old one with its own. Removing an account closes access to its conversations. NewCodex never switches by itself: OpenAI's terms forbid getting around usage limits.

## Spending

The activity line and the summary show what each request used: tokens sent outside the cache plus the ones generated, which is what weighs on the quota, with the team included.

`/budget 200k` limits each request, and `/budget $2` does it in dollars, only for OpenRouter models. At the limit the agent stops between steps, never in the middle of an action, and asks: the same amount again, no limit for this request, or wrap up. With nobody to answer, in `exec` or in a goal with you away, it leaves the project working and says what is missing. `exec` then exits with code 2, and `/goal continue` resumes a goal. For one run: `--budget 200k` or `--budget 2usd`.

`/effort auto` lets a light model, Luna on the ChatGPT plan, pick the effort before each request. `/model auto` picks the model too, on the first request, and keeps it for the whole conversation; it works only with the models of the ChatGPT plan. Both are off by default. Each choice costs about 250 to 1,900 tokens and at most 4 seconds; if it fails, the request goes on as it was. Changing effort in the middle of a conversation makes the server read it again, so the chooser is told to change only when it is clearly worth it. `/dual` wins in plan mode, and choosing by hand turns the automatic off.

## Context and compaction

It uses the model's maximum, 872 thousand tokens (Codex defaults to 272 or 500 thousand), and compacts at 90%. Above 272 thousand the API charges double, and your plan may burn quota faster: `/context` lowers the limit and `/compact` frees space right away.

Compaction leaves three things in place of the conversation:

1. **OpenAI's native summary**, which keeps the reasoning but loses exact values.
2. **A record written by the harness**, with no model involved: your requests word for word, files changed and read, commands and exit codes, what you denied, the plan and the last answers.
3. **The path to the full transcript**, where the agent looks up anything missing.

`/compact pick` shows what weighs most in the conversation (files read, command output, MCP results, answers) and you mark what comes back word for word, up to a size that still leaves room to work. It comes back as tool output, not as instructions. The next compaction drops it unless you mark it again.

The conversation goes over WebSocket, with HTTP as a fallback. Measured in December 2026 on this route, about 97% of the history comes from the cache over WebSocket; over HTTP, little more than the tools does. For the same reason the history is never rewritten: switching models only adds a message.

The cache belongs to the connection. So, in a large conversation, Esc does not close it: the interrupted answer ends in the background, ignored, for up to 30 seconds, and the next request reuses the connection. In a conversation of 32,000 tokens, the request after an Esc went from 28,231 tokens outside the cache to 18.

## Programs that call tools

Instead of calling tools one by one, the model can write a JavaScript program that calls many of them. Only what the program prints goes back to the context; the result of each call stays out of it.

The model decides when to use it: the same action on many items (renaming 150 objects through MCP), or many results of which only a small part matters. For one or two calls, it calls the tools directly. If it asks for many equal MCP calls by hand, only the first one runs, and it is told to write a program for the others. That happens once per request: if it really has to read each result, it sends them again and they run.

Measured by renaming and checking 40 objects through MCP: GPT-6.3 Astra went from 68 to 22 seconds, with a third of the tokens outside the cache. GPT-6 Luna went from 63 to 34 seconds, also with a third of the tokens, and got it right 5 times out of 5; before, 4 out of 5. These are few runs.

- Every call goes through the same approvals as a direct one. If you deny one, from then on that program can only read the project: it does not edit, run commands or call MCP, not even in automatic mode. The ones that ask for approval, run a command or edit files show up as actions of their own.
- The program itself has no access to files, the network or processes. It only reaches the tools.
- Esc stops it.
- On screen it takes one line, with the calls made so far and, at the end, the time and how many calls failed. A click shows the code and what it printed.

## See and use a window

`/window` (Windows only) lets the agent see and use **one** window you choose, with mouse and keyboard: play the game it has just made, check how something looks, use a program with no command line. `/window` again turns it off. Where there is an MCP server, a file or a command, those are still faster and more reliable.

A pilot does the acting: GPT-6.1 Terra in fast mode (which uses more quota), on a WebSocket connection of its own, already open and with a short context. The model of the conversation states the goal and judges the result, with frames of how it went. The pilot starts acting before its answer is finished and keeps keys held between one look and the next. Through OpenRouter, the model of the conversation acts itself.

Measured in a browser game, the pilot alone, few runs: three still coins in 12 seconds; three moving ones in 29 to 42; typing a name and submitting it in 4. That is about 1.5 seconds per turn: good for walking, chasing and filling in, not for games of reflex.

A bar at the top of the screen shows what it is doing, takes requests and has the buttons Allow, No and Stop. "Dictate" opens Windows dictation (Win+H), which sends your voice to Microsoft. The bar does not show up in the pictures, and the model cannot click it. It can also draw a circle with a sentence on your screen, to show you where to click.

- **Only that window.** The pictures show it and its menus; anything from another program on top of it is painted black. Clicks and keys are sent only while it is in front. Terminals, editors with a terminal and password managers cannot be chosen.
- **You stop it whenever you want.** Moving the mouse interrupts it at once. In "Act without asking" it waits for you to let go of the mouse and goes on; in "Ask before each goal" the next action asks. Esc and the Stop button end the request, also with that window in front.
- **It asks before what cannot be undone**, even if you allowed the rest or are in automatic mode: a button with a name like Send, Delete or Buy, Enter in a text field, Delete, and whatever the model says is sensitive. It does not type in password fields.
- **The limit of that:** the check reads the button's name through Windows accessibility. A button drawn inside a game, or an icon with no name, goes unrecognized; there, only the model's own warning is left. Do not use it on a window where a wrong click would be costly.
- **The pictures go to the model's provider** and are stored in the conversation, on your computer. Keep personal data out of that window.

## Plan with one model, implement with another

Shift+Tab (or `/plan`, or `newcodex --plan`) turns plan mode on: the agent reads the code, changes nothing and presents a plan. Then you choose to implement, compact and implement, implement with a team, implement without questions, or write what to change. Compacting is for when the investigation has already filled the context: it goes away, and the approved plan stays whole.

`/dual high low` uses high effort to plan and low effort to implement. It also takes models: `/dual gpt-6.3-astra:high gpt-6-luna:low`. `/dual off` goes back to one.

In plan mode, edits are refused by the harness, not just by the prompt. A command that is not clearly read-only asks first, even in automatic mode.

## Questions and tasks

**Questions.** When a choice is yours and the project does not answer it, the agent asks with options: Enter or the number picks, space marks several, and you can write another answer or leave it to the agent. Several questions come in one dialog, a tab each: ← and → go between them, and you review the answers before sending. Write something and press Tab to add it as a note to the highlighted option. The option the agent recommends is marked, and one to compare by eye (a layout, a snippet) shows a preview. It works in every mode, `/bypass` included. In `exec`, or in a goal with no answer within 3 minutes per question, it takes the safest option and tells you at the end.

**Tasks.** The list in the Tasks tab belongs to both of you. On long work the agent adds its own steps and marks them as it goes; with a team, each agent's step goes in progress when it starts and done when it finishes, on its own. Under each step the tab shows how many agents are working on it and their names, and who is waiting, asked something or finished; clicking that line opens the Team tab. If the list stands still, the agent is told how it looks. Clicking to check an item off is optional. With `/todo fix the login` you add yours, one per line, even while it works: it sees them on its next step. `/todo` alone shows the list, checks items off, removes them and tells the agent to do them. What you added stays there until it is done, even if the model forgets it, and the agent is held to it before finishing. The list comes back with `newcodex resume`.

## Anthropic

`/anthropic` (or `newcodex anthropic login`) connects **Claude Opus 5.6** and **Claude Sonnet 5.6** with your own API key, created in the [Claude Console](https://platform.claude.com/settings/keys). The key is typed hidden, checked with a free call and kept only on this computer. An `ANTHROPIC_API_KEY` variable also works. The two models show up in `/model`, with every tool of NewCodex, and mix with the others in `/dual`, `/advisor`, `/review with` and `/best`.

- **It is billed per use**, to your Console account. The footer shows an estimate in dollars, from the prices listed on 2026-12-30, and `/budget $2` sets a limit per request. The next-request suggestion also costs a little; `/suggestions` turns it off.
- **A Claude subscription does not work as a key**, but it does [through Claude Code](#claude-with-your-subscription). Anthropic [does not allow](https://code.claude.com/docs/en/legal-and-compliance) other programs to use it. Max, Ultra and Team plans include [monthly API credits](https://support.claude.com/en/articles/17154008), which do count with a key.
- **Each model has its own prompt**, with the texts Anthropic published for it and lines for the problems its system card measured. What was used, what was not and why: [docs/prompting-claude.md](https://github.com/viniciusdev772/newcodex/blob/main/docs/prompting-claude.md) (Portuguese).
- **Effort.** On [FrontierCode 2.0](https://github.com/viniciusdev772/newcodex/blob/main/docs/prompting-claude.md), Opus went from 56% to 58% between `low` and `max`, at 10 times the cost; Sonnet, from 42% at `low` to 52% at `xhigh`. Opus at `low` beat Sonnet at `xhigh` and cost less per task.

## Claude with your subscription

`claude-opus-5-6@plan` and `claude-sonnet-5-6@plan` in `/model` run on your Claude subscription. They are models like any other here: every NewCodex tool, `/team` and sub-agents, `/goal`, `/review with`, `/best`, `/dual`, `/advisor`, Game Dev, `/compact`, `/undo`.

1. Install Claude Code and sign in once: `npm install -g @anthropic-ai/claude-code`, then `claude`.
2. Pick the model in `/model`, or choose Claude in `newcodex setup`. No ChatGPT account is needed.

- **How it works.** NewCodex opens the Claude Code on your computer, unmodified, only as the engine: its own tools are off, NewCodex's come in over a local MCP server, and NewCodex runs them, with your rules and approvals. The sign-in stays in Claude Code; NewCodex never sees it. `ANTHROPIC_API_KEY` is left out, so it does not bill per use.
- **It uses your plan's limits.** Each sub-agent is another conversation on the same plan. A notice comes near the limit, and `/goal` waits for it to come back.
- **If a safety filter hands a request to an older Claude**, which Claude Code does on its own, a notice says so, and your next request goes back to the model you chose.
- **Limits.** Context of 1 million tokens; `/context max` uses all of it, and a smaller number compacts earlier. A PDF goes as text. After a compaction, or coming from another provider, it starts from the written record. Read Anthropic's [terms](https://code.claude.com/docs/en/legal-and-compliance), which can change. `NEWCODEX_CLAUDE` points to another `claude` program.

## Other agents

NewCodex talks to other agents installed on your computer, each with its own account, and they talk to each other.

- **Connect one.** `/agent add claude` uses the Claude Code you already have, with your Claude subscription, through its own sign-in: NewCodex never sees it. `/agent add gemini gemini --acp` connects any agent that speaks [ACP](https://agentclientprotocol.com), such as Gemini, Copilot, OpenCode or Codex: give the command that starts it. `/agent` alone lists and removes them.
- **Talk to it.** `@claude why does this test fail?` goes straight to it, without calling the main model, which still reads the answer on your next request. It also works in `newcodex exec "@claude ..."`.
- **It gets NewCodex's tools.** Over a local MCP server, the agent also has what its own tools do not do: run a check on the code from before the request, the debugger, a real terminal, images, the language server, memory, questions with options, your MCP servers and, in Game Dev mode, the guide and `play_game`. Each call follows your rules and approvals. An ACP agent needs to support MCP over HTTP.
- **The model talks to it too.** An OpenAI or OpenRouter model can ask Claude for a second opinion or hand it a part, up to 12 messages per request, and Claude can ask that model back, up to 5 per message.
- **`/discuss claude,gpt-6.3-astra how to split this module`** has two to four of them, connected agents or models from your list, discuss while only reading the project. They take turns until they agree, or for 4 rounds, and the main model concludes. Without names, the current model talks to the agents you connected.

What an agent asks to do goes through the same path as everything else: your `/rules`, plan mode, hooks, approvals and `/undo`. The limits: what it does without asking, such as reading files or what you already allowed in its own settings, is not checked first, and secrets it reads by itself are not hidden from it. Each agent spends its own quota. Sources and choices: [docs/acp.md](https://github.com/viniciusdev772/newcodex/blob/main/docs/acp.md) (Portuguese).

**Inside an editor.** `newcodex acp` runs NewCodex in any editor that speaks ACP. In Zed, in `settings.json`:

```json
{ "agent_servers": { "NewCodex": { "type": "custom", "command": "newcodex", "args": ["acp"] } } }
```

## OpenRouter

`/openrouter` (or `newcodex openrouter login`) opens the [official sign-in](https://openrouter.ai/docs/guides/overview/auth/oauth) in the browser. You authorize it, and NewCodex gets a key for your account without ever seeing your password. On that page you can set a spending limit and an expiry. Over SSH, `newcodex openrouter login --code` prints the address and asks for the code the page gives you.

The roughly 300 models there that accept tools show up in `/model`, with prices; type to filter (`claude 5`). You can use OpenRouter alone, without ChatGPT, switch between them in the middle of a conversation, and mix both in `/dual`. The footer and `/status` show what it has cost. There, every call spends your credits, including the suggested next request (`/suggestions` turns it off; it does not run on free models) and web search.

Outside OpenAI there is no native summary for compaction: the model writes its own, next to the exact record. The encrypted reasoning of one model does not carry over to another; the rest of the conversation does.

### Who approves commands

With OpenRouter connected, a [decision model](https://openrouter.ai/docs/guides/features/decisions) judges shell commands. It is not a chat model: it answers only with probabilities, in about 0.3 seconds and for a fraction of a cent. It gets two questions, from the [official recipe](https://openrouter.ai/docs/cookbook/coding-agents/auto-approve-permission-prompts-with-jev): can this be undone? Is it part of what you asked for?

| Situation | What happens |
| --- | --- |
| A command that would need approval | With 90% or more on the first and 80% on the second, it runs without asking. Otherwise it asks you, with the scores in sight |
| Automatic mode | It approves nothing. It only calls you when a command cannot be undone **and** strays from the request |
| `rm`, `git push`, publishing, deploys, network, credentials, paths outside the project, inline code (`node -e`, `$(...)`) | Never approved by a model, whatever the score. This fixed list is the barrier; the score is not |
| Plan mode, or the decision model is down | As before: you decide |

`package.json` scripts are read first: `npm run send` counts as what it really runs. `make` and `.sh` files are judged by name. An approval is for that one run; nothing becomes a rule.

The default is Jev, always the newest version. `/decisions` switches to another (some are free) or turns it off. To judge, the command and your last three requests go to OpenRouter, even when the conversation runs on a ChatGPT model. Anything that looks like a password or key is not sent.

## Work that takes hours

`/goal 3h <what must be ready>`, or `newcodex exec --auto --goal "3h ..."`. The deadline is optional. Each rule answers a recurring complaint on Reddit and GitHub about Codex and Claude Code.

| Complaint | What happens here |
| --- | --- |
| Stops halfway and says it is finished | A separate check compares the goal, item by item, with the files changed and the commands run, and sends back what is missing. Up to 12 times; it stops earlier if there is no progress |
| Hits the usage limit and sits there | Waits for the quota to return and resumes by itself |
| The internet drops | Retries for up to 12 hours (outside goals too) |
| Asks a question and waits until morning | The model takes the safest option and notes it. An approval with no answer in 3 minutes is **denied**, and the work goes on without it |
| The computer sleeps | Windows does not suspend for inactivity while it works. Closing the lid still does |
| Forgets the task when compacting and answers an old message | The request in progress comes back whole and marked as such, with the agent's notes and its last steps word for word |
| Compacts in circles and burns quota | After compacting there are always 30 thousand tokens of work before the next one |
| Drifts from the request after hours | The request, the open steps and the notes come back every 40 steps (outside goals too) |
| Kills slow commands | A command can take up to 8 hours, and waiting costs no quota. One that passes its time limit goes on in the background instead of dying |

Esc interrupts. `/goal continue` resumes, even after closing the program (`newcodex resume`). In `exec`, the exit code is 2 when the check does not confirm.

Long work uses a lot of quota. Start with a deadline, use Git and, if you can, a folder or machine with nothing you cannot afford to lose: there is no sandbox.

## Teams of sub-agents

The main agent does the work alone by default and delegates only large, independent parts; if you say how many agents you want, it follows. `/team <work>`, or the option at the end of a plan, asks for a team. The sub-agents run in parallel (4 at a time; `"agentes": 6` in `config.json` changes it), and the main agent answers their questions, checks the result and tests. They can open your skills, the learned ones included, and read the memories; saving and removing memories stays with the main agent.

Each agent gets its own plan from the main one: the goal, what is already known, the steps in order, the limits and how to check the result. The harness adds, with no model involved, your requests (very long ones cut), the approved plan, the main agent's notes and decisions, the actions you denied, the files already changed, what the other agents are doing, and the path to the main transcript, to search when a detail is missing.

The main agent can also copy the conversation to a given agent (messages whole, long tool output cut). That costs the conversation again for each such agent: on the ChatGPT route, a new connection reuses almost nothing of the prompt cache.

- **Every agent has all the tools of the main one**: it edits, runs commands, asks you, consults the advisor, uses your MCP servers and `/window`, and can start its own agents (up to 40 in a conversation, shown together in the Time tab).
- While an agent works on its files, no other agent edits them with the editing tools; a shell command gets around it. In plan mode agents only read, and your `/rules`, hooks and approvals hold for all of them.
- **Each one can run on its own model**, from any provider you connected: ChatGPT, OpenRouter, Anthropic or your Claude subscription. Say it in the request (`/team refactor the login, Luna for the reading and Opus for the hard part`) and the main agent follows; if you say nothing, it uses its own model or picks another that fits the task, looking at what is available with `list_models`. A pay-per-use model asks you once per conversation, even in automatic mode. The Time tab, the side panel and the agent's own conversation show the model and effort.
- The Time tab shows what each one is doing, how much it used, how many steps its plan has and whether it got a copy of the conversation. Click an agent to see its conversation, which starts with the request and plan it received; what you write there goes to it, and Esc goes back.
- `/undo` also reverts what the team did. Esc in the main conversation stops everyone.

Each agent uses your quota. For a small task, or one in a single file, one agent is cheaper.

## Hub

`newcodex hub [folder]` opens a page in your browser: a board with terminal windows, each running its own NewCodex. The side panel says what each agent is doing, highlights the ones that need you and shows what they tell each other; clicking an agent takes you to its window. Move windows by the title bar, resize by the corner, maximize with a double click on the bar, add more (name and folder), and use zoom, "see everything" and "arrange side by side" on the board. A new window comes linked to the others unless you uncheck it; drag from a window's wire button to another to link them, and click the wire to unlink. Ctrl+C in the terminal closes the hub and its NewCodex. The layout and the wires are kept in `~/.newcodex/hub.json`, and reloading the page brings you back to the open windows.

- **Linked agents work together.** Each knows who is linked to it and can send a message, which arrives in the middle of the work, or starts a turn if the other is idle. When the other finishes, its final answer goes back by itself to the one that asked. It is marked as coming from another agent, not from you: it approves nothing, and each NewCodex keeps its own permission mode. Only windows joined by a wire can exchange messages.
- **Autonomy**, at the bottom of the panel. **Autonomous** (the default): they call each other on their own when the work splits, and open other agents, linked to the same team, on their own model or another they choose; the new one gets the context of the conversation. They can also interrupt and close agents. There is no turn limit; the hub takes up to 64 windows. **On request:** when you ask, or to answer. **Paused:** messages are held until you release them. Esc in a window holds the ones that reach it until you write. Every turn costs quota.
- **Permissions.** A pending approval stops the agent, and the panel shows that it needs you. To let them go on alone, use `newcodex hub --auto` (asks for destructive actions or ones outside the project) or `--bypass` (asks nothing). An agent opened by another inherits its permission, plan mode included; opening one outside the project folder asks like any other outside action, and so do a pay-per-use model used for the first time and closing a window you opened.
- **Keyboard:** Alt+N new window; Ctrl+Shift+Space leaves the terminal for its title bar; there, arrows move, Shift+arrows resize, Enter goes back and Delete closes. Press Enter on the wire button of two windows to link them.
- **Security.** The server opens terminals, so it listens only on `127.0.0.1`, checks Host and Origin, and asks for a random code on every request. The code is in the address after `#`: whoever has the whole address controls the terminals. On a machine shared with other users, note that the command that opens the browser shows that address in the process list on Linux and macOS.
- It needs a real terminal: Windows ConPTY, or `python3` on Linux and macOS.

## Game Dev mode

For making games. In `/model` (or `/models`), pick the model and press **Tab** to flip the **Game Dev** switch; Enter applies both. `/game` turns it on and off directly, and `--game` does it for one run. It works with any model and is tuned for `gpt-6.3-astra`, `claude-opus-5-6` and `claude-sonnet-5-6`.

What changes while it is on:

- **What the agent aims for.** A game that can be won, lost and restarted with real input; playable from start to end with plain shapes before any art; judged by its state and by images, not by the agent's opinion. A tweak to an existing game stays a tweak.
- **It plays what it made.** `play_game` opens a browser game in your Chrome or Edge, with no window, and plays with real keyboard and mouse events. It returns images, the game's state, page errors and frame times. If the game changed after it was last played, the agent is told so once, and you see it at the end.
- **A fresh critic.** For a new game, it is told to have a sub-agent that did not build it play it as a demanding player.
- **Guides per engine**, read only when needed: Unreal 5.9, Godot 4.8, Unity 6.7, three.js, Phaser, Bevy, pygame-ce, and Blender 5.3 from code, with no window. The engine and its version come from the project's files.
- **Effort `xhigh`** on Astra and Opus, `high` on Sonnet. An effort you fixed still wins. It uses more quota, or more dollars on Claude: `/budget` sets a limit.
- **A small runner while it works.** It reacts only to facts: a file edited, a command that passed or failed, sub-agents running. Nothing moves while idle, and `NO_MOTION=1` turns the animations off.

A page opened by `play_game` cannot reach other sites unless the agent asks for them by name, which you see when approving. That is not a sandbox. `newcodex bench --game` compares results with and without the mode.

Limits: `play_game` is for browser games; in Unreal, Unity and Godot the agent uses the engine's own commands. How a game feels is still for a person to judge. Whether the mode makes better games has not been measured: the research behind it, with links, is in [docs/game-dev.md](https://github.com/viniciusdev772/newcodex/blob/main/docs/game-dev.md) (Portuguese).

## Images

**Paste.** Ctrl+V with a screenshot copied (Win+Shift+S) puts `[Image 1]` at the cursor: "make the button look like the one in [Image 1]". Dragging files into the window, copying them in Explorer or pasting their path does the same, several at a time.

- The tag behaves like one letter: Backspace removes the image, and the up arrow or `/undo` brings the request back with it.
- The model also gets the path of the file, so you can ask it to "use [Image 1] as the logo".
- Above 2048 pixels it is reduced, and the original size is reported. Phone photos are straightened and BMP becomes PNG (all three only on Windows). A file that is not really an image is refused before it enters the conversation.
- In Windows Terminal, Ctrl+V with an image needs version 1.25 or newer. In older versions and other terminals, use Alt+V. Linux needs `wl-clipboard` or `xclip`. WSL, macOS and Linux have not been tested for real yet.

Pasted text over 8 lines or a thousand characters becomes `[Text 1 · 80 lines]` in the box and goes to the agent in full.

**View.** An image that was read, generated or rendered takes one summary line; a click shows it inside the conversation, with a shortcut to open it in your app. `/view logo.png` shows it right away. It works in any terminal with 24-bit color, VS Code's included: NewCodex draws the image with colored text blocks. The bigger the window, the sharper it gets. Where Sixel really works, as in Windows Terminal 1.22 or newer, it comes out in pixels. `/images` sets it by hand. PNG and SVG work on any system; JPEG, WebP, GIF and BMP only on Windows.

In an answer, `![description](file)` alone on a line becomes the picture itself, and links open with a click: web addresses in the browser, images and documents in their app, and anything else (code, programs) is only selected in its folder, never run.

**Generate.** Just ask: "generate a wood texture at assets/wood.png". The plan does not allow image generation for other apps, so NewCodex asks the official Codex, which must be installed and signed in (`npm i -g @openai/codex`, `codex login`). It takes about 20 seconds, uses your plan's image quota and accepts reference images to edit. Codex runs in an empty folder, read-only and without your configuration.

Without Codex, and with [OpenRouter](#openrouter) connected, the image comes from there, paid per image: the approval says so, with the model. `/images by codex`, `/images by openrouter [model]` and `/images by auto` choose.

**Pages.** With `check_page`, the agent opens a page of the project in Chrome or Edge, with no window, and gets the image, the console errors and what a script returned. With `web_fetch` it reads a public page as text; an address of your own network is refused. Both ask first.

**Draw with code.** For icons, logos and diagrams, the model can write SVG or HTML, render it with Chrome or Edge, look at the result and fix it. This uses no image quota.

## Skills

Folders with a `SKILL.md`, in the [open format](https://agentskills.io) that Codex and Claude Code use. They are read from `.agents/skills`, `.codex/skills` and `.claude/skills`, in the project and in your home folder, and from `~/.newcodex/skills`. A repeated name shows up once; the project's wins.

The model gets the list and opens the one that fits. You call one with `/name arguments` or by writing `$name` in a request. `/skills` lists them, `/skills text` filters and `/skills off name` takes one off the list. Commands embedded in a `SKILL.md` (`` !`command` ``) do not run by themselves: they go through approval.

**Finding more on the internet.** `/skills find pdf forms` searches [skills.sh](https://skills.sh); without words it suggests by the project's stack, read from dependency names and file extensions, and asks before sending those technology names (project, folder and private package names are never sent). Choosing one only downloads it to show you: where it comes from, the files and sizes, the scripts, any text that does not show on screen and the whole `SKILL.md`. Nothing is written until you say yes, to this project (`.agents/skills`) or to all folders (`~/.agents/skills`), and what is written is exactly what was shown, from one fixed commit, recorded in `.origem.json`. Nothing runs during installation, and the agent cannot search or install by itself. These are strangers' instructions: read before you say yes. Without a key, GitHub allows 60 requests an hour.

**It knows itself.** NewCodex comes with a guide to its own commands, settings, hooks and MCP, which the agent opens when you ask "how do I add this MCP server?" or "write me a hook that blocks `git push`". It costs one line per conversation; the chapters are read only when needed. `/skills off newcodex` removes it.

## Memory

The agent keeps what you correct or ask it to remember, and gets the list at the start of each conversation. They are `.md` files in `~/.newcodex/memoria`, one set per project and a general one, and you can edit them. `/memory` shows them, `/memory forget name` removes one (the file goes to `_esquecidas`) and `/memory off` stops using them. Anything that looks like a password or key is refused.

Rules that always apply can also go in `~/.newcodex/AGENTS.md`. In projects, `AGENTS.md` is read automatically; without it, `CLAUDE.md` is.

## Learns from what worked

When a request teaches something, a separate read in the background keeps how to do it: a skill with the steps, the exact commands and the traps. In the next conversation in this project it is already in the agent's list. The idea comes from [Hermes Agent](https://github.com/NousResearch/hermes-agent), by Nous Research; the safeguards below are ours.

**It looks only when there is a sign.** A command failed and later worked *without anyone changing the code* (what was missing was knowing how); you wrote to the agent while it worked or said why you denied something; the request took 25 actions or more; or a learned skill was in use and something failed. Ordinary work costs nothing.

**It keeps only what has proof, checked by a program.** A command that ended well in the conversation, an MCP tool that answered, or a sentence of yours, word for word. A preference of yours gets in only with your own words. A command block in the skill can only use programs that ran and worked there. Anything that looks like a credential is refused.

**You are in charge.** Each thing learned is announced in one line. `/learned` shows the skill and its proof, undoes the last change, deletes, or turns it all off (`/learned off`). `/learn how to run the tests` asks it to keep something now. Your own skills are never changed, and win over a learned one of the same name. After 45 days without use, a learned skill goes to the archive; nothing is deleted.

Measured in a project where `npm test` needed two preparations the error did not explain. GPT-6.3 Astra found out, and the review read 1,265 tokens. In new conversations, three of each:

| | Without | With what Astra learned |
|---|---|---|
| GPT-6 Luna | 0 of 3 made it | 3 of 3 |
| GPT-6.3 Astra | 3 of 3, in 16 s and 7 tools | 3 of 3, in 10 s and 2 tools |

It is a single project, built for this. The proof guarantees that the command worked, not that the explanation around it is right: have a look at `/learned` now and then.

**Earlier conversations.** The agent also searches what you have already done in this project ("like that error last week") instead of asking you. Of a compacted conversation, it sees what came after the last compaction.

## MCP

```
newcodex mcp import                              # shows what you already have in Codex and Claude Code
newcodex mcp add unity --url http://localhost:8080/mcp
newcodex mcp add other --env KEY=value -- npx -y package
newcodex mcp login name                          # a server that needs sign-in
```

`/mcp find` lists the most used servers, and `/mcp find postgres` searches the [official registry](https://registry.modelcontextprotocol.io). `/mcp add` takes whatever you paste: the JSON of Claude, Cursor, VS Code, Codex, Gemini, Zed or OpenCode, an address, an install link or a `claude mcp add …` line. You see what will run and say yes before anything is saved; a key it needs stays in your environment, never in the settings.

On screen, `/mcp` shows the state of each server, signs in, reconnects, imports and approves. The settings live under `mcp` in `~/.newcodex/config.json`, with the same keys as Codex (`enabled_tools`, `tool_timeout_sec`...).

- Speaks protocol 2026-07-28 and earlier ones, over a process, HTTP and legacy SSE: tools, resources, prompts (they become `/server:prompt`), requests for user input and OAuth sign-in.
- **A project's `.mcp.json` starts nothing by itself.** You see the whole command and approve it in `/mcp`; if it changes, you are asked again.
- Every call asks for approval, until you choose "Always in this conversation" for that tool.
- A server with many tools does not weigh on the context: they are loaded when the model looks for them. In a test with 60 tools, the call went from 3,609 to 646 tokens.

## Prompts per model

`src/agente/prompts.mjs` has a common core and a section for each model. A new model inherits its family's: `gpt-6.4-sol` uses the one for `gpt-6.2-sol`. OpenAI's guide for GPT-6.3 recommends removing broad instructions, so prefer cutting to adding.

[`docs/prompting-openai.md`](docs/prompting-openai.md) (in Portuguese) lists what OpenAI recommends for each model, with links, and what NewCodex deliberately does not follow. Two sentences come from studies:

- **The code outranks an outdated `AGENTS.md`**: choices that follow the code went [from 4% to 91%](https://arxiv.org/abs/2610.30571) in one study, with Claude Code and Codex. [Another](https://arxiv.org/abs/2612.33355), smaller and only with Claude models, saw no gain from a similar sentence.
- **What you say about the code is checked before acting**: without the sentence, the GPT models tested went along with a false claim in [96% or more](https://arxiv.org/abs/2612.01056) of the cases; with it, they pointed it out in 96% or more. The cost is a few more questions when you were right.

## Security

- Commands and edits ask for approval, and so does reading outside the project folder.
- `/auto` (or `--auto`) runs without asking, except for destructive actions or ones outside the project. `/bypass` (or `--bypass`) asks **nothing**: deleting, working outside the project, publishing and MCP go straight through, for the team too. At the end of a plan, "Implement with a team, no permissions" turns both on at once. It lasts until you close the program or type `/bypass` again, and the box stays red meanwhile.
- Shift+Tab switches between the modes at any time, also while the agent works or with a question open, and it applies to everything, the team included. Approvals the new mode no longer needs go ahead on their own. It takes effect only after 0.8 seconds without pressing again, so that you can pass through "no permissions" without letting anything through.
- `/bypass` has no exceptions: deleting your home folder, shutting down the computer, formatting a disk, and sending or buying in `/window` go straight through too, and the model is told not to ask for permission in text. A rule or hook that only wants a confirmation lets things through; one that blocks still blocks. The `/budget` limit ends the request, a program that wants a password does not get one, and an MCP server that wants data from you gets a no. Plan mode still changes nothing, and the agent can still ask about the work. Use it with Git, and preferably in a folder or machine with nothing you cannot afford to lose.
- **There is no sandbox.** The brake recognizes destructive commands by their text, and a disguised one gets through. Whatever runs has your permissions.
- In your home folder, `/undo` and the edits cover only what the agent changes with its tools, not what a command changes.
- `/undo` works while the program is open. It does not cover files outside the project, ignored by `.gitignore`, or large (over 10 MB; in a heavy project the limit drops to as low as 200 KB, with a warning).
- Sign-in, settings and conversations live in `~/.newcodex`. Conversations keep excerpts of the files that were read.

### Secrets

The provider of the model never receives the values the vault hides from your `.env` files: it sees `<SECRET:NAME>`, on ChatGPT, OpenRouter, sub-agents and side calls. The real value goes back in only on your computer, when a tool runs, and the approval says which secret is used. The match is exact, with no guessing about what looks like a secret, and if the check fails nothing is sent. `/secrets` shows the names, never the values, and hides or shows each one.

Not covered: values under 12 characters until you use `/secrets hide NAME`, values a command transforms, and images or PDFs.

### Hidden text

Files, pages and command output can carry characters nobody sees, and a model reads them. When a sequence that can hide text shows up, you are told, the model learns only that it exists, and `/hidden` shows what is there. Tested on 109 thousand ordinary files, it gave no false alarm. HTML comments are too common to warn about: they show only in `/hidden`.

### Hooks

Your own commands at fixed points: before and after each tool, when a request arrives, at the end, before compacting. The format is the one of Claude Code and Codex, in `~/.newcodex/hooks.json` or in the project's `.newcodex/hooks.json`, and `/hooks` can reuse the ones you already have. It also approves, tests and turns them off, and shows the last runs.

- Hooks of a project never run until you approve that exact text, not even with `/bypass`.
- A guard that crashes or takes too long **blocks** the action, unless you say otherwise.
- They also receive the tokens and dollars of the request, the model, the effort and the name of the sub-agent.
- They run in each `/best` attempt, and check every file again before the chosen one enters the project. `newcodex bench` runs without them.

### Packages and rehearsal

Before installing a new package, NewCodex looks it up in the public registry (npm, PyPI, crates.io, RubyGems, Go, NuGet, Packagist). A name that does not exist never runs: attackers register the names that AI invents. One that is under 14 days old, barely used or abandoned asks you, even in automatic mode. Only the name leaves your computer, and never the ones of your private registries. `/packages off` turns it off.

When a command would delete or overwrite files, the approval offers to **rehearse it first** in a throwaway copy, and shows what it would delete, change or create.

## Files

`cli.mjs` in the root is only the entry point and must stay there: the automatic update reopens through it. The code is in `src/` and the tests in `testes/`. Names and comments are in Portuguese; what you read on the screen is translated in `src/idiomas/`.

| In `src/` | Role |
| --- | --- |
| `cli.mjs` | arguments, sign-in and `exec` mode |
| `atualiza.mjs`, `versao.mjs`, `novidades.mjs` | automatic update from npm and GitHub; what changed in each version (`novidades.json`) |
| `falhas.mjs` | `/errors`: the errors of NewCodex itself |
| `idioma.mjs`, `idiomas/` | language of the screen: detection, lookup and one dictionary per language |
| [`android/`](https://github.com/viniciusdev772/newcodex/tree/main/android) (outside `src/`) | the Android app: its own loop and screens in Kotlin, plus Claude Code and ACP agents on the phone, and part of `src/` running on its Linux, with the prompts and tools taken from `src/` on every build |
| `hub/` | `newcodex hub`: `hub.mjs` (the local server and the terminals), `ligacao.mjs` (the side of each NewCodex and the `hub` tool), `pagina.html`, `.css` and `.js` (the board) |
| `sintaxe.mjs` | reads the syntax of the code, on top of highlight.js |
| **`acp/`** | **other agents**: `convidados.mjs` (who they are and what they ask to do), `claude.mjs`, `cliente.mjs` (ACP), `ponte.mjs` (how they ask back), `debate.mjs` (`/discuss`), `servidor.mjs` (`newcodex acp`), `linhas.mjs`, `processo.mjs` |
| **`agente/`** | **what thinks and decides** |
| `agente.mjs` | the agent loop, retries and the conversation on disk |
| `compacta.mjs`, `pecas.mjs` | exact record and transcript; the pieces you keep in `/compact pick` |
| `estima.mjs` | tokens of what the server has not counted yet: text, images, reasoning and tools (measurements in `docs/contexto.md`) |
| `orcamento.mjs`, `escolha.mjs` | spending limit per request; automatic effort and model |
| `comentarios.mjs` | how many of the new lines are only comments |
| `revisao.mjs`, `origem.mjs` | the pieces of `/diff`, rejections and reading guide; `/why` |
| `conselheiro.mjs`, `revisores.mjs` | `/advisor`; `/review with` |
| `regressao.mjs`, `mutantes.mjs` | `/check` and `/mutate` |
| `bench.mjs`, `bench-cli.mjs`, `melhor.mjs`, `tentativa.mjs`, `tentativa-filho.mjs` | `newcodex bench` and `/best`; one attempt, in its own process |
| `estante.mjs` | the saved conversations: names, pins and search |
| `agenda.mjs`, `horario.mjs`, `sistema.mjs` | queue and schedule; reading the time; the schedulers of the system |
| `horas.mjs` | time of each message |
| `travas.mjs` | `/rules`: the locks and what they compare |
| `ata.mjs`, `escolhas.mjs`, `relato.mjs` | the record of each request; `/choices` and `/verify` |
| `testes-velhos.mjs`, `poda.mjs`, `juncao.mjs` | `/check tests`, `/prune` and `/merge` |
| `decide.mjs` | decision model for shell commands, and the list of what it can never approve |
| `harness.mjs`, `prova.mjs` | initial context, `AGENTS.md`, repeats and the check before finishing; weakened tests and what was really checked |
| `objetivo.mjs` | work that takes hours: check, reminders, deadline and keeping the computer awake |
| `plano.mjs`, `permissao.mjs`, `tarefas.mjs`, `equipe.mjs` | plan mode and questions, `/bypass`, task list, teams of sub-agents |
| `especial.mjs`, `jogo.mjs` | specialized modes and the Game Dev text; which engine the project uses, and whether the game was played |
| `prompts.mjs`, `sugere.mjs` | system prompt per model and the suggested next request |
| **`provedores/`** | **where the models come from** |
| `contas.mjs` | the saved accounts and which one a folder uses |
| `auth.mjs`, `rede.mjs` | ChatGPT: sign-in and token; Responses API over WebSocket or HTTP, and the catalog |
| `claudecode.mjs` | Claude on the user's subscription, with the installed Claude Code as the engine |
| `anthropic.mjs`, `qual.mjs` | Anthropic: key, calls, price and translating the conversation; which provider a model belongs to |
| `openrouter.mjs` | OpenRouter: sign-in, catalog, calls and translating the conversation between the two |
| `opencode.mjs` | the accounts of OpenCode, with its server as the engine |
| `uso.mjs`, `limites.mjs` | `/usage`: what Claude Code and Codex report, and what this NewCodex spent; the accounts of OpenCode, in a file the Android app also runs |
| **`ferramentas/`** | **what the model can use** |
| `ferramentas.mjs`, `patch.mjs` | file tools, shell, step list and brake |
| `programa.mjs` | programs that call many tools |
| `aprendidas.mjs`, `conversas.mjs` | what the agent learned, with the check of the proofs; search in earlier conversations |
| `janela.mjs`, `janela.cs` | `/window`: the rules, and the Windows helper that takes the pictures, clicks and types |
| `processos.mjs` | commands in the background |
| `busca.mjs` | file and text search, in a thread that Esc can kill even in the middle of an endless expression |
| `fotos.mjs`, `varias-fotos.mjs` | file states for `/undo` and the edits, also with several repositories |
| `antes.mjs`, `copias.mjs`, `ensaio.mjs` | the code from before, isolated copies, and rehearsing a destructive command |
| `pastas.mjs` | the folders added with `/add-dir` |
| `cofre.mjs`, `mascara.mjs` | the secrets vault |
| `escondido.mjs` | text nobody sees |
| `lexico.mjs`, `pacotes.mjs`, `registros.mjs` | reading a Bash or PowerShell command; the package guard |
| `codigo.mjs` | the tools that use language servers |
| `terminal.mjs`, `emulador.mjs`, `pty.mjs`, `pty.cs`, `pty.py` | interactive programs: the tool, the screen and opening a real terminal |
| `vizinhos.mjs` | what each conversation has seen of each file, and the other NewCodex open |
| `joga.mjs`, `navegador.mjs`, `servidor-local.mjs` | `play_game`: the steps of a match, the browser through DevTools and the local file server |
| `web.mjs` | `web_fetch` and `check_page` |
| `musica.mjs` | `/music`: the sources, the queue and who plays |
| `imagem.mjs`, `mosaico.mjs` | generate, render and draw images in the terminal, in Sixel or text blocks |
| `colar.mjs` | clipboard, dragged files and long text become tags |
| `skills.mjs`, `memoria.mjs` | skills and memory across conversations |
| `acha-skills.mjs` | `/skills find`: search, download from a fixed commit and install skills from the internet |
| **`guia/`** | **the guide to NewCodex itself, for the agent** |
| **`hooks/`** | **your commands at fixed points** |
| `hooks.mjs`, `hooks-config.mjs`, `hooks-sessao.mjs`, `nomes.mjs` | running them; where they are and trust; what each event does; tool names |
| **`lsp/`** | **language servers** |
| `lsp.mjs`, `servidor.mjs`, `servidores.mjs`, `protocolo.mjs` | life of the servers, one server, the table of languages, messages |
| **`estrutura/`** | **the structure of the code** |
| `tokens.mjs`, `estrutura.mjs`, `indice.mjs` | reading functions, imports and exports; the cache |
| `repetido.mjs`, `interface.mjs`, `mapa.mjs`, `fim.mjs` | repeated code, what changed for users, the map, the lines of the summary |
| **`depura/`** | **the debugger** |
| `depurador.mjs`, `mostra.mjs`, `mapa.mjs` | the tool, what the model reads, source maps |
| `no.mjs`, `fio.mjs`, `liga.cjs`, `dap.mjs`, `adaptadores.mjs`, `py/` | Node by its inspector; Python and the other languages by DAP |
| **`mcp/`** | **MCP servers** |
| `mcp.mjs`, `mcp-login.mjs`, `mcp-config.mjs`, `mcp-loja.mjs` | client, OAuth sign-in, settings and approval; the official registry and what you paste in `/mcp add` |
| **`tela/`** | **the terminal** |
| `tui.mjs`, `abas.mjs`, `agenda-tela.mjs`, `questionario.mjs` | conversation, viewer, menus, mouse; the content of each tab; the queue and schedule menus; the dialog of the agent's questions |
| `boasvindas.mjs`, `comandos.mjs` | the first screen; the `/` commands and the help |
| `jogo-tela.mjs`, `pixels.mjs` | the Game Dev switch and animations, drawn with half blocks |
| `contas-tela.mjs`, `bichinho.mjs`, `estante-tela.mjs` | the `/account` menus; `/buddy`; `/resume`, `/rename`, `/pin` and `/delete` |
| `musica-tela.mjs`, `github-tela.mjs` | `/music`; `/github` |
| `regras-tela.mjs`, `conferencias-tela.mjs`, `copias-tela.mjs`, `estrutura-tela.mjs`, `leituras-tela.mjs`, `lsp-tela.mjs`, `mapa-tela.mjs`, `skills-tela.mjs` | the menus of the commands above, and the drawing of the map; the Android app runs the same `conferencias`, `copias`, `estrutura`, `leituras` and `lsp` |
| `blocos.mjs`, `cores.mjs` | how each action and answer becomes lines; syntax colors |
| `tela.mjs`, `texto.mjs`, `entrada.mjs` | flicker-free drawing, wrapping and colors, keyboard and mouse |

Sign-in follows the official [Sign in with ChatGPT](https://developers.openai.com/siwc/token-sharing-open-source) flow for local and open source apps, which is still in preview.
