# Craft: criteria you can check

Sources: Gaffer on Games, the Celeste notes by Maddy Thorson, GDC talks, Sakurai, two studies of game feedback, portal rules, WCAG and Xbox guidelines. Numbers marked (ours) are starting points, not from a source.

## Time and control
- Fixed step with an accumulator; frame time capped at 0.25 s; interpolate when drawing. Test: same seed and same input give the same state at 30, 60 and 144 fps (ours).
- Coyote time and jump buffer: a jump still works just after leaving the edge, and one pressed just before landing fires on landing. About 80 to 120 ms (ours); test with `advanceTime`.
- Half gravity at the top of the jump while the button is held; nudge the player around a corner they barely hit.
- Diagonal movement is not faster; held keys are read every step, not once per event (ours).
- Camera follow that does not depend on the frame rate, for example `1 - exp(-k * dt)` (ours).
- Put the values that make the feel in one place, with names, so that the user can tune them.

## Feedback
- Tie it to success. In one study, feedback that depended on doing well improved motivation, and only amplifying everything reduced it. In another, with 3,018 players, both none and the maximum of juice did worse than a middle amount.
- Screen shake: a trauma value that decays, strength trauma squared, smooth noise, a maximum offset, applied to the camera only.
- Hit stop: a short pause on a strong hit, a boss or damage taken. The test is whether the player understands why they died.
- Every action answers within a frame or two: sound, motion or light (ours).

## First seconds and difficulty
- Players decide in the first 10 to 20 seconds: start playing at once, with the goal visible and the hint next to the obstacle that needs it.
- One new verb at a time. Easy at first, then up. Nobody dies in the tutorial.
- Retry at once, with no loading screen.

## Reading the screen
- Player, threats, goal and pickups differ in shape and brightness, not only in colour. Look at the picture in grey (ours).
- HUD under about 20 to 25% of the screen, centre free. Text contrast 4.5:1 or more.
- Composition and light problems show up early and survive later revisions: fix them in the first look pass, not at the end.
- Objects rest on the ground: measure the lowest point after rotation and scale.
- One light direction, one scale, one palette for all assets (ours).

## Animation
- Feet stay planted until the next step. Opposite arm and leg go forward: a public case shipped them on the same side. Weight reads through anticipation, contact and recovery (ours).
- Judge it alone, in a test scene, before judging it in the game. A reference video looked at frame by frame helps.

## Speed
- 60 fps is 16.7 ms. Measure p95, not only the mean. Look at draw calls, triangles and allocations per frame, then change one thing and measure again.

## Everyone can play
- Remap keys, separate volumes, settings kept between sessions, nothing told only by colour or only by sound.
- A switch for shake, sway and motion blur; sensitivity; field of view in 3D.
- At most 3 flashes per second, and none over about 20% of the screen.
