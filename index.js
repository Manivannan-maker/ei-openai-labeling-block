import fs from "fs";
import OpenAI from "openai";
import { detectEggs } from "./detector.js";

// Edge Impulse AI labeling block: suggests bounding boxes for cracked and intact eggs on real photos.
// Edge Impulse runs it with --data-ids-file <file> (the samples to label) and, for "Label preview data",
// --propose-actions <job id>: then boxes are only proposed, for you to review in Studio.

// Parse args: a flag followed by another flag (or nothing) is treated as true
const args = {};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) continue;
    const name = argv[i].slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) args[name] = "true";
    else { args[name] = next; i++; }
}
console.log("Received args:", Object.keys(args).join(", "));

const labels = { cracked: args["label-cracked"] ?? "Cracked", intact: args["label-intact"] ?? "Intact" };
const visionModel = args["vision-model"] ?? "gpt-5.4";
const existing = args["existing-boxes"] ?? "replace"; // replace | keep | skip
const hint = args["hint"] ?? "";
const proposeJobId = args["propose-actions"] ? Number(args["propose-actions"]) : null;
if (!args["data-ids-file"]) throw new Error("--data-ids-file is required");
const dataIds = JSON.parse(fs.readFileSync(args["data-ids-file"], "utf8"));

// secrets reach an AI labeling block as environment variables
const openaiKey = process.env.OPENAI_API_KEY ?? args["openai-api-key"];
if (!process.env.STUB_DETECT && !(openaiKey ?? "").startsWith("sk-")) {
    throw new Error("No OpenAI key starting with sk- was received (set the OpenAI API key parameter).");
}
const client = new OpenAI({ apiKey: openaiKey ?? "stub" });

const eiKey = process.env.EI_PROJECT_API_KEY;
if (!eiKey) throw new Error("EI_PROJECT_API_KEY is not set");
const api = (process.env.EI_API_ENDPOINT ?? "https://studio.edgeimpulse.com/v1").replace(/\/$/, "");

// Edge Impulse API call, with a few retries on rate limits and server errors
async function ei(method, path, body, { raw = false } = {}) {
    for (let attempt = 1; ; attempt++) {
        const res = await fetch(`${api}${path}`, {
            method,
            headers: { "x-api-key": eiKey, ...(body ? { "Content-Type": "application/json" } : {}) },
            body: body ? JSON.stringify(body) : undefined,
        });
        if ((res.status === 429 || res.status >= 500) && attempt < 4) {
            await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
            continue;
        }
        if (!res.ok) throw new Error(`${method} ${path} failed: ${res.status} ${await res.text()}`);
        if (raw) return Buffer.from(await res.arrayBuffer());
        const json = await res.json();
        if (json.success === false) throw new Error(`${method} ${path} failed: ${json.error}`);
        return json;
    }
}

const projectId = process.env.EI_PROJECT_ID ?? (await ei("GET", "/api/projects")).projects[0].id;
console.log(`Project ${projectId}: ${dataIds.length} samples, ${proposeJobId ? `preview (job ${proposeJobId})` : "writing labels"}, ` +
    `existing boxes: ${existing}, vision model: ${visionModel}`);

const iou = (a, b) => {
    const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
    const x2 = Math.min(a.x + a.width, b.x + b.width), y2 = Math.min(a.y + a.height, b.y + b.height);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    return inter / (a.width * a.height + b.width * b.height - inter || 1);
};

async function labelSample(id) {
    const query = proposeJobId ? `?proposedActionsJobId=${proposeJobId}` : "";
    const { sample } = await ei("GET", `/api/${projectId}/raw-data/${id}${query}`);
    if (sample.chartType && sample.chartType !== "image") return { id, note: "skipped: not an image" };
    const current = sample.boundingBoxes ?? [];
    if (existing === "skip" && current.length) return { id, note: `skipped: already has ${current.length} boxes` };

    const image = await ei("GET", `/api/${projectId}/raw-data/${id}/image`, null, { raw: true });
    const eggs = await detectEggs(client, image, { model: visionModel, hint });
    let boxes = eggs.map((e) => ({
        label: e.cracked ? labels.cracked : labels.intact, x: e.x, y: e.y, width: e.width, height: e.height,
    }));
    // "keep": leave boxes you already drew, only add eggs that none of them cover
    if (existing === "keep") boxes = [...current.map(({ label, x, y, width, height }) => ({ label, x, y, width, height })),
        ...boxes.filter((b) => !current.some((c) => iou(b, c) > 0.5))];

    if (proposeJobId) {
        await ei("POST", `/api/${projectId}/raw-data/${id}/propose-changes`,
            { jobId: proposeJobId, proposedChanges: { boundingBoxes: boxes } });
    } else {
        await ei("POST", `/api/${projectId}/raw-data/${id}/bounding-boxes`, { boundingBoxes: boxes });
    }
    const cracked = boxes.filter((b) => b.label === labels.cracked).length;
    return { id, note: `${boxes.length} eggs: ${cracked} ${labels.cracked}, ${boxes.length - cracked} ${labels.intact}` };
}

// a few samples at a time: fast, but gentle on both APIs
let failed = 0, next = 0;
async function worker() {
    while (next < dataIds.length) {
        const id = dataIds[next++];
        try {
            const r = await labelSample(id);
            console.log(`Sample ${r.id}: ${r.note}`);
        } catch (e) {
            failed++;
            console.log(`Sample ${id}: failed: ${e.message}`);
        }
    }
}
await Promise.all(Array.from({ length: 3 }, worker));
console.log(`Done: ${dataIds.length - failed} of ${dataIds.length} samples processed${failed ? `, ${failed} failed` : ""}`);
if (failed === dataIds.length && dataIds.length) process.exit(1);
