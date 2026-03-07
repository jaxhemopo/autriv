/**
 * SupersetWorkoutBuilder - Utility for creating superset workout structures
 * Supports the JSONB format for program_sessions.exercises column
 */

export class SupersetWorkoutBuilder {
  constructor() {
    this.exercises = [];
  }

  /**
   * Add a superset to the workout
   * @param {Array} exercises - Array of exercise objects for the superset
   * @returns {SupersetWorkoutBuilder} - For method chaining
   */
  addSuperset(exercises) {
    if (!Array.isArray(exercises) || exercises.length < 2) {
      throw new Error('Superset must contain at least 2 exercises');
    }

    // Validate that all exercises in the superset have the same number of sets
    const sets = exercises[0].sets;
    const allSameSets = exercises.every(ex => ex.sets === sets);
    if (!allSameSets) {
      throw new Error('All exercises in a superset must have the same number of sets');
    }

    this.exercises.push({
      superset: exercises
    });

    return this;
  }

  /**
   * Add a single exercise to the workout
   * @param {Object} exercise - Exercise object
   * @returns {SupersetWorkoutBuilder} - For method chaining
   */
  addExercise(exercise) {
    if (!exercise.name || !exercise.sets || !exercise.reps) {
      throw new Error('Exercise must have name, sets, and reps');
    }

    this.exercises.push(exercise);
    return this;
  }

  /**
   * Add a tri-set (3 exercises) to the workout
   * @param {Array} exercises - Array of 3 exercise objects
   * @returns {SupersetWorkoutBuilder} - For method chaining
   */
  addTriSet(exercises) {
    if (!Array.isArray(exercises) || exercises.length !== 3) {
      throw new Error('Tri-set must contain exactly 3 exercises');
    }

    // Validate that all exercises have the same number of sets
    const sets = exercises[0].sets;
    const allSameSets = exercises.every(ex => ex.sets === sets);
    if (!allSameSets) {
      throw new Error('All exercises in a tri-set must have the same number of sets');
    }

    this.exercises.push({
      superset: exercises
    });

    return this;
  }

  /**
   * Add a circuit (4+ exercises) to the workout
   * @param {Array} exercises - Array of exercise objects for the circuit
   * @returns {SupersetWorkoutBuilder} - For method chaining
   */
  addCircuit(exercises) {
    if (!Array.isArray(exercises) || exercises.length < 4) {
      throw new Error('Circuit must contain at least 4 exercises');
    }

    // Validate that all exercises have the same number of sets
    const sets = exercises[0].sets;
    const allSameSets = exercises.every(ex => ex.sets === sets);
    if (!allSameSets) {
      throw new Error('All exercises in a circuit must have the same number of sets');
    }

    this.exercises.push({
      superset: exercises
    });

    return this;
  }

  /**
   * Get the final workout structure
   * @returns {Array} - Array ready for JSONB storage
   */
  build() {
    return this.exercises;
  }

  /**
   * Clear all exercises and start over
   * @returns {SupersetWorkoutBuilder} - For method chaining
   */
  clear() {
    this.exercises = [];
    return this;
  }

  /**
   * Get the total number of exercises in the workout
   * @returns {number} - Total exercise count
   */
  getExerciseCount() {
    let count = 0;
    this.exercises.forEach(item => {
      if (item.superset) {
        count += item.superset.length;
      } else {
        count += 1;
      }
    });
    return count;
  }

  /**
   * Get the estimated duration of the workout
   * @param {number} restBetweenSets - Rest time between sets in seconds
   * @param {number} restBetweenExercises - Rest time between exercises in seconds
   * @returns {number} - Estimated duration in minutes
   */
  getEstimatedDuration(restBetweenSets = 90, restBetweenExercises = 120) {
    let totalTime = 0;
    
    this.exercises.forEach((item, index) => {
      if (item.superset) {
        // Superset - calculate time for all exercises in the superset
        const maxSets = Math.max(...item.superset.map(ex => ex.sets));
        const exerciseTime = item.superset.length * 60; // 1 minute per exercise
        const restTime = (maxSets - 1) * restBetweenSets;
        totalTime += exerciseTime + restTime;
      } else {
        // Single exercise
        const exerciseTime = 60; // 1 minute per exercise
        const restTime = (item.sets - 1) * restBetweenSets;
        totalTime += exerciseTime + restTime;
      }

      // Add rest between exercises (except for the last one)
      if (index < this.exercises.length - 1) {
        totalTime += restBetweenExercises;
      }
    });

    return Math.ceil(totalTime / 60); // Convert to minutes
  }
}

/**
 * Predefined exercise templates for common movements
 */
export const ExerciseTemplates = {
  // Compound movements
  barbellSquat: (sets = 4, reps = "8-12", rest = 90, notes = "") => ({
    name: "Barbell Squats",
    sets,
    reps,
    rest_seconds: rest,
    notes
  }),

  deadlift: (sets = 4, reps = "5-8", rest = 120, notes = "") => ({
    name: "Deadlifts",
    sets,
    reps,
    rest_seconds: rest,
    notes
  }),

  benchPress: (sets = 4, reps = "8-12", rest = 90, notes = "") => ({
    name: "Barbell Bench Press",
    sets,
    reps,
    rest_seconds: rest,
    notes
  }),

  overheadPress: (sets = 4, reps = "6-10", rest = 90, notes = "") => ({
    name: "Overhead Press",
    sets,
    reps,
    rest_seconds: rest,
    notes
  }),

  // Isolation movements
  bicepCurls: (sets = 3, reps = "10-15", rest = 60, notes = "") => ({
    name: "Barbell Curls",
    sets,
    reps,
    rest_seconds: rest,
    notes
  }),

  tricepExtensions: (sets = 3, reps = "10-15", rest = 60, notes = "") => ({
    name: "Tricep Extensions",
    sets,
    reps,
    rest_seconds: rest,
    notes
  }),

  // Bodyweight movements
  pushUps: (sets = 3, reps = "10-20", rest = 60, notes = "") => ({
    name: "Push-ups",
    sets,
    reps,
    rest_seconds: rest,
    notes
  }),

  pullUps: (sets = 3, reps = "6-12", rest = 90, notes = "") => ({
    name: "Pull-ups",
    sets,
    reps,
    rest_seconds: rest,
    notes
  })
};

/**
 * Example usage:
 * 
 * const workout = new SupersetWorkoutBuilder()
 *   .addSuperset([
 *     ExerciseTemplates.barbellSquat(4, "8-12"),
 *     ExerciseTemplates.deadlift(4, "5-8")
 *   ])
 *   .addExercise(ExerciseTemplates.benchPress(4, "8-12"))
 *   .addSuperset([
 *     ExerciseTemplates.bicepCurls(3, "10-15"),
 *     ExerciseTemplates.tricepExtensions(3, "10-15")
 *   ])
 *   .build();
 */
