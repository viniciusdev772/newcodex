# Bevy and pygame-ce

## Bevy
Seen on 2026-12-29: 0.20 (2026-10-08). The API changes at every version, so most code you remember is for another one. Pin the version in `Cargo.toml`, then read the migration guide (bevy.org/learn/migration-guides) and the examples of that exact tag before writing.

- 0.20: `Sprite` uses `Mesh2d` with `SpriteMaterial`; `ui::widgets::Button` and `Interaction` are deprecated; `bevy_shape` and `bevy_curve` left `bevy_math`; `NextState::set_if_neq` became `set_if_different`; `TextFont` defaults to `Rem(1.)`.
- First build takes minutes (ours). For development: `opt-level = 1` for your code, 3 for dependencies, and the `dynamic_linking` feature.
- (ours) Rules in systems in `FixedUpdate`, tested with an `App` that has `MinimalPlugins`, `app.update()` in a loop and input inserted as a resource.
- A picture: the `Screenshot` component is simpler than the `headless_renderer` example. The feature `bevy_ci_testing` runs scripted frames and exits.

## pygame-ce
Seen on 2026-12-29: 2.5.9 (2026-12-23), the maintained fork. Never install it together with `pygame`: both use the same module name.

- No window: set `SDL_VIDEODRIVER=dummy` and `SDL_AUDIODRIVER=dummy` in the environment before the import. Pictures still work with `pygame.image.save(screen, "f.png")`; OpenGL does not work on the dummy driver.
- Post events with `pygame.event.post` to play it from a test. `pygame.key.get_pressed()` does not see them, so read input through your own set of actions, fed by events.
- (ours) Fixed step with an accumulator over `clock.tick(60)`; `convert()` or `convert_alpha()` on every loaded surface.
- (ours) Structure: `update(actions, dt)` and `draw(screen)` as separate functions, and a `main()` that only joins them. A test then imports the game and plays it.
