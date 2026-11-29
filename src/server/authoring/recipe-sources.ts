import { baseImagePrompt, type VesselName } from "@/server/generation/food-tag-prompt";

export type GroundedRecipeSource = {
  id: string;
  menuName: string;
  aliases: readonly string[];
  sourceUrl: string;
  basePromptEn?: string;
  slots: readonly {
    label: string;
    answer: { label: string; foodTag: string };
  }[];
};

type RecipeClue = [slotLabel: string, answerLabel: string, foodTag: string];
type FiveClues = readonly [RecipeClue, RecipeClue, RecipeClue, RecipeClue, RecipeClue];

function source(
  id: string,
  menuName: string,
  aliases: readonly string[],
  vessel: VesselName,
  clues: FiveClues,
): GroundedRecipeSource {
  return {
    id,
    menuName,
    aliases,
    sourceUrl: `https://www.maangchi.com/recipe/${id}`,
    basePromptEn: baseImagePrompt(vessel),
    slots: clues.map(([label, answerLabel, foodTag]) => ({
      label,
      answer: { label: answerLabel, foodTag },
    })),
  };
}

// Each recipe comes from the linked original recipe. Keep answer tags tied to the same version.
export const groundedRecipeSources: readonly GroundedRecipeSource[] = [
  source("bibimbap", "비빔밥", ["소고기 비빔밥", "돌솥비빔밥", "산채비빔밥"], "white ceramic bowl", [
    ["밥", "하얀 쌀밥", "white short grain rice"],
    ["고기", "가늘게 채 썬 소고기", "thin beef matchsticks"],
    ["녹색 나물", "데친 시금치", "blanched spinach leaves"],
    ["양념", "붉은 고추장", "red gochujang dollop"],
    ["달걀", "노른자가 보이는 달걀후라이", "fried egg with visible yolk"],
  ]),
  source("gimbap", "김밥", ["클래식 김밥", "소고기 김밥", "계란 김밥", "소시지 김밥", "참치김밥", "새우튀김 김밥"], "rectangular ceramic platter", [
    ["겉면", "검은 김으로 감싼 단면", "black seaweed wrapped rice rounds"],
    ["아삭한 속", "노란 단무지 막대", "yellow pickled radish sticks"],
    ["주황색 속", "길게 채 썬 당근", "orange carrot strips"],
    ["달걀 속", "노란 달걀지단", "thin golden omelet strips"],
    ["녹색 속", "데친 시금치", "blanched spinach ribbons"],
  ]),
  source("japchae", "잡채", ["버섯 잡채", "소고기 잡채"], "white ceramic plate", [
    ["면", "반투명 당면", "translucent sweet potato noodles"],
    ["고기", "채 썬 소고기", "thin browned beef strips"],
    ["잎채소", "녹색 시금치", "green spinach leaves"],
    ["버섯", "갈색 표고버섯 조각", "brown shiitake slices"],
    ["채소", "가늘게 썬 주황색 당근", "thin orange carrot strips"],
  ]),
  source("jjajangmyeon", "짜장면", ["자장면", "간짜장", "쟁반짜장", "짜장국수"], "shallow ceramic bowl", [
    ["면", "굵은 밀가루 면", "thick wheat noodles"],
    ["소스", "검은 춘장 소스", "glossy black bean sauce"],
    ["고기", "깍둑 썬 삼겹살", "diced pork belly"],
    ["익힌 채소", "네모난 애호박", "zucchini cubes"],
    ["생채소 고명", "초록색 오이채", "green cucumber matchsticks"],
  ]),
  source("tteokbokki", "떡볶이", ["가래떡 떡볶이", "국물떡볶이", "즉석떡볶이", "궁중떡볶이", "로제떡볶이", "치즈떡볶이", "매콤한 떡볶이"], "shallow ceramic bowl", [
    ["떡", "원통형 흰 가래떡", "white cylindrical rice cakes"],
    ["양념", "붉은 고추장 양념", "bright red gochujang glaze"],
    ["어묵", "얇고 넓은 어묵", "thin flat fish cake slices"],
    ["대파", "굵게 썬 대파", "chopped green onion segments"],
    ["달걀", "삶은 달걀", "peeled hard boiled eggs"],
  ]),
  source("sundubu-jjigae", "순두부찌개", ["돼지고기 순두부찌개", "김치 순두부찌개", "해물순두부찌개"], "black earthenware pot", [
    ["두부", "몽글몽글한 흰 순두부", "soft white tofu curds"],
    ["국물", "붉은 고춧가루 국물", "red chili broth"],
    ["고기", "작게 썬 돼지고기", "pork belly pieces"],
    ["잎채소", "익은 배추김치", "cooked napa kimchi leaves"],
    ["고명", "노른자가 보이는 달걀", "egg with visible yolk"],
  ]),
  source("kimchi-jjigae", "김치찌개", ["돼지고기 김치찌개", "참치 김치찌개", "묵은지 김치찌개"], "black earthenware pot", [
    ["잎채소", "붉게 익은 배추김치", "red stewed napa cabbage kimchi"],
    ["고기", "기름층이 보이는 삼겹살", "pork belly slices with fat layers"],
    ["두부", "겹쳐 넣은 흰 두부", "overlapping white tofu slices"],
    ["국물", "붉은 김치 국물", "red kimchi broth"],
    ["고명", "썰어 얹은 대파", "green scallion rounds"],
  ]),
  source("doenjang-jjigae", "된장찌개", ["바지락 된장찌개", "소고기 된장찌개", "두부 된장찌개"], "black earthenware pot", [
    ["국물", "연갈색 된장 국물", "tan soybean paste broth"],
    ["두부", "작은 네모 두부", "small white tofu cubes"],
    ["초록 채소", "초록 껍질이 붙은 애호박", "zucchini chunks with green skin"],
    ["뿌리채소", "깍둑 썬 감자", "pale potato cubes"],
    ["고추", "썬 풋고추", "sliced green chili rings"],
  ]),
  source("kimchi-bokkeumbap", "김치볶음밥", ["김치 볶음밥", "베이컨 김치볶음밥", "햄 김치볶음밥", "해물김치볶음밥"], "white ceramic plate", [
    ["밥", "고추장에 붉게 볶은 밥", "red gochujang fried rice"],
    ["잎채소", "잘게 썬 배추김치", "chopped napa cabbage kimchi"],
    ["검은 고명", "부순 구운 김", "flaked toasted seaweed"],
    ["초록 고명", "잘게 썬 대파", "chopped green onions"],
    ["씨앗 고명", "구운 참깨", "toasted sesame specks"],
  ]),
  source("yachaejeon", "채소전", ["야채전", "야채 부침개", "채소 부침개"], "white ceramic plate", [
    ["전 모양", "납작하고 노릇한 원형 전", "flat round golden pancake"],
    ["줄기채소", "짤막하게 자른 초록 파", "short green scallion pieces"],
    ["버섯", "갈색 표고버섯 조각", "sliced brown shiitake"],
    ["뿌리채소", "채 썬 고구마", "julienned sweet potato"],
    ["껍질 있는 채소", "가늘게 썬 애호박", "slender green zucchini strips"],
  ]),
  source("buldak", "치즈불닭", ["치즈 불닭", "불닭"], "shallow metal pot", [
    ["고기", "한입 크기 닭가슴살", "bite sized chicken breast chunks"],
    ["양념", "붉게 발린 고추장", "glossy red chili coating"],
    ["치즈", "녹아 늘어지는 모차렐라", "stringy melted mozzarella"],
    ["떡", "얇고 하얀 떡 조각", "thin white rice cake slices"],
    ["고명", "잘게 썬 대파", "sprinkled green scallions"],
  ]),
  source("yukgaejang", "육개장", ["소고기 육개장"], "white ceramic bowl", [
    ["국물", "고추기름이 뜬 붉은 국물", "red broth with chili oil droplets"],
    ["고기", "찢은 소고기 양지", "shredded beef brisket"],
    ["줄기나물", "검갈색 고사리", "dark brown fernbrake stems"],
    ["새싹채소", "가느다란 흰 숙주", "thin white mung bean sprouts"],
    ["향채", "길게 자른 대파", "long green onion sections"],
  ]),
  source("budae-jjigae", "부대찌개", ["햄 부대찌개", "라면 부대찌개"], "shallow metal pot", [
    ["국물", "고추장 넣은 붉은 국물", "red gochujang stew broth"],
    ["햄", "직사각형 스팸", "rectangular pink luncheon meat slices"],
    ["소시지", "동그랗게 썬 소시지", "round sausage slices"],
    ["면", "꼬불꼬불한 라면", "wavy instant ramen noodles"],
    ["두부", "네모난 흰 두부 조각", "rectangular white tofu slices"],
  ]),
  source("naengmyeon", "물냉면", ["냉면", "동치미 냉면", "평양냉면"], "shallow ceramic bowl", [
    ["면", "갈색 가는 메밀면", "thin brown buckwheat noodles"],
    ["국물", "얼음이 뜬 맑은 육수", "clear chilled broth with ice cubes"],
    ["아삭한 고명", "가늘게 썬 오이", "thin cucumber strips"],
    ["과일 고명", "채 썬 연한 배", "pale pear matchsticks"],
    ["달걀", "반으로 자른 삶은 달걀", "halved hard boiled egg"],
  ]),
  source("haemul-pajeon", "해물파전", ["파전", "오징어파전", "새우파전"], "rectangular ceramic platter", [
    ["전 모양", "노릇하게 부친 직사각형 전", "rectangular golden pan fried pancake"],
    ["줄기채소", "길게 뻗은 초록 대파", "long green onion stalks"],
    ["새우", "분홍빛 새우 조각", "pink shrimp pieces"],
    ["오징어", "흰 오징어 조각", "white squid pieces"],
    ["달걀", "노란 달걀 줄무늬", "yellow cooked egg streaks"],
  ]),
  source("bulgogi-jeongol", "불고기전골", ["불고기 전골", "뚝배기불고기"], "shallow metal pot", [
    ["국물", "맑은 소고기 육수", "clear beef broth"],
    ["고기", "얇게 썬 소고기", "thin sliced marinated beef"],
    ["버섯", "큼직한 버섯 조각", "large mixed mushroom pieces"],
    ["잎채소", "넓은 배추 잎", "broad napa cabbage leaves"],
    ["뿌리채소", "채 썬 주황 당근", "sliced orange carrot"],
  ]),
  source("dakjjim", "찜닭", ["닭찜", "안동찜닭", "안동 찜닭"], "white ceramic plate", [
    ["고기", "윤기 나는 닭다리살", "glossy braised chicken thighs"],
    ["면", "굵은 반투명 당면", "wide translucent glass noodles"],
    ["뿌리채소", "두툼한 주황 당근", "thick orange carrot chunks"],
    ["버섯", "갈색 버섯 조각", "brown mushroom chunks"],
    ["고추", "길게 썬 붉은 고추", "long red chili slices"],
  ]),
  source("dakbokkeumtang", "닭볶음탕", ["닭도리탕", "닭볶음 탕"], "shallow ceramic bowl", [
    ["고기", "두툼한 닭고기 조각", "large chicken chunks"],
    ["뿌리채소", "둥글게 자른 감자", "rounded potato chunks"],
    ["양념", "붉은 고추장 국물", "red gochujang braising sauce"],
    ["양파", "길게 썬 흰 양파", "white onion wedges"],
    ["고추", "썰어 넣은 초록 고추", "sliced green chilies"],
  ]),
  source("cheonggukjang-jjigae", "청국장찌개", ["청국장", "청국장 찌개"], "black earthenware pot", [
    ["국물", "갈색 콩 알갱이가 보이는 국물", "brown broth with whole fermented soybeans"],
    ["두부", "작은 흰 두부 덩이", "small white tofu chunks"],
    ["초록 채소", "깍둑 썬 애호박", "diced green zucchini"],
    ["잎채소", "잘게 썬 김치", "chopped fermented cabbage kimchi"],
    ["고명", "굵게 썬 대파", "thick green onion rounds"],
  ]),
  source("kkotgetang", "꽃게탕", ["꽃게 탕", "꽃게매운탕"], "shallow metal pot", [
    ["해산물", "붉게 익은 꽃게 집게", "red cooked crab claws"],
    ["국물", "붉은 고추 국물", "red pepper broth"],
    ["뿌리채소", "얇고 큰 흰 무", "large thin white radish slices"],
    ["초록 채소", "녹색 껍질이 붙은 애호박", "zucchini with green skin"],
    ["잎 고명", "쑥갓 잎", "chrysanthemum greens"],
  ]),
  source("jaengban-guksu", "쟁반국수", ["쟁반 국수"], "white ceramic plate", [
    ["면", "하얀 소면", "thin white wheat noodles"],
    ["소스", "붉은 고추장 무침 양념", "bright red gochujang dressing"],
    ["아삭한 채소", "가늘게 썬 초록 오이", "thin green cucumber strips"],
    ["붉은 고명", "쐐기 모양 토마토", "red tomato wedges"],
    ["달걀", "네 조각으로 자른 삶은 달걀", "hard boiled egg quarters"],
  ]),
  source("patbingsu", "팥빙수", ["팥 빙수", "우유 팥빙수"], "clear glass bowl", [
    ["얼음", "곱게 깎은 흰 얼음", "white shaved ice"],
    ["콩 토핑", "윤기 나는 붉은 팥", "whole glossy sweet red beans"],
    ["떡 토핑", "콩가루가 묻은 인절미", "soybean coated rice cake cubes"],
    ["붉은 과일", "썬 딸기", "sliced strawberries"],
    ["노란 과일", "노란 망고 조각", "yellow mango pieces"],
  ]),
  source("omeu-raiseu", "오므라이스", ["오므라이스 볶음밥"], "white ceramic plate", [
    ["밥", "볶은 쌀밥 알갱이", "fried rice grains"],
    ["겉면", "밥을 감싼 노란 달걀", "soft yellow omelet wrapping rice"],
    ["고기", "잘게 썬 훈제 소시지", "diced smoked sausage"],
    ["채소", "네모나게 자른 당근", "diced orange carrot"],
    ["소스", "위에 뿌린 빨간 케첩", "red ketchup drizzle"],
  ]),
  source("curry-rice", "카레라이스", ["카레 라이스", "돼지고기 카레", "한국식 카레"], "white ceramic plate", [
    ["밥", "카레 아래 보이는 흰 쌀밥", "white rice under curry"],
    ["소스", "점도가 있는 노란 카레", "thick golden yellow curry"],
    ["고기", "네모난 돼지고기 조각", "diced pork loin"],
    ["채소", "작게 깍둑 썬 주황색 당근", "small orange carrot cubes"],
    ["뿌리채소", "감자 조각", "chunky yellow potatoes"],
  ]),
  source("yaksik", "약식", ["약밥", "약반"], "white ceramic plate", [
    ["밥", "갈색 찹쌀 알갱이", "brown sticky rice grains"],
    ["밤", "노란 밤 조각", "golden chestnut pieces"],
    ["대추", "붉은 대추 조각", "sliced red jujubes"],
    ["견과류", "아이보리색 잣", "ivory pine nuts"],
    ["건과일", "작고 검은 건포도", "small dark raisins"],
  ]),
  source("gamjatang", "감자탕", ["뼈다귀 감자탕"], "shallow metal pot", [
    ["고기", "뼈가 붙은 돼지목뼈", "pork neck bones with meat"],
    ["국물", "붉은 등뼈 국물", "red pork bone broth"],
    ["뿌리채소", "큼직한 감자", "large pale potato pieces"],
    ["잎채소", "익은 배추 잎", "cooked napa cabbage leaves"],
    ["향채", "초록색 깻잎", "green perilla leaves"],
  ]),
  source("saeu-juk", "새우죽", ["새우 죽"], "white ceramic bowl", [
    ["죽", "걸쭉한 흰 쌀죽", "thick white rice porridge"],
    ["해산물", "잘게 썬 분홍 새우", "small pink shrimp pieces"],
    ["뿌리채소", "자잘한 주황 당근", "tiny orange carrot cubes"],
    ["검은 고명", "검은 김가루", "crumbled black seaweed"],
    ["초록 고명", "썰어 올린 대파", "sliced green scallion garnish"],
  ]),
  source("gamja-ongsimi-guk", "감자옹심이국", ["감자옹심이", "감자 옹심이국", "옹심이국"], "white ceramic bowl", [
    ["옹심이", "하얀 감자 옹심이", "pale round potato dumplings"],
    ["국물", "반투명한 국물", "translucent soup broth"],
    ["뿌리채소", "길쭉한 주황 당근", "thin orange carrot strips"],
    ["초록 채소", "채 썬 애호박", "julienned zucchini with green skin"],
    ["고명", "초록 파 조각", "chopped green onion pieces"],
  ]),
  source("kimchimari-guksu", "김치말이국수", ["김치말이 국수", "동치미 국수"], "white ceramic bowl", [
    ["면", "가느다란 소면", "fine white wheat noodles"],
    ["국물", "맑은 동치미 국물", "clear radish kimchi broth"],
    ["초록 고명", "초록색 오이채", "fine green cucumber strips"],
    ["과일 고명", "썰어 올린 연한 배", "pale sliced Asian pear"],
    ["달걀", "반으로 자른 삶은 달걀", "halved hard boiled egg"],
  ]),
  source("sundae-bokkeum", "순대볶음", ["순대 볶음", "매운 순대볶음"], "shallow ceramic bowl", [
    ["순대", "둥글게 썬 검은 순대", "dark blood sausage rounds"],
    ["면", "납작하고 넓은 당면", "wide flat translucent glass noodles"],
    ["잎채소", "큼직한 양배추", "large pale cabbage pieces"],
    ["향채", "굵게 자른 깻잎", "roughly cut green perilla leaves"],
    ["양념", "붉게 묻은 고추 양념", "red chili coating"],
  ]),
  source("galchi-jorim", "갈치조림", ["갈치 조림", "무 갈치조림"], "shallow ceramic bowl", [
    ["생선", "은빛 껍질이 붙은 갈치 토막", "silver skinned cutlassfish pieces"],
    ["무", "반달 모양 흰 무", "white radish half rounds"],
    ["양파", "익은 양파 채", "soft sliced white onion"],
    ["고추", "동그랗게 썬 초록 고추", "green chili pepper rings"],
    ["양념", "붉은 조림 국물", "red chili braising liquid"],
  ]),
  source("street-toast", "길거리 토스트", ["한국식 길거리 토스트", "계란토스트"], "white ceramic plate", [
    ["빵", "노릇하게 구운 식빵", "golden toasted white bread"],
    ["달걀", "사각형 달걀 패티", "square cooked egg patty"],
    ["잎채소", "채 썬 연두색 양배추", "shredded pale green cabbage"],
    ["뿌리채소", "가느다란 주황 당근", "carrot matchsticks in the patty"],
    ["소스", "빨간 케첩 줄무늬", "red ketchup streaks"],
  ]),
  source("jjolmyeon", "쫄면", ["야채 쫄면", "채소 쫄면"], "shallow ceramic bowl", [
    ["면", "굵은 밀가루 면", "thick wheat noodles"],
    ["소스", "붉게 묻은 고추장 양념", "red gochujang dressing"],
    ["새싹채소", "노란 콩나물 머리", "yellow headed soybean sprouts"],
    ["뿌리채소", "가늘게 썬 주황 당근", "fine orange carrot matchsticks"],
    ["달걀", "반쪽 삶은 달걀", "half a hard boiled egg"],
  ]),
  source("al-bap", "알밥", ["날치알밥", "날치알 알밥"], "black earthenware pot", [
    ["밥", "하얀 쌀밥 알갱이", "white rice grains"],
    ["어란", "주황색 날치알 알갱이", "orange flying fish roe"],
    ["절임 채소", "노란 깍둑 단무지", "diced yellow pickled radish"],
    ["볶은 채소", "붉은 볶음김치", "stir fried red kimchi"],
    ["검은 고명", "잘게 썬 검은 김", "shredded black seaweed"],
  ]),
  source("eundaegu-jorim", "은대구조림", ["은대구 조림", "은대구 무조림"], "shallow ceramic bowl", [
    ["생선", "어두운 껍질이 붙은 은대구", "black cod chunks with dark skin"],
    ["뿌리채소", "두툼하게 썬 흰 무", "thick daikon slices"],
    ["향채", "길쭉하게 썬 대파", "long green onion sections"],
    ["고추", "굵게 썬 풋고추", "coarsely chopped green chilies"],
    ["국물", "붉은 조림 국물", "red braising sauce"],
  ]),
  source("abalone-sotbap", "전복솥밥", ["전복 솥밥", "전복돌솥밥"], "black earthenware pot", [
    ["밥", "윤기 나는 쌀밥", "glossy short grain rice"],
    ["해산물", "납작하게 썬 전복", "thin sliced abalone"],
    ["해조류", "잘게 썬 녹갈색 미역", "chopped green brown seaweed"],
    ["향채", "초록색 파 고명", "sliced green scallions"],
    ["달걀", "가운데 놓인 달걀", "egg centered on rice"],
  ]),
  source("jeyuk-deopbap", "제육덮밥", ["제육 덮밥", "매운 돼지고기 덮밥"], "white ceramic bowl", [
    ["고기", "붉게 양념한 돼지 목살", "red glazed sliced pork shoulder"],
    ["잎채소", "숨이 죽은 양배추", "wilted cabbage leaves"],
    ["뿌리채소", "비껴 썬 주황 당근", "diagonally sliced orange carrot"],
    ["향채", "길게 자른 초록 대파", "long green scallion pieces"],
    ["달걀", "위에 얹은 달걀후라이", "fried egg topping"],
  ]),
];
