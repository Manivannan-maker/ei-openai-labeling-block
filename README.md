# OpenAI Egg Labeler: AI labeling block for Edge Impulse

Suggests bounding boxes for **Cracked** and **Intact** eggs on the real photos you collect at the farm.
For every sample, it sends the photo to an OpenAI vision model, which finds each egg and checks its shell for cracks.
You review and correct the boxes in Studio.

## Set up (once)

From this folder:

```bash
edge-impulse-blocks init
```

Choose your organization and the **AI labeling** block type. This creates `.ei-block-config`: commit it.

```bash
edge-impulse-blocks push
```

Edge Impulse reads `parameters.json` from this folder, so you don't paste the parameters by hand.

## Use it

1. Upload your real farm photos to the project (Data acquisition), unlabeled.
2. Open **Data acquisition → AI labeling** and choose **OpenAI Egg Labeler**.
3. Enter your OpenAI API key, and keep the labels the same as your synthetic data (`Cracked`, `Intact`).
4. Click **Label preview data** to try it on a few samples. The boxes are only proposed, so you can check them first.
5. When the preview looks right, run it on all samples. Then go through the samples and fix any wrong boxes or labels.

| Setting | What it does |
|---|---|
| Vision model | OpenAI model that finds the eggs. One paid call per sample. |
| Cracked / Intact label | Labels written on the boxes |
| Existing boxes | **Replace** them, **Keep** them and only add eggs they miss, or **Skip** samples that already have boxes |
| Extra guidance | Optional instructions, for example "Eggs with dirt on the shell are intact." |

## Test it locally

`STUB_DETECT=1` uses fake boxes instead of calling OpenAI:

```bash
echo '[123, 124]' > ids.json
EI_PROJECT_API_KEY=ei_... STUB_DETECT=1 node index.js --data-ids-file ids.json --propose-actions 1
```

Without `--propose-actions`, the block writes the boxes onto the samples.
