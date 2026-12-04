import { Bone, Cake, FoodTray, Layers, Leaf, Sparkles } from "reicon-react";

export function slotIcon(label: string) {
  if (/채소|잎|과일|허브/.test(label)) return Leaf;
  if (/얼음|빙수|크림 토핑/.test(label)) return Cake;
  if (/소스|양념|국물|시럽/.test(label)) return FoodTray;
  if (/밥|면|번|빵|베이스/.test(label)) return Layers;
  if (/재료|고기|패티|해산물/.test(label)) return Bone;
  return Sparkles;
}
