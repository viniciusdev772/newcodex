# Proving that the game works, without a person

Two kinds of proof. State judges the mechanics: in SWE-Game, executable checks were right 92.6% of the time and a judge watching video 78.4%. Images judge the look. Use both.

## Hooks in a browser game
```js
window.render_game_to_text = () => JSON.stringify({ mode, player, enemies, score }); // say the origin and the axes
window.advanceTime = (ms) => { for (let i = Math.max(1, Math.round(ms / (1000 / 60))); i > 0; i--) update(1 / 60); render(); };
window.__ready = true; // after the first real frame, when the assets are in
```
Add `?seed=1&scene=boss`. A named scene shows a landing pad quickly, but it does not test the landing: also play the way there. Keep draw calls, triangles and queues in the state for performance work.

## play_game
It starts a new page each time, sends real key and mouse events, and returns images, state, errors and frame times. A run that wins:
```json
{ "path": "index.html", "steps": [
  { "do": "press", "keys": ["Enter"] },
  { "do": "bot", "ms": 30000, "code": "(() => { const s = JSON.parse(render_game_to_text()); if (s.mode !== 'play') return 'stop'; return s.player.x < s.goal.x ? ['ArrowRight'] : ['ArrowLeft']; })()" },
  { "do": "state" }, { "do": "shot", "name": "win" } ] }
```
Then a run that loses, restarts and plays on. The bot reads the state but touches only keys, so the win is one a player could get.
- Motion: `frames` 40 to 120 ms apart. Feet stay planted until the next step, nothing pops, the camera does not jump. Several still pictures found the same bugs as video in one test.
- Feel of a jump or a dash: `frames` with `advance: true` and 16 ms gives each exact step.
- Look: several camera angles, close and far, and two sizes, one of them a phone (`viewport` 390x844, `mobile: true`). A view that is good from one angle can hide repetition and overlap from another.
- Speed: `measure` before and after a change, with the counts beside it. Drawn by software, the numbers do not speak for the user's GPU.

## What generated games get wrong
Check these on purpose: restart after a win, a loss and a pause; keys held during the change of screen; window losing focus; score and labels that follow the state; levels that cannot be won (write a solver, or let the bot try: one puzzle had 7 of 15 impossible); an attack that wins by being held down; second player, controller swap and saves.

If a check fails, look at the check first. In one report 7 of 7 failures were mistakes in the tests. For a flicker, put the camera on both sides of the threshold, freeze motion and noise, compare two frames, and keep that test.

## Other engines
Commands are in the chapter of each engine. In all of them: a run without a window for the rules, with an exit code; one with rendering for the pictures; and a mode started from the command line that plays to the win and to the loss through input actions.

## A fresh player
You rate your own games too high: one tester measured 8.9 from the author against 7.5 from others. Give an `explore` agent the address of the game, the goal in one line and the controls, not your reasoning. Ask it to win, to lose and to break it, and to report the worst problem first with proof. Fix what it proves.

What stays for a person: whether it is fun, whether the controls feel right, sound, real devices and GPUs. Say so, and point to the values worth tuning.
