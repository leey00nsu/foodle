import { baseImagePrompt, type VesselName } from "@/server/generation/food-tag-prompt";

import type { GroundedRecipeSource } from "./recipe-sources";
import { staticIngredientForKey } from "./static-ingredient-catalog";

type Clue = [role: string, key: string, foodTag: string];

function source(
  id: string,
  menuName: string,
  aliases: readonly string[],
  vessel: VesselName,
  clues: readonly [Clue, Clue, Clue],
  fixedFoodTagsEn: readonly [string, string],
  sourceUrl = `https://www.maangchi.com/recipe/${id}`,
): GroundedRecipeSource {
  return {
    id,
    menuName,
    aliases,
    sourceUrl,
    mode: "ingredient-pool",
    basePromptEn: baseImagePrompt(vessel, "warm wooden tabletop"),
    fixedFoodTagsEn,
    slots: clues.map(([label, ingredientKey, foodTag]) => {
      const ingredient = staticIngredientForKey(ingredientKey);
      if (!ingredient) throw new Error(`Unknown static ingredient for ${id}: ${ingredientKey}`);
      return { label, answer: { label: ingredient.label, ingredientKey, foodTag } };
    }),
  };
}

// Each entry selects three visible ingredients from the cited version. The legacy pool stays intact
// for older reservations, whose keys can represent generic ingredients or different cooking states.
export const staticRecipeSources: readonly GroundedRecipeSource[] = [
  source("bibimbap", "비빔밥", ["돌솥비빔밥", "산채비빔밥", "소고기비빔밥"], "white ceramic bowl", [
    ["녹색 나물", "spinach", "blanched spinach leaves"],
    ["뿌리채소", "carrot", "bright orange carrot matchsticks"],
    ["달걀", "fried_egg", "fried egg with a visible round yolk"],
  ], ["white short grain rice", "red gochujang dollop"]),
  source("gimbap", "김밥", ["클래식 김밥", "소고기 김밥", "계란 김밥", "소시지 김밥", "참치김밥", "새우튀김 김밥"], "rectangular ceramic platter", [
    ["절인 속", "yellow_pickled_radish", "yellow pickled radish sticks"],
    ["주황색 속", "carrot", "thin orange carrot strips"],
    ["녹색 속", "spinach", "blanched spinach ribbons"],
  ], ["black seaweed wrapped rice rounds", "thin golden egg strips"]),
  source("japchae", "잡채", ["버섯잡채", "소고기잡채"], "white ceramic plate", [
    ["면", "glass_noodles", "translucent sweet potato starch noodles"],
    ["버섯", "shiitake_mushroom", "thin brown shiitake strips"],
    ["뿌리채소", "carrot", "thin orange carrot strips"],
  ], ["green spinach leaves", "thin browned beef strips"]),
  source("jjajangmyeon", "짜장면", ["자장면", "간짜장", "쟁반짜장", "짜장국수"], "shallow ceramic bowl", [
    ["고기", "pork_belly", "diced pork belly with visible fat layers"],
    ["생채소 고명", "cucumber", "green cucumber matchsticks"],
    ["네모난 채소", "zucchini", "skin on zucchini cubes"],
  ], ["thick wheat noodles", "glossy black bean sauce"]),
  source("tteokbokki", "떡볶이", ["가래떡 떡볶이", "국물떡볶이", "즉석떡볶이", "궁중떡볶이", "로제떡볶이", "치즈떡볶이", "매콤한 떡볶이"], "shallow ceramic bowl", [
    ["떡", "rice_cake_stick", "short starchy rice cake cylinders with flat ends and softened edges"],
    ["어묵 재료", "fish_cake", "thin irregular folds of softened fish cake sheets"],
    ["초록 고명", "green_onion", "long chopped green onion segments"],
  ], [
    "thick glossy red-orange gochujang sauce reduced with chili flakes in broth sweetened with sugar",
    "one partly submerged peeled hard-boiled egg with a red-stained underside",
  ]),
  source("sundubu-jjigae", "해물순두부찌개", ["순두부찌개", "돼지고기 순두부찌개", "김치 순두부찌개", "해물순두부"], "black earthenware pot", [
    ["해물", "mussel", "open black mussel shells"],
    ["초록 고명", "green_onion", "thick green onion rings on top"],
    ["두부", "soft_tofu", "large silky white soft tofu curds"],
  ], ["round egg yolk set softly on top", "bubbling red chili broth"], "https://www.maangchi.com/recipe/haemul-sundubu-jjigae"),
  source("kimchi-jjigae", "김치찌개", ["돼지고기 김치찌개", "참치 김치찌개", "묵은지 김치찌개"], "black earthenware pot", [
    ["잎채소", "kimchi", "red stewed napa cabbage kimchi"],
    ["고기", "pork_belly", "pork belly slices with fat layers"],
    ["두부 단서", "tofu_block", "overlapping white tofu slices"],
  ], ["red kimchi broth", "green onion rounds"]),
  source("doenjang-jjigae", "된장찌개", ["바지락 된장찌개", "소고기 된장찌개", "두부 된장찌개"], "black earthenware pot", [
    ["두부 단서", "tofu_block", "small white tofu cubes"],
    ["초록 채소", "zucchini", "zucchini chunks with green skin"],
    ["뿌리채소", "potato", "pale potato cubes"],
  ], ["tan soybean paste broth", "chopped green onion"]),
  source("yachaejeon", "채소전", ["야채전", "야채 부침개", "채소 부침개"], "white ceramic plate", [
    ["초록 줄기", "green_onion", "short green onion pieces"],
    ["뿌리채소", "sweet_potato", "thin sweet potato matchsticks"],
    ["초록 과채", "zucchini", "slender green zucchini strips"],
  ], ["crisp golden pancake batter", "sliced brown shiitake"]),
  source("buldak", "치즈불닭", ["불닭", "치즈 불닭"], "shallow metal pot", [
    ["고기", "chicken_breast", "bite sized chicken breast chunks"],
    ["치즈", "mozzarella_cheese", "stringy melted mozzarella"],
    ["떡", "sliced_rice_cake", "thin oval rice cake slices with browned edges"],
  ], ["glossy red chili coating", "sprinkled green onion"]),
  source("budae-jjigae", "부대찌개", ["햄 부대찌개", "라면 부대찌개"], "shallow metal pot", [
    ["햄", "spam_ham", "thin rectangular pink luncheon meat slices"],
    ["소시지 단서", "sausage", "round smoked sausage slices"],
    ["면", "instant_ramen_noodles", "wavy instant ramen noodles"],
  ], ["red gochujang stew broth", "rectangular white tofu slices"]),
  source("dakjjim", "찜닭", ["닭찜", "안동찜닭", "안동 찜닭"], "white ceramic plate", [
    ["면", "glass_noodles", "translucent glass noodles"],
    ["뿌리채소", "carrot", "thick orange carrot pieces"],
    ["버섯", "button_mushroom", "quartered white button mushrooms"],
  ], ["braised chicken thigh chunks", "glossy dark bean sauce"]),
  source("dakbokkeumtang", "닭볶음탕", ["닭도리탕", "닭볶음 탕"], "shallow ceramic bowl", [
    ["고기", "chicken_breast", "thick braised chicken breast pieces"],
    ["뿌리채소", "potato", "large pale potato chunks"],
    ["겹채소", "onion", "soft white onion slices"],
  ], ["red gochujang braising sauce", "green onion segments"]),
  source("cheonggukjang-jjigae", "청국장찌개", ["청국장", "청국장 찌개"], "black earthenware pot", [
    ["두부 단서", "tofu_block", "thin white tofu slices"],
    ["초록 채소", "zucchini", "diced green zucchini"],
    ["잎채소", "kimchi", "chopped fermented napa cabbage kimchi"],
  ], ["brown broth with whole fermented soybeans", "diagonal green onion slices"]),
  source("kkotgetang", "꽃게탕", ["꽃게 탕", "꽃게매운탕"], "shallow metal pot", [
    ["해산물", "blue_crab", "red cooked blue crab claws"],
    ["초록 과채", "zucchini", "skin on zucchini half rounds"],
    ["초록 줄기", "green_onion", "diagonal green onion slices"],
  ], ["red pepper broth", "thin white radish slices"]),
  source("gamjatang", "감자탕", ["뼈다귀 감자탕", "뼈다귀감자탕"], "shallow metal pot", [
    ["뿌리채소", "potato", "large simmered potato pieces"],
    ["잎 고명", "perilla_leaf", "green perilla leaves in strips"],
    ["새싹채소", "bean_sprouts", "pale soybean sprouts with yellow heads"],
  ], ["pork neck bones with meat", "red pork bone broth"]),
  source("sundae-bokkeum", "순대볶음", ["순대 볶음", "매운 순대볶음"], "shallow ceramic bowl", [
    ["순대 단서", "korean_blood_sausage", "dark blood sausage rounds"],
    ["면", "glass_noodles", "wide flat translucent glass noodles"],
    ["잎채소", "cabbage", "large pale cabbage pieces"],
  ], ["roughly cut perilla leaves", "red chili coating"]),
  source("al-bap", "알밥", ["날치알밥", "날치알 알밥"], "black earthenware pot", [
    ["어란", "flying_fish_roe", "orange flying fish roe granules"],
    ["절인 채소", "yellow_pickled_radish", "diced yellow pickled radish"],
    ["아삭한 초록 채소", "cucumber", "green diced cucumber"],
  ], ["white short grain rice", "shredded toasted seaweed"]),
  source("street-toast", "길거리 토스트", ["한국식 길거리 토스트", "계란토스트", "길거리 샌드위치"], "white ceramic plate", [
    ["빵", "sliced_bread", "golden toasted white bread slices"],
    ["잎채소", "cabbage", "shredded pale green cabbage"],
    ["주황 채소", "carrot", "thin orange carrot matchsticks"],
  ], ["square cooked egg patty", "red ketchup streaks"]),
  source("jeyuk-deopbap", "제육덮밥", ["제육 덮밥", "매운 돼지고기 덮밥"], "white ceramic bowl", [
    ["잎채소", "cabbage", "wilted cabbage leaves"],
    ["달걀", "fried_egg", "fried egg topping with a set white"],
    ["주황 채소", "carrot", "diagonally sliced orange carrot"],
  ], ["red glazed pork shoulder slices", "steamed short grain rice"]),
  source("kkanpung-saeu", "깐풍새우", ["깐풍 새우", "매콤 깐풍새우"], "white ceramic plate", [
    ["해산물", "fried_shrimp", "fried shrimp with a light starch crust"],
    ["향채", "garlic", "golden garlic wedges"],
    ["겹채소", "onion", "translucent chopped onion"],
  ], ["glossy sweet soy glaze", "thin leek matchsticks"]),
  source("oi-naengguk", "오이냉국", ["오이 냉국", "오이 찬국"], "shallow ceramic bowl", [
    ["초록 채소", "cucumber", "chilled cucumber matchsticks"],
    ["붉은 과채", "cherry_tomato", "small round cut cherry tomatoes"],
    ["초록 고명", "green_onion", "green onion rounds"],
  ], ["clear cold vinegar broth", "floating ice cubes"]),
  source("kongnamul-kimchiguk", "콩나물김칫국", ["콩나물김치국", "김치 콩나물국", "콩나물 김치국"], "white ceramic bowl", [
    ["새싹채소", "bean_sprouts", "long soybean sprouts with yellow tips"],
    ["잎채소", "kimchi", "chopped napa cabbage kimchi"],
    ["초록 줄기", "green_onion", "sliced green onion rings"],
  ], ["light red anchovy broth", "soft white onion slices"]),
  source("dubu-jogaetguk", "두부조갯국", ["두부 조개국", "두부조개탕"], "white ceramic bowl", [
    ["두부 단서", "soft_tofu", "crushed soft tofu curds"],
    ["흰 겹채소", "onion", "soft chopped white onion"],
    ["초록 줄기", "green_onion", "short green onion lengths"],
  ], ["shelled clam meat", "light sesame broth"]),
  source("curry-rice", "카레라이스", ["카레 라이스", "돼지고기 카레", "한국식 카레", "카레덮밥"], "white ceramic plate", [
    ["뿌리채소", "potato", "large pale potato cubes"],
    ["흰 겹채소", "onion", "translucent white onion chunks"],
    ["주황 채소", "carrot", "small orange carrot cubes"],
  ], ["fluffy white rice", "thick golden curry with diced pork loin"]),
  source("saeu-juk", "새우죽", ["새우 죽", "새우쌀죽"], "white ceramic bowl", [
    ["주황 채소", "carrot", "small orange carrot cubes"],
    ["흰 겹채소", "onion", "soft translucent onion bits"],
    ["초록 줄기", "green_onion", "chopped green onion garnish"],
  ], ["thick short grain rice porridge", "chopped pink shrimp pieces"]),
  source("omeu-raiseu", "오므라이스", ["오므라이스 볶음밥", "오믈렛 라이스"], "white ceramic plate", [
    ["고기", "sausage", "diced smoked sausage visible in the cut filling"],
    ["주황 채소", "carrot", "diced orange carrot in the cut filling"],
    ["버섯", "button_mushroom", "white button mushroom chunks in the cut filling"],
  ], ["soft yellow omelet drizzled with ketchup", "stir fried rice filling"]),
  source("kimchi-bokkeumbap", "해물김치볶음밥", ["김치볶음밥", "김치 볶음밥", "베이컨 김치볶음밥", "햄 김치볶음밥", "해물 김치볶음밥"], "shallow metal pot", [
    ["잎채소", "kimchi", "small pieces of stir fried napa cabbage kimchi"],
    ["조개 토핑", "scallop", "golden seared scallop rounds"],
    ["검은 껍질 해물", "mussel", "black mussel half shells"],
  ], ["red gochujang fried rice", "pink curved shrimp"], "https://www.maangchi.com/recipe/haemul-kimchi-bokkeumbap"),
  source("jjamppong", "짬뽕", ["해물짬뽕", "해물 짬뽕", "삼선짬뽕"], "white ceramic bowl", [
    ["고리 모양 해물", "squid_ring", "ivory squid rings"],
    ["검은 껍질 해물", "mussel", "open dark mussel shells"],
    ["뿌리채소", "carrot", "long orange carrot strips"],
  ], ["thick wheat noodles", "red chili seafood broth"]),
  source("gamja-ongsimi-guk", "감자옹심이국", ["감자옹심이", "감자 옹심이국", "옹심이국", "감자 옹심이 수제비"], "white ceramic bowl", [
    ["뿌리채소", "carrot", "thin orange carrot matchsticks"],
    ["초록 과채", "zucchini", "slender zucchini matchsticks with green skin"],
    ["초록 줄기", "green_onion", "diagonal green onion slices"],
  ], ["pale round potato dumplings", "clear anchovy broth"]),
  source("abalone-sotbap", "전복솥밥", ["전복 솥밥", "전복돌솥밥"], "black earthenware pot", [
    ["해산물", "abalone", "thin cooked abalone slices"],
    ["초록 고명", "green_onion", "chopped green onion rings"],
    ["달걀 단서", "raw_egg_yolk", "freshly cracked raw egg yolk in the center"],
  ], ["glossy short grain rice", "dark green brown seaweed pieces"]),
  source("tteok-ramyeon", "떡라면", ["떡 라면", "떡국떡 라면"], "white ceramic bowl", [
    ["면", "instant_ramen_noodles", "wavy instant ramen strands"],
    ["떡", "sliced_rice_cake", "pale oval rice cake slices"],
    ["잎채소", "kimchi", "chopped fermented napa cabbage kimchi"],
  ], ["red instant noodle broth", "diagonal green onion slices"]),
  source("salad-ppang", "사라다빵", ["사라다 빵", "감자 샐러드빵", "감자샐러드빵"], "white ceramic plate", [
    ["뿌리채소", "potato", "soft pale potato chunks in the filling"],
    ["초록 채소", "cucumber", "small green cucumber pieces in the filling"],
    ["주황 채소", "carrot", "tiny orange carrot cubes in the filling"],
  ], ["golden split dinner roll", "pale mayonnaise bound hard boiled egg salad"]),
  source("shabu-shabu", "소고기 샤브샤브", ["샤브샤브", "쇠고기 샤브샤브", "해물 샤브샤브"], "shallow metal pot", [
    ["버섯", "button_mushroom", "thick white button mushroom slices"],
    ["하얀 조개", "scallop", "pale round scallop slices"],
    ["고리 모양 해물", "squid_ring", "white squid rings"],
  ], ["thin shaved sirloin slices", "clear anchovy kelp broth"]),
  source("soegogi-beoseot-deopbap", "쇠고기버섯덮밥", ["소고기버섯덮밥", "소고기 버섯 덮밥", "쇠고기 버섯 덮밥"], "white ceramic bowl", [
    ["갈색 버섯", "shiitake_mushroom", "thin brown shiitake slices"],
    ["흰 버섯", "enoki_mushroom", "pale clusters of long enoki stems"],
    ["주황 채소", "carrot", "bright orange carrot strips"],
  ], ["thin ribeye strips in glossy sauce", "fluffy white rice"]),
  source("aehobak-saeu-bokkeum", "애호박새우볶음", ["애호박 새우 볶음", "새우애호박볶음"], "white ceramic plate", [
    ["초록 과채", "zucchini", "tender green skinned zucchini slices"],
    ["흰 겹채소", "onion", "soft translucent onion slices"],
    ["붉은 고명", "red_chili_pepper", "thin diagonal red chili slices"],
  ], ["curved pale pink shrimp", "toasted sesame seed flecks"]),
  source("tteokguk", "떡국", ["소고기떡국", "소고기 떡국", "가래떡국"], "white ceramic bowl", [
    ["떡", "sliced_rice_cake", "thin white oval rice cake slices"],
    ["초록 줄기", "green_onion", "thin diagonal green onion slices"],
    ["붉은 고명", "red_chili_pepper", "small bright red chili pieces"],
  ], ["clear beef broth", "thin yellow egg garnish with black seaweed strips"]),
];
