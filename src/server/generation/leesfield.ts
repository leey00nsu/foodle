import { SECOND_MS } from "@/shared/lib/time-units";
import { z } from "zod";

import {
  getLeesfieldAssetHost,
  DEFAULT_LEESFIELD_BASE_URL,
  isLeesfieldAssetUrl,
  isLeesfieldPixelAssetUrl,
  type LeesfieldImageInput,
  type LeesfieldPixelParams,
} from "./image-profile";

const MAX_BATCH_WEBP_QUALITY = 100;
const TRANSIENT_PROVIDER_STATUSES = [408, 425, 429, 499, 500, 502, 503, 504];

const generationPath = "/api/external/generations";
const batchPath = `${generationPath}/batches`;
const modelsPath = "/api/external/models";
const projectsPath = "/api/external/assets/projects";
const foodleProjects = z.object({
  projects: z.array(z.object({ id: z.string().min(1), name: z.string() })),
});

const imageModel = z.object({ id: z.string().min(1), type: z.literal("image") });
const modelList = z.object({ items: z.tuple([imageModel]) });
const schemaResponse = z.object({
  model: imageModel,
  inputSchema: z.object({
    properties: z.record(z.string(), z.unknown()),
    required: z.array(z.string()).default([]),
  }),
});
const imageGeneration = z.object({
  type: z.literal("image"),
  requestId: z.string().min(1).refine((id) => id !== "." && id !== ".."),
  status: z.enum(["pending", "processing", "uploading", "completed", "failed", "cancelled"]),
});
const imageStatus = imageGeneration.extend({
  result: z.object({ images: z.array(z.unknown()) }).optional(),
});
const image = z.object({ url: z.unknown() });

const BATCH_COMBO_KEY_MAX_LENGTH = 200;
const batchComboKey = z.string().min(1).max(BATCH_COMBO_KEY_MAX_LENGTH);
const batchReceipt = z.object({ batchId: z.uuid() });
const batchItemStatus = z.enum(["waiting", "queued", "running", "completed", "failed", "reconciliation_required"]);
const batchItem = z.object({
  comboKey: batchComboKey,
  status: batchItemStatus,
  attempt: z.number().int().positive(),
  requestId: z.string().optional(),
  images: z.array(z.object({ url: z.string() })).optional(),
  retryable: z.boolean(),
  failureCode: z.string().optional(),
});
const batchStatus = batchReceipt.extend({
  summary: z.partialRecord(batchItemStatus, z.number().int().nonnegative()),
  items: z.array(batchItem),
});
const batchRetryReceipt = batchReceipt.extend({
  results: z.array(z.object({
    comboKey: batchComboKey,
    status: z.enum(["accepted", "rejected"]),
  })),
});

type PhotoParams = LeesfieldImageInput["dynamicParams"];
// The daily profile is validated against the exact persisted variants before it
// reaches this adapter.  This wire shape deliberately stays scalar so the
// single-image schema can validate the common fields while native batch input
// carries its optional, batch-only quality setting unchanged.
export type DailyParams = LeesfieldPixelParams & {
  width: number;
  height: number;
  advanced__steps: number;
  advanced__cfg: number;
  advanced__quality?: number;
};
type ParameterValue = string | number | boolean;

type ImageInspection =
  | { status: "pending" }
  | { status: "ready"; imageUrl: string }
  | { status: "failed"; reason: "provider_failed" | "invalid_result" | "invalid_status" };

export class LeesfieldError extends Error {
  constructor(readonly retryAt?: Date, readonly httpStatus?: number) {
    super("Leesfield image generation request failed.");
    this.name = "LeesfieldError";
  }
}

export const LEESFIELD_POLL_INTERVAL_MS = 2_000;

export function isConfirmedMissingBatchImage(item: z.infer<typeof batchItem>) {
  return item.status === "failed" && !item.retryable &&
    (item.failureCode === "IMAGE_BATCH_RESULT_UNAVAILABLE" || item.failureCode === "IMAGE_OUTPUT_UNAVAILABLE");
}

