# Art and sound

## Order
Grey boxes first. Then one asset at a time against the reference, inside the game, with its light. Not a whole room at once.

A strong reference matters more than long style words: people who used GPT-6.3 Astra report that it builds well and that its own taste is weaker. If the user gave none, make a concept image, one per situation that matters (menu, play, boss), and compare each build with it. Keep the prompts of the images in the project, to hold the style.

## Images
- `generate_image` makes textures, sprites, skies and concept art. It uses the user's image quota: one call per image that will be used.
- Texture for PBR: ask for flat, even light, "no shine or shadows", tileable. The shine belongs to the shader.
- Sprites: generate the whole strip in one image, never frame by frame, or the character changes. Then cut it, line up the feet and look at it moving.
- Do not animate by warping or morphing a generated image. Move real parts, or draw real frames.
- Icons and simple shapes: SVG or code.
- Pixel art (ours): one pixel size in the whole game, integer scale, nearest filter, and a HUD drawn in the same style.

## Models
Simple and mechanical: from code, in the engine or in Blender (`blender.md`). Organic characters are where generated geometry looks weakest: use a base the user has or an asset with a clear licence, then clean it. Check the size, the origin and the triangles after import.

## Sound
You cannot hear the result: say so, and ask the user to listen.
- With no files: synthesize in Web Audio (oscillator and noise, short envelopes) or in the engine.
- With files: only what the user has or a licence that allows it, such as CC0. Write the source of each in a credits file.
- One file per source, mono and dry for what has a place in the world. Seamless loops for ambience.
- Sound follows the state: engine pitch with speed, a low-pass filter under water, music that changes with danger.
- (ours) Vary pitch and volume a little in repeated sounds, limit how many play at once, separate music from effects, start only after the first input.
