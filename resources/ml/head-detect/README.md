# Head detector

The model Studio frames a dialog avatar with when an author (or an agent) asks for it: the
"Auto-frame" button beside a character's portrait framing, the Characters panel's "Auto-frame all
dialog avatars", and the `character_avatars_autoframe` agent tool. The avatar bake that runs on its
own never loads it - that one keeps the silhouette heuristic in `src/renderer/lib/utils/headCrop.ts`.

- Source: [MewBaka/AnimeHeadDetector](https://github.com/MewBaka/AnimeHeadDetector), Apache-2.0.
  The model is a single-class YOLOX-Nano trained for NarraLeaf Studio from Megvii's Apache-2.0
  YOLOX code and COCO initialization, using the `deepghs/anime_head_detection` v1.0 + v2.0 COCO
  annotations. The dataset card identifies the dataset as MIT, but the underlying anime images may
  carry their own rights. See `LICENSE` and `NOTICE`.
- Input `images` float32 `[1, 3, 640, 640]`: RGB in 0-1, the picture letterboxed onto grey 114 and
  composited onto white where it is transparent. The graph internally converts RGB to BGR, scales
  to 0-255, resizes to the trained 416x416 model input, decodes the YOLOX anchors, and scales the
  boxes back into Studio's 640x640 input space.
- Output `output0` `[1, 5, 3549]`: centre x, centre y, width, height, then the head score, all in
  input pixels. There is no NMS; Studio selects the highest-scoring anchor. The threshold is 0.365,
  calibrated on the 3,528-image validation split (98.26% of head-containing images detected, 95.90%
  of detected top boxes at IoU >= 0.5, 17.97% false-positive rate on headless images). A
  conservative 0.55 threshold keeps 97.40% recall and reduces the headless false-positive rate to
  10.55%.
- Validation: AP50-95 0.669, AP50 0.895, AP75 0.766. The shipped graph is FP32 (3.55 MiB);
  dynamic UInt8 convolution quantization was tested and rejected because it caused box/score drift.
- Runs in the workspace window on onnxruntime-web's WebAssembly backend, single-threaded; the
  runtime files are served next to it at `app://windows/ml/` (see the main process's `mlAssets.ts`).
  The model inference was about 57 ms warm on an Apple M1 in the local onnxruntime-web 1.20.1 WASM
  test, with about 0.4 s one-time session load.

sha256 of `model.onnx`: `cd86e2304f10f9e84af3dd33af9a13a01e010b842d826f3844024e90721a17c7`
