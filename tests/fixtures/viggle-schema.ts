export const viggleModelId = "local-viggle-runtime-id";

const dimensions = {
  allOf: [{ type: "number" }],
  minimum: 512,
  maximum: 2720,
  "x-step": 32,
  "x-step-base": 512,
};

export const viggleSchema = {
  model: { id: viggleModelId, label: "Viggle Turbo", type: "image" },
  inputSchema: {
    type: "object",
    properties: {
      prompt: { allOf: [{ type: "string" }] },
      seed: { allOf: [{ type: "integer" }] },
      randomize_seed: { allOf: [{ type: "boolean" }] },
      enhance: { allOf: [{ type: "string" }], enum: ["Off", "On"] },
      size_label: { anyOf: [{ allOf: [{ type: ["string", "number"] }] }, { type: "null" }] },
      custom_width: dimensions,
      custom_height: dimensions,
      steps: { allOf: [{ type: "number" }], "x-step": 1 },
      version: { allOf: [{ type: "string" }], enum: ["v0.3"] },
    },
    required: ["prompt"],
  },
  files: [],
};
