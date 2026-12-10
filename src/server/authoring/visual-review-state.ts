import type { DailyPuzzleAuthoring } from "@/server/db/schema";

import type { BlueprintReviewImage, BlueprintVisualReview } from "./blueprint-visual-quality";

export type ReviewedImageAsset = BlueprintReviewImage & { providerRequestId: string };

export type ApprovedVisualReview = Extract<BlueprintVisualReview, { passed: true }>;

export type VisualReviewRejection = {
  attempt: 0 | 1;
  verdict: Extract<BlueprintVisualReview, { passed: false }>;
  images: BlueprintReviewImage[];
};

type PreviewReceipt = { body: string; key: string; providerId: string };

export const PLACEMENT_REVIEW_PROFILE = "placement-v1";
type VisualReviewProfile = typeof PLACEMENT_REVIEW_PROFILE;

type VisualReviewAttempt = {
  profile?: VisualReviewProfile;
  attempt: 0 | 1;
  rejection?: VisualReviewRejection;
  priorRejections?: (VisualReviewRejection & { generationId: string; preview?: PreviewReceipt })[];
};

export type PreviewVisualReview = VisualReviewAttempt & { stage: "preview" };
export type ApprovedVisualReviewState = VisualReviewAttempt & {
  stage: "remainder";
  preview: PreviewReceipt & { generationId: string; assets: ReviewedImageAsset[] };
  verdict: ApprovedVisualReview;
};

export type VisualReviewState = PreviewVisualReview | ApprovedVisualReviewState;

export function initialVisualReview(profile?: VisualReviewProfile): PreviewVisualReview {
  return { stage: "preview", attempt: 0, ...(profile && { profile }) };
}

export function restartVisualReview(
  job: Pick<DailyPuzzleAuthoring, "visualReview" | "generationId" | "imageBatchSubmitBody" |
    "imageBatchSubmitKey" | "imageBatchProviderId">,
  attempt: 0 | 1 = 0,
  profile = job.visualReview?.profile,
): PreviewVisualReview {
  const { visualReview: review, generationId, imageBatchSubmitBody: body, imageBatchSubmitKey: key,
    imageBatchProviderId: providerId } = job;
  const preview = review?.stage === "preview" && body && key && providerId ? { body, key, providerId } : undefined;
  const priorRejections = review?.rejection
    ? [...(review.priorRejections ?? []), { ...review.rejection, generationId, ...(preview && { preview }) }]
    : review?.priorRejections;
  return { ...initialVisualReview(profile), attempt, ...(priorRejections && { priorRejections }) };
}