function retryTime(header: string | null): Date | undefined {
  if (!header) return undefined;

  const time = /^\d+$/.test(header)
    ? Date.now() + Number(header) * SECOND_MS
    : Date.parse(header);
  const retryAt = new Date(Math.max(Date.now(), time));
  return Number.isFinite(retryAt.getTime()) ? retryAt : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function acceptsValue(raw: unknown, value: ParameterValue): boolean {
  const field = asRecord(raw);
  if (!field) return false;

  if (Array.isArray(field.allOf) && !field.allOf.every((part) => acceptsValue(part, value))) {
    return false;
  }
  if (Array.isArray(field.anyOf) && !field.anyOf.some((part) => acceptsValue(part, value))) {
    return false;
  }
  const types = Array.isArray(field.type) ? field.type : [field.type];
  if (field.type !== undefined && !types.some((type) =>
    type === typeof value ||
    (type === "integer" && typeof value === "number" && Number.isInteger(value)),
  )) {
    return false;
  }
  if (Array.isArray(field.enum) && !field.enum.includes(value)) return false;
  if (field.const !== undefined && field.const !== value) return false;

  if (typeof value === "string") {
    if (typeof field.minLength === "number" && value.length < field.minLength) return false;
    if (typeof field.maxLength === "number" && value.length > field.maxLength) return false;
  }

  if (typeof value === "number") {
    if (typeof field.minimum === "number" && value < field.minimum) return false;
    if (typeof field.maximum === "number" && value > field.maximum) return false;
    const step = field["x-step"] ?? field.multipleOf;
    if (typeof step === "number" && step > 0) {
      const base = field["x-step"] === undefined ? 0 : field["x-step-base"] ?? field.minimum;
      const offset = (value - (typeof base === "number" ? base : 0)) / step;
      if (Math.abs(offset - Math.round(offset)) > 1e-8) return false;
    }
  }

  return field.type !== undefined || Array.isArray(field.allOf) ||
    Array.isArray(field.anyOf) || Array.isArray(field.enum) || field.const !== undefined;
}

function hasExactComboKeys(items: { comboKey: string }[], expected: ReadonlySet<string>) {
  const keys = new Set(items.map(({ comboKey }) => comboKey));
  return items.length === keys.size && keys.size === expected.size && [...keys].every((key) => expected.has(key));
}

export class Leesfield {
  private readonly baseUrl = process.env.LEESFIELD_BASE_URL || DEFAULT_LEESFIELD_BASE_URL;
  private readonly assetHost = getLeesfieldAssetHost();
  private readonly apiKey = process.env.LEESFIELD_API_KEY;

  private async request(path: string, signal: AbortSignal, init?: RequestInit): Promise<unknown> {
    if (!this.apiKey || !URL.canParse(path, this.baseUrl)) throw new LeesfieldError();
    const url = new URL(path, this.baseUrl);
    if (!["https:", "http:"].includes(url.protocol)) {
      throw new LeesfieldError();
    }

    const headers = new Headers(init?.headers);
    headers.set("X-API-Key", this.apiKey);
    let response: Response;
    try {
      response = await fetch(url, {
        ...init,
        headers,
        signal,
        redirect: "error",
        cache: "no-store",
      });
    } catch {
      throw new LeesfieldError(new Date(Date.now() + LEESFIELD_POLL_INTERVAL_MS));
    }

    if (!response.ok) {
      const retryAt = retryTime(response.headers.get("Retry-After"));
      const transient = TRANSIENT_PROVIDER_STATUSES.includes(response.status);
      throw new LeesfieldError(
        retryAt ?? (transient ? new Date(Date.now() + LEESFIELD_POLL_INTERVAL_MS) : undefined), response.status,
      );
    }

    try {
      return await response.json();
    } catch {
      throw new LeesfieldError(new Date(Date.now() + LEESFIELD_POLL_INTERVAL_MS));
    }
  }

  private async resolveModel(modelKey: string, signal: AbortSignal) {
    const query = new URLSearchParams({ type: "image", q: modelKey });
    const catalog = modelList.safeParse(await this.request(`${modelsPath}?${query}`, signal));
    if (!catalog.success) throw new LeesfieldError();

    return catalog.data.items[0].id;
  }

  async prepare(modelKey: string, dynamicParams: PhotoParams, signal: AbortSignal): Promise<LeesfieldImageInput> {
    return this.prepareById(await this.resolveModel(modelKey, signal), dynamicParams, signal);
  }

  async prepareById(model: string, dynamicParams: PhotoParams, signal: AbortSignal): Promise<LeesfieldImageInput> {
    const [input] = await this.prepareInputs(model, [dynamicParams], signal);
    return input;
  }

  async hasFoodleProject(projectId: string, signal: AbortSignal) {
    const list = foodleProjects.safeParse(await this.request(projectsPath, signal));
    return list.success && list.data.projects.some(({ id, name }) => id === projectId && name === "Foodle");
  }

  async prepareDailyImages(modelKey: string, params: DailyParams[], projectId: string, signal: AbortSignal) {
    const commonParams = params.map(({ advanced__quality, ...common }) => {
      if (advanced__quality !== undefined &&
          (!Number.isInteger(advanced__quality) || advanced__quality < 0 || advanced__quality > MAX_BATCH_WEBP_QUALITY)) {
        throw new LeesfieldError();
      }
      return common;
    });
    const inputs = await this.prepareInputs(await this.resolveModel(modelKey, signal), commonParams, signal);
    return inputs.map((input, index) => ({ ...input, dynamicParams: params[index], projectIds: [projectId] }));
  }

  async preparePixelIcons(modelKey: string, params: LeesfieldPixelParams[], signal: AbortSignal) {
    return this.prepareInputs(await this.resolveModel(modelKey, signal), params, signal);
  }

  private async prepareInputs<T extends LeesfieldPixelParams>(model: string, params: T[], signal: AbortSignal) {
    const schema = schemaResponse.safeParse(
      await this.request(`${modelsPath}/${encodeURIComponent(model)}/schema`, signal),
    );
    if (!schema.success || schema.data.model.id !== model) throw new LeesfieldError();

    const { properties, required } = schema.data.inputSchema;
    return params.map((dynamicParams) => {
      if (!Number.isInteger(dynamicParams.seed) ||
        Object.entries(dynamicParams).some(([key, value]) => !acceptsValue(properties[key], value)) ||
        required.some((key) => !Object.hasOwn(dynamicParams, key))) {
        throw new LeesfieldError();
      }
      return { type: "image" as const, model, dynamicParams };
    });
  }

  async startBatch(body: string, key: string, signal: AbortSignal) {
    const result = batchReceipt.safeParse(await this.postGeneration(batchPath, body, key, signal));
    if (!result.success) throw new LeesfieldError(new Date(Date.now() + LEESFIELD_POLL_INTERVAL_MS));
    return result.data.batchId;
  }

  async inspectBatch(batchId: string, expected: ReadonlySet<string>, signal: AbortSignal) {
    const result = batchStatus.safeParse(await this.request(`${batchPath}/${encodeURIComponent(batchId)}`, signal));
    if (!result.success || result.data.batchId !== batchId || !hasExactComboKeys(result.data.items, expected)) {
      throw new LeesfieldError();
    }
    const { items, summary } = result.data;
    const counts = new Map<string, number>();
    for (const { status } of items) counts.set(status, (counts.get(status) ?? 0) + 1);
    if (batchItemStatus.options.some((status) => (summary[status] ?? 0) !== (counts.get(status) ?? 0))) {
      throw new LeesfieldError();
    }
    return items;
  }

  async retryBatch(batchId: string, comboKeys: string[], key: string, signal: AbortSignal) {
    const path = `${batchPath}/${encodeURIComponent(batchId)}/retry`;
    const result = batchRetryReceipt.safeParse(await this.postGeneration(path, JSON.stringify({ comboKeys }), key, signal));
    if (!result.success || result.data.batchId !== batchId ||
        !hasExactComboKeys(result.data.results, new Set(comboKeys))) {
      throw new LeesfieldError(new Date(Date.now() + LEESFIELD_POLL_INTERVAL_MS));
    }
    return result.data.results;
  }

  private postGeneration(path: string, body: string, key: string, signal: AbortSignal) {
    return this.request(path, signal, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": key },
      body,
    });
  }

  async start(body: string, generationId: string, signal: AbortSignal) {
    const started = imageGeneration.safeParse(await this.postGeneration(generationPath, body, generationId, signal));
    if (!started.success) {
      throw new LeesfieldError(new Date(Date.now() + LEESFIELD_POLL_INTERVAL_MS));
    }
    return started.data;
  }

  async status(requestId: string, signal: AbortSignal) {
    const result = await this.inspect(requestId, signal);
    return result.status === "failed" ? { status: "failed" as const } : result;
  }

  async inspect(requestId: string, signal: AbortSignal, pixel = false): Promise<ImageInspection> {
    const status = imageStatus.safeParse(
      await this.request(`${generationPath}/${encodeURIComponent(requestId)}`, signal),
    );
    if (!status.success || status.data.requestId !== requestId) {
      return { status: "failed", reason: "invalid_status" };
    }
    if (status.data.status === "failed" || status.data.status === "cancelled") {
      return { status: "failed", reason: "provider_failed" };
    }
    if (status.data.status !== "completed") return { status: "pending" };

    const isAssetUrl = pixel ? isLeesfieldPixelAssetUrl : isLeesfieldAssetUrl;
    for (const output of status.data.result?.images ?? []) {
      const parsed = image.safeParse(output);
      if (parsed.success && isAssetUrl(parsed.data.url, this.assetHost)) {
        return { status: "ready", imageUrl: parsed.data.url };
      }
    }
    return { status: "failed", reason: "invalid_result" };
  }
}
