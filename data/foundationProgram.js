// Foundation (Anabolic) Program Definition
// This defines the complete program structure with all exercises, sets, reps, and phases

const FOUNDATION_PROGRAM = {
  name: 'Anabolic',
  description: 'The essential starting point for the Autriv journey. This program focuses on building a "hard and dense" foundation of strength and correcting muscle imbalances. It uses a high-frequency approach to prime your metabolism and set the stage for more advanced sculpting or athletic work.',
  level: 'Beginner to Intermediate',
  vibe: 'Build your base.',
  duration_weeks: 12,
  phases: [
    {
      phaseNumber: 1,
      phaseName: 'Phase 1',
      weekRange: { start: 1, end: 3 },
      totalWorkoutsRequired: 4,
      uniqueWorkoutCount: 1,
      workouts: [
        {
          workoutNumber: 1,
          workoutName: 'Phase 1 - Workout 1',
          exercises: [
            { name: 'Barbell Squat', sets: '2', reps: '12-16', order: 1 },
            { name: 'Walking Lunges', sets: '1', reps: '16-20', order: 2 },
            { name: 'Barbell Deadlift', sets: '1', reps: '8-12', order: 3 },
            { name: 'Barbell Bench Press', sets: '2', reps: '12-16', order: 4 },
            { name: 'Dumbbell Rows', sets: '2', reps: '12-16', order: 5 },
            { name: 'Dumbbell Shrugs', sets: '2', reps: '12-16', order: 6 },
            { name: 'Standing Dumbbell Shoulder Press', sets: '2', reps: '12-16', order: 7 },
            { name: 'Rear Delt Flyes', sets: '1', reps: '12-16', order: 8 },
            { name: 'Barbell Curls', sets: '2', reps: '12-16', order: 9 },
            { name: 'Tricep Pressdown', sets: '2', reps: '12-16', order: 10 },
            { name: 'Isometric Planks', sets: '2', reps: '30-60 seconds', order: 11 },
            { name: 'Bodyweight Calf Raises', sets: '2', reps: '20-40', order: 12 },
          ]
        }
      ]
    },
    {
      phaseNumber: 2,
      phaseName: 'Phase 2',
      weekRange: { start: 4, end: 6 },
      totalWorkoutsRequired: 8,
      uniqueWorkoutCount: 2,
      workouts: [
        {
          workoutNumber: 1,
          workoutName: 'Phase 2 - Workout 1',
          exercises: [
            { name: 'Box Squats', sets: '1', reps: '10', order: 1 },
            { name: 'Barbell Squats', sets: '4-6', reps: '1-4', order: 2 },
            { name: 'Barbell Bench Press', sets: '4-6', reps: '1-4', order: 3 },
            { name: 'Weighted Pull-ups', sets: '2', reps: '1-6', order: 4 },
            { name: 'Barbell Shrugs', sets: '3', reps: '3-6', order: 5 },
            { name: 'Barbell Curls', sets: '2', reps: '6-8', order: 6 },
            { name: 'Barbell Skull Crushers', sets: '2', reps: '6-8', order: 7 },
            { name: 'Weighted Decline Sit-ups', sets: '5', reps: '8-12', order: 8 },
            { name: 'Standing Calf Raises', sets: '5', reps: '8-20', order: 9 },
          ]
        },
        {
          workoutNumber: 2,
          workoutName: 'Phase 2 - Workout 2',
          exercises: [
            { name: 'Good Mornings', sets: '1', reps: '10', order: 1 },
            { name: 'Barbell Deadlifts', sets: '4-6', reps: '1-4', order: 2 },
            { name: 'Standing Overhead Barbell Press', sets: '4-6', reps: '1-4', order: 3 },
            { name: 'Rear Delt Flyes', sets: '2', reps: '6-8', order: 4 },
            { name: 'Standing Dumbbell Shrugs', sets: '2', reps: '6-8', order: 5 },
            { name: 'Dumbbell Hammer Curls', sets: '2', reps: '6-8', order: 6 },
            { name: 'Dumbbell Overhead Tricep Extension', sets: '2', reps: '6-8', order: 7 },
            { name: 'Hanging Leg Raises', sets: '5', reps: '8-20', order: 8 },
            { name: 'Seated Calf Raises', sets: '3', reps: '8-20', order: 9 },
          ]
        }
      ]
    },
    {
      phaseNumber: 3,
      phaseName: 'Phase 3',
      weekRange: { start: 7, end: 9 },
      totalWorkoutsRequired: 6,
      uniqueWorkoutCount: 2,
      workouts: [
        {
          workoutNumber: 1,
          workoutName: 'Phase 3 - Workout 1',
          exercises: [
            { name: 'Barbell Squats', sets: '3', reps: '8-12', order: 1 },
            { name: 'Incline Barbell Chest Press', sets: '3', reps: '8-12', order: 2 },
            { name: 'Barbell Rows', sets: '3', reps: '8-12', order: 3 },
            { name: 'Standing Dumbbell Shrugs', sets: '3', reps: '8-12', order: 4 },
            { name: 'Rear Delt Flyes', sets: '2', reps: '8-12', order: 5 },
            { name: 'Lateral Raise', sets: '2', reps: '8-12', order: 6 },
            { name: 'Dumbbell Supinating Curls', sets: '3', reps: '8-12', order: 7 },
            { name: 'Weighted Dips', sets: '3', reps: '8-12', order: 8 },
            { name: 'Seated Calf Raises', sets: '3', reps: '8-12', order: 9 },
            { name: 'Hanging Leg Raises', sets: '3', reps: '8-20', order: 10 },
          ]
        },
        {
          workoutNumber: 2,
          workoutName: 'Phase 3 - Workout 2',
          exercises: [
            { name: 'Barbell Deadlifts', sets: '3', reps: '4-8', order: 1 },
            { name: 'Lying Leg Curls', sets: '1', reps: '8-12', order: 2 },
            { name: 'Barbell Shrugs', sets: '3', reps: '8-12', order: 3 },
            { name: 'Flat Dumbbell Chest Press', sets: '3', reps: '8-12', order: 4 },
            { name: 'Dumbbell Pullover', sets: '1', reps: '8-12', order: 5 },
            { name: 'Bodyweight Chin-ups', sets: '2', reps: '6-12', order: 6 },
            { name: 'Dumbbell Shoulder Press', sets: '3', reps: '8-12', order: 7 },
            { name: 'Barbell Curls', sets: '3', reps: '8-12', order: 8 },
            { name: 'Tricep Pressdowns', sets: '3', reps: '8-12', order: 9 },
            { name: 'Standing Calf Raises', sets: '3', reps: '8-12', order: 10 },
            { name: 'Bodyweight Decline Sit-ups', sets: '3', reps: '30-100', order: 11 },
          ]
        }
      ]
    },
    {
      phaseNumber: 4,
      phaseName: 'Phase 4',
      weekRange: { start: 10, end: 12 },
      totalWorkoutsRequired: 9,
      uniqueWorkoutCount: 3,
      workouts: [
        {
          workoutNumber: 1,
          workoutName: 'Phase 4 - Workout 1',
          exercises: [
            { name: 'Barbell Squats', sets: '3', reps: '8-15', order: 1 },
            { name: 'Sissy Squats', sets: '2', reps: '12-15', order: 2 },
            { name: 'Incline Barbell Chest Press', sets: '2', reps: '12-15', order: 3 },
            { name: 'Cable Crossovers', sets: '2', reps: '12-15', order: 4 },
            { name: 'Dumbbell Rows', sets: '2', reps: '8-12', order: 5 },
            { name: 'Dumbbell Pullovers', sets: '2', reps: '12-15', order: 6 },
            { name: 'Seated Dumbbell Shrugs', sets: '5', reps: '12-15', order: 7 },
            { name: 'Cable Rear Delt Flyes', sets: '2', reps: '12-15', order: 8 },
            { name: 'Barbell Upright Rows', sets: '2', reps: '12-15', order: 9 },
            { name: 'Dumbbell Supinating Curls', sets: '2', reps: '12-15', order: 10, superset: 1 },
            { name: 'Dumbbell Overhead Tricep Extension', sets: '2', reps: '12-15', order: 11, superset: 1 },
            { name: 'Hammer Cable Curls', sets: '2', reps: '12-15', order: 12, superset: 2 },
            { name: 'Rope Tricep Pressdowns', sets: '2', reps: '12-15', order: 13, superset: 2 },
            { name: 'Seated Calf Raises', sets: '2', reps: '12-15', order: 14 },
            { name: 'Standing Calf Raises', sets: '2', reps: '12-15', order: 15 },
            { name: 'Hanging Leg Raises', sets: '5', reps: '15-20', order: 16 },
          ]
        },
        {
          workoutNumber: 2,
          workoutName: 'Phase 4 - Workout 2',
          exercises: [
            { name: 'Barbell Deadlifts', sets: '2', reps: '6-8', order: 1 },
            { name: 'Leg Press', sets: '3', reps: '12-15', order: 2 },
            { name: 'Seated Cable Rows', sets: '2', reps: '12-15', order: 3 },
            { name: 'T-Bar Rows', sets: '2', reps: '8-12', order: 4 },
            { name: 'Dumbbell Shrugs', sets: '2', reps: '12-15', order: 5 },
            { name: 'Flat Dumbbell Bench Press', sets: '2', reps: '12-15', order: 6 },
            { name: 'Incline Dumbbell Flyes', sets: '2', reps: '12-15', order: 7 },
            { name: 'Close Grip Bench Press', sets: '2', reps: '12-15', order: 8, superset: 1 },
            { name: 'Cable Tricep Extension', sets: '2', reps: '12-15', order: 9, superset: 1 },
            { name: 'Preacher Curls', sets: '2', reps: '12-15', order: 10, superset: 2 },
            { name: 'Cable Curls', sets: '2', reps: '12-15', order: 11, superset: 2 },
            { name: 'Standing Calf Raises', sets: '3', reps: '15-20', order: 12 },
            { name: 'Leg Raises', sets: '5', reps: '15-20', order: 13 },
          ]
        },
        {
          workoutNumber: 3,
          workoutName: 'Phase 4 - Workout 3',
          exercises: [
            { name: 'Good Mornings', sets: '3', reps: '12-15', order: 1 },
            { name: 'Cable Rows', sets: '2', reps: '12-15', order: 2 },
            { name: 'Pulldowns', sets: '2', reps: '12-15', order: 3 },
            { name: 'Standing Dumbbell Shrugs', sets: '5', reps: '12-15', order: 4 },
            { name: 'Incline Barbell Chest Press', sets: '2', reps: '12-15', order: 5 },
            { name: 'Cable Chest Presses', sets: '2', reps: '15-20', order: 6 },
            { name: 'Barbell Behind Neck Shoulder Press', sets: '2', reps: '12-15', order: 7 },
            { name: 'Rear Delt Flyes', sets: '2', reps: '12-15', order: 8 },
            { name: 'Hammer Curls', sets: '2', reps: '12-15', order: 9, superset: 1 },
            { name: 'Dumbbell Skull Crushers', sets: '2', reps: '12-15', order: 10, superset: 1 },
            { name: 'Barbell Curls', sets: '2', reps: '12-15', order: 11, superset: 2 },
            { name: 'Bench Dips', sets: '2', reps: '12-15', order: 12, superset: 2 },
            { name: 'Seated Calf Raises', sets: '2', reps: '12-15', order: 13 },
            { name: 'Standing Calf Raises', sets: '2', reps: '12-15', order: 14 },
            { name: 'Hanging Leg Raises', sets: '5', reps: '15-20', order: 15 },
          ]
        }
      ]
    }
  ]
};

// Helper function to get workout by phase and workout number
function getWorkoutByPhaseAndNumber(phaseNumber, workoutNumber) {
  const phase = FOUNDATION_PROGRAM.phases.find(p => p.phaseNumber === phaseNumber);
  if (!phase) return null;
  return phase.workouts.find(w => w.workoutNumber === workoutNumber);
}

// Helper function to get phase by number
function getPhaseByNumber(phaseNumber) {
  return FOUNDATION_PROGRAM.phases.find(p => p.phaseNumber === phaseNumber);
}

// Helper function to get all workouts for a phase
function getWorkoutsForPhase(phaseNumber) {
  const phase = FOUNDATION_PROGRAM.phases.find(p => p.phaseNumber === phaseNumber);
  return phase ? phase.workouts : [];
}

module.exports = {
  FOUNDATION_PROGRAM,
  getWorkoutByPhaseAndNumber,
  getPhaseByNumber,
  getWorkoutsForPhase,
};

