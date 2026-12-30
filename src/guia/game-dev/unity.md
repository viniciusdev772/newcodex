# Unity

Seen on 2026-12-29: 6.7 LTS (2026-12-09), last build 6000.7.1f1. `ProjectSettings/ProjectVersion.txt` has the version of the project; use that editor, because opening it in another upgrades the project.

## Command line
```
Unity -batchmode -nographics -projectPath . -executeMethod Build.Run -quit -logFile -
Unity -batchmode -projectPath . -runTests -testPlatform PlayMode -testResults results.xml -logFile -
Unity -batchmode -projectPath . -activeBuildProfile "Assets/.../Web.asset" -build out -quit -logFile -
```
- `-quit` is not accepted together with `-runTests`. Without `-testPlatform` it runs EditMode tests.
- Read the results XML: there is no common definition of the exit code of a test run.
- `-nographics` does not start the graphics card, so it cannot give pictures. For pictures run a PlayMode test without it (unverified).
- Only one editor can have the project open. If the user has it open, the command fails: ask them, do not close it (ours).
- A Web build folder can be played with `play_game`. Compressed builds (`.br`, `.gz`) are served with the right header; with threads, pass `isolate: true`.

## What changed, and older code gets wrong
- The Built-in Render Pipeline is deprecated since 6.5, supported until the end of 6.7 LTS: use URP in a new project.
- URP compatibility mode was removed in 6.4: a custom pass goes through the Render Graph.
- `GetInstanceID()` (int) gives way to `GetEntityId()`; an `EntityId` has 8 bytes since 6.5: do not store it in an int.
- `gameObject.rigidbody`, `.camera` and `AddComponent("Name")` were removed in 6.5: use `GetComponent<T>()` and `AddComponent<T>()`.
- Cinemachine 3 is part of the core, with an API that differs from 2. Dynamic batching was removed in 6.6.
- Desktop CoreCLR is still experimental.
- Upgrade guides: docs.unity.com, engine 6000.7, one page per version.

## Testable by design (ours)
- Rules in plain C# classes without `MonoBehaviour`, tested in EditMode. Movement and scenes in PlayMode.
- Movement in `FixedUpdate`, input read in `Update` or through Input System actions. Seed your own `System.Random`.
- Keep `.meta` files with their assets: a lost one breaks every reference to it. Move both together.
- Build scenes and prefabs from an editor script (`-executeMethod`) instead of writing `.unity` YAML by hand.
- With an MCP server for the Unity editor connected, prefer it to see the scene and the console.
