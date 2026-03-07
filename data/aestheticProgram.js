export const AESTHETIC_PROGRAM = {
    name: 'Aesthetic',
    description: 'Once you have your foundation, move here to focus on symmetry and detail. This program is designed to build "full, round muscle bellies" and sharpen definition. It introduces "Focus Sessions" to target lagging areas and create a polished, granite-hard look.',
    level: 'Intermediate to Advanced',
    vibe: 'Refine your physique.',
    duration_weeks: 10,
    phases: [
        {
            phaseNumber: 1,
            phaseName: 'Phase 1 - Foundation & Volume',
            weekRange: { start: 1, end: 3 },
            totalWorkoutsRequired: 9, // Cycle through 3 workouts 3 times
            uniqueWorkoutCount: 3,
            workouts: [
                {
                    workoutNumber: 1,
                    workoutName: 'Phase 1 - Workout 1',
                    exercises: [
                        { name: 'Barbell Squats', sets: '3', reps: '10-12', order: 1 },
                        { name: 'Barbell Bench Press', sets: '3', reps: '10-12', order: 2 },
                        { name: 'Barbell Rows', sets: '3', reps: '10-12', order: 3 },
                        { name: 'Dumbbell Shoulder Press', sets: '3', reps: '10-12', order: 4 },
                        { name: 'Dumbbell Side Lateral Raises', sets: '3', reps: '12-15', order: 5 },
                        { name: 'Barbell Curls', sets: '3', reps: '10-12', order: 6 },
                        { name: 'Dumbbell Skull Crushers', sets: '3', reps: '10-12', order: 7 },
                        { name: 'Plank', sets: '3', reps: '60 sec', order: 8 },
                        { name: 'Standing Calf Raises', sets: '3', reps: '15-20', order: 9 },
                    ]
                },
                {
                    workoutNumber: 2,
                    workoutName: 'Phase 1 - Workout 2',
                    exercises: [
                        { name: 'Walking Lunges', sets: '3', reps: '10 each leg', order: 1 },
                        { name: 'Incline Dumbbell Press', sets: '5', reps: '6-8', order: 2 },
                        { name: 'Seated Arnold Press', sets: '4', reps: '6-8', order: 3 },
                        { name: 'Rear Cable Flys', sets: '1', reps: '8-10', order: 4 },
                        { name: 'Alternating Supinating Curls', sets: '4', reps: '6-8', order: 5 },
                        { name: 'Dips', sets: '4', reps: '6-8', order: 6, notes: 'Weighted if necessary' },
                        { name: 'Decline Sit Ups', sets: '4', reps: '10-15', order: 7 },
                        { name: 'Seated Calf Raises', sets: '4', reps: '10-20', order: 8 },
                    ]
                },
                {
                    workoutNumber: 3,
                    workoutName: 'Phase 1 - Workout 3',
                    exercises: [
                        { name: 'Front Squats', sets: '3', reps: '8-12', order: 1 },
                        { name: 'T-Bar Rows', sets: '4', reps: '6-8', order: 2 },
                        { name: 'Dumbbell Press', sets: '4', reps: '6-8', order: 3 },
                        { name: 'Barbell Upright Rows', sets: '4', reps: '6-8', order: 4 },
                        { name: 'Preacher Curls', sets: '4', reps: '6-8', order: 5 },
                        { name: 'Seated Dumbbell Overhead Tricep Extensions', sets: '4', reps: '6-8', order: 6 },
                        { name: 'Ball Crunches', sets: '3', reps: '20', order: 7 },
                        { name: 'Standing Single Leg Calf Raises', sets: '3', reps: '20', order: 8 },
                    ]
                }
            ]
        },
        {
            phaseNumber: 2,
            phaseName: 'Phase 2 - Strength & Hypertrophy',
            weekRange: { start: 4, end: 7 },
            totalWorkoutsRequired: 12, // Cycle through 3 workouts 4 times
            uniqueWorkoutCount: 3,
            workouts: [
                {
                    workoutNumber: 1,
                    workoutName: 'Phase 2 - Workout 1',
                    exercises: [
                        { name: 'Barbell Squats', sets: '3', reps: '8-12', order: 1 },
                        { name: 'Barbell Bench Press', sets: '3', reps: '10-15', order: 2 },
                        { name: 'Single Arm Dumbbell Rows', sets: '3', reps: '8-12', order: 3 },
                        { name: 'Dumbbell Shrugs', sets: '3', reps: '8-12', order: 4 },
                        { name: 'Barbell Shoulder Press', sets: '3', reps: '8-12', order: 5 },
                        { name: 'Cable Lateral Raises', sets: '2', reps: '8-12', order: 6 },
                        { name: 'Barbell Curls', sets: '4', reps: '8-12', order: 7 },
                        { name: 'Dumbbell Skull Crushers', sets: '4', reps: '8-12', order: 8 },
                        { name: 'Leg Raises', sets: '3', reps: '10-20', order: 9 },
                        { name: 'Leg Press Calf Raises', sets: '3', reps: '10-20', order: 10 },
                    ]
                },
                {
                    workoutNumber: 2,
                    workoutName: 'Phase 2 - Workout 2',
                    exercises: [
                        { name: 'Deadlifts', sets: '3', reps: '8-12', order: 1 },
                        { name: 'Incline Dumbbell Press', sets: '3', reps: '8-12', order: 2 },
                        { name: 'Lat Pulldowns', sets: '3', reps: '8-12', order: 3 },
                        { name: 'Barbell Shrugs', sets: '3', reps: '8-12', order: 4 },
                        { name: 'Dumbbell Side Lateral Raises', sets: '3', reps: '8-12', order: 5 },
                        { name: 'Dumbbell Rear Lateral Raises', sets: '2', reps: '8-12', order: 6 },
                        { name: 'Alternating Hammer Curls', sets: '4', reps: '8-12', order: 7 },
                        { name: 'Incline Close Grip Press', sets: '4', reps: '8-12', order: 8 },
                        { name: 'Alternating V-Ups', sets: '3', reps: '10-20', order: 9 },
                        { name: 'Seated Calf Raises', sets: '3', reps: '10-20', order: 10 },
                    ]
                },
                {
                    workoutNumber: 3,
                    workoutName: 'Phase 2 - Workout 3',
                    exercises: [
                        { name: 'Single Leg Press', sets: '3', reps: '8-12', order: 1 },
                        { name: 'Snatch-Grip Deadlifts', sets: '2', reps: '10-12', order: 2 },
                        { name: 'T-Bar Rows', sets: '3', reps: '8-12', order: 3 },
                        { name: 'Incline Barbell Press', sets: '3', reps: '8-12', order: 4 },
                        { name: 'Dumbbell Shrugs', sets: '3', reps: '8-12', order: 5 },
                        { name: 'Rotational Dumbbell Press', sets: '3', reps: '8-12', order: 6 },
                        { name: 'Rear Cable Flys', sets: '2', reps: '10-12', order: 7 },
                        { name: 'Spider Curls', sets: '3', reps: '10-12', order: 8 },
                        { name: 'Dips', sets: '3', reps: '10-12', order: 9 },
                        { name: 'Decline Twists', sets: '3', reps: '10-12', order: 10 },
                        { name: 'Standing Calf Raises', sets: '3', reps: '10-20', order: 11 },
                    ]
                }
            ]
        },
        {
            phaseNumber: 3,
            phaseName: 'Phase 3 - Definition & Supersets',
            weekRange: { start: 8, end: 10 },
            totalWorkoutsRequired: 9, // Cycle through 3 workouts 3 times
            uniqueWorkoutCount: 3,
            workouts: [
                {
                    workoutNumber: 1,
                    workoutName: 'Phase 3 - Workout 1',
                    exercises: [
                        { name: 'Barbell Squats', sets: '4', reps: '8-12', order: 1, notes: 'SUPERSET with Front Loaded Dumbbell Squats' },
                        { name: 'Front Loaded Dumbbell Squats', sets: '4', reps: '8-12', order: 2, superset: 1 },
                        { name: 'Incline Barbell Press', sets: '4', reps: '8-12', order: 3, notes: 'SUPERSET with Dumbbell Flys' },
                        { name: 'Dumbbell Flys', sets: '4', reps: '10-15', order: 4, superset: 2 },
                        { name: 'Lat Pulldowns', sets: '4', reps: '8-12', order: 5, notes: 'SUPERSET with Single Arm Dumbbell Rows' },
                        { name: 'Single Arm Dumbbell Rows', sets: '4', reps: '10-15', order: 6, superset: 3 },
                        { name: 'Barbell Shoulder Press', sets: '4', reps: '8-12', order: 7, notes: 'SUPERSET with Dumbbell Rear Lateral Raises' },
                        { name: 'Dumbbell Rear Lateral Raises', sets: '4', reps: '10-15', order: 8, superset: 4 },
                        { name: 'Barbell Curls', sets: '4', reps: '8-12', order: 9, notes: 'SUPERSET with Alternating Hammer Curls' },
                        { name: 'Alternating Hammer Curls', sets: '4', reps: '10-15', order: 10, superset: 5 },
                        { name: 'Incline Close Grip Press', sets: '3', reps: '8-12', order: 11, notes: 'SUPERSET with Close Grip Push Ups' },
                        { name: 'Close Grip Push Ups', sets: '4', reps: '10-15', order: 12, superset: 6 },
                        { name: 'Hanging Leg Raises', sets: '4', reps: '8-12', order: 13 },
                        { name: 'Standing Calf Raises', sets: '4', reps: '10-15', order: 14 },
                        { name: 'Seated Calf Raises', sets: '4', reps: '10-15', order: 15 },
                    ]
                },
                {
                    workoutNumber: 2,
                    workoutName: 'Phase 3 - Workout 2',
                    exercises: [
                        { name: 'Deadlifts', sets: '4', reps: '5-7', order: 1, notes: 'SUPERSET with Pull Ups (AMRAP)' },
                        { name: 'Pull Ups', sets: '4', reps: '8-12', order: 2, superset: 1 },
                        { name: 'Lying Leg Curls', sets: '4', reps: '8-12', order: 3, notes: 'SUPERSET with Bulgarian Split Squats' },
                        { name: 'Bulgarian Split Squats', sets: '4', reps: '10-15', order: 4, superset: 2 },
                        { name: 'Barbell Bench Press', sets: '4', reps: '8-12', order: 5, notes: 'SUPERSET with Dumbbell Press' },
                        { name: 'Dumbbell Press', sets: '4', reps: '10-15', order: 6, superset: 3 },
                        { name: 'Dumbbell Shoulder Press', sets: '4', reps: '8-12', order: 7, notes: 'SUPERSET with Dumbbell Side Lateral Raises' },
                        { name: 'Dumbbell Side Lateral Raises', sets: '4', reps: '10-15', order: 8, superset: 4 },
                        { name: 'Barbell Curl 21\'s', sets: '4', reps: '7 (lower, upper, full)', order: 9 },
                        { name: 'Incline Skull Crusher 21\'s', sets: '4', reps: '7 (lower, upper, full)', order: 10 },
                        { name: 'Ball Crunches', sets: '3', reps: '10-20', order: 11 },
                        { name: 'Standing Single Leg Calf Raises', sets: '3', reps: '10-20', order: 12 },
                    ]
                },
                {
                    workoutNumber: 3,
                    workoutName: 'Phase 3 - Workout 3',
                    exercises: [
                        { name: 'Barbell Squats', sets: '4', reps: '8-12', order: 1, notes: 'SUPERSET with Sissy Squats' },
                        { name: 'Sissy Squats', sets: '4', reps: '10-15', order: 2, superset: 1 },
                        { name: 'Dumbbell Press', sets: '4', reps: '8-12', order: 3, notes: 'SUPERSET with Dumbbell Flys' },
                        { name: 'Dumbbell Flys', sets: '4', reps: '10-15', order: 4, superset: 2 },
                        { name: 'Supinated Bent Over Barbell Rows', sets: '4', reps: '8-12', order: 5, notes: 'SUPERSET with Single Arm Dumbbell Row' },
                        { name: 'Single Arm Dumbbell Row', sets: '4', reps: '10-15', order: 6, superset: 3 },
                        { name: 'Barbell Shoulder Press', sets: '4', reps: '8-12', order: 7, notes: 'SUPERSET with Barbell Upright Rows' },
                        { name: 'Barbell Upright Rows', sets: '4', reps: '10-15', order: 8, superset: 4 },
                        { name: 'Seated Alternating Supinating Curls', sets: '4', reps: '8-12', order: 9, notes: 'SUPERSET with Dumbbell Skull Crushers' },
                        { name: 'Dumbbell Skull Crushers', sets: '4', reps: '10-15', order: 10, superset: 5 },
                        { name: 'Ball Crunches', sets: '4', reps: '10-20', order: 11 },
                        { name: 'Plank', sets: '-', reps: '60 sec', order: 12 },
                        { name: 'Standing Calf Raises', sets: '4', reps: '10-20', order: 13 },
                    ]
                }
            ]
        }
    ]
};

