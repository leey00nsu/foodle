import { staticIngredientCatalog } from "./static-ingredient-catalog";

// Use catalog names first, with culinary names that do not appear in the manifest.
const aliases: Readonly<Record<string, readonly string[]>> = {
  bell_pepper: ["sweet pepper", "capsicum"],
  black_olive: ["black pitted olive"],
  blue_crab: ["blue swimmer crab"],
  bean_sprouts: ["soybean sprout", "soy bean sprout", "mung bean sprout"],
  basil_leaf: ["basil"],
  butter_pat: ["butter"],
  button_mushroom: ["white mushroom", "champignon"],
  cherry_tomato: ["grape tomato"],
  chocolate_bar: ["chocolate", "dark chocolate"],
  corn: ["sweetcorn", "corn kernel"],
  dried_anchovy: ["anchovy"],
  eggplant: ["aubergine"],
  fish_cake: ["narutomaki", "eomuk", "odeng", "kamaboko"],
  flying_fish_roe: ["tobiko"],
  french_fries: ["french fry", "fried potato stick"],
  fried_egg: ["sunny side up egg", "sunny side up", "pan fried egg", "over easy egg"],
  fried_shrimp: ["shrimp tempura", "battered shrimp", "breaded shrimp", "fried prawn", "prawn tempura"],
  fried_tofu_pouch: ["fried tofu pocket", "tofu pouch", "aburaage", "inari age"],
  garlic: ["garlic clove"],
  glass_noodles: ["glass noodle", "cellophane noodle", "sweet potato starch noodle", "dangmyeon"],
  green_onion: ["scallion", "spring onion", "large green onion"],
  green_chili_pepper: ["green chili", "green chile", "green chilli"],
  ice_cream_scoop: ["ice cream", "scoop of ice cream", "vanilla ice cream", "strawberry ice cream", "chocolate ice cream"],
  instant_ramen_noodles: ["instant ramen", "ramen noodle", "instant noodle"],
  kimchi: ["napa cabbage kimchi", "baechu kimchi", "cabbage kimchi"],
  lettuce: ["iceberg lettuce", "romaine lettuce"],
  macaroni_pasta: ["macaroni", "elbow pasta"],
  mozzarella_cheese: ["mozzarella", "fior di latte"],
  cheddar_cheese_slice: ["cheddar", "cheddar cheese", "sliced cheddar"],
  parmesan_cheese: ["parmesan", "parmigiano reggiano"],
  pollock_roe: ["mentaiko"],
  raw_egg_yolk: ["raw yolk", "uncooked egg yolk"],
  red_chili_pepper: ["red chili", "red chile", "red chilli"],
  rice_cake_stick: ["garaetteok", "cylindrical rice cake", "rice cake cylinder"],
  rolled_omelet: ["rolled omelette", "rolled egg omelet", "tamagoyaki", "gyeran mari"],
  salmon_sashimi: ["raw salmon", "sashimi salmon"],
  whole_shrimp: ["shrimp", "prawn", "whole prawn", "blanched shrimp", "poached shrimp"],
  shiitake_mushroom: ["shiitake"],
  sliced_tomato: ["sliced tomato", "tomato slice", "tomato round"],
  sliced_rice_cake: ["rice cake slice", "oval rice cake", "tteokguk rice cake"],
  soft_boiled_egg: ["soft cooked egg", "jammy egg", "half boiled egg"],
  soft_tofu: ["silken tofu", "sundubu", "silken bean curd"],
  spam_ham: ["spam", "luncheon meat"],
  spaghetti_noodles: ["spaghetti"],
  tofu_block: ["firm tofu", "block tofu", "tofu cube", "tofu block", "bean curd block"],
  udon_noodles: ["udon"],
  soba_noodles: ["soba", "buckwheat noodle"],
  whipped_cream: ["chantilly cream"],
  zucchini: ["courgette"],
};
const ambiguousNames: Readonly<Record<string, readonly string[]>> = {
  egg: ["fried_egg", "soft_boiled_egg", "quail_egg", "rolled_omelet", "raw_egg_yolk"],
  "egg yolk": ["fried_egg", "soft_boiled_egg", "raw_egg_yolk", "quail_egg"],
  olive: ["black_olive"],
  squid: ["squid_ring", "whole_squid"],
  tomato: ["cherry_tomato", "sliced_tomato"],
  tofu: ["tofu_block", "soft_tofu", "fried_tofu_pouch"],
  "rice cake": ["rice_cake_stick", "sliced_rice_cake"],
  mushroom: ["enoki_mushroom", "shiitake_mushroom", "button_mushroom"],
};

// These forms can appear in a sourced base but are different from the selectable states.
const outsideCatalog = [
  "hard boiled egg", "hard cooked egg", "scrambled egg", "beaten egg", "poached egg", "egg ribbons",
  "egg strips", "plain omelet", "plain omelette", "smoked salmon", "cooked salmon", "grilled salmon",
  "sliced shrimp", "chopped shrimp", "diced shrimp", "ground shrimp", "shrimp paste",
  "tomato sauce", "tomato puree", "tomato paste", "crushed tomato", "hard set yolk", "red chili flakes", "red pepper flakes",
];

const irregularPlurals: Readonly<Record<string, string>> = {
  leaves: "leaf", halves: "half", loaves: "loaf", potatoes: "potato", tomatoes: "tomato",
  mangoes: "mango", cherries: "cherry", strawberries: "strawberry", blueberries: "blueberry",
  anchovies: "anchovy", fries: "fry",
};

export function ingredientWords(text: string) {
  return text.normalize("NFKC").toLowerCase().replace(/[a-z]+/g, (word) =>
    irregularPlurals[word] ?? (word.length > 3 && !/(?:ss|us|is|ess|ous)$/.test(word) ? word.replace(/s$/, "") : word))
    .replace(/[-_\s]+/g, " ");
}

type Mention = { keys: readonly string[]; kind: "catalog" | "ambiguous" | "outside" };
const terms = new Map<string, Mention>();
for (const ingredient of staticIngredientCatalog) {
  for (const term of [ingredient.key, ingredient.nameEn, ingredient.label, ...(aliases[ingredient.key] ?? [])]) {
    terms.set(ingredientWords(term), { keys: [ingredient.key], kind: "catalog" });
  }
}
for (const [term, keys] of Object.entries(ambiguousNames)) {
  terms.set(ingredientWords(term), { keys, kind: "ambiguous" });
}
for (const term of outsideCatalog) terms.set(ingredientWords(term), { keys: [], kind: "outside" });

// Consume the longest name at a position so, for example, a sweet potato never counts as a potato.
const names = [...terms.keys()].sort((a, b) => b.length - a.length)
  .map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
const mentions = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.join("|")})(?![\\p{L}\\p{N}])`, "gu");

export function blueprintIngredientMentions(text: string) {
  return Array.from(ingredientWords(text).matchAll(mentions), ([match]) => terms.get(match)!);
}
