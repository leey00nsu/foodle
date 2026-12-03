import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  DAILY_IMAGE_OUTPUT,
  DEFAULT_DAILY_IMAGE_MODEL,
  DEFAULT_LEESFIELD_ASSET_HOST,
  DEFAULT_LEESFIELD_MODEL,
  isLeesfieldAssetUrl,
  type LeesfieldImageInput,
} from "@/server/generation/image-profile";
import { Leesfield, LeesfieldError } from "@/server/generation/leesfield";
import { viggleModelId, viggleSchema } from "../fixtures/viggle-schema";

const params: LeesfieldImageInput["dynamicParams"] = {
  prompt: "A plated meal, rice, beef.",
  seed: 20261128,
  randomize_seed: false,
  enhance: "Off",
  size_label: "16:9 · 1376×768 (1024² area)",
  custom_width: 1376,
  custom_height: 768,
  steps: 6,
  version: "v0.3",
};

const signal = new AbortController().signal;
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("LEESFIELD_API_KEY", "local-unit-key");
  vi.stubEnv("LEESFIELD_BASE_URL", "http://127.0.0.1:9999");
  vi.stubEnv("LEESFIELD_ASSET_HOST", DEFAULT_LEESFIELD_ASSET_HOST);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function mockSchema() {
  fetchMock
    .mockResolvedValueOnce(Response.json({ items: [viggleSchema.model] }))
    .mockResolvedValueOnce(Response.json(viggleSchema));
}

