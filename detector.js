import sharp from "sharp";

// What the vision model must return: one box per visible egg, as fractions of the image
const SCHEMA = {
    type: "object",
    additionalProperties: false,
    required: ["eggs"],
    properties: {
        eggs: {
            type: "array",
            items: {
                type: "object",
                additionalProperties: false,
                required: ["x", "y", "w", "h", "cracked"],
                properties: {
                    x: { type: "number" }, y: { type: "number" },
                    w: { type: "number" }, h: { type: "number" },
                    cracked: { type: "boolean" },
                },
            },
        },
    },
};

const clamp01 = (v) => Math.min(1, Math.max(0, v));

// Ask an OpenAI vision model for every egg in the photo and whether its shell is cracked.
// Returns [{ x, y, width, height, cracked }] in pixels of the image that was passed in.
export async function detectEggs(client, imageBuffer, { model, hint = "" }) {
    if (process.env.STUB_DETECT) return stubDetect(imageBuffer); // local test without calling OpenAI

    // the model sees the photo the right way up; boxes are measured on that same image
    const { data, info } = await sharp(imageBuffer).rotate().png().toBuffer({ resolveWithObject: true });
    const prompt =
        `This is a photo from an egg farm. The image is ${info.width} x ${info.height} pixels. ` +
        `Find EVERY egg that is at least partly visible, including eggs cut off by the image edge. ` +
        `For each egg, return a tight bounding box around the shell: x, y (top-left corner), w and h, ` +
        `as fractions of the image width and height, between 0 and 1. ` +
        `Set cracked to true only if the shell shows a crack, hairline crack, chip, hole or dent; ` +
        `speckles, stamps, ink, dirt and reflections are not cracks. ` +
        `Do not box empty tray cups or other objects.` +
        (hint ? `\nExtra guidance: ${hint}` : "");
    const rsp = await client.responses.create({
        model,
        input: [{
            role: "user",
            content: [
                { type: "input_text", text: prompt },
                { type: "input_image", image_url: `data:image/png;base64,${data.toString("base64")}`, detail: "high" },
            ],
        }],
        text: { format: { type: "json_schema", name: "egg_boxes", strict: true, schema: SCHEMA } },
    });
    const parsed = JSON.parse(rsp.output_text);

    const eggs = [];
    for (const e of parsed.eggs ?? []) {
        let { x, y, w, h } = e;
        if ([x, y, w, h].some((v) => typeof v !== "number" || Number.isNaN(v))) continue;
        // some answers come back in pixels instead of fractions
        if ([x, y, w, h].some((v) => v > 1.5)) { x /= info.width; y /= info.height; w /= info.width; h /= info.height; }
        x = clamp01(x); y = clamp01(y); w = Math.min(w, 1 - x); h = Math.min(h, 1 - y);
        if (w < 0.02 || h < 0.02) continue; // too small to be an egg
        eggs.push({
            x: Math.round(x * info.width), y: Math.round(y * info.height),
            width: Math.round(w * info.width), height: Math.round(h * info.height),
            cracked: !!e.cracked,
        });
    }
    return eggs;
}

// Fake detector for local tests: one intact egg in the middle, one cracked egg at the top left
async function stubDetect(imageBuffer) {
    const { width, height } = await sharp(imageBuffer).rotate().metadata().then((m) =>
        (m.orientation ?? 1) >= 5 ? { width: m.height, height: m.width } : m);
    return [
        { x: Math.round(width * 0.3), y: Math.round(height * 0.3), width: Math.round(width * 0.4), height: Math.round(height * 0.4), cracked: false },
        { x: 0, y: 0, width: Math.round(width * 0.2), height: Math.round(height * 0.2), cracked: true },
    ];
}
