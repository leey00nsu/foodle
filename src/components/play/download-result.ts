import type { DailyPuzzle, PuzzleProgress } from "@/lib/contracts";
import { shareImagePath, shareResultSummary, type ShareImageRole } from "@/lib/result-share";

export class ShareImageUnavailable extends Error {}

async function loadImage(puzzleId: string, role: ShareImageRole) {
  const response = await fetch(shareImagePath(puzzleId, role), {
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404) throw new ShareImageUnavailable();
  if (!response.ok) throw new Error("Could not load share image");

  const url = URL.createObjectURL(await response.blob());
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function downloadResult(puzzle: DailyPuzzle, progress: PuzzleProgress) {
  const images = await Promise.all([
    loadImage(puzzle.id, "target"),
    loadImage(puzzle.id, "cook"),
  ]);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas unavailable");

  const margin = 40;
  const imageWidth = 548;
  const imageHeight = 420;
  const imageTop = 164;
  canvas.width = 1200;
  canvas.height = imageTop + imageHeight + margin;

  await document.fonts.ready;
  const font = getComputedStyle(document.body).fontFamily;
  context.fillStyle = "#fbf7ec";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = "#293b33";
  context.font = "bold 38px " + font;
  context.fillText("Foodle", margin, 60);
  context.font = "26px " + font;
  context.fillText(shareResultSummary(puzzle.date, progress), margin, 104);

  const labels = ["목표 요리", "내 요리"];
  images.forEach((image, index) => {
    const left = margin + index * (imageWidth + 24);
    context.fillStyle = "#293b33";
    context.font = "bold 26px " + font;
    context.fillText(labels[index], left, imageTop - 13);
    context.fillStyle = "#ede8dc";
    context.fillRect(left, imageTop, imageWidth, imageHeight);

    const scale = Math.min(imageWidth / image.naturalWidth, imageHeight / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    context.drawImage(image, left + (imageWidth - width) / 2, imageTop + (imageHeight - height) / 2, width, height);
  });

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => result ? resolve(result) : reject(new Error("PNG encoding failed")), "image/png");
  });
  const pngUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  try {
    link.href = pngUrl;
    link.download = "foodle-" + puzzle.date + ".png";
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    // Safari may read the object URL after the click handler returns.
    setTimeout(() => URL.revokeObjectURL(pngUrl), 30_000);
  }
}
