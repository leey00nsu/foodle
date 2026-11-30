import { baseImagePrompt, type VesselName } from "@/server/generation/food-tag-prompt";

export type GroundedRecipeSource = {
  id: string;
  menuName: string;
  aliases: readonly string[];
  sourceUrl: string;
  mode?: "ingredient-pool";
  basePromptEn?: string;
  fixedFoodTagsEn?: readonly string[];
  slots: readonly {
    label: string;
    answer: {
      label: string;
      foodTag: string;
      ingredientKey?: string;
      // Existing reservations can still contain the older pixel fields.
      pixel?: { shortLabel: string; pixelPrompt: string };
    };
  }[];
};

type RecipeClue = [slotLabel: string, answerLabel: string, foodTag: string, ingredientKey: string];
type ThreeClues = readonly [RecipeClue, RecipeClue, RecipeClue];

function source(
  id: string,
  menuName: string,
  aliases: readonly string[],
  vessel: VesselName,
  clues: ThreeClues,
  fixedFoodTagsEn: readonly [string, string],
  recipeSlug = id,
): GroundedRecipeSource {
  return {
    id,
    menuName,
    aliases,
    sourceUrl: `https://www.maangchi.com/recipe/${recipeSlug}`,
    mode: "ingredient-pool",
    basePromptEn: baseImagePrompt(vessel, "warm wooden tabletop"),
    fixedFoodTagsEn,
    slots: clues.map(([label, answerLabel, foodTag, ingredientKey]) => ({
      label,
      answer: { label: answerLabel, foodTag, ingredientKey },
    })),
  };
}

