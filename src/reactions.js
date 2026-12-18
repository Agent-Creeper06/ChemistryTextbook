// Конфигурация учебного контента.
// Порядок записей и значения targetIndex должны совпадать с порядком
// изображений, из которых собран файл public/targets.mind.
// Пути к моделям указываются относительно каталога public.

export const MARKER_SRC = "./targets.mind";

export const REACTIONS = [
  {
    id: "water",
    targetIndex: 0,
    title: "Образование воды",
    equation: "2H₂ + O₂ → 2H₂O",
    description:
      "Две молекулы водорода и кислорода образуют две молекулы воды.",
    model: "./models/water.glb",
    clip: "",
    placement: {
      position: [0, 0, 0.02],
      rotation: [0, 0, 0],
      scale: 1,
    },
  },
  {
    id: "magnesium-oxide",
    targetIndex: 1,
    title: "Оксид магния",
    equation: "2Mg + O₂ → 2MgO",
    description:
      "Атомы магния и кислорода образуют оксид магния — белое тугоплавкое вещество.",
    model: "./models/magnesium-oxide.glb",
    clip: "",
    placement: {
      position: [0, 0, 0.02],
      rotation: [0, 0, 0],
      scale: 1,
    },
  },
  {
    id: "iron-sulfide",
    targetIndex: 2,
    title: "Сульфид железа",
    equation: "Fe + S → FeS",
    description:
      "Железо и сера при нагревании соединяются с образованием сульфида железа FeS.",
    model: "./models/iron-sulfide.glb",
    clip: "",
    placement: {
      position: [0, 0, 0.02],
      rotation: [0, 0, 0],
      scale: 1,
    },
  },
];

export function findReactionByTarget(targetIndex) {
  return REACTIONS.find((reaction) => reaction.targetIndex === targetIndex) ?? null;
}
