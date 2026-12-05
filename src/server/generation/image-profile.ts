export const DEFAULT_LEESFIELD_MODEL = "viggle-qwen-image-2.1-viggle-turbo";
export const DEFAULT_DAILY_IMAGE_MODEL = "modal-z-image-turbo-t2i";
export const PRECOMPUTED_IMAGE_MODE = "precomputed-combinations-v1";
const LEGACY_DAILY_IMAGE_EDGE = 256;
const CURRENT_DAILY_IMAGE_EDGE = 512;

export const LEGACY_DAILY_IMAGE_OUTPUT = {
  width: LEGACY_DAILY_IMAGE_EDGE, height: LEGACY_DAILY_IMAGE_EDGE, advanced__steps: 8, advanced__cfg: 1,
} as const;
export const DAILY_IMAGE_OUTPUT = {
  width: CURRENT_DAILY_IMAGE_EDGE, height: CURRENT_DAILY_IMAGE_EDGE, advanced__steps: 8, advanced__cfg: 1, advanced__quality: 80,
} as const;
export type DailyImageOutput = typeof LEGACY_DAILY_IMAGE_OUTPUT | typeof DAILY_IMAGE_OUTPUT;
export const DEFAULT_LEESFIELD_BASE_URL = "https://leesfield.leey00nsu.com";
export const DEFAULT_LEESFIELD_ASSET_HOST = "assets.leey00nsu.com";

export function getLeesfieldAssetHost(): string {
  return process.env.LEESFIELD_ASSET_HOST || DEFAULT_LEESFIELD_ASSET_HOST;
}

export type ImageOutputProfile = {
  size_label: string;
  custom_width: number;
  custom_height: number;
  steps: number;
  version: string;
};

export const DEFAULT_IMAGE_OUTPUT: ImageOutputProfile = {
  size_label: "16:9 · 1376×768 (1024² area)",
  custom_width: 1376,
  custom_height: 768,
  steps: 6,
  version: "v0.3",
};

export type OptionPrompts = Record<string, Record<string, string>>;

export type LeesfieldPixelParams = {
  prompt: string;
  seed: number;
};

export type LeesfieldImageInput = {
  type: "image";
  model: string;
  dynamicParams: ImageOutputProfile & LeesfieldPixelParams & {
    randomize_seed: false;
    enhance: "Off";
  };
};

export function photoDynamicParams(
  output: ImageOutputProfile, seed: number, prompt: string,
): LeesfieldImageInput["dynamicParams"] {
  return { ...output, prompt, seed, randomize_seed: false, enhance: "Off" };
}

export function isLeesfieldAssetUrl(value: unknown, assetHost: string): value is string {
  if (typeof value !== "string" || /[\s\\?#\u0000-\u001f\u007f]/.test(value)) {
    return false;
  }

  const authority = /^https:\/\/([^/]+)\//i.exec(value)?.[1];
  if (!authority || authority.toLowerCase() !== assetHost.toLowerCase()) {
    return false;
  }

  try {
    const url = new URL(value);
    return url.hostname === authority.toLowerCase() && url.pathname !== "/";
  } catch {
    return false;
  }
}

const assetId = "(?:c[a-z0-9]{24}|[a-f0-9]{20,}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})";
const imageFormat = "(?:png|jpe?g|webp|avif|gif)";
const opaqueAssetPath = new RegExp(
  `^/(?:(?:generated|${assetId})/)*${assetId}(?:-source-${imageFormat})?\\.${imageFormat}$`, "i",
);

export function isLeesfieldPixelAssetUrl(value: unknown, assetHost: string): value is string {
  // Public tile URLs must use the provider's opaque asset identifiers, without descriptive filenames.
  return isLeesfieldAssetUrl(value, assetHost)
    && opaqueAssetPath.test(value.slice(value.indexOf("/", "https://".length)));
}
