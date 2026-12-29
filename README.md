# OpenAI Egg Labeler: an Edge Impulse AI labelling block

A custom **AI labelling block** for [Edge Impulse](https://edgeimpulse.com) that suggests **Cracked** and **Intact** bounding boxes on real egg photos using an OpenAI vision model. You run it from **Data acquisition → AI labeling** in Studio, review the suggested boxes, and fix any mistakes. That is much faster than drawing every box by hand.

It is the labelling half of a two-project comparison:

- **Project A, synthetic data:** [ei-openai-synthetic-eggs](https://github.com/Manivannan-maker/ei-openai-synthetic-eggs) paints cracks onto intact eggs and labels them automatically.
- **Project B, AI-assisted labelling (this repo):** labels *real* farm photos with OpenAI, so a person only reviews the boxes.

Write-up: [Egg crack detection with a synthetic data generator (Hackster)](https://www.hackster.io/manivannan/egg-crack-detection-with-a-synthetic-data-generator-522f7c)

---

## Contents

1. [How it works](#1-how-it-works)
2. [Requirements](#2-requirements)
3. [Project structure](#3-project-structure)
4. [Block parameters](#4-block-parameters)
5. [Get the code](#5-get-the-code)
6. [Run it locally with Node.js](#6-run-it-locally-with-nodejs)
7. [Build and test the Docker image](#7-build-and-test-the-docker-image)
8. [Push the image to Docker Hub](#8-push-the-image-to-docker-hub)
9. [Create the block in Edge Impulse Studio](#9-create-the-block-in-edge-impulse-studio)
10. [Label your data in Studio](#10-label-your-data-in-studio)
11. [Updating the block](#11-updating-the-block)
12. [Troubleshooting](#12-troubleshooting)

---

## 1. How it works

```
Real egg photos in your Edge Impulse project
        │
        ▼
Edge Impulse starts the block with a list of sample IDs (ids.json)
        │
        ▼
For each sample:  download image → OpenAI vision model → boxes + Cracked/Intact
        │
        ├── Preview mode ("Label preview data")  → boxes shown as suggestions
        └── Full run                             → boxes saved on the samples
        │
        ▼
You review and correct the boxes in Studio, then train as usual
```

For every sample, the block:

1. **Gets the image** from your project through the Edge Impulse API.
2. **Asks the OpenAI vision model** (default `gpt-5.4`) to find every egg and decide if its shell is cracked. Ink stamps, speckles and dirt should not count as cracks. You can add your own rules in **Extra guidance**.
3. **Handles existing boxes:** replace them, keep them and add only missing eggs, or skip the sample.
4. **Skips cut-off eggs** at the photo edge, unless you choose to label them. A large egg filling most of a close-up is always labelled.
5. **Writes the boxes:**
   - In **preview mode** (Studio passes `--propose-actions <job-id>`), the boxes are *proposed*, so you can check them before anything changes.
   - In a **full run**, they are saved straight onto the samples.

> One paid OpenAI call is made per sample. Always run **Label preview data** first.

---

## 2. Requirements

| What | Why |
|---|---|
| Edge Impulse **organisation** (Enterprise) | Custom AI labelling blocks are an organisation feature |
| An **object detection** project | The block's `operatesOn` is `images_object_detection` |
| **OpenAI API key** with access to the vision model | Does the labelling |
| **Node.js 20+** | Local runs |
| **Docker Desktop** | Builds the image Edge Impulse runs |
| **Docker Hub** account | Hosts the image that Studio pulls |
| **Git** | Gets the code |

---

## 3. Project structure

> Check these names against your repository and adjust them if yours differ.

```
ei-openai-labeling-block/
├── index.js            Entry point: reads --flags, loops over the sample IDs, calls OpenAI, writes boxes
├── parameters.json     Block definition: type "ai-action", name, and the form fields shown in Studio
├── package.json        Node.js project and dependencies
├── package-lock.json   Exact dependency versions (commit it, never edit by hand)
├── Dockerfile          Builds the container (node:20, npm install, ENTRYPOINT node index.js)
├── .dockerignore       Keeps .env, node_modules, output and .git out of the image
├── .gitignore          Keeps .env, node_modules and output out of Git
├── .env                Your keys for local runs only (never committed, never in the image)
└── README.md
```

**Keep your keys safe:** API keys never go in `parameters.json`, the code, a commit or the Docker image. In Studio, the OpenAI key is a **secret**. Locally, it lives only in `.env`.

---

## 4. Block parameters

These are the fields shown in Studio. Each `param` is passed to `index.js` as `--param value`, except the secret, which arrives as an environment variable.

| Field in Studio | `param` | Type | Default | What it does |
|---|---|---|---|---|
| OpenAI API key | `OPENAI_API_KEY` | secret | – | Your OpenAI key, stored encrypted |
| Vision model | `vision-model` | string | `gpt-5.4` | Model that finds the eggs and checks for cracks |
| Cracked label | `label-cracked` | string | `Cracked` | Must match your other data exactly |
| Intact label | `label-intact` | string | `Intact` | Must match your other data exactly |
| Existing boxes | `existing-boxes` | select | `replace` | `replace`, `keep` (only add missing eggs), or `skip` samples that already have boxes |
| Cut-off eggs | `partial-eggs` | select | `skip` | `skip` or `label` eggs cut off by the photo edge |
| Extra guidance | `hint` | string, multi-line, optional | empty | Extra instructions for the model |

Edge Impulse also passes these to every AI labelling block:

| Passed by Edge Impulse | Meaning |
|---|---|
| `--data-ids-file ids.json` | The sample IDs to label: `{ "ids": [123, 456] }` |
| `--propose-actions <job-id>` | Only in preview mode: propose boxes instead of saving them |
| `EI_PROJECT_API_KEY`, `EI_API_ENDPOINT`, `EI_PROJECT_ID`, … | Environment variables for calling the Edge Impulse API |

---

## 5. Get the code

```bash
git clone https://github.com/Manivannan-maker/ei-openai-labeling-block.git
cd ei-openai-labeling-block
npm install
```

Create a `.env` file in the project folder. It is ignored by Git and Docker:

```
OPENAI_API_KEY=sk-...
EI_PROJECT_API_KEY=ei_...
```

Get the project API key in Studio under **Dashboard → Keys**.

Check that `.env` will not be committed. It must **not** appear in this list:

```bash
git status --short
```

---

## 6. Run it locally with Node.js

**1. Find some sample IDs.** In Studio, open **Data acquisition** and click a sample. Its ID is in the URL and the sample details. Put two or three IDs in `ids.json`:

```json
{ "ids": [1440653288, 1440653283] }
```

**2. Preview run (nothing is saved).** This uses a made-up job ID so the boxes are only proposed:

```bash
node --env-file=.env index.js \
  --data-ids-file ids.json \
  --propose-actions 1 \
  --vision-model gpt-5.4 \
  --label-cracked Cracked --label-intact Intact \
  --existing-boxes skip --partial-eggs skip
```

> If your `index.js` needs a real job ID for proposed changes, skip this step and use **Label preview data** in Studio (step 10).

**3. Real run on those samples.** The boxes are saved to your project:

```bash
node --env-file=.env index.js \
  --data-ids-file ids.json \
  --vision-model gpt-5.4 \
  --label-cracked Cracked --label-intact Intact \
  --existing-boxes replace --partial-eggs skip
```

Open the samples in Studio and check the boxes.

---

## 7. Build and test the Docker image

Edge Impulse runs the block as a Docker container. Building and running the same container on your machine catches problems before Studio does. The Edge Impulse CLI's `blocks runner` does **not** support AI labelling blocks, so you test with Docker directly.

**Build:**

```bash
docker build --platform linux/amd64 -t ei-openai-labeling-block .
```

`--platform linux/amd64` builds for the Linux servers Edge Impulse uses. On Apple Silicon Macs the default would be ARM, which fails in Studio.

**Check that no keys are inside the image.** `.env` must not appear:

```bash
docker run --rm --entrypoint ls ei-openai-labeling-block -a /app
```

**Run it.** `--env-file` passes your keys at run time without putting them in the image, and `-v` mounts your `ids.json`:

```bash
docker run --rm --env-file .env \
  -v "$PWD/ids.json:/app/ids.json" \
  ei-openai-labeling-block \
  --data-ids-file ids.json \
  --vision-model gpt-5.4 \
  --label-cracked Cracked --label-intact Intact \
  --existing-boxes skip --partial-eggs skip
```

Useful commands:

| Command | What it does |
|---|---|
| `docker images` | Lists the images you have built |
| `docker build --no-cache --platform linux/amd64 -t ei-openai-labeling-block .` | Rebuilds from scratch, e.g. after changing dependencies |
| `docker rmi ei-openai-labeling-block` | Deletes the local image |

---

## 8. Push the image to Docker Hub

Studio pulls the block's image from Docker Hub.

```bash
docker login
docker tag ei-openai-labeling-block <your-dockerhub-user>/ei-openai-labeling-block:1.0
docker push <your-dockerhub-user>/ei-openai-labeling-block:1.0
```

- Make the Docker Hub repository **public** so Edge Impulse can pull it.
- Use a **new tag for every change** (`1.0`, `1.1`, …) so you always know which version Studio runs.

> **Alternative:** instead of Docker Hub, run `edge-impulse-blocks init` and then `edge-impulse-blocks push` from this folder. Edge Impulse then builds the image in the cloud from your `Dockerfile` and reads `parameters.json` directly.

---

## 9. Create the block in Edge Impulse Studio

1. Open your **organisation** in Studio, then **Custom blocks → AI labeling → + Add new AI labeling block**.
2. Fill in the form:
   - **Name:** `OpenAI Egg Labeler`
   - **Description:** `Suggests bounding boxes for cracked and intact eggs on real photos using an OpenAI vision model. Review and correct them in Studio.`
   - **Docker container:** `<your-dockerhub-user>/ei-openai-labeling-block:1.0`
   - **Operates on:** object detection (images)
   - **Parameters:** paste **only the `parameters` array** from `parameters.json`, from the `[` to the matching `]`.
3. Click **Update AI labeling block**, then **reopen the block** and check that the Parameters field is still filled.

> ⚠️ **Parameters field gotcha:** if you paste the **whole** `parameters.json` (with `version`, `type` and `info`), Studio saves without an error but the field comes back **empty**. Paste only the array. Also use straight quotes (`"`): copying through Notes or Word on a Mac can turn them into curly quotes (`“ ”`), which also breaks it.

4. Add your OpenAI key as an **organisation secret** named `OPENAI_API_KEY` (**Custom blocks → manage secrets**). The block form then shows *Using secret OPENAI_API_KEY*.

---

## 10. Label your data in Studio

1. In your object detection project, upload real photos under **Data acquisition → Add data → Upload data**.
2. Open **Data acquisition → AI labeling → + Add new label action**.
3. Choose **OpenAI Egg Labeler** as Step 1 and set the parameters:

   | Field | Suggested value |
   |---|---|
   | Vision model | `gpt-5.4` |
   | Cracked label / Intact label | `Cracked` / `Intact` (same as your other data) |
   | Existing boxes | **Skip samples that already have boxes**, to protect labels you already trust and save API calls |
   | Cut-off eggs | **Skip them** |
   | Extra guidance | see below |

   Example **Extra guidance**:

   ```
   Red or blue ink stamps, printed codes and speckles on the shell are NOT cracks.
   A crack is a thin, irregular dark or light line in the shell, sometimes very faint.
   Look closely for fine hairline cracks before calling an egg intact.
   Ignore the cardboard tray; label only the egg.
   ```

4. Under **Run AI labeling on**, choose which samples to label, e.g. only unlabelled data.
5. Click **Label preview data**. The block runs on the preview samples only and shows the **suggested labels** under each image.
6. If the suggestions look right, run the action on all selected data.
7. **Review every sample** in **Data acquisition** or the **Labeling queue**. Fix wrong boxes and delete bad photos. The model's boxes are suggestions, not ground truth.
8. Continue as normal: **Create impulse → Generate features → Object detection → Model testing → Deployment**.

---

## 11. Updating the block

| You changed… | Do this |
|---|---|
| The code (`index.js` etc.) | Test locally (step 6 or 7), build and push a **new tag** (e.g. `:1.1`), then edit the block in Studio and change **Docker container** to the new tag |
| A form field in `parameters.json` | Read it in `index.js` with `args["your-param"]`, push a new image, then paste the **updated array** into the block's Parameters field |
| The name or description | Edit the block in Studio |

```bash
docker build --platform linux/amd64 -t <your-dockerhub-user>/ei-openai-labeling-block:1.1 .
docker push <your-dockerhub-user>/ei-openai-labeling-block:1.1
```

Commit your changes to GitHub too:

```bash
git add -A
git commit -m "Describe your change"
git push
```

---

## 12. Troubleshooting

| Problem | Fix |
|---|---|
| Parameters field is **empty** after saving the block | Paste only the `parameters` array, not the whole file, and use straight quotes |
| The block is **greyed out** in AI labeling | The project must be **object detection** (bounding boxes) |
| Job fails straight away with `exec format error` | The image was built for ARM. Rebuild with `--platform linux/amd64` and push a new tag |
| Job fails with *pull access denied* / *image not found* | Make the Docker Hub repository public and check the `user/image:tag` in the block |
| Job fails because the container exits immediately | Check that the `Dockerfile` has `ENTRYPOINT ["node", "index.js"]` |
| `401` / *Incorrect API key* from OpenAI | Check the `OPENAI_API_KEY` secret in the organisation |
| *Model not found* | Check the **Vision model** ID and that your OpenAI account has access to it |
| Boxes appear with labels like `cracked` vs `Cracked` | Labels are case-sensitive. Match **Cracked label / Intact label** to your existing data |
| Ink stamps labelled as cracks, or faint cracks missed | Add rules to **Extra guidance** and run **Label preview data** again |
| Existing good labels were overwritten | Use **Existing boxes → Skip** (or **Keep**) instead of **Replace** |
| Preview works but the full run changes nothing | Check the job log. The full run must save boxes, not propose them |

---

## Cost

Each labelled sample is **one OpenAI vision call**. Filter the samples you run on, use **Label preview data** before a full run, and use **Existing boxes → Skip** to avoid paying twice for samples that are already labelled.

## Related

- Synthetic data block (Project A): https://github.com/Manivannan-maker/ei-openai-synthetic-eggs
- Edge Impulse custom AI labelling blocks: https://docs.edgeimpulse.com/studio/organizations/custom-blocks/custom-ai-labeling-blocks
- `parameters.json` reference: https://docs.edgeimpulse.com/tools/specifications/files/parameters-json
