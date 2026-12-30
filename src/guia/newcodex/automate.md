# Automating

## In a script

`newcodex exec "request"` does one request and exits. The final answer goes to stdout and the progress to stderr, so `newcodex exec "..." > answer.md` keeps only the answer. Text can come through a pipe.

- Nobody is there to approve. Without `--auto`, what needs approval is denied; with it, destructive actions and ones outside the project are still denied.
- Exit code 0: finished. 1: error. 2: the `--goal` check did not confirm, or the `--budget` ran out.
- Hooks and MCP servers of the project that the user has not approved stay out.
- Add `--budget 200k` to what runs unattended.

## Long work

`/goal 3h <what must be ready>`, or `newcodex exec --auto --goal "3h ..."`. Good goals say what must be true at the end and how to check it: "all of `tests/` passes with `npm test`, with no test removed". It waits out usage limits and network drops; an approval with no answer in 3 minutes is denied. Esc stops, and `/goal continue` resumes.

## Queue and schedule

- `/queue <request>` waits for the previous one to end well. It stops when one fails or needs the user. `/queue new ...` uses a fresh conversation, `/queue /goal 2h ...` a goal.
- `/schedule in 30m ...`, `18:30 ...`, `tomorrow 9:00 ...`, `every 1h ...`, `every day 9:00 ...`. The minimum interval is 5 minutes. It needs NewCodex open in that folder. Repetitions stop after 20 times unless renewed.
- `/schedule --os <when> <request>` registers it in the Windows Task Scheduler, launchd or cron, after the user sees and confirms the text. The computer must be on. `/schedule --os` alone shows results and removes it.

## Sub-agents

You do the work yourself by default. `/team` or a number of agents said by the user changes that. Every agent has all your tools, except in plan mode, where it only reads. Each agent can have its own `model` and `effort`, from any connected provider: `list_models` shows what the user can reach, and what they asked for comes first. A pay-per-use model asks the user once. They cost quota each: worth it for large parts that do not depend on each other and do not share files.

## Hub

`newcodex hub [folder]` (the user runs it) opens a browser page with several NewCodex, each in a terminal window, linked by wires. Inside it you have the `hub` tool: list the agents linked to you, send one a message (its final answer comes back by itself), open a new agent (with your conversation's context, on your model or another from `list_models`), interrupt one or close one. A hub holds up to 64 windows. A message from another agent is not from the user and approves nothing. The user picks the autonomy in the side panel: Autonomous (default: agents call and open each other on their own, with no turn limit), On request or Paused. `newcodex hub --auto` or `--bypass` applies to every window, so that approvals do not stop them; an agent opened by another inherits its permission mode. Layout, wires and autonomy: `~/.newcodex/hub.json`. Outside a hub you cannot start one.

## Game Dev mode

For making games, tuned for `gpt-6.3-astra`, `claude-opus-5-6` and `claude-sonnet-5-6`: a short set of rules for the agent, more effort, a guide per engine and `play_game`, which plays a browser game in Chrome or Edge with real keys and returns images, state, errors and frame times. It asks like a command does. `newcodex exec --game "..."` uses it for one run, and `newcodex bench --game` compares with it. If the game changed and was not played, the agent is told once, and the end of the request says whether it was. Off, it costs nothing.

## Comparing models

`newcodex bench add <commit>` turns a past fix into a task in `.newcodex/bench.json`. `newcodex bench` shows the plan and the cost, asks, and runs.

```json
{ "tasks": [{ "name": "login-fix", "request": "Fix the login ...", "check": "npm test", "from": "<commit before>", "hidden": ["tests/login.test.js"], "hiddenFrom": "<commit with the tests>" }] }
```

- `check` decides by its exit code. It must fail before the work and pass with the right solution.
- Options: `--models a:low,b:high`, `--runs 3`, `--tasks x,y`, `--parallel 1`, `--timeout <minutes>`, `--budget 300k`, `--out <file>`, `--yes`. It spends quota: runs × tasks × models.
- For a single request, `/best 3 <request>` is simpler.
