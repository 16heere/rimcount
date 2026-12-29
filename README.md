# RimCount

Counts basketball makes and misses from one phone. Video is analysed on the phone and never uploaded.
Proof of concept for IOT6000U (Queen Mary University of London).

## Run it

Needs Node 20 or later. There is nothing to install.

    npm start          # then open http://localhost:8080
    npm test           # 22 unit tests
    npm run sim        # rerun the simulation, writes sim/results.json

To use it on a phone, the page must be served over HTTPS, because browsers only allow the camera there.
GitHub Pages works: publish the contents of `app/`.

## What is where

| Folder | Contents |
|---|---|
| `app/` | The app. `core/` holds the logic, with no interface code |
| `app/model/` | The trained detector and its fingerprint |
| `training/` | Generates training images and trains the detector |
| `sim/` | 3D simulation of the make or miss rule |
| `eval/` | Labels, results and scripts for real footage |
| `tests/` | Unit tests, plus browser and security checks |

## Results

34 unseen real shots: 31 correct (91%, 95% range 77% to 97%), 0 not found, 0 false extras.
Only 5 of those shots were misses, so the false-make rate is barely tested. See `eval/test.json`.

## Test it on your own footage

1. Film from the side of the hoop on a tripod. Adults only, with consent.
2. Put the clip in `eval/clips/` (ignored by Git, so it is never published).
3. Watch it and add each shot to `eval/labels.json`: time in seconds, make or miss, and `"split": "test"`.
   Add the rim position and half-width in video pixels. Label before running anything.
4. `pip install playwright`, then `python3 eval/evaluate.py test`

Do not adjust settings to fix shots marked `test`. Use `tune` shots for that.

## Retrain

    pip install torch opencv-python scikit-image onnx
    cd training && python3 train.py --rounds 7 --out ball.onnx

Then copy the file to `app/model/` and update `sha256` in `manifest.json`, or the app will refuse to load it.

## What is kept while you film

The session is never recorded. For each shot, the square around the rim is held in memory for about two seconds
so the coach can check the call. It is cleared when the score is saved or the session is left.

## Known limits

- A shot the app never noticed has no replay, so count the total yourself when measuring accuracy.

- Makes that leave the net at an angle can be called misses (all 3 test errors).
- One camera cannot see depth. The net check helps, so hoops without nets are not supported.
- The browser policy does not cover WebRTC or page navigation.
- The consent step records what the coach confirms. It cannot verify it.

## AI use

Most of this code was written by Claude (Anthropic), an agentic AI coding tool, and is committed under that name.

## Credits

Real test clips are not included: [avishah3](https://github.com/avishah3/AI-Basketball-Shot-Detection-Tracker) and
[chonyy](https://github.com/chonyy/AI-basketball-analysis) (academic, non-commercial use). Screenshots and the demo use the latter, with the shooter blurred.
ONNX Runtime Web is MIT. The Oswald and Public Sans fonts are under the SIL Open Font License.
