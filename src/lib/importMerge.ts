// 2026-12-21: one off custom exercises made when the Caliber history was imported, each
// paired with the library (or program) exercise it really is. Program variations such as
// B-Stance Hip Thrust are not here and stay custom. Used by the start up merge in
// migrations.ts and by the importer, so a later import of these names lands on the target.
// No imports here on purpose: importer.ts and migrations.ts both use it.

export const IMPORT_MERGE_NAMES: ReadonlyArray<readonly [string, string]> = [
  ['Ab Wheel Kneeling Rollout', 'lib:Ab_Roller'],
  ['Alternating Full Plank', 'lib:Plank'],
  ['Alternating Toe Touch', 'lib:Toe_Touchers'],
  ['Barbell Push Crunch', 'lib:Press_Sit-Up'],
  ['Dumbbell Push Sit-Up', 'lib:Press_Sit-Up'],
  ['Barbell Squat (Low-Bar)', 'lib:Barbell_Squat'],
  ['Barbell Underhand Bent-Over Row', 'lib:Reverse_Grip_Bent-Over_Rows'],
  ['Barbell Wide Grip Bench Press (Guillotine)', 'lib:Barbell_Guillotine_Bench_Press'],
  ['Barbell shrug hypertrophy', 'lib:Barbell_Shrug'],
  ['Cable Hip Abduction', 'lib:Thigh_Abductor'],
  ['Cable Lat Close Grip Pulldown', 'lib:Close-Grip_Front_Lat_Pulldown'],
  ['Cable Rope Curls', 'lib:Cable_Hammer_Curls_-_Rope_Attachment'],
  ['Cable Single Arm Lat Pulldown', 'lib:One_Arm_Lat_Pulldown'],
  ['Cable Single Arm Lateral Raise', 'lib:Cable_Seated_Lateral_Raise'],
  ['Cable Standing Fly', 'lib:Cable_Crossover'],
  ['Dumbbell 3-Point Row', 'lib:One-Arm_Dumbbell_Row'],
  ['Dumbbell Bench Glute Bridge', 'lib:Barbell_Hip_Thrust'],
  ['Hip Thurster', 'lib:Barbell_Hip_Thrust'],
  ['Dumbbell Fly', 'lib:Dumbbell_Flyes'],
  ['Dumbbell Fly (hypertrophy)', 'lib:Dumbbell_Flyes'],
  ['Dumbbell Incline Bench Press', 'lib:Incline_Dumbbell_Press'],
  ['Dumbbell Incline Fly - strength', 'lib:Incline_Dumbbell_Flyes'],
  ['Dumbbell Incline Squeeze Press', 'lib:Incline_Dumbbell_Bench_With_Palms_Facing_In'],
  ['Dumbbell Lateral Raise', 'lib:Side_Lateral_Raise'],
  ['Dumbbell lateral raise hypertrophy', 'lib:Side_Lateral_Raise'],
  ['Dumbbell Rear Delt Row', 'lib:Barbell_Rear_Delt_Row'],
  ['Dumbbell Standing Rear Lateral Raise', 'lib:Seated_Bent-Over_Rear_Delt_Raise'],
  ['EZ Bar Seated Tricep Extension', 'lib:Standing_Overhead_Barbell_Triceps_Extension'],
  ['Floor T-Bar Row', 'lib:T-Bar_Row_with_Handle'],
  ['Lateral Grip Weighted Pull Up', '7b2577a9-f43d-56f4-b555-433216c1fbec'],
  ['Lying Leg-Hip Raise', 'lib:Flat_Bench_Lying_Leg_Raise'],
  ['Machine Assisted Tricep Dip', 'lib:Dip_Machine'],
  ['Machine Hack Press', 'lib:Hack_Squat'],
  ['Machine Incline Chest Press', 'lib:Leverage_Incline_Chest_Press'],
  ['Machine Pec Deck Fly', 'lib:Butterfly'],
  ['Machine Seated Hip Adduction', 'lib:Thigh_Adductor'],
  ['Machine Seated Leg Press', 'lib:Leg_Press'],
  ['Sled 45° Leg Press', 'lib:Leg_Press'],
  ['Single Arm Landmine Press', '021c7465-5abe-563e-a740-d74f2303921a'],
  ['Single Arm Pec Deck Flies', 'lib:Reverse_Machine_Flyes'],
  ['Smith Machine Romanian Deadlift', 'lib:Romanian_Deadlift'],
  ['Underhand pull ups', 'lib:Chin-Up'],
  ['Weighted Underhand Pull-ups', 'lib:Chin-Up'],
  ['Weighted Chest Dip', 'lib:Dips_-_Chest_Version']
];

let keyed: Map<string, string> | null = null;

/** The exercise an imported one off custom name merges into, by matchKey(); undefined if none. */
export function importMergeTarget(key: string, matchKey: (n: string) => string): string | undefined {
  if (!keyed) keyed = new Map(IMPORT_MERGE_NAMES.map(([n, id]) => [matchKey(n), id]));
  return keyed.get(key);
}
