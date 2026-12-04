import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { viggleModelId, viggleSchema } from "../fixtures/viggle-schema";

export const fakeApiKey = "local-integration-key";
export const fakeAssetHost = "foodle-assets.example";
export const pixelModelId = "local-pixel-model";
export const alternatePixelModelKey = "test-alternate-pixel-model";
export const dailyModelKey = "modal-z-image-turbo-t2i";
export const dailyModelId = "local-z-image-turbo";
export const foodleProjectId = "local-foodle-project";
const dailySchema = {
  model: { id: dailyModelId, type: "image" },
  inputSchema: {
    properties: {
      prompt: { type: "string", minLength: 1 }, seed: { type: "integer", minimum: 0, maximum: 2147483647 },
      width: { type: "integer", minimum: 256, maximum: 2048, multipleOf: 16 },
      height: { type: "integer", minimum: 256, maximum: 2048, multipleOf: 16 },
      advanced__steps: { type: "integer", minimum: 1, maximum: 100 },
      advanced__cfg: { type: "number", minimum: 1, maximum: 10 },
    },
    required: ["prompt"],
  },
};
const pixelSchema = {
  model: { ...viggleSchema.model, id: pixelModelId },
  inputSchema: {
    type: "object",
    properties: { prompt: { type: "string" }, seed: { type: "integer" } },
    required: ["prompt"],
  },
};

type Job = {
  type: "image";
  requestId: string;
  status: "pending" | "completed" | "failed" | "cancelled";
  result?: { images: { url: string }[] };
};
type StartOutcome = "hold" | "retry" | "drop" | "forbidden" | undefined;

type BatchRequest = {
  type: "image";
  model: string;
  projectIds: string[];
  items: { comboKey: string; dynamicParams: Record<string, unknown> }[];
};
type BatchItem = {
  comboKey: string;
  attempt: number;
  status: "waiting" | "queued" | "running" | "completed" | "failed" | "reconciliation_required";
  retryable: boolean;
  requestId?: string;
  failureCode?: string;
  images?: { url: string }[];
};
type Batch = { batchId: string; items: BatchItem[] };
type BatchStatus = Batch & { summary: Record<string, number> };
type BatchOutcome = StartOutcome | "bad_request_retry_after" | "invalid";

async function serializedBody(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString();
}

function json(response: ServerResponse, payload: unknown, status = 200, headers?: Record<string, string>) {
  response.writeHead(status, { "content-type": "application/json", ...headers });
  response.end(JSON.stringify(payload));
}

export function imageUrlFor(job: { requestId: string }) {
  return `https://${fakeAssetHost}/generated/${job.requestId}.png`;
}

