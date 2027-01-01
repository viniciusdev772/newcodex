# Setup

## Command line

Needs Node 24 or newer. `npm i -g newcodex` installs; it updates itself when opened.

Windows without Node: `newcodex.exe` (portable) from https://github.com/viniciusdev772/newcodex/releases/latest, with `newcodex.exe.sha256` to check it (`Get-FileHash`). It is unsigned, so SmartScreen warns ("More info" → "Run anyway"). It unpacks to `%LOCALAPPDATA%\newcodex-portatil\`, one folder per version; remove by deleting the .exe and that folder. It does not update itself, only says when a new one is out. Its Node is not on the PATH: `npx` and other tools must be installed separately.

```
newcodex ["request"]            conversation
newcodex resume [--conversation <id>]    last conversation of this folder, or that one in its own folder
newcodex exec "request"         one request, then exits (accepts piped text)
newcodex login [--account <name>] [--new]    newcodex logout
newcodex openrouter [login [--code] | logout]
newcodex anthropic [login | logout]
newcodex mcp <list|add|remove|login|logout|import>
newcodex bench                  compare models, see automate.md
newcodex setup                  language and account again
```

Options for one run: `--auto` (`-a`), `--bypass`, `--plan` (`-p`), `--goal` (`-g`, in `exec`), `--model` (`-m`), `--effort` (`-e`), `--fast` (`-f`), `--game`, `--advisor`, `--budget`, `--dir` (`-C`), `--add-dir` (can repeat), `--account`, `--lang` (`-l`), `--version` (`-v`), `--help` (`-h`).

`newcodex anthropic login` asks for a Claude API key (it is not shown) and gives `claude-opus-5-6` and `claude-sonnet-5-6`, billed per use; `ANTHROPIC_API_KEY` also works. A Claude subscription cannot be used here: Anthropic does not allow it in other programs.

Over SSH, `newcodex openrouter login --code` asks for a code instead of needing a browser there.

## MCP servers

```
newcodex mcp add <name> --url https://host/mcp [--header "K: v"] [--bearer-token-env-var VAR] [--oauth-client-id ID]
newcodex mcp add <name> [--env K=V] -- <command> [arguments]
newcodex mcp login <name>       only for servers with a url
newcodex mcp import [<name>... | --all]    from Codex and Claude Code; alone, only shows
```

- There is no `--transport`. `claude mcp add --transport http foo https://x/mcp` becomes `newcodex mcp add foo --url https://x/mcp`.
- `add` replaces a server of the same name. Run `newcodex mcp list` before.
- A server added while a conversation is open does not enter it. The user closes and opens with `newcodex resume`.
- A token goes in an environment variable: `--bearer-token-env-var VAR`, or `${VAR}` inside a value.
- In a project, `.mcp.json` with `{"mcpServers": {"name": {...}}}` is read, but nothing starts until the user approves that exact text in `/mcp`.
- Other fields, in `mcp.<name>` of `config.json`: `enabled`, `enabled_tools`, `disabled_tools`, `startup_timeout_sec`, `tool_timeout_sec`, `cwd`, `env`, `headers`, `type` (`stdio`, `http`, `sse`).

To confirm a new server, `newcodex mcp list` shows that it was saved; only `/mcp`, in an open conversation, shows that it connects.

## Settings

`~/.newcodex/config.json`. Prefer the command: an open NewCodex keeps most of these in memory and writes its own values back, so an edit by hand can be lost, and what it does not overwrite counts only on the next start. If a file edit is the only way, change just that key and tell the user to close and open.

| Key | What | Command |
| --- | --- | --- |
| `modelo`, `esforco`, `escolher` | model, effort, automatic choice | `/model`, `/effort` |
| `especial` | specialized mode: `"game"` is Game Dev | `/model`, `/game` |
| `rapido` | fast mode | `/fast` |
| `planejar` | plan with another model | `/dual` |
| `conselheiro`, `destinos` | advisor; companies accepted to receive code | `/advisor` |
| `convidados` | other agents, by name | `/agent` |
| `escolhas`, `relato` | `true`: at the end of each request, list unasked choices; compare the answer with the record. Also in `exec` | `/choices`, `/verify` |
| `orcamento` | limit per request | `/budget` |
| `limite` | context before compacting | `/context` |
| `decidir` | who judges shell commands | `/decisions` |
| `mcp` | MCP servers | `newcodex mcp` |
| `lsp` | language servers | `/lsp` |
| `debug` | debugger, see `extend.md` | file only |
| `agentes` | sub-agents at a time (4) | file only |
| `atualizar` | `false` turns automatic updates off; `"main"` follows every tested commit on GitHub instead of released versions | file only |
| `segredos` | vault choices per project | `/secrets` |
| `pacotes` | package check | `/packages` |
| `skillsDesligadas` | skills turned off | `/skills` |
| `memoria`, `aprender` | memory, learning | `/memory`, `/learned` |
| `gerador` | who generates images, and the model | `/images by` |
| `musicaComAgente` | music plays only while you work | `/music working` |
| `idioma`, `tema`, `imagens`, `painel`, `detalhes`, `sugerir`, `horas`, `bichinho` | the screen | `/language`, `/theme`, `/images`, `/panel`, Ctrl+O, `/suggestions`, `/timestamps`, `/buddy` |

## Where things are, in `~/.newcodex`

- `sessoes/`: conversations, one `.jsonl` each. `saidas/`: long command output.
- `AGENTS.md`: the user's rules for every project. `skills/`: their skills. `memoria/`, `aprendidas/`: what you remember and learned.
- `hooks.json`: their hooks. `filas/`, `tarefas/`: queue and scheduled work, with the output of each run. `bench/`: results.
- `auth.json`, `openrouter.json`, `anthropic.json`, `contas/`, `mcp-auth.json`: sign-ins. Do not open them.