export const AESTHETIC_FOCUS_SESSIONS = [
    { name: 'Hack Squats', focusArea: ['Glutes', 'Quadriceps'], category: 'Strength', equipment: 'Hack Squat Machine' },
    { name: 'Hip Bridges', focusArea: ['Glutes'], category: 'Strength', equipment: 'None' },
    { name: 'Donkey Kickbacks', focusArea: ['Glutes'], category: 'Strength', equipment: 'Ankle Weights, Cable Machine' },
    { name: 'Sumo Squats', focusArea: ['Glutes', 'Inner Thighs'], category: 'Strength', equipment: 'Barbell, Dumbbell' },
    { name: 'Tube Walking', focusArea: ['Glutes', 'Hips'], category: 'Activation', equipment: 'Resistance Band' },
    { name: 'Leg Extensions', focusArea: ['Quadriceps'], category: 'Isolation', equipment: 'Leg Extension Machine' },
    { name: 'Leg Press', focusArea: ['Quadriceps', 'Glutes'], category: 'Strength', equipment: 'Leg Press Machine' },
    { name: 'Lateral Lunges', focusArea: ['Quadriceps', 'Glutes'], category: 'Strength', equipment: 'Dumbbell, Kettlebell' },
    { name: 'Sissy Squats', focusArea: ['Quadriceps'], category: 'Isolation', equipment: 'None, Sissy Squat Machine' },
    { name: 'Bulgarian Split Squats', focusArea: ['Quadriceps', 'Glutes'], category: 'Strength', equipment: 'Dumbbells, Bench' },
    { name: 'Single Leg Toe Touches', focusArea: ['Quadriceps', 'Glutes'], category: 'Balance', equipment: 'None' },
    { name: 'Lying Leg Curls', focusArea: ['Hamstrings'], category: 'Isolation', equipment: 'Lying Leg Curl Machine' },
    { name: 'Seated Leg Curls', focusArea: ['Hamstrings'], category: 'Isolation', equipment: 'Seated Leg Curl Machine' },
    { name: 'Good Mornings', focusArea: ['Hamstrings', 'Lower Back'], category: 'Strength', equipment: 'Barbell' },
    { name: 'Romanian Deadlifts', focusArea: ['Hamstrings', 'Glutes'], category: 'Strength', equipment: 'Barbell, Dumbbell' },
    { name: 'Alternating Lunges', focusArea: ['Quadriceps', 'Glutes'], category: 'Strength', equipment: 'None, Dumbbells' },
    { name: 'Standing Calf Raises', focusArea: ['Calves'], category: 'Isolation', equipment: 'None, Machine, Dumbbells' },
    { name: 'Seated Calf Raises', focusArea: ['Calves'], category: 'Isolation', equipment: 'Seated Calf Raise Machine' },
    { name: 'Leg Press Calf Raises', focusArea: ['Calves'], category: 'Isolation', equipment: 'Leg Press Machine' },
    { name: 'Jump Rope', focusArea: ['Calves', 'Cardiovascular'], category: 'Cardio, Plyometrics', equipment: 'Jump Rope' },
    { name: 'Dumbbell Fly', focusArea: ['Chest'], category: 'Isolation', equipment: 'Dumbbells' },
    { name: 'Incline Dumbbell Fly', focusArea: ['Upper Chest'], category: 'Isolation', equipment: 'Incline Bench, Dumbbells' },
    { name: 'Decline Dumbbell Fly', focusArea: ['Lower Chest'], category: 'Isolation', equipment: 'Decline Bench, Dumbbells' },
    { name: 'Cable Flys', focusArea: ['Chest'], category: 'Isolation', equipment: 'Cable Machine' },
    { name: 'Cable Crossovers', focusArea: ['Chest'], category: 'Isolation', equipment: 'Cable Machine' },
    { name: 'Pec Decks', focusArea: ['Chest'], category: 'Isolation', equipment: 'Pec Deck Machine' },
    { name: 'Cable Rows', focusArea: ['Back'], category: 'Strength', equipment: 'Cable Machine' },
    { name: 'Seated Rows', focusArea: ['Back'], category: 'Strength', equipment: 'Seated Row Machine, Cable Machine' },
    { name: 'Straight Arm Pulldowns', focusArea: ['Lats'], category: 'Isolation', equipment: 'Cable Machine' },
    { name: 'Pullovers', focusArea: ['Lats', 'Chest'], category: 'Strength', equipment: 'Dumbbell, Barbell' },
    { name: 'Hammer Strength Row', focusArea: ['Back'], category: 'Strength', equipment: 'Hammer Strength Machine' },
    { name: 'Behind The Neck Pulldowns', focusArea: ['Lats'], category: 'Strength', equipment: 'Lat Pulldown Machine' },
    { name: 'Barbell Shrugs', focusArea: ['Traps'], category: 'Strength', equipment: 'Barbell' },
    { name: 'Dumbbell Shrugs', focusArea: ['Traps'], category: 'Strength', equipment: 'Dumbbells' },
    { name: 'Farmer Carries', focusArea: ['Traps', 'Forearms', 'Core'], category: 'Strength', equipment: 'Dumbbells, Kettlebells' },
    { name: 'Barbell Shoulder Press', focusArea: ['Shoulders'], category: 'Strength', equipment: 'Barbell, Rack' },
    { name: 'Cable Lateral Raises', focusArea: ['Shoulders (Lateral Deltoid)'], category: 'Isolation', equipment: 'Cable Machine' },
    { name: 'Rear Cable Flys', focusArea: ['Shoulders (Rear Deltoid)'], category: 'Isolation', equipment: 'Cable Machine' },
    { name: 'Cable Upright Rows', focusArea: ['Shoulders', 'Traps'], category: 'Strength', equipment: 'Cable Machine' },
    { name: 'Zottman Curls', focusArea: ['Biceps', 'Forearms'], category: 'Strength', equipment: 'Dumbbells' },
    { name: 'Concentration Curls (Arnold Style)', focusArea: ['Biceps'], category: 'Isolation', equipment: 'Dumbbell' },
    { name: 'Reverse Curls', focusArea: ['Forearms', 'Brachialis'], category: 'Strength', equipment: 'Barbell, Dumbbell' },
    { name: 'Cable Curls', focusArea: ['Biceps'], category: 'Isolation', equipment: 'Cable Machine' },
    { name: 'Dumbbell Kickbacks', focusArea: ['Triceps'], category: 'Isolation', equipment: 'Dumbbell' },
    { name: 'Dumbbell Overhead Tricep Extension', focusArea: ['Triceps'], category: 'Isolation', equipment: 'Dumbbell' },
    { name: 'Cable Tricep Extensions', focusArea: ['Triceps'], category: 'Isolation', equipment: 'Cable Machine' },
    { name: 'Ball Crunches', focusArea: ['Abs'], category: 'Core', equipment: 'Stability Ball' },
    { name: 'Hanging Leg Raises', focusArea: ['Abs', 'Hip Flexors'], category: 'Core', equipment: 'Pull-up Bar' },
    { name: 'Alternating V-Ups', focusArea: ['Abs', 'Obliques'], category: 'Core', equipment: 'None' },
    { name: 'Decline Sit Ups', focusArea: ['Abs'], category: 'Core', equipment: 'Decline Bench' }
];

// Helper to find focus sessions by muscle
export function getFocusSessionsByMuscle(muscles) {
    if (!muscles || muscles.length === 0) return [];
    return AESTHETIC_FOCUS_SESSIONS.filter(session =>
        muscles.some(m => session.focusArea.map(fa => fa.toLowerCase()).some(faItem => faItem.includes(m.toLowerCase())))
    );
}
