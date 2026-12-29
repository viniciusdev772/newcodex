# Unreal Engine

Seen on 2026-12-29: 5.9 (2026-12-10). `EngineAssociation` in the `.uproject` says the version; a GUID there means a build from source.

Keep the scope narrow. In the public cases one track with three cars worked in about 4 hours; huge briefs ended poor. The first handling was undriveable, and naming a known game to feel like fixed it.

## The editor's own MCP server
5.9 brings an experimental MCP server, that runs inside the editor and starts with it in 5.9. It listens at `http://127.0.0.1:8000/mcp`, with no authentication: any program on this computer can use it while it is on. The agent can work in the open editor and see pictures of the viewport.

With the editor open (if nothing answers there, the user has to turn the plugin on), the user runs, and then opens a new conversation:
```
newcodex mcp add unreal --url http://127.0.0.1:8000/mcp
```
It offers four tools, `list_toolsets`, `describe_toolsets`, `describe_tools` and `call_tool`, that lead to the rest. Call them one at a time: parallel calls are not supported. Which toolset controls Play In Editor is unverified: list them.

## Command line
```
UnrealEditor-Cmd.exe P.uproject -unattended -nullrhi -ExecCmds="Automation RunTest MySet;Quit" -ReportExportPath="C:\out" -log
UnrealEditor-Cmd.exe P.uproject MapName -game -RenderOffScreen -unattended -Deterministic -ResX=1280 -ResY=720 -log
```
- `-Deterministic` means `-UseFixedTimeStep -FixedSeed`. `-ReportExportPath` writes JSON and HTML: read the JSON.
- `-nullrhi` draws nothing: no pictures. `-RenderOffScreen` draws without a window.
- `HighResShot 1920x1080` in the console takes a picture. Doing both in one command line is unverified.

## What changed, and older code gets wrong
- Building needs Visual Studio 2022 17.14 or, recommended, 2026; Windows SDK 10.0.22621; .NET 10 with VS 2026.
- `TIsArray` and `Templates/IsArray.h` are deprecated; `FLogRecord::GetUtf8Format` became `GetFormat`.
- Live Coding only changes function bodies. A new `UFUNCTION` needs the editor restarted.
- Web export (Wasm and WebGPU) is new and experimental: it needs the engine built from source and a C++ project.
- The editor's Python API grew a lot in 5.9, and long tasks can be awaited without freezing it.

## Working with it (ours)
- Rules and movement in C++, values exposed with `UPROPERTY(EditAnywhere)` so that the user can tune feel without you.
- `.uasset` and `.umap` are binary: change them through the editor, Python or MCP, never as text.
- Never put `Binaries`, `Intermediate`, `DerivedDataCache` or `Saved` in version control.
