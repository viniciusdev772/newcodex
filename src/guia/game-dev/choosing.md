# Choosing an engine

Follow what the user named or the project already has. Otherwise choose by who has to play it and how it will be checked, and say why in one line.

| The game | A good default | Why |
| --- | --- | --- |
| Quick to share, small to medium, 2D | Phaser, or plain canvas for something tiny | One link plays it; `play_game` can win and lose it here |
| Same, in 3D | three.js with `WebGLRenderer` | Same, and most public successes with GPT-6.3 Astra are this |
| Desktop or mobile, 2D or 3D, with editor scenes | Godot | Text scenes and scripts, a complete command line |
| Existing Unity project or team | Unity | Batch mode builds and tests |
| Photoreal, high-end 3D, an Unreal team | Unreal | Best look, slowest loop: keep the scope narrow |
| The user writes Rust or Python | Bevy, pygame-ce | API of Bevy breaks at each version |

What the evidence says (benchmarks from December 2026):
- Hy3DUniverse, 45 tasks: GPT-6.3 Astra came first overall, with Unreal 86.6, Blender 86.4 and three.js 71.6. Dynamic and interactive content was its weak point (70.4). So in three.js, spend the time on motion, light and composition, not only on rules.
- UniGameBench: 99% of generated games open, under 60% of the points pass. The failures are rules applied inconsistently, state badly restored on restart, and feedback that does not follow the state.
- Huge scopes in Unreal disappointed; a narrow brief (one track, three cars) worked in about 4 hours.

Before writing code for a new game, settle these in a few lines (a `PLAN.md` if it is big):
- The player's verb and the 30 seconds that must be fun.
- Goal, win, lose, restart, how difficulty grows.
- Controls for keyboard and mouse, touch and gamepad, if wanted.
- What can change at runtime: day cycle, breakable walls. It decides what can be baked.
- The visual target, as an image if possible.
- Milestones: grey boxes playable to the end, then feel, then art and sound, then polish.

Keep the simulation apart from the renderer: fixed step, plain data, named actions mapped to keys in one place. That is what makes a game testable, and what lets you change the renderer later.
