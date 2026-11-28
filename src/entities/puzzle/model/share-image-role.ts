export const SHARE_IMAGE_ROLES = ["target", "cook"] as const;
export type ShareImageRole = (typeof SHARE_IMAGE_ROLES)[number];
