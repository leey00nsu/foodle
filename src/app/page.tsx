import type { Metadata } from "next";

import { INGREDIENT_SELECTION_COUNT } from "@/entities/puzzle/model/game-rules";
import { FOODLE_HOME_PATH } from "@/shared/lib/foodle-routes";
import { FoodleHome } from "@/_pages/play/ui/foodle-board";

const siteName = "푸들(Foodle)";
const title = `${siteName} | 매일 푸는 요리 추리 게임`;
const description = `오늘의 요리 사진을 보고 픽셀 재료 ${INGREDIENT_SELECTION_COUNT}개를 골라요. 세 번 안에 정답에 도전해 보세요!`;
const imageUrl = "/foodle-og.png";
const imageAlt = "푸들 로고와 푸들 셰프, 예시 요리 사진이 담긴 게임 소개 카드";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: FOODLE_HOME_PATH },
  openGraph: {
    type: "website",
    url: FOODLE_HOME_PATH,
    siteName,
    locale: "ko_KR",
    title,
    description,
    images: [{ url: imageUrl, width: 1200, height: 630, type: "image/png", alt: imageAlt }],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [{ url: imageUrl, alt: imageAlt }],
  },
};

export default function Home() {
  return <FoodleHome />;
}
