import type { Exercise } from '@/lib/fitness-domain';

const strength = (
  id: string,
  name: string,
  primaryMuscle: string,
  equipment: string,
  secondaryMuscles: string[] = [],
  aliases: string[] = []
): Exercise => ({
  id,
  name,
  primaryMuscle,
  secondaryMuscles,
  equipment,
  category: 'strength',
  aliases,
});

export const EXERCISE_CATALOG: readonly Exercise[] = [
  strength('leg-curl', 'Leg Curl', 'Hamstrings', 'Machine', [], ['leg curl', 'curl delle gambe']),
  strength('flat-chest-press', 'Flat Chest Press', 'Chest', 'Unspecified', ['Triceps'], ['spinte piane', 'flat press']),
  strength('incline-chest-press', 'Incline Chest Press', 'Chest', 'Unspecified', ['Triceps', 'Shoulders'], ['spinte inclinate', 'incline press']),
  strength('lateral-raise-unspecified', 'Lateral Raise', 'Shoulders', 'Unspecified', [], ['alzate laterali']),
  strength('machine-row', 'Machine Row', 'Back', 'Machine', ['Biceps'], ['row machine presa prona', 'pronated machine row']),
  strength('single-arm-supinated-machine-pulldown', 'Single-Arm Supinated Machine Pulldown', 'Back', 'Machine', ['Biceps'], ['pull down machine mono supina']),
  strength('horizontal-cable-triceps-extension', 'Horizontal Cable Triceps Extension', 'Triceps', 'Cable', [], ['distensioni orizzontali cavo medio']),

  strength('barbell-bench-press', 'Barbell Bench Press', 'Chest', 'Barbell', ['Triceps', 'Shoulders'], ['bench press', 'flat bench']),
  strength('incline-bench-press', 'Incline Barbell Bench Press', 'Chest', 'Barbell', ['Shoulders', 'Triceps'], ['incline bench']),
  strength('dumbbell-bench-press', 'Dumbbell Bench Press', 'Chest', 'Dumbbell', ['Triceps', 'Shoulders'], ['db bench']),
  strength('incline-dumbbell-press', 'Incline Dumbbell Press', 'Chest', 'Dumbbell', ['Shoulders', 'Triceps'], ['incline db press']),
  strength('chest-press-machine', 'Chest Press Machine', 'Chest', 'Machine', ['Triceps'], ['machine press']),
  strength('cable-fly', 'Cable Fly', 'Chest', 'Cable', ['Shoulders'], ['cable crossover']),
  strength('pec-deck', 'Pec Deck Fly', 'Chest', 'Machine', [], ['butterfly machine']),
  strength('push-up', 'Push-Up', 'Chest', 'Bodyweight', ['Triceps', 'Core'], ['press up']),
  strength('weighted-dip', 'Weighted Dip', 'Chest', 'Bodyweight', ['Triceps', 'Shoulders'], ['chest dip']),

  strength('conventional-deadlift', 'Conventional Deadlift', 'Back', 'Barbell', ['Glutes', 'Hamstrings', 'Core'], ['deadlift']),
  strength('barbell-row', 'Barbell Bent-Over Row', 'Back', 'Barbell', ['Biceps', 'Core'], ['bent over row']),
  strength('one-arm-dumbbell-row', 'One-Arm Dumbbell Row', 'Back', 'Dumbbell', ['Biceps'], ['single arm row']),
  strength('chest-supported-row', 'Chest-Supported Row', 'Back', 'Machine', ['Biceps'], ['supported row']),
  strength('seated-cable-row', 'Seated Cable Row', 'Back', 'Cable', ['Biceps'], ['low row']),
  strength('lat-pulldown', 'Lat Pulldown', 'Back', 'Cable', ['Biceps'], ['lat pull down']),
  strength('pull-up', 'Pull-Up', 'Back', 'Bodyweight', ['Biceps', 'Core'], ['pullup']),
  strength('chin-up', 'Chin-Up', 'Back', 'Bodyweight', ['Biceps'], ['chinup']),
  strength('straight-arm-pulldown', 'Straight-Arm Pulldown', 'Back', 'Cable', ['Core'], ['cable pullover']),
  strength('back-extension', 'Back Extension', 'Back', 'Bodyweight', ['Glutes', 'Hamstrings'], ['hyperextension']),

  strength('back-squat', 'Barbell Back Squat', 'Legs', 'Barbell', ['Glutes', 'Core'], ['squat']),
  strength('front-squat', 'Front Squat', 'Legs', 'Barbell', ['Glutes', 'Core'], []),
  strength('goblet-squat', 'Goblet Squat', 'Legs', 'Dumbbell', ['Glutes', 'Core'], []),
  strength('hack-squat', 'Hack Squat', 'Legs', 'Machine', ['Glutes'], []),
  strength('leg-press', 'Leg Press', 'Legs', 'Machine', ['Glutes'], []),
  strength('leg-extension', 'Leg Extension', 'Legs', 'Machine', [], ['quad extension']),
  strength('seated-leg-curl', 'Seated Leg Curl', 'Hamstrings', 'Machine', [], ['hamstring curl']),
  strength('lying-leg-curl', 'Lying Leg Curl', 'Hamstrings', 'Machine', [], []),
  strength('romanian-deadlift', 'Romanian Deadlift', 'Hamstrings', 'Barbell', ['Glutes', 'Back'], ['rdl']),
  strength('dumbbell-romanian-deadlift', 'Dumbbell Romanian Deadlift', 'Hamstrings', 'Dumbbell', ['Glutes'], ['db rdl']),
  strength('walking-lunge', 'Walking Lunge', 'Legs', 'Dumbbell', ['Glutes', 'Core'], ['lunges']),
  strength('bulgarian-split-squat', 'Bulgarian Split Squat', 'Legs', 'Dumbbell', ['Glutes', 'Core'], ['rear foot elevated split squat']),
  strength('standing-calf-raise', 'Standing Calf Raise', 'Calves', 'Machine', [], []),
  strength('seated-calf-raise', 'Seated Calf Raise', 'Calves', 'Machine', [], []),

  strength('barbell-hip-thrust', 'Barbell Hip Thrust', 'Glutes', 'Barbell', ['Hamstrings'], ['hip thrust']),
  strength('glute-bridge', 'Glute Bridge', 'Glutes', 'Bodyweight', ['Hamstrings'], []),
  strength('cable-kickback', 'Cable Glute Kickback', 'Glutes', 'Cable', ['Hamstrings'], ['glute kickback']),
  strength('hip-abduction', 'Hip Abduction Machine', 'Glutes', 'Machine', [], ['abductor machine']),
  strength('kettlebell-swing', 'Kettlebell Swing', 'Glutes', 'Kettlebell', ['Hamstrings', 'Core'], ['kb swing']),

  strength('overhead-press', 'Barbell Overhead Press', 'Shoulders', 'Barbell', ['Triceps', 'Core'], ['military press', 'ohp']),
  strength('seated-dumbbell-press', 'Seated Dumbbell Shoulder Press', 'Shoulders', 'Dumbbell', ['Triceps'], ['db shoulder press']),
  strength('arnold-press', 'Arnold Press', 'Shoulders', 'Dumbbell', ['Triceps'], []),
  strength('lateral-raise', 'Dumbbell Lateral Raise', 'Shoulders', 'Dumbbell', [], ['side raise']),
  strength('cable-lateral-raise', 'Cable Lateral Raise', 'Shoulders', 'Cable', [], []),
  strength('reverse-pec-deck', 'Reverse Pec Deck', 'Shoulders', 'Machine', ['Back'], ['rear delt fly']),
  strength('face-pull', 'Face Pull', 'Shoulders', 'Cable', ['Back'], []),
  strength('upright-row', 'Upright Row', 'Shoulders', 'Barbell', ['Traps'], ['tirate al mento bilanciere EZ', 'EZ bar upright row']),
  strength('barbell-shrug', 'Barbell Shrug', 'Traps', 'Barbell', [], ['shrugs']),

  strength('barbell-curl', 'Barbell Curl', 'Biceps', 'Barbell', ['Forearms'], ['bicep curl']),
  strength('dumbbell-curl', 'Dumbbell Curl', 'Biceps', 'Dumbbell', ['Forearms'], ['db curl', 'alternating dumbbell curl', 'curl manubri alternato']),
  strength('hammer-curl', 'Hammer Curl', 'Biceps', 'Dumbbell', ['Forearms'], ['alternating hammer curl', 'hammer curl manubri alternato']),
  strength('preacher-curl', 'Preacher Curl', 'Biceps', 'Machine', [], []),
  strength('cable-curl', 'Cable Curl', 'Biceps', 'Cable', [], []),
  strength('close-grip-bench', 'Close-Grip Bench Press', 'Triceps', 'Barbell', ['Chest'], ['close grip bench']),
  strength('triceps-pushdown', 'Triceps Pushdown', 'Triceps', 'Cable', [], ['rope pushdown', 'push down corda']),
  strength('overhead-triceps-extension', 'Overhead Triceps Extension', 'Triceps', 'Cable', [], []),
  strength('skull-crusher', 'EZ-Bar Skull Crusher', 'Triceps', 'Barbell', [], ['lying triceps extension']),
  strength('bench-dip', 'Bench Dip', 'Triceps', 'Bodyweight', ['Chest'], []),

  strength('plank', 'Plank', 'Core', 'Bodyweight', ['Shoulders'], []),
  strength('hanging-leg-raise', 'Hanging Leg Raise', 'Core', 'Bodyweight', ['Hip flexors'], []),
  strength('cable-crunch', 'Cable Crunch', 'Core', 'Cable', [], []),
  strength('ab-wheel-rollout', 'Ab Wheel Rollout', 'Core', 'Bodyweight', ['Shoulders'], ['ab rollout']),
  strength('russian-twist', 'Russian Twist', 'Core', 'Bodyweight', ['Obliques'], []),
  strength('pallof-press', 'Pallof Press', 'Core', 'Cable', ['Obliques'], []),
  strength('farmers-carry', "Farmer's Carry", 'Full body', 'Dumbbell', ['Core', 'Forearms', 'Traps'], ['farmer walk']),
  strength('clean-and-press', 'Clean and Press', 'Full body', 'Barbell', ['Legs', 'Shoulders', 'Core'], []),

  strength('smith-machine-squat', 'Smith Machine Squat', 'Legs', 'Machine', ['Glutes'], ['smith squat']),
  strength('good-morning', 'Barbell Good Morning', 'Hamstrings', 'Barbell', ['Glutes', 'Back'], ['good mornings']),
  strength('cable-pullover', 'Cable Pullover', 'Back', 'Cable', ['Core'], ['straight arm pullover']),
  strength('landmine-press', 'Landmine Press', 'Shoulders', 'Barbell', ['Chest', 'Triceps'], []),
  strength('nordic-hamstring-curl', 'Nordic Hamstring Curl', 'Hamstrings', 'Bodyweight', ['Glutes'], ['nordic curl']),
  strength('wrist-curl', 'Dumbbell Wrist Curl', 'Forearms', 'Dumbbell', [], ['forearm curl']),
  strength('cable-wood-chop', 'Cable Wood Chop', 'Core', 'Cable', ['Obliques'], ['woodchopper']),
  strength('hip-adduction', 'Hip Adduction Machine', 'Legs', 'Machine', [], ['adductor machine']),
] as const;

export const EXERCISE_MUSCLES = [
  'Chest',
  'Back',
  'Legs',
  'Hamstrings',
  'Calves',
  'Glutes',
  'Shoulders',
  'Traps',
  'Biceps',
  'Triceps',
  'Forearms',
  'Core',
  'Full body',
] as const;

const customExercises = new Map<string, Exercise>();

/** Makes the user's own exercises available to synchronous lookups. The fitness store calls this whenever it reads them. */
export function registerCustomExercises(exercises: readonly Exercise[]) {
  customExercises.clear();
  for (const exercise of exercises) customExercises.set(exercise.id, exercise);
}

export function getCatalogExercise(exerciseId: string) {
  return EXERCISE_CATALOG.find((exercise) => exercise.id === exerciseId) ?? customExercises.get(exerciseId) ?? null;
}

/** Bundled exercises plus the user's own. */
export function allExercises(): Exercise[] {
  return [...customExercises.values(), ...EXERCISE_CATALOG];
}

export const EXERCISE_EQUIPMENT = [...new Set(EXERCISE_CATALOG.map((exercise) => exercise.equipment))].sort();