describe("Leesfield image adapter", () => {
  it("validates the Viggle type array and sends the pinned input with the resolved ID", async () => {
    mockSchema();
    fetchMock.mockResolvedValueOnce(Response.json({
      type: "image", requestId: "fake-job", status: "pending",
    }));

    const provider = new Leesfield();
    const input = await provider.prepare(DEFAULT_LEESFIELD_MODEL, params, signal);
    expect(input).toEqual({ type: "image", model: viggleModelId, dynamicParams: params });

    await provider.start(JSON.stringify(input), "test-retry-key", signal);
    const [catalog, schema, start] = fetchMock.mock.calls;
    expect(String(catalog[0])).toBe(
      `http://127.0.0.1:9999/api/external/models?type=image&q=${DEFAULT_LEESFIELD_MODEL}`,
    );
    expect(String(schema[0])).toBe(`http://127.0.0.1:9999/api/external/models/${viggleModelId}/schema`);
    expect(String(start[0])).toBe("http://127.0.0.1:9999/api/external/generations");
    expect(new Headers(start[1]?.headers).get("X-API-Key")).toBe("local-unit-key");
    expect(new Headers(start[1]?.headers).get("Idempotency-Key")).toBe("test-retry-key");
    expect(JSON.parse(String(start[1]?.body))).toEqual(input);
  });

  it("validates common 512px Z-Image parameters while preserving batch-only quality", async () => {
    const model = { id: "z-image-runtime-id", type: "image" };
    const side = { type: "integer", minimum: 256, maximum: 2048, multipleOf: 16 };
    const inputSchema = {
      properties: {
        prompt: { type: "string" }, seed: { type: "integer" }, width: side, height: side,
        advanced__steps: { type: "integer", const: 8 }, advanced__cfg: { type: "number", const: 1 },
      },
      required: ["prompt"],
    };
    const mockModel = () => fetchMock.mockResolvedValueOnce(Response.json({ items: [model] }))
      .mockResolvedValueOnce(Response.json({ model, inputSchema }));
    const shared = { ...DAILY_IMAGE_OUTPUT, prompt: "A plated meal.", seed: 42 };
    const second = { ...shared, prompt: "Another plated meal." };
    const provider = new Leesfield();

    mockModel();
    await expect(provider.prepareDailyImages(DEFAULT_DAILY_IMAGE_MODEL, [shared, second], "foodle-id", signal))
      .resolves.toEqual([shared, second].map((dynamicParams) =>
        ({ type: "image", model: model.id, dynamicParams, projectIds: ["foodle-id"] })));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toBe(`http://127.0.0.1:9999/api/external/models/${model.id}/schema`);

    mockModel();
    await expect(provider.prepareDailyImages(DEFAULT_DAILY_IMAGE_MODEL,
      [{ ...shared, width: 257 }], "foodle-id", signal)).rejects.toBeInstanceOf(LeesfieldError);
    expect(fetchMock).toHaveBeenCalledTimes(4);

    await expect(provider.prepareDailyImages(DEFAULT_DAILY_IMAGE_MODEL,
      [{ ...shared, advanced__quality: 101 }], "foodle-id", signal)).rejects.toBeInstanceOf(LeesfieldError);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("uses the batch paths, keeps the submitted bytes, and validates a reordered status", async () => {
    const batchId = "3a597e50-d8a6-4f67-b2c3-8b01cc59e142";
    const path = "http://127.0.0.1:9999/api/external/generations/batches";
    const body = '{"type":"image","model":"test-model","projectIds":["foodle"],"items":[]}';
    const items = [
      { comboKey: "b", attempt: 1, status: "reconciliation_required", retryable: false },
      { comboKey: "a", attempt: 1, status: "failed", retryable: true },
    ];
    fetchMock
      .mockResolvedValueOnce(Response.json({ batchId }, { status: 202 }))
      .mockResolvedValueOnce(Response.json({ batchId, items, summary: { failed: 1, reconciliation_required: 1 } }))
      .mockResolvedValueOnce(Response.json({ batchId, results: [{ comboKey: "a", status: "accepted" }] }, { status: 202 }));

    const provider = new Leesfield();
    await expect(provider.startBatch(body, "submit-key", signal)).resolves.toBe(batchId);
    await expect(provider.inspectBatch(batchId, new Set(["a", "b"]), signal)).resolves.toEqual(items);
    await provider.retryBatch(batchId, ["a"], "retry-key", signal);

    const [submit, poll, retry] = fetchMock.mock.calls;
    expect(String(submit[0])).toBe(path);
    expect(submit[1]).toMatchObject({ method: "POST", body });
    expect(new Headers(submit[1]?.headers).get("Idempotency-Key")).toBe("submit-key");
    expect(String(poll[0])).toBe(`${path}/${batchId}`);
    expect(poll[1]?.method).toBeUndefined();
    expect(String(retry[0])).toBe(`${path}/${batchId}/retry`);
    expect(retry[1]).toMatchObject({ method: "POST", body: '{"comboKeys":["a"]}' });
    expect(new Headers(retry[1]?.headers).get("Idempotency-Key")).toBe("retry-key");
  });

  it("treats a malformed native POST receipt as ambiguous and rejects mismatched status data", async () => {
    const batchId = "3a597e50-d8a6-4f67-b2c3-8b01cc59e142";
    fetchMock
      .mockResolvedValueOnce(Response.json({ batchId: "not-a-uuid" }, { status: 202 }))
      .mockResolvedValueOnce(Response.json({ batchId, results: [{ comboKey: "b", status: "accepted" }] }, { status: 202 }))
      .mockResolvedValueOnce(Response.json({
        batchId, items: [{ comboKey: "a", attempt: 1, status: "waiting", retryable: false }], summary: { completed: 1 },
      }))
      .mockResolvedValueOnce(Response.json({
        batchId: "7cf6682c-949c-436c-8e93-a7ad60e5d5e7",
        items: [{ comboKey: "a", attempt: 1, status: "waiting", retryable: false }], summary: { waiting: 1 },
      }));
    const provider = new Leesfield();
    await expect(provider.startBatch("{}", "submit-key", signal)).rejects.toMatchObject({ retryAt: expect.any(Date) });
    await expect(provider.retryBatch(batchId, ["a"], "retry-key", signal))
      .rejects.toMatchObject({ retryAt: expect.any(Date) });
    for (let call = 0; call < 2; call++) {
      await expect(provider.inspectBatch(batchId, new Set(["a"]), signal))
        .rejects.toMatchObject({ name: "LeesfieldError", retryAt: undefined });
    }
  });

  it.each([
    { seed: 20261128.5 },
    { custom_width: 1377 },
    { custom_height: 2752 },
    { version: "v999" },
  ])("rejects an input that violates the runtime schema: %o", async (override) => {
    mockSchema();
    await expect(new Leesfield().prepare(DEFAULT_LEESFIELD_MODEL, { ...params, ...override }, signal))
      .rejects.toBeInstanceOf(LeesfieldError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("rejects an ambiguous catalog result before fetching a schema", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({
      items: [viggleSchema.model, { ...viggleSchema.model, id: "another" }],
    }));
    await expect(new Leesfield().prepare(DEFAULT_LEESFIELD_MODEL, params, signal))
      .rejects.toBeInstanceOf(LeesfieldError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("selects the first usable image URL and checks the returned job ID and media type", async () => {
    const imageUrl = `https://${DEFAULT_LEESFIELD_ASSET_HOST}/food/picture.png`;
    const complete = {
      type: "image", requestId: "fake-job", status: "completed",
      result: { images: [null, { url: "data:image/png;base64,AAA" }, { url: imageUrl }] },
    };
    fetchMock
      .mockResolvedValueOnce(Response.json(complete))
      .mockResolvedValueOnce(Response.json({ ...complete, requestId: "different-job" }))
      .mockResolvedValueOnce(Response.json({ ...complete, type: "video" }));
    const provider = new Leesfield();
    await expect(provider.status("fake-job", signal)).resolves.toEqual({ status: "ready", imageUrl });
    await expect(provider.status("fake-job", signal)).resolves.toEqual({ status: "failed" });
    await expect(provider.status("fake-job", signal)).resolves.toEqual({ status: "failed" });
  });
});

describe("Leesfield asset URLs", () => {
  it("accepts a path on the exact HTTPS asset host", () => {
    expect(isLeesfieldAssetUrl(
      "https://assets.leey00nsu.com/generated/dinner%20plate.png",
      DEFAULT_LEESFIELD_ASSET_HOST,
    )).toBe(true);
  });

  it.each([
    "data:image/png;base64,AA",
    "http://assets.leey00nsu.com/meal.png",
    "https://assets.leey00nsu.com.example/meal.png",
    "https://sub.assets.leey00nsu.com/meal.png",
    "https://assets.leey00nsu.com./meal.png",
    "https://assets.leey00nsu.com",
    "https://assets.leey00nsu.com/",
    "https://assets.leey00nsu.com/folder/..",
    "https://assets.leey00nsu.com:443/meal.png",
    "https://assets.leey00nsu.com:444/meal.png",
    "https://@assets.leey00nsu.com/meal.png",
    "https://user:pass@assets.leey00nsu.com/meal.png",
    "https://assets.leey00nsu.com/meal.png?",
    "https://assets.leey00nsu.com/meal.png#",
    "https://assets.leey00nsu.com/meal.png?signature=secret",
    "https://assets.leey00nsu.com/meal.png#image",
    "https://assets.leey00nsu.com\\meal.png",
    " https://assets.leey00nsu.com/meal.png",
  ])("rejects %s", (url) => {
    expect(isLeesfieldAssetUrl(url, DEFAULT_LEESFIELD_ASSET_HOST)).toBe(false);
  });
});
