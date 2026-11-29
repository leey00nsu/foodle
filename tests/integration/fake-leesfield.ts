import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { viggleModelId, viggleSchema } from "../fixtures/viggle-schema";

export const fakeApiKey = "local-integration-key";
export const fakeAssetHost = "foodle-assets.example";
export const pixelModelId = "local-pixel-model";
export const alternatePixelModelKey = "test-alternate-pixel-model";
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
type StartOutcome = "hold" | "retry" | "drop" | undefined;

function json(response: ServerResponse, payload: unknown, status = 200, headers?: Record<string, string>) {
  response.writeHead(status, { "content-type": "application/json", ...headers });
  response.end(JSON.stringify(payload));
}

export function imageUrlFor(job: Job) {
  return `https://${fakeAssetHost}/generated/${job.requestId}.png`;
}

export async function startFakeLeesfield() {
  const catalogQueries: string[] = [];
  const schemaCalls: string[] = [];
  const starts: { key: string; body: unknown; serialized: string }[] = [];
  const polls: string[] = [];
  const jobs = new Map<string, Job>();
  let catalogModelId = viggleModelId;
  let nextStart: StartOutcome;
  let holdPoll = false;
  let held: ServerResponse | undefined;

  async function route(request: IncomingMessage, response: ServerResponse) {
    if (request.headers["x-api-key"] !== fakeApiKey) {
      return json(response, { message: "unauthorized" }, 401);
    }
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (request.method === "GET" && url.pathname === "/api/external/models") {
      catalogQueries.push(url.search);
      if (["modal-mini-pixel-art-m-p1-cpu", alternatePixelModelKey].includes(url.searchParams.get("q") ?? "")) {
        return json(response, { items: [pixelSchema.model] });
      }
      return json(response, { items: [{ ...viggleSchema.model, id: catalogModelId }] });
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

    if (request.method === "POST" && url.pathname === "/api/external/generations") {
      const key = request.headers["idempotency-key"];
      if (typeof key !== "string" || !key) return json(response, { message: "missing key" }, 400);

      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(Buffer.from(chunk));
      const serialized = Buffer.concat(chunks).toString();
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
    starts,
    polls,
    jobs,
    setCatalogModelId(modelId: string) {
      catalogModelId = modelId;
    },
    nextStart(outcome: StartOutcome) {
      nextStart = outcome;
    },
    holdNextPoll() {
      holdPoll = true;
    },
    releaseHeldResponse(payload: Job) {
      if (!held) throw new Error("No held fake response");
      if (!held.destroyed) json(held, payload);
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
