# Head detector

What Studio frames a dialog avatar with when an author (or an agent) asks for it: the "Auto-frame"
button beside a character's portrait framing, the Characters panel's "Auto-frame all dialog avatars",
the character editor after art is added, and the `character_avatars_autoframe` agent tool. The avatar
bake that runs on its own never uses it - that one keeps the silhouette heuristic in
`src/renderer/lib/utils/headCrop.ts`.

- Source: [nagadomi/lbpcascade_animeface](https://github.com/nagadomi/lbpcascade_animeface),
  `lbpcascade_animeface.xml`, MIT - see `LICENSE` here, which ships with Studio.
  sha256 of the file: `9376d30ac38db6bda2a68b88b3b76bbd7e6aa33af47f7f5c76bc88ca75f1ce30`.
- `src/renderer/lib/workspace/services/character/faceCascade.json` is that file's numbers, unchanged,
  as JSON: the features a classifier uses (`[x, y, cell width, cell height]`), and per stage its
  threshold and classifiers (`[feature, value if the pattern is in the set, value if not, ...the set
  as eight 32-bit words]`).
- `faceCascade.ts` beside it does the scan. It needs no inference runtime. The detector knows upright
  faces only, so a picture where none is found is looked at again turned by 18 and 34 degrees each way.
- It finds the face, brow to chin. `headDetection.ts` works out the head around it, reading its top off
  the sprite's outline.
- It does not find a face seen fully from the side or from behind. Those avatars keep the automatic crop.

## Replacing it

Read the metadata inside a model file, not only the page it is downloaded from. Models trained with
Ultralytics YOLO are offered under AGPL-3.0 or a commercial licence by Ultralytics, whatever licence the
page that hosts them names, so they are not used here.
