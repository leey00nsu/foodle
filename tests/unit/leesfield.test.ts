import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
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
