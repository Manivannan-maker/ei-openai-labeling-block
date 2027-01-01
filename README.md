# OpenAI Egg Labeler: AI labeling block for Edge Impulse

![Egg crack detection with OpenAI + Edge Impulse on Arduino UNO Q](https://hackster.imgix.net/uploads/attachments/2047000/egg-crack-cover_NoFy8rw2Fm.gif)

A custom [AI labeling block](https://docs.edgeimpulse.com/studio/organizations/custom-blocks/custom-ai-labeling-blocks) for [Edge Impulse](https://edgeimpulse.com) that suggests **Cracked** and **Intact** bounding boxes on real egg photos using an OpenAI vision model. You run it from **Data acquisition → AI labeling** in Studio, check the suggested boxes, and fix any mistakes. That is much faster than drawing every box by hand.

This is **Project B** of a two-project comparison:

| | Project A: synthetic data | Project B: AI-assisted labeling (this repo) |
|---|---|---|
| Problem it solves | Not enough cracked eggs to photograph | Too slow to draw boxes by hand |
| Data | Photos of intact eggs | Real farm photos (cracked and intact) |
| OpenAI role | GPT Image **paints** cracks | GPT vision **suggests** boxes |
| Edge Impulse block | Custom synthetic data block | Custom AI labeling block |
| Repo | [ei-openai-synthetic-eggs](https://github.com/Manivannan-maker/ei-openai-synthetic-eggs) | this repo |

- 📖 **Write-up:** [Egg crack detection with a synthetic data generator (Hackster)](https://www.hackster.io/manivannan/egg-crack-detection-with-a-synthetic-data-generator-522f7c), Part 2
- 🎥 **Full video walkthrough:** https://youtu.be/FNx1r-5cZp4
- 🎬 **60-second demo:** https://youtube.com/shorts/zwLojTGLnpQ

## Contents

- [Where this block fits in Edge Impulse](#where-this-block-fits-in-edge-impulse)
- [How it works](#how-it-works)
- [How Edge Impulse runs the block](#how-edge-impulse-runs-the-block)
- [Parameters](#parameters)
- [Run it locally](#run-it-locally)
- [Build and test the Docker image](#build-and-test-the-docker-image)
- [Deploy to Edge Impulse](#deploy-to-edge-impulse)
- [Label your data in Edge Impulse Studio](#label-your-data-in-edge-impulse-studio)
- [Train and test the model](#train-and-test-the-model)
- [Deploy to the Arduino UNO Q](#deploy-to-the-arduino-uno-q)
- [Results: Project A vs Project B](#results-project-a-vs-project-b)
- [Project files](#project-files)
- [Troubleshooting](#troubleshooting)
- [Edge Impulse resources](#edge-impulse-resources)

## Where this block fits in Edge Impulse

Labeling is usually the slowest step of an object detection project. This block takes most of the work out of it, and everything after that is the normal Edge Impulse workflow.

```mermaid
flowchart LR
    A[Real farm photos<br/>cracked + intact] -->|Upload data| B[Edge Impulse project<br/>unlabeled samples]
    B --> C[AI labeling block<br/>OpenAI GPT vision]
    C -->|Label preview data| D[Suggested boxes]
    D -->|review + fix| E[Labeled dataset<br/>Cracked / Intact]
    E --> F[Impulse design<br/>320x320 RGB + Object detection]
    F --> G[Train<br/>MobileNetV2 SSD FPN-Lite]
    G --> H[Model testing]
    H --> I[Deployment<br/>Arduino UNO Q .eim]
```

| Edge Impulse step | What you do | Section |
|---|---|---|
| Organization → Custom blocks | Publish this block once | [Deploy to Edge Impulse](#deploy-to-edge-impulse) |
| Data acquisition → Upload data | Upload real photos, unlabeled | [Label your data](#label-your-data-in-edge-impulse-studio) |
| Data acquisition → AI labeling | Preview, then run the block | [Label your data](#label-your-data-in-edge-impulse-studio) |
| Data acquisition / Labeling queue | Review and correct the boxes | [Label your data](#label-your-data-in-edge-impulse-studio) |
| Impulse design → Object detection | Train the model | [Train and test](#train-and-test-the-model) |
| Deployment | Build for the Arduino UNO Q | [Deploy to UNO Q](#deploy-to-the-arduino-uno-q) |

> **Requirement:** custom blocks are an Edge Impulse **organization** feature (Enterprise plan). The project must use **bounding boxes (object detection)**, because the block's `operatesOn` is `images_object_detection`.

## How it works

The block diagram is in [Step B2 of the write-up](https://www.hackster.io/manivannan/egg-crack-detection-with-a-synthetic-data-generator-522f7c).

When you run a label action in Studio, the work happens in three places:

1. **Edge Impulse Studio:** you upload the photos and set up the label action: vision model, label names, extra guidance and the OpenAI key (stored as an organization secret).
2. **The custom block (a Docker container):** Edge Impulse starts it with a list of sample IDs (`ids.json`). Your form fields arrive as `--flags` and the API keys as environment variables. For each sample, the block downloads the image through the Edge Impulse API.
3. **OpenAI:** the image goes to a GPT vision model (default `gpt-5.4`) with a prompt and your extra guidance. The model replies with JSON: one box per egg, and whether its shell is cracked.

The block then cleans up the answer:

- drops eggs cut off by the photo edge (unless **Cut-off eggs** is set to label them; a large egg filling most of a close-up is always labeled);
- applies the **Existing boxes** rule: replace them, keep them and add only missing eggs, or skip the sample;
- maps the result to your exact label names (`Cracked` / `Intact`).

Then it writes the boxes back:

- **Label preview data:** the boxes are only **proposed** and shown as suggestions, so nothing in your dataset changes until you approve it.
- **Full run:** the boxes are saved on the samples.

> Each sample is **one paid OpenAI call**. Always preview first.

## How Edge Impulse runs the block

This block follows the [custom AI labeling block interface](https://docs.edgeimpulse.com/studio/organizations/custom-blocks/custom-ai-labeling-blocks):

| Piece | How this block uses it |
|---|---|
| **`parameters.json`** | Declares the block as `"type": "ai-action"` with `"operatesOn": ["images_object_detection"]`, and lists the form fields shown in Studio. See the [parameters.json reference](https://docs.edgeimpulse.com/tools/specifications/files/parameters-json). |
| **`--data-ids-file ids.json`** | Always passed. Lists the integer IDs of the samples to label, for example `{ "ids": [1440653288, 1440653283] }`. |
| **`--propose-actions <job-id>`** | Passed only when you click **Label preview data**. The block then stages the boxes as proposed changes for that job instead of saving them. |
| **Form fields → command-line flags** | Each field's `param` is passed as `--param value`, for example `--vision-model gpt-5.4 --existing-boxes skip`. |
| **Secret parameter** | The OpenAI key has `"type": "secret"`, so Studio stores it encrypted and never shows it again. |
| **Environment variables** | Edge Impulse sets `EI_PROJECT_API_KEY`, `EI_API_KEY`, `EI_API_ENDPOINT`, `EI_INGESTION_HOST`, `EI_ORGANIZATION_ID` and `EI_PROJECT_ID`, so the block can read images and write boxes in the project it was started from. |

## Parameters

These are the fields shown in Studio, from `parameters.json`:

| Field in Studio | `param` | Type | Default | What it does |
|---|---|---|---|---|
| OpenAI API key | `OPENAI_API_KEY` | secret | | Your OpenAI key, stored encrypted |
| Vision model | `vision-model` | string | `gpt-5.4` | Model that finds the eggs and checks each shell for cracks. One paid call per sample. |
| Cracked label | `label-cracked` | string | `Cracked` | Must match the labels in your other data exactly |
| Intact label | `label-intact` | string | `Intact` | Must match the labels in your other data exactly |
| Existing boxes | `existing-boxes` | select | `replace` | `replace` them, `keep` them and only add eggs they miss, or `skip` samples that already have boxes |
| Cut-off eggs | `partial-eggs` | select | `skip` | `skip` eggs cut off by the photo edge, or `label` them too |
| Extra guidance | `hint` | string, multi-line, optional | empty | Extra instructions for the vision model |

## Run it locally

Requires Node.js 20 or newer.

```bash
git clone https://github.com/Manivannan-maker/ei-openai-labeling-block.git
cd ei-openai-labeling-block
npm install
```

Create a `.env` file (it is ignored by Git and Docker):

```
OPENAI_API_KEY=sk-...
EI_PROJECT_API_KEY=ei_...
```

Get the project API key in Studio under **Dashboard → Keys**.

Pick two or three sample IDs from **Data acquisition** (click a sample; the ID is in the URL) and put them in `ids.json`:

```json
{ "ids": [1440653288, 1440653283] }
```

Label them (the boxes are saved to your project):

```bash
node --env-file=.env index.js \
  --data-ids-file ids.json \
  --vision-model gpt-5.4 \
  --label-cracked Cracked --label-intact Intact \
  --existing-boxes replace --partial-eggs skip
```

Open the samples in Studio and check the boxes.

## Build and test the Docker image

Edge Impulse runs the block as a Docker container. The Edge Impulse CLI's `blocks runner` does **not** support AI labeling blocks, so test the container directly:

```bash
docker build --platform linux/amd64 -t ei-openai-labeling-block .
```

Check that no keys are inside the image (`.env` must not appear):

```bash
docker run --rm --entrypoint ls ei-openai-labeling-block -a /app
```

Run it with your keys passed in at run time:

```bash
docker run --rm --env-file .env \
  -v "$PWD/ids.json:/app/ids.json" \
  ei-openai-labeling-block \
  --data-ids-file ids.json \
  --vision-model gpt-5.4 \
  --label-cracked Cracked --label-intact Intact \
  --existing-boxes skip --partial-eggs skip
```

## Deploy to Edge Impulse

### Option A: your own Docker image (Docker Hub)

```bash
docker build --platform linux/amd64 -t <your-dockerhub-user>/ei-openai-labeling-block:1.0 .
docker login
docker push <your-dockerhub-user>/ei-openai-labeling-block:1.0
```

- `--platform linux/amd64` matters on Apple Silicon Macs, which build ARM images by default.
- Make the Docker Hub repository **public** so Edge Impulse can pull it.
- Use a new tag for every change (`1.0`, `1.1`, …) so you always know which version Studio runs.

Then in Studio:

1. Open your organization → **Custom blocks → AI labeling → + Add new AI labeling block**.
2. Enter the name, a description and the **Docker container** `<your-dockerhub-user>/ei-openai-labeling-block:1.0`, and set it to operate on **object detection** images.
3. In **Parameters**, paste **only the `parameters` array** from `parameters.json`, from `[` to the closing `]`.
4. Add your OpenAI key as an organization secret named `OPENAI_API_KEY` (**manage secrets**). The block form then shows *Using secret OPENAI_API_KEY*.
5. Click **Update AI labeling block**, then reopen the block and check that the Parameters field is still filled.

> ⚠️ **Parameters field gotcha:** if you paste the *whole* `parameters.json` (with `version`, `type` and `info`), Studio saves without an error but the field comes back empty. Paste only the array, with straight quotes (`"`). Copying through Notes or Word on a Mac can turn them into curly quotes (`“ ”`), which also breaks it.

### Option B: Edge Impulse CLI (Edge Impulse builds the image)

```bash
npm install -g edge-impulse-cli
edge-impulse-blocks init
edge-impulse-blocks push
```

`init` asks you to log in and choose your organization; `push` builds the image in Edge Impulse from the `Dockerfile` and reads `parameters.json` directly. Move `.env` out of the folder before pushing.

## Label your data in Edge Impulse Studio

1. Create a project, for example **Egg Crack Detection - Farm Images**. In **Dashboard → Project info**, set the labeling method to **Bounding boxes (object detection)** and the target to **Arduino UNO Q**.
2. Take real photos of eggs (cracked, broken and intact, mostly one egg per photo in a tray cup) and upload them in **Data acquisition → Add data → Upload data**, with **Automatically split between training and testing**, without labels. This project uses **80 real photos**.
3. Open **Data acquisition → AI labeling → + Add new label action** and choose **Open AI Egg Label Block** as Step 1.
4. Set the parameters:

| Field | Value |
|---|---|
| Vision model | `gpt-5.4` |
| Cracked / Intact label | `Cracked` / `Intact` (must match your other projects exactly) |
| Existing boxes | **Replace them**, or **Skip** to protect labels you already trust and save API calls |
| Cut-off eggs | **Skip them** |
| Extra guidance | see below |

Extra guidance used in this project:

```
Red or blue ink stamps, printed codes and speckles on the shell are NOT cracks.
A crack is a thin, irregular dark or light line in the shell, sometimes very faint.
Look closely for fine hairline cracks before calling an egg intact.
Ignore the cardboard tray; label only the egg.
```

5. Set **Run AI labeling on** (for example **All data**), then click **Label preview data** and check the suggestions.

Screenshots of the setup and preview are in [Step B5 of the write-up](https://www.hackster.io/manivannan/egg-crack-detection-with-a-synthetic-data-generator-522f7c).

In the preview, the model boxed broken shells as **Cracked** (IMG_0673, IMG_0687, IMG_0657) and a clean brown egg as **Intact** (IMG_0649). The boxes fit the egg closely, and the ink stamps were not mistaken for cracks.

6. When the preview looks right, run the action on all the data.
7. **Review the labels.** AI labels are suggestions, not ground truth. In **Data acquisition** or the **Labeling queue**, fix any wrong class (very faint hairline cracks are the easiest to miss), adjust boxes that cut off part of the egg, and delete unusable photos. Reviewing ready-made boxes is far quicker than drawing 80 boxes by hand.

## Train and test the model

Project B uses **the same impulse as Project A**, so the two can be compared fairly:

| Block | Setting |
|---|---|
| Image data | 320 × 320, resize mode **Fit shortest axis** |
| Processing block | **Image**, colour depth **RGB** |
| Learning block | **Object Detection (Images)**, 2 classes |
| Model | MobileNetV2 SSD FPN-Lite 320×320 |
| Training | CPU, 100 cycles, learning rate 0.05 |

Training screenshots are in [Step B7 of the write-up](https://www.hackster.io/manivannan/egg-crack-detection-with-a-synthetic-data-generator-522f7c).

On the validation set, the quantized (int8) model reached **mAP@50 = 0.70**. The validation set is small (20% of the training data), so these numbers move between runs; turning **Data augmentation** on makes them steadier.

**Model testing** (unoptimized float32 model):

| Metric | Value |
|---|---|
| mAP@50 | 0.76 |
| mAP (IoU 0.50–0.95) | 0.58 |
| mAP@75 | 0.64 |
| Recall (max 100 detections) | 0.73 |
| Precision score (legacy) | 71.0% |
| Accuracy (legacy) | 73.33% |
| Real cracked eggs detected | 8 of 11 |

Model testing screenshots are in [Step B8 of the write-up](https://www.hackster.io/manivannan/egg-crack-detection-with-a-synthetic-data-generator-522f7c).

Most test samples are classified correctly with 80–100% precision. The weakest result was IMG_0700, a cracked egg scored at only 30%; open it with **⋮ → Show classification** to see whether the crack is very faint or the label needs fixing.

## Deploy to the Arduino UNO Q

Deployment is the same as Project A:

1. In **Deployment**, choose the **Arduino UNO Q** target and click **Build**. Studio estimates about **327 ms per frame for float32** and 550 ms for int8 on the UNO Q, so float32 is the faster choice there.
2. Use the **Egg Crack Monitor** Arduino App Lab app from [ei-openai-synthetic-eggs/App-Brick-arduinoQ](https://github.com/Manivannan-maker/ei-openai-synthetic-eggs/tree/main/App-Brick-arduinoQ): put the `.eim` in its `Eim_Model` folder as `egg-crack.eim`, zip it again and import it in App Lab.
3. Run the app and open `http://<board-ip>:7000` for the live camera view, cracked-egg alerts and egg counters.

Hardware connections (Arduino UNO Q, USB-C hub, webcam, power supply):

![Egg Crack Monitor system schematic](https://hackster.imgix.net/uploads/attachments/2046997/egg-crack-monitor-schematic_TVcnzuZ4JW.svg)

## Results: Project A vs Project B

The full comparison, with charts and tables, is in [Part 3 of the write-up](https://www.hackster.io/manivannan/egg-crack-detection-with-a-synthetic-data-generator-522f7c).

- **Project B is slightly ahead on the main test metrics:** mAP@50 0.76 vs 0.72, precision 71.0% vs 68.3% and recall 0.73 vs 0.70. It learned from real cracks, so it handles real damage (thick lines, dents, missing shell) a little better.
- **Project A draws tighter boxes:** mAP@75 0.71 vs 0.64, because its labels come straight from the generator.
- **Overall mAP is almost identical** (0.59 vs 0.58). The two test sets differ in size, so treat the comparison as an indication.

**When to use this block:** you already have plenty of real photos, the real defects look different from clean hairline cracks, the model has to match a specific camera and lighting, and labeling time (not data) is your bottleneck. The strongest setup combines both: start with synthetic data, deploy, collect the real images the model gets wrong, label them with this block, and retrain.

## Project files

> Check these names against the repository and adjust them if yours differ.

| File | Purpose |
|---|---|
| `index.js` | Entry point: reads `--data-ids-file` and the form fields, fetches each image, calls OpenAI, filters the boxes and writes them (proposed in preview, saved in a full run). |
| `parameters.json` | Block definition: `"type": "ai-action"`, `operatesOn`, and the form fields shown in Studio. |
| `package.json`, `package-lock.json` | Node.js project and exact dependency versions. |
| `Dockerfile` | Container image for the block (`node:20`, `npm install`, `ENTRYPOINT ["node", "index.js"]`). |
| `.dockerignore`, `.gitignore` | Keep `.env`, `node_modules`, `output` and `.git` out of the image and the repo. |

## Troubleshooting

| Problem | Fix |
|---|---|
| Parameters field is empty after saving the block | Paste only the `parameters` array, not the whole file, and use straight quotes |
| The block doesn't appear in AI labeling | The project must use bounding boxes (object detection) |
| Job fails straight away with `exec format error` | The image was built for ARM. Rebuild with `--platform linux/amd64` and push a new tag |
| *pull access denied* / *image not found* | Make the Docker Hub repository public and check the `user/image:tag` |
| `401` / *Incorrect API key* from OpenAI | Check the `OPENAI_API_KEY` organization secret |
| *Model not found* | Check the **Vision model** ID and that your OpenAI account has access to it |
| Labels appear as `cracked` vs `Cracked` | Labels are case-sensitive. Match **Cracked label / Intact label** to your existing data |
| Ink stamps labeled as cracks, or faint cracks missed | Add rules to **Extra guidance** and run **Label preview data** again |
| Good existing labels were overwritten | Use **Existing boxes → Skip** (or **Keep**) instead of **Replace** |

## Cost

Each labeled sample is **one OpenAI vision call**. Filter the samples you run on, always use **Label preview data** first, and use **Existing boxes → Skip** to avoid paying twice for samples that are already labeled.

## Edge Impulse resources

- [Custom AI labeling blocks](https://docs.edgeimpulse.com/studio/organizations/custom-blocks/custom-ai-labeling-blocks)
- [Custom blocks overview](https://docs.edgeimpulse.com/studio/organizations/custom-blocks)
- [`parameters.json` reference](https://docs.edgeimpulse.com/tools/specifications/files/parameters-json)
- [Edge Impulse CLI](https://docs.edgeimpulse.com/tools/clis/edge-impulse-cli)
- [Running Edge Impulse models in Arduino App Lab](https://docs.edgeimpulse.com/hardware/deployments/run-arduino-app-lab)
- Companion project: [ei-openai-synthetic-eggs](https://github.com/Manivannan-maker/ei-openai-synthetic-eggs) (synthetic data block)
