# When something goes wrong

Look before you explain: `newcodex --version`, `newcodex mcp list`, the error text, and what `/status` shows the user.

| What happens | Why, and what to do |
| --- | --- |
| "Unknown command" | The name differs from other agents, or the version is older than the feature. `/` lists what exists; closing and opening updates |
| A skill called `check`, `best`, `why`, `explain` or `schedule` stopped answering to `/name` | A command now has that name. Use `$name` |
| A new skill, server or setting has no effect | It is read when NewCodex opens. Close, then `newcodex resume` |
| An MCP server does not connect | `/mcp` shows the error. Needs sign-in: `newcodex mcp login <name>`. From the project: it waits for approval in `/mcp`. By command: run that command in the shell to see it fail |
| A project hook does not run | It waits for approval in `/hooks`, and again after any change |
| "the user's rule ... does not allow it" | A lock the user set. Say what the work needs; they change it in `/rules` |
| Every action is blocked by a hook | The hook crashed or timed out, and a guard that fails blocks. `/hooks` shows its last runs |
| You see `<SECRET:NAME>` | A value from `.env`, hidden from you. Use the marker as it is: the real value goes in when the tool runs. If you truly need to see it, the user decides with `/secrets show NAME` |
| A package install was refused | The name does not exist in the public registry. Check the spelling before anything else: it may be invented. Private registries configured in the project are left out |
| A file cannot be overwritten | It changed on disk after you read it. Read it again |
| An action asks even in automatic mode | It is destructive, outside the project, or in `~/.newcodex`. That is intended |
| `/undo` did not bring a file back | It was ignored by Git, too large, outside the project, or changed afterwards by someone else. `/undo` says which |
| Usage limit reached | A goal and the queue wait for it to reset. Otherwise: a lighter model or effort, `/budget`, `/context` lower, a new conversation for a new subject |
| OpenAI stopped the conversation (`misalignment_policy_violation`) | Its monitor flagged the agent's actions, which does not prove a mistake. Nothing is undone: review with `/diff`, revert with `/undo`. That conversation cannot be resumed; `/new` starts another |
| It spends too much | `/status` shows usage and cache. What weighs: long conversations, high effort, teams, `/best`, and models without cache. `/compact` or `/new` between subjects helps most |
| Answers got worse in a long conversation | `/compact <focus>`, or `/new` with a summary of what matters |
| Sixel images do not appear | `/images blocks` |
| Ctrl+V does not paste an image | Alt+V: the terminal keeps Ctrl+V |
| `newcodex` not found | npm's global folder is not in PATH. `npm prefix -g` shows it |
| Syntax errors on start | Node older than 24. `node --version` |

If it looks like a defect of NewCodex, say so plainly, with the version, the steps and the exact message, so that the user can report it at https://github.com/viniciusdev772/newcodex/issues. Remove personal data and paths first. Do not open the issue yourself unless asked.