export async function startFakeLeesfield() {
  const catalogQueries: string[] = [];
  const schemaCalls: string[] = [];
  const projectCalls: string[] = [];
  const starts: { key: string; body: unknown; serialized: string }[] = [];
  const polls: string[] = [];
  const jobs = new Map<string, Job>();
  const batchPath = "/api/external/generations/batches";
  const batchStarts: { key: string; body: BatchRequest; serialized: string }[] = [];
  const batchPolls: string[] = [];
  const batchRetries: { batchId: string; key: string; comboKeys: string[] }[] = [];
  const batches = new Map<string, Batch>();
  const receipts = new Map<string, { comboKey: string; status: "accepted" | "rejected" }[]>();
  let nextBatchStart: BatchOutcome;
  let nextBatchRetry: BatchOutcome;
  const rejectNextRetryFor = new Set<string>();
  let batchStatusResponse: ((status: BatchStatus) => unknown) | undefined;
  let catalogModelId = viggleModelId;
  let nextStart: StartOutcome;
  let holdPoll = false;
  let held: ServerResponse | undefined;

  function batchResponse(response: ServerResponse, payload: unknown, outcome: BatchOutcome) {
    if (outcome === "drop") return response.destroy();
    if (outcome === "hold") {
      held = response;
      return;
    }
    return json(response, outcome === "invalid" ? { ambiguous: true } : payload, 202);
  }

  async function routeBatch(request: IncomingMessage, response: ServerResponse, pathname: string) {
    if (request.method === "GET") {
      const batchId = pathname.slice(batchPath.length + 1);
      batchPolls.push(batchId);
      const batch = [...batches.values()].find((batch) => batch.batchId === batchId);
      if (!batch) return json(response, { message: "unknown batch" }, 404);
      const { items } = batch;
      const summary: Record<string, number> = {};
      for (const { status } of items) summary[status] = (summary[status] ?? 0) + 1;
      const snapshot = { batchId, summary, items: structuredClone(items) };
      return json(response, batchStatusResponse ? batchStatusResponse(snapshot) : snapshot);
    }

    const key = request.headers["idempotency-key"];
    if (request.method !== "POST" || typeof key !== "string" || !key) {
      return json(response, { message: "missing key" }, 400);
    }
    const serialized = await serializedBody(request);
    if (pathname === batchPath) {
      const body: BatchRequest = JSON.parse(serialized);
      const original = batchStarts.find((start) => start.key === key);
      batchStarts.push({ key, body, serialized });
      const outcome = nextBatchStart;
      nextBatchStart = undefined;
      if (outcome === "forbidden") return json(response, { message: "forbidden" }, 403);
      if (outcome === "bad_request_retry_after") {
        return json(response, { message: "bad request" }, 400, { "Retry-After": "10" });
      }
      if (outcome === "retry") return json(response, { message: "try again" }, 429, { "Retry-After": "10" });
      if (original && original.serialized !== serialized) {
        return json(response, { message: "idempotency conflict" }, 409);
      }
      const batch = batches.get(key) ?? {
        batchId: randomUUID(),
        items: body.items.map(({ comboKey }) => ({ comboKey, status: "waiting", retryable: false, attempt: 1 })),
      };
      batches.set(key, batch);
      return batchResponse(response, { batchId: batch.batchId }, outcome);
    }

    if (!pathname.endsWith("/retry")) return json(response, { message: "unknown batch route" }, 404);
    const batchId = pathname.slice(batchPath.length + 1, -"/retry".length);
    const batch = [...batches.values()].find((batch) => batch.batchId === batchId);
    if (!batch) return json(response, { message: "unknown batch" }, 404);
    const { comboKeys }: { comboKeys: string[] } = JSON.parse(serialized);
    const original = batchRetries.find((retry) => retry.key === key && retry.batchId === batchId);
    batchRetries.push({ batchId, key, comboKeys });
    const outcome = nextBatchRetry;
    nextBatchRetry = undefined;
    if (outcome === "retry") return json(response, { message: "try again" }, 429, { "Retry-After": "10" });
    if (original && JSON.stringify(original.comboKeys) !== JSON.stringify(comboKeys)) {
      return json(response, { message: "idempotency conflict" }, 409);
    }
    const receiptKey = JSON.stringify([batchId, key]);
    let results = receipts.get(receiptKey);
    if (!results) {
      results = comboKeys.map((comboKey) => {
        const index = batch.items.findIndex((item) => item.comboKey === comboKey);
        const item = batch.items[index];
        if (rejectNextRetryFor.delete(comboKey) || item?.status !== "failed" || !item.retryable) {
          return { comboKey, status: "rejected" };
        }
        batch.items[index] = { comboKey, status: "waiting", retryable: false, attempt: item.attempt + 1 };
        return { comboKey, status: "accepted" };
      });
      receipts.set(receiptKey, results);
    }
    return batchResponse(response, { batchId, results }, outcome);
  }

  async function route(request: IncomingMessage, response: ServerResponse) {
    if (request.headers["x-api-key"] !== fakeApiKey) {
      return json(response, { message: "unauthorized" }, 401);
    }
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (request.method === "GET" && url.pathname === "/api/external/assets/projects") {
      projectCalls.push(url.pathname);
      return json(response, { projects: [
        { id: foodleProjectId, name: "Foodle" }, { id: "wrong-name", name: "foodle" },
      ] });
    }
    if (request.method === "GET" && url.pathname === "/api/external/models") {
      catalogQueries.push(url.search);
      if (url.searchParams.get("q") === dailyModelKey) return json(response, { items: [dailySchema.model] });
      if (["modal-mini-pixel-art-m-p1-cpu", alternatePixelModelKey].includes(url.searchParams.get("q") ?? "")) {
        return json(response, { items: [pixelSchema.model] });
      }
      return json(response, { items: [{ ...viggleSchema.model, id: catalogModelId }] });
    }
    if (request.method === "GET" && url.pathname === `/api/external/models/${dailyModelId}/schema`) {
      schemaCalls.push(url.pathname);
      return json(response, dailySchema);
    }
    if (request.method === "GET" && url.pathname === `/api/external/models/${pixelModelId}/schema`) {
      schemaCalls.push(url.pathname);
      return json(response, pixelSchema);
    }
    if (request.method === "GET" && [viggleModelId, catalogModelId].some((id) =>
      url.pathname === `/api/external/models/${id}/schema`)) {
      schemaCalls.push(url.pathname);
      const id = url.pathname.split("/").at(-2);
      return json(response, { ...viggleSchema, model: { ...viggleSchema.model, id } });
    }

    if (url.pathname === batchPath || url.pathname.startsWith(batchPath + "/")) {
      return routeBatch(request, response, url.pathname);
    }

    if (request.method === "POST" && url.pathname === "/api/external/generations") {
      const key = request.headers["idempotency-key"];
      if (typeof key !== "string" || !key) return json(response, { message: "missing key" }, 400);

      const serialized = await serializedBody(request);
      const body: unknown = JSON.parse(serialized);
      if (body && typeof body === "object" && "model" in body && body.model === pixelModelId) {
        const params = "dynamicParams" in body ? body.dynamicParams : null;
        if (!params || typeof params !== "object" || Object.keys(params).some((key) =>
          !Object.hasOwn(pixelSchema.inputSchema.properties, key)) ||
          !("prompt" in params) || typeof params.prompt !== "string") {
          return json(response, { message: "unexpected pixel model parameters" }, 400);
        }
      }
      const original = starts.find((start) => start.key === key);
      starts.push({ key, body, serialized });

      const outcome = nextStart;
      nextStart = undefined;
      if (outcome === "forbidden") return json(response, { message: "forbidden" }, 403);
      if (outcome === "retry") return json(response, { message: "try again" }, 429, { "Retry-After": "10" });

      const existing = jobs.get(key);
      if (existing && original?.serialized !== serialized) {
        return json(response, { message: "idempotency conflict" }, 409);
      }
      const job = existing ?? {
        type: "image", requestId: `local-job-${jobs.size + 1}`, status: "pending",
      };
      jobs.set(key, job);

      if (outcome === "drop") return response.destroy();
      if (outcome === "hold") {
        held = response;
        return;
      }
      return json(response, job);
    }

    if (request.method === "GET" && url.pathname.startsWith("/api/external/generations/")) {
      const id = url.pathname.split("/").at(-1)!;
      polls.push(id);
      const job = [...jobs.values()].find(({ requestId }) => requestId === id);
      if (!job) return json(response, { message: "not found" }, 404);
      if (holdPoll) {
        holdPoll = false;
        held = response;
        return;
      }
      return json(response, job);
    }

    return json(response, { message: "unknown fake route" }, 404);
  }

  const server = createServer((request, response) => {
    void route(request, response).catch(() => json(response, { message: "fake provider error" }, 500));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    catalogQueries,
    schemaCalls,
    projectCalls,
    starts,
    polls,
    jobs,
    batchStarts,
    batchPolls,
    batchRetries,
    batches,
    nextBatchStart(outcome: BatchOutcome) {
      nextBatchStart = outcome;
    },
    nextBatchRetry(outcome: BatchOutcome) {
      nextBatchRetry = outcome;
    },
    rejectNextItemRetry(comboKey: string) {
      rejectNextRetryFor.add(comboKey);
    },
    setBatchStatusResponse(response?: (status: BatchStatus) => unknown) {
      batchStatusResponse = response;
    },
    setCatalogModelId(modelId: string) {
      catalogModelId = modelId;
    },
    nextStart(outcome: StartOutcome) {
      nextStart = outcome;
    },
    holdNextPoll() {
      holdPoll = true;
    },
    releaseHeldResponse(payload: unknown, status = 200) {
      if (!held) throw new Error("No held fake response");
      if (!held.destroyed) json(held, payload, status);
      held = undefined;
    },
    close() {
      server.closeAllConnections();
      return new Promise<void>((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    },
  };
}
