# Godot

Seen on 2026-12-29: 4.8 stable (2026-12-10). `config/features` in `project.godot` says which version the project was saved with; `godot --version` says what is installed.

## Command line
```
godot --headless --path . --import                          # import assets, then quit. Do it first in a fresh clone
godot --headless --path . --script res://x.gd --check-only  # syntax of one script
godot --headless --path . --script res://tests/run.gd       # logic tests; the script ends with quit(code)
godot --headless --path . --quit-after 300 --fixed-fps 60   # smoke run: look for ERROR in the output
godot --path . --scene res://main.tscn --write-movie out/f.png --fixed-fps 30 --quit-after 90 --resolution 1280x720
godot --headless --path . --export-release "Web" build/index.html   # the folder must exist
```
- `--write-movie` does not run in real time, so frames are exact. A `.png` name gives a sequence plus a WAV. A relative path is relative to the project.
- `--headless` uses a display driver that draws nothing and a dummy audio driver: no pictures. For pictures run without it (on Linux without a screen, under `xvfb-run`).
- Export needs the export templates of that exact version, and a preset in `export_presets.cfg` (ours).
- A web export can be played with `play_game` on its folder. If it was exported with threads, pass `isolate: true`.
- A script run with `--script` extends `SceneTree` or `MainLoop` (ours).

## What changed, and older code gets wrong
- 4.6: new projects use Jolt for 3D physics, and D3D12 on Windows. The default glow blend is Screen, much brighter; volumetric fog is brighter. `MeshInstance3D.skeleton` defaults to `NodePath("")`.
- 4.7: new projects stretch with `canvas_items` and `expand` (it was `disabled` and `keep`). Mouse and keyboard are no longer device `0`: use `InputEvent.DEVICE_ID_MOUSE` and `DEVICE_ID_KEYBOARD`.
- 4.8: full screen already has a shortcut, Alt+Enter, in `ui_toggle_fullscreen`: do not add another. A gamepad is ignored while the window has no focus, in new projects. C# needs .NET 10.
- Migration pages: docs.godotengine.org, "Upgrading to Godot 4.x", one per version.

## Testable by design (ours)
- Simulation in `_physics_process`, pictures in `_process`. Read input through actions (`Input.get_vector`, `is_action_just_pressed`), never raw keys.
- Seed your own `RandomNumberGenerator`; do not rely on the global one.
- A debug autoload, only in debug builds, can read `--` user arguments (`OS.get_cmdline_user_args()`), such as `-- --scene=boss --seed=1 --play=win`, feed `Input.action_press`, print the state as one line of JSON and quit with a code. That plays a level to its win and to its loss from the command line (unverified).
- Text scenes (`.tscn`) can be written by hand, but `uid` and `ext_resource` ids must match: run `--import` afterwards and read the errors.