// Each recipe comes from the linked original recipe. Keep answer tags tied to the same version.
export const groundedRecipeSources: readonly GroundedRecipeSource[] = [
  source("bibimbap", "비빔밥", ["소고기 비빔밥", "돌솥비빔밥", "산채비빔밥"], "white ceramic bowl", [
    ["고기", "가늘게 채 썬 소고기", "thin beef matchsticks", "beef"],
    ["녹색 나물", "데친 시금치", "blanched spinach leaves", "spinach"],
    ["달걀", "노른자가 보이는 달걀후라이", "fried egg with visible yolk", "egg"],
  ], ["white short grain rice", "red gochujang dollop"]),
  source("gimbap", "김밥", ["클래식 김밥", "소고기 김밥", "계란 김밥", "소시지 김밥", "참치김밥", "새우튀김 김밥"], "rectangular ceramic platter", [
    ["겉면", "검은 김으로 감싼 단면", "black seaweed wrapped rice rounds", "seaweed-sheet"],
    ["아삭한 속", "노란 단무지 막대", "yellow pickled radish sticks", "pickled-radish"],
    ["주황색 속", "길게 채 썬 당근", "orange carrot strips", "carrot"],
  ], ["thin golden omelet strips", "blanched spinach ribbons"]),
  source("japchae", "잡채", ["버섯 잡채", "소고기 잡채"], "white ceramic plate", [
    ["면", "반투명 당면", "translucent sweet potato noodles", "glass-noodle"],
    ["고기", "채 썬 소고기", "thin browned beef strips", "beef"],
    ["채소", "가늘게 썬 주황색 당근", "thin orange carrot strips", "carrot"],
  ], ["green spinach leaves", "brown shiitake slices"]),
  source("jjajangmyeon", "짜장면", ["자장면", "간짜장", "쟁반짜장", "짜장국수"], "shallow ceramic bowl", [
    ["소스", "검은 춘장 소스", "glossy black bean sauce", "black-bean-paste"],
    ["고기", "깍둑 썬 삼겹살", "diced pork belly", "pork-belly"],
    ["생채소 고명", "초록색 오이채", "green cucumber matchsticks", "cucumber"],
  ], ["thick wheat noodles", "zucchini cubes"]),
  source("tteokbokki", "떡볶이", ["가래떡 떡볶이", "국물떡볶이", "즉석떡볶이", "궁중떡볶이", "로제떡볶이", "치즈떡볶이", "매콤한 떡볶이"], "shallow ceramic bowl", [
    ["떡", "원통형 흰 가래떡", "short starchy rice cake cylinders 4-6 cm long and 10-15 mm thick with flat ends and softened edges", "garaetteok"],
    ["어묵", "얇고 넓은 어묵", "thin irregular folds of softened fish cake sheets", "fish-cake"],
    ["달걀", "삶은 달걀", "one partly submerged peeled hard-boiled egg with a red-stained underside", "egg"],
  ], ["thick glossy red-orange gochujang sauce reduced with chili flakes in broth sweetened with sugar", "chopped green onion segments"]),
  source("sundubu-jjigae", "해물순두부찌개", ["순두부찌개", "돼지고기 순두부찌개", "김치 순두부찌개", "해물순두부"], "black earthenware pot", [
    ["해물", "검은 껍질 홍합", "open black mussel shells clearly visible above the broth", "mussel"],
    ["초록 고명", "굵게 썬 초록 대파", "thick bright green scallion rings scattered on top", "large-green-onion"],
    ["달걀 상태", "가운데 온전한 노른자", "one intact round egg yolk on top in the center", "egg"],
  ], ["large silky white soft tofu curds visible above the broth", "bubbling red gochugaru broth"], "haemul-sundubu-jjigae"),
  source("kimchi-jjigae", "김치찌개", ["돼지고기 김치찌개", "참치 김치찌개", "묵은지 김치찌개"], "black earthenware pot", [
    ["잎채소", "붉게 익은 배추김치", "red stewed napa cabbage kimchi", "napa-cabbage-kimchi"],
    ["고기", "기름층이 보이는 삼겹살", "pork belly slices with fat layers", "pork-belly"],
    ["두부", "겹쳐 넣은 흰 두부", "overlapping white tofu slices", "tofu"],
  ], ["red kimchi broth", "green scallion rounds"]),
  source("doenjang-jjigae", "된장찌개", ["바지락 된장찌개", "소고기 된장찌개", "두부 된장찌개"], "black earthenware pot", [
    ["두부", "작은 네모 두부", "small white tofu cubes", "tofu"],
    ["초록 채소", "초록 껍질이 붙은 애호박", "zucchini chunks with green skin", "korean-zucchini"],
    ["뿌리채소", "깍둑 썬 감자", "pale potato cubes", "potato"],
  ], ["tan soybean paste broth", "sliced green chili rings"]),
  source("kimchi-bokkeumbap", "김치볶음밥", ["김치 볶음밥", "베이컨 김치볶음밥", "햄 김치볶음밥", "해물김치볶음밥"], "white ceramic plate", [
    ["밥", "고추장에 붉게 볶은 밥", "red gochujang fried rice", "fried-rice"],
    ["잎채소", "잘게 썬 배추김치", "chopped napa cabbage kimchi", "napa-cabbage-kimchi"],
    ["초록 고명", "잘게 썬 대파", "chopped green onions", "large-green-onion"],
  ], ["flaked toasted seaweed", "toasted sesame specks"]),
  source("yachaejeon", "채소전", ["야채전", "야채 부침개", "채소 부침개"], "white ceramic plate", [
    ["전 모양", "납작하고 노릇한 원형 전", "flat round golden pancake", "savory-pancake"],
    ["줄기채소", "짤막하게 자른 초록 파", "short green scallion pieces", "large-green-onion"],
    ["뿌리채소", "채 썬 고구마", "julienned sweet potato", "sweet-potato"],
  ], ["sliced brown shiitake", "slender green zucchini strips"]),
  source("buldak", "치즈불닭", ["치즈 불닭", "불닭"], "shallow metal pot", [
    ["고기", "한입 크기 닭가슴살", "bite sized chicken breast chunks", "chicken-breast"],
    ["치즈", "녹아 늘어지는 모차렐라", "stringy melted mozzarella", "mozzarella"],
    ["떡", "얇고 하얀 떡 조각", "thin white rice cake slices", "rice-cake"],
  ], ["glossy red chili coating", "sprinkled green scallions"]),
  source("yukgaejang", "육개장", ["소고기 육개장"], "white ceramic bowl", [
    ["국물", "고추기름이 뜬 붉은 국물", "red broth with chili oil droplets", "chili-oil"],
    ["고기", "찢은 소고기 양지", "shredded beef brisket", "beef-brisket"],
    ["향채", "길게 자른 대파", "long green onion sections", "large-green-onion"],
  ], ["dark brown fernbrake stems", "thin white mung bean sprouts"]),
  source("budae-jjigae", "부대찌개", ["햄 부대찌개", "라면 부대찌개"], "shallow metal pot", [
    ["햄", "직사각형 스팸", "rectangular pink luncheon meat slices", "luncheon-meat"],
    ["소시지", "동그랗게 썬 소시지", "round sausage slices", "sausage"],
    ["면", "꼬불꼬불한 라면", "wavy instant ramen noodles", "ramen-noodle"],
  ], ["red gochujang stew broth", "rectangular white tofu slices"]),
  source("naengmyeon", "물냉면", ["냉면", "동치미 냉면", "평양냉면"], "shallow ceramic bowl", [
    ["면", "갈색 가는 메밀면", "thin brown buckwheat noodles", "buckwheat-noodle"],
    ["아삭한 고명", "가늘게 썬 오이", "thin cucumber strips", "cucumber"],
    ["달걀", "반으로 자른 삶은 달걀", "halved hard boiled egg", "egg"],
  ], ["clear chilled broth with ice cubes", "pale pear matchsticks"]),
  source("haemul-pajeon", "해물파전", ["파전", "오징어파전", "새우파전"], "rectangular ceramic platter", [
    ["전 모양", "노릇하게 부친 직사각형 전", "rectangular golden pan fried pancake", "savory-pancake"],
    ["줄기채소", "길게 뻗은 초록 대파", "long green onion stalks", "large-green-onion"],
    ["새우", "분홍빛 새우 조각", "pink shrimp pieces", "shrimp"],
  ], ["white squid pieces", "yellow cooked egg streaks"]),
  source("bulgogi-jeongol", "불고기전골", ["불고기 전골", "뚝배기불고기"], "shallow metal pot", [
    ["고기", "얇게 썬 소고기", "thin sliced marinated beef", "beef"],
    ["버섯", "큼직한 버섯 조각", "large mixed mushroom pieces", "mushroom"],
    ["뿌리채소", "채 썬 주황 당근", "sliced orange carrot", "carrot"],
  ], ["clear beef broth", "broad napa cabbage leaves"]),
  source("dakjjim", "찜닭", ["닭찜", "안동찜닭", "안동 찜닭"], "white ceramic plate", [
    ["면", "굵은 반투명 당면", "wide translucent glass noodles", "glass-noodle"],
    ["뿌리채소", "두툼한 주황 당근", "thick orange carrot chunks", "carrot"],
    ["고추", "길게 썬 붉은 고추", "long red chili slices", "red-chili"],
  ], ["glossy braised chicken thighs", "brown mushroom chunks"]),
  source("dakbokkeumtang", "닭볶음탕", ["닭도리탕", "닭볶음 탕"], "shallow ceramic bowl", [
    ["고기", "두툼한 닭고기 조각", "large chicken chunks", "chicken"],
    ["뿌리채소", "둥글게 자른 감자", "rounded potato chunks", "potato"],
    ["고추", "썰어 넣은 초록 고추", "sliced green chilies", "green-chili"],
  ], ["red gochujang braising sauce", "white onion wedges"]),
  source("cheonggukjang-jjigae", "청국장찌개", ["청국장", "청국장 찌개"], "black earthenware pot", [
    ["두부", "작은 흰 두부 덩이", "small white tofu chunks", "tofu"],
    ["초록 채소", "깍둑 썬 애호박", "diced green zucchini", "korean-zucchini"],
    ["잎채소", "잘게 썬 김치", "chopped fermented cabbage kimchi", "napa-cabbage-kimchi"],
  ], ["brown broth with whole fermented soybeans", "thick green onion rounds"]),
  source("kkotgetang", "꽃게탕", ["꽃게 탕", "꽃게매운탕"], "shallow metal pot", [
    ["해산물", "붉게 익은 꽃게 집게", "red cooked crab claws", "blue-crab"],
    ["뿌리채소", "얇고 큰 흰 무", "large thin white radish slices", "daikon"],
    ["잎 고명", "쑥갓 잎", "chrysanthemum greens", "crown-daisy"],
  ], ["red pepper broth", "zucchini with green skin"]),
  source("jaengban-guksu", "쟁반국수", ["쟁반 국수"], "white ceramic plate", [
    ["면", "하얀 소면", "thin white wheat noodles", "somyeon"],
    ["붉은 고명", "쐐기 모양 토마토", "red tomato wedges", "tomato"],
    ["달걀", "네 조각으로 자른 삶은 달걀", "hard boiled egg quarters", "egg"],
  ], ["bright red gochujang dressing", "thin green cucumber strips"]),
  source("patbingsu", "팥빙수", ["팥 빙수", "우유 팥빙수"], "clear glass bowl", [
    ["콩 토핑", "윤기 나는 붉은 팥", "whole glossy sweet red beans", "red-bean"],
    ["붉은 과일", "썬 딸기", "sliced strawberries", "strawberry"],
    ["노란 과일", "노란 망고 조각", "yellow mango pieces", "mango"],
  ], ["white shaved ice", "soybean coated rice cake cubes"]),
  source("omeu-raiseu", "오므라이스", ["오므라이스 볶음밥"], "white ceramic plate", [
    ["겉면", "밥을 감싼 노란 달걀", "soft yellow omelet wrapping rice", "egg"],
    ["고기", "잘게 썬 훈제 소시지", "diced smoked sausage", "sausage"],
    ["소스", "위에 뿌린 빨간 케첩", "red ketchup drizzle", "ketchup"],
  ], ["fried rice grains", "diced orange carrot"]),
  source("curry-rice", "카레라이스", ["카레 라이스", "돼지고기 카레", "한국식 카레"], "white ceramic plate", [
    ["소스", "점도가 있는 노란 카레", "thick golden yellow curry", "curry"],
    ["고기", "네모난 돼지고기 조각", "diced pork loin", "pork"],
    ["채소", "작게 깍둑 썬 주황색 당근", "small orange carrot cubes", "carrot"],
  ], ["white rice under curry", "chunky yellow potatoes"]),
  source("yaksik", "약식", ["약밥", "약반"], "white ceramic plate", [
    ["밤", "노란 밤 조각", "golden chestnut pieces", "chestnut"],
    ["대추", "붉은 대추 조각", "sliced red jujubes", "jujube"],
    ["견과류", "아이보리색 잣", "ivory pine nuts", "pine-nut"],
  ], ["brown sticky rice grains", "small dark raisins"]),
  source("gamjatang", "감자탕", ["뼈다귀 감자탕"], "shallow metal pot", [
    ["고기", "뼈가 붙은 돼지목뼈", "pork neck bones with meat", "pork-neck-bone"],
    ["뿌리채소", "큼직한 감자", "large pale potato pieces", "potato"],
    ["잎채소", "익은 배추 잎", "cooked napa cabbage leaves", "napa-cabbage"],
  ], ["red pork bone broth", "green perilla leaves"]),
  source("saeu-juk", "새우죽", ["새우 죽"], "white ceramic bowl", [
    ["해산물", "잘게 썬 분홍 새우", "small pink shrimp pieces", "shrimp"],
    ["뿌리채소", "자잘한 주황 당근", "tiny orange carrot cubes", "carrot"],
    ["검은 고명", "검은 김가루", "crumbled black seaweed", "seaweed-sheet"],
  ], ["thick white rice porridge", "sliced green scallion garnish"]),
  source("gamja-ongsimi-guk", "감자옹심이국", ["감자옹심이", "감자 옹심이국", "옹심이국"], "white ceramic bowl", [
    ["옹심이", "하얀 감자 옹심이", "pale round potato dumplings", "potato-dumpling"],
    ["뿌리채소", "길쭉한 주황 당근", "thin orange carrot strips", "carrot"],
    ["초록 채소", "채 썬 애호박", "julienned zucchini with green skin", "korean-zucchini"],
  ], ["translucent soup broth", "chopped green onion pieces"]),
  source("kimchimari-guksu", "김치말이국수", ["김치말이 국수", "동치미 국수"], "white ceramic bowl", [
    ["면", "가느다란 소면", "fine white wheat noodles", "somyeon"],
    ["초록 고명", "초록색 오이채", "fine green cucumber strips", "cucumber"],
    ["달걀", "반으로 자른 삶은 달걀", "halved hard boiled egg", "egg"],
  ], ["clear radish kimchi broth", "pale sliced Asian pear"]),
  source("sundae-bokkeum", "순대볶음", ["순대 볶음", "매운 순대볶음"], "shallow ceramic bowl", [
    ["순대", "둥글게 썬 검은 순대", "dark blood sausage rounds", "blood-sausage"],
    ["면", "납작하고 넓은 당면", "wide flat translucent glass noodles", "glass-noodle"],
    ["잎채소", "큼직한 양배추", "large pale cabbage pieces", "cabbage"],
  ], ["roughly cut green perilla leaves", "red chili coating"]),
  source("galchi-jorim", "갈치조림", ["갈치 조림", "무 갈치조림"], "shallow ceramic bowl", [
    ["생선", "은빛 껍질이 붙은 갈치 토막", "silver skinned cutlassfish pieces", "cutlassfish"],
    ["무", "반달 모양 흰 무", "white radish half rounds", "daikon"],
    ["고추", "동그랗게 썬 초록 고추", "green chili pepper rings", "green-chili"],
  ], ["soft sliced white onion", "red chili braising liquid"]),
  source("street-toast", "길거리 토스트", ["한국식 길거리 토스트", "계란토스트"], "white ceramic plate", [
    ["빵", "노릇하게 구운 식빵", "golden toasted white bread", "white-bread"],
    ["잎채소", "채 썬 연두색 양배추", "shredded pale green cabbage", "cabbage"],
    ["소스", "빨간 케첩 줄무늬", "red ketchup streaks", "ketchup"],
  ], ["square cooked egg patty", "carrot matchsticks in the patty"]),
  source("jjolmyeon", "쫄면", ["야채 쫄면", "채소 쫄면"], "shallow ceramic bowl", [
    ["면", "굵은 밀가루 면", "thick wheat noodles", "jjolmyeon"],
    ["새싹채소", "노란 콩나물 머리", "yellow headed soybean sprouts", "soybean-sprout"],
    ["달걀", "반쪽 삶은 달걀", "half a hard boiled egg", "egg"],
  ], ["red gochujang dressing", "fine orange carrot matchsticks"]),
  source("al-bap", "알밥", ["날치알밥", "날치알 알밥"], "black earthenware pot", [
    ["어란", "주황색 날치알 알갱이", "orange flying fish roe", "flying-fish-roe"],
    ["절임 채소", "노란 깍둑 단무지", "diced yellow pickled radish", "pickled-radish"],
    ["검은 고명", "잘게 썬 검은 김", "shredded black seaweed", "seaweed-sheet"],
  ], ["white rice grains", "stir fried red kimchi"]),
  source("eundaegu-jorim", "은대구조림", ["은대구 조림", "은대구 무조림"], "shallow ceramic bowl", [
    ["생선", "어두운 껍질이 붙은 은대구", "black cod chunks with dark skin", "black-cod"],
    ["뿌리채소", "두툼하게 썬 흰 무", "thick daikon slices", "daikon"],
    ["고추", "굵게 썬 풋고추", "coarsely chopped green chilies", "green-chili"],
  ], ["long green onion sections", "red braising sauce"]),
  source("abalone-sotbap", "전복솥밥", ["전복 솥밥", "전복돌솥밥"], "black earthenware pot", [
    ["해산물", "납작하게 썬 전복", "thin sliced abalone", "abalone"],
    ["향채", "초록색 파 고명", "sliced green scallions", "large-green-onion"],
    ["달걀", "가운데 놓인 달걀", "egg centered on rice", "egg"],
  ], ["glossy short grain rice", "chopped green brown seaweed"]),
  source("jeyuk-deopbap", "제육덮밥", ["제육 덮밥", "매운 돼지고기 덮밥"], "white ceramic bowl", [
    ["고기", "붉게 양념한 돼지 목살", "red glazed sliced pork shoulder", "pork-shoulder"],
    ["잎채소", "숨이 죽은 양배추", "wilted cabbage leaves", "cabbage"],
    ["달걀", "위에 얹은 달걀후라이", "fried egg topping", "egg"],
  ], ["diagonally sliced orange carrot", "long green scallion pieces"]),
];
