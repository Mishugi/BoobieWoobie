# Booboink

An experiment in jiggle physics for the browser. Shake or tilt your phone,
drag with the mouse, or use two fingers to move the two sides independently.
The fictional adult model wears a bikini.

[Try Booboink](https://boobo.ink)

A jiggle counts when a push makes the motion reverse. A boink counts when
the two sides collide. This version keeps both counts in the current tab
and resets them on reload. The hosted demo has shared counters.

## Run locally

From the project root, start a static server with Python 3.

```sh
python -m http.server 8000 --bind 127.0.0.1 --directory site
```

Open [localhost:8000](http://127.0.0.1:8000/) in a browser with WebGL 2.
The model and three.js are included. There is no package install or build step.

For phone testing on a trusted local network, run `python serve.py` with
OpenSSL installed. It creates a self-signed certificate in `out/` and prints
the HTTPS address to open on your phone. Motion input needs a secure context
and may require a tap to grant permission. Dragging also works without a sensor.

Tap Studio to cycle through Thermal, Mesh, X-ray, Liquid metal, Soap bubble,
Jelly, Stress map and Touch heat. Use the zoom buttons or the mouse wheel.
The speaker beside zoom turns on sound. A harder collision makes a louder
boink. Reloading mutes the page again. Try `?lite` on slower devices.

Studio starts with the Christmas outfit. The bell and clapper swing with
the phone and the center tie. Set `CHRISTMAS` to `false` in
[stage.js](site/js/stage.js) and reload to use the regular outfit.

## How it works

- [Input](site/js/input.js) turns motion events and drags into forces.
- [Physics](site/js/physics.js) drives the rig with damped springs. The two
  sides have slightly different frequencies so they drift out of sync.
- [Studio](site/js/look.js) shades the skin and fabric. [Looks](site/js/modes.js)
  switches shaders on the same rig.
- [Bell physics](site/js/christmas.js) detects clapper strikes. [Sound](site/js/sound.js)
  generates both effects in the browser with Web Audio.
- [Model scripts](model/booboink/) generate the shape, fabric and rig in Blender.

## Rebuild the model

With Blender 5.1 on your path, run this from the project root.

```sh
blender -b --factory-startup -P model/build.py -- --no-render
```

This replaces `site/booboink.glb` and saves `out/booboink.blend`. Omit
`--no-render` to also render stills in `out/`.

## License

[MIT](LICENSE). The bundled three.js 0.170.0 files retain their
[MIT license](site/vendor/three/LICENSE).
