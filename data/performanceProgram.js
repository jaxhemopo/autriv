export const PERFORMANCE_PROGRAM = {
    name: 'Performance',
    description: 'For those who want their strength to move in the real world. This program shifts the focus to multi-planar movement and explosive power. It bridges the gap between looking strong and being truly athletic, increasing your "strength gas tank" and agility.',
    level: 'Intermediate to Advanced',
    vibe: 'Functional power.',
    duration_weeks: 12,
    phases: [
        {
            phaseNumber: 1,
            phaseName: 'Phase 1',
            weekRange: { start: 1, end: 3 },
            totalWorkoutsRequired: 12, // 4 workouts per week * 3 weeks
            uniqueWorkoutCount: 3,
            workouts: [
                {
                    workoutNumber: 1,
                    workoutName: 'Phase 1 - Workout 1',
                    exercises: [
                        { name: 'Barbell Squats', sets: 5, reps: '3' },
                        { name: 'Bench Press', sets: 3, reps: '3' },
                        { name: 'High Pull', sets: 3, reps: '3' },
                        { name: 'Pull-ups', sets: 3, reps: '3-6' },
                        { name: 'Overhead Press (Push Press)', sets: 2, reps: '5' },
                        { name: 'MAPS Side Chop', sets: 2, reps: '15-20 per side' }
                    ]
                },
                {
                    workoutNumber: 2,
                    workoutName: 'Phase 1 - Workout 2',
                    exercises: [
                        { name: 'Deadlift', sets: 5, reps: '6' },
                        { name: 'Walking Lunges', sets: 3, reps: '20' },
                        { name: 'Weighted Dips', sets: 3, reps: '3-6' },
                        { name: 'MAPS Strength Row', sets: 3, reps: '3-6' },
                        { name: 'One Arm Kettlebell Shoulder Press', sets: 3, reps: '3-6 per arm' },
                        { name: 'Downward Chop', sets: 3, reps: '15-20 per side' }
                    ]
                },
                {
                    workoutNumber: 3,
                    workoutName: 'Phase 1 - Workout 3',
                    exercises: [
                        { name: 'Front Squat', sets: 3, reps: '3-6' },
                        { name: 'Incline Press', sets: 3, reps: '3-6' },
                        { name: 'Single Arm Cable Row Split Stance', sets: 3, reps: '10-12' },
                        { name: 'Rubber Band Pull-A-Parts (Heavy)', sets: 3, reps: '10-12' },
                        { name: 'MAPS External Rotation (Light Band)', sets: 3, reps: '15-20' },
                        { name: 'MAPS Suitcase Carry', sets: 3, reps: '30 seconds each direction' }
                    ]
                }
            ]
        },
        {
            phaseNumber: 2,
            phaseName: 'Phase 2',
            weekRange: { start: 4, end: 6 },
            totalWorkoutsRequired: 12,
            uniqueWorkoutCount: 3,
            workouts: [
                {
                    workoutNumber: 1,
                    workoutName: 'Phase 2 - Workout 1',
                    exercises: [
                        { name: 'MAPS Matrix Lunges', sets: 4, reps: '18' },
                        { name: 'Renegade Row to Push Up', sets: 4, reps: '10-15' },
                        { name: 'One Arm Kettlebell Squat Press', sets: 4, reps: '15-20' },
                        { name: 'MAPS Rotational Lunge', sets: 4, reps: '10-15 each side' },
                        { name: 'Landmine Rotations', sets: 4, reps: '15-20' }
                    ]
                },
                {
                    workoutNumber: 2,
                    workoutName: 'Phase 2 - Workout 2',
                    exercises: [
                        { name: 'Squat (2/0/2 Tempo)', sets: 4, reps: '15-20' },
                        { name: 'Kettlebell Single Leg Deadlift', sets: 4, reps: '15-20' },
                        { name: 'MAPS High/Low Press', sets: 4, reps: '15-20' },
                        { name: 'Bench Press', sets: 4, reps: '4-6', supersetGroup: 1 },
                        { name: 'Push Up With Rotation', sets: 4, reps: '15-20', supersetGroup: 1 }
                    ]
                },
                {
                    workoutNumber: 3,
                    workoutName: 'Phase 2 - Workout 3',
                    exercises: [
                        { name: 'Zercher Squat', sets: 4, reps: '15-20' },
                        { name: 'Dunphy Squat', sets: 4, reps: '15-20' },
                        { name: 'Stick ISO Drivers', sets: 4, reps: '15-20' },
                        { name: 'Stick Single Arm ISO Chest', sets: 4, reps: '4-6' },
                        { name: 'Stick Lateral Drivers', sets: 4, reps: '15-20' },
                        { name: 'Supinated Pull-Ups', sets: 3, reps: 'Failure - 2' }
                    ]
                }
            ]
        },
        {
            phaseNumber: 3,
            phaseName: 'Phase 3',
            weekRange: { start: 7, end: 9 },
            totalWorkoutsRequired: 12,
            uniqueWorkoutCount: 2,
            workouts: [
                {
                    workoutNumber: 1,
                    workoutName: 'Phase 3 - Workout 1',
                    exercises: [
                        { name: 'Box Jump', sets: 4, reps: '10-15' },
                        { name: 'Kettlebell Swings', sets: 4, reps: '15-20' },
                        { name: 'Ice Skaters', sets: 4, reps: '15-20' },
                        { name: 'Plyo Push-Ups', sets: 4, reps: '15-20' },
                        { name: 'Barbell Squat (5 sec down, Explode up)', sets: 4, reps: '15-20' }
                    ]
                },
                {
                    workoutNumber: 2,
                    workoutName: 'Phase 3 - Workout 2',
                    exercises: [
                        { name: 'Single Arm Dumbbell Snatch', sets: 4, reps: '15-20 each arm' },
                        { name: 'Alternating Lunge Jumps', sets: 4, reps: '15-20 each leg' },
                        { name: 'Band Speed Row', sets: 4, reps: '15-20' },
                        { name: 'MAPS Power Punch', sets: 4, reps: '15-20' },
                        { name: 'Deadlift Speed Pulls', sets: 4, reps: '5' }
                    ]
                }
            ]
        },
        {
            phaseNumber: 4,
            phaseName: 'Phase 4',
            weekRange: { start: 10, end: 12 },
            totalWorkoutsRequired: 12,
            uniqueWorkoutCount: 2,
            workouts: [
                {
                    workoutNumber: 1,
                    workoutName: 'Phase 4 - Workout 1',
                    execution_style: 'circuit',
                    exercises: [
                        { name: 'Barbell Squat', sets: 4, reps: '45 seconds' },
                        { name: 'Assisted or Bodyweight Pull ups', sets: 4, reps: '30 seconds' },
                        { name: 'Push Ups', sets: 4, reps: '45 seconds' },
                        { name: 'MAPS Instinctive Intervals (Treadmill)', sets: 1, reps: '15 minutes', isFinisher: true }
                    ]
                },
                {
                    workoutNumber: 2,
                    workoutName: 'Phase 4 - Workout 2',
                    execution_style: 'circuit',
                    exercises: [
                        { name: 'Double Swings', block_name: 'Kettlebell Complex', sets: 4, reps: '20 reps', video_url: 'https://www.youtube.com/shorts/0f5oD464u1Q' },
                        { name: 'Front Loaded Squat', block_name: 'Kettlebell Complex', sets: 4, reps: '15 reps', video_url: 'https://www.youtube.com/shorts/l3TxmNX6C8' },
                        { name: 'Rotating Shoulder Press', block_name: 'Kettlebell Complex', sets: 4, reps: '10 reps', video_url: 'https://www.youtube.com/shorts/c3axcYKJYho' },
                        { name: 'Depth Push-Up', block_name: 'Kettlebell Complex', sets: 4, reps: '10 reps', video_url: 'https://www.youtube.com/watch?v=F-aqEJOiKVg' }
                    ]
                }
            ]
        }
    ]
};
