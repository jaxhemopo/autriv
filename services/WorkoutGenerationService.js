import { supabase } from '../supabaseClient';
import { BodyPartTrackingService } from './BodyPartTrackingService';

export class WorkoutGenerationService {
  // ==========================================
  // CONSTANTS & CONFIG
  // ==========================================
  static MUSCLE_MAP = {
    'Abdominals': ['abs', 'core'],
    'Abdominal': ['abs', 'core'],
    'Abs': ['abs', 'core'],
    'Core': ['core', 'abs'],
    'Lower Abs': ['abs', 'core'],
    'Obliques': ['obliques', 'core'],
    'Back': ['back', 'lats'], 'Back (Lats)': ['lats', 'back'],
    'Back (Lats, Rhomboids)': ['lats', 'back', 'rhomboids'],
    'Upper Back': ['back', 'rhomboids', 'traps'], 'Lower Back': ['lower_back', 'back'],
    'Lats': ['lats', 'back'], 'Rhomboids': ['rhomboids', 'back'],
    'Shoulders': ['shoulders'], 'Shoulders (Lateral Deltoids)': ['shoulders', 'lateral_delts'],
    'Rear Deltoids': ['rear_delts', 'shoulders'],
    'Biceps': ['biceps'], 'Triceps': ['triceps'], 'Forearms': ['forearms'],
    'Chest': ['chest'], 'Chest (Upper)': ['chest', 'upper_chest'],
    'Quadriceps': ['quadriceps', 'legs', 'thighs'], 'Hamstrings': ['hamstrings', 'legs'],
    'Glutes': ['glutes', 'butt', 'buttocks', 'hips'], 'Hip Flexors': ['hip_flexors'], 'Hips': ['hips', 'hip_flexors', 'glutes'],
    'Calves': ['calves', 'legs'], 'Soleus (Calves)': ['calves', 'legs'],
    'Trapezius': ['traps'], 'Adductors': ['adductors', 'legs'], 'Abductors': ['abductors', 'legs'],
    'Full Body': ['full_body'], 'Cardiovascular': ['cardio'],
    'Legs': ['quadriceps', 'hamstrings', 'glutes', 'calves']
  };

  static GOLD_STANDARD_EXERCISES = [
    'barbell squat', 'barbell back squat', 'barbell squats',
    'barbell deadlift', 'deadlift', 'dead lift',
    'barbell bench press', 'bench press',
    'barbell overhead press', 'military press', 'overhead press',
    'barbell row', 'barbell bent over row', 'bent over row',
    'pull up', 'pull-up', 'chin up', 'chin-up'
  ];

  static EXCLUDED_FROM_RANDOM_GENERATION = [
    'zercher squat', 'zercher squats', 'jefferson squat', 'jefferson squats',
    'anderson squat', 'anderson squats', 'hack squat', 'hack squats'
  ];

  // ==========================================
  // SWAP HELPER
  // ==========================================
  static async getReplacementConditioningExercise(currentExerciseNames = [], equipment = [], forceBodyweight = false) {
    try {
      const allExercises = await this.getConditioningExercises('Circuit Item', null);

      if (!allExercises || allExercises.length === 0) return null;

      const validCandidates = allExercises.filter(ex => {
        const isDuplicate = currentExerciseNames.includes(ex.exercise_name);
        const equipmentToCheck = forceBodyweight ? ['bodyweight'] : equipment;
        const hasEquipment = this.exerciseUsesAvailableEquipment(ex, equipmentToCheck);

        return !isDuplicate && hasEquipment;
      });

      if (validCandidates.length === 0) return null;

      return validCandidates[Math.floor(Math.random() * validCandidates.length)];
    } catch (error) {
      console.error('Error getting replacement exercise:', error);
      return null;
    }
  }

  // ==========================================
  // PUBLIC GENERATION METHODS
  // ==========================================

  static async generateFullBodyWorkout(userId, difficulty = 'intermediate', equipment = ['barbell', 'dumbbells', 'bodyweight']) {
    const structure = [
      { type: 'lower_compound_any', name: 'Lower Compound', category: 'squat' },
      { type: 'upper_compound_any', name: 'Upper Compound', category: 'push' },
      { type: 'lower_accessory', name: 'Lower Accessory', category: 'unilateral' },
      { type: 'upper_accessory', name: 'Upper Accessory', category: 'accessory' },
      { type: 'core', name: 'Core', category: 'core' }
    ];
    return this.runGenerationPipeline(userId, difficulty, equipment, structure, 'full_body', 'Full Body Workout');
  }

  static async generateLowerBodyWorkout(userId, difficulty = 'intermediate', equipment = [], allowPower = false, includeFinisher = false) {
    const structure = [
      { type: 'squat_primary', name: 'Squat Primary', category: 'squat', priority: 1 },
      { type: 'hinge_primary', name: 'Hinge Primary', category: 'hinge', priority: 2 },
      { type: 'unilateral_knee', name: 'Unilateral Knee', category: 'unilateral', priority: 3 },
      { type: 'unilateral_hip', name: 'Unilateral Hip', category: 'unilateral', priority: 4 },
      { type: 'calves_or_adductors', name: 'Calves/Adductors', category: 'accessory', priority: 5 },
      { type: 'core', name: 'Core', category: 'core', priority: 6 }
    ];
    if (allowPower) structure.unshift({ type: 'power_primer', name: 'Power Primer', category: 'power', priority: 0 });
    if (includeFinisher) structure.push({ type: 'finisher', name: 'Metabolic Finisher', category: 'finisher', priority: 7 });
    return this.runGenerationPipeline(userId, difficulty, equipment, structure, 'lower_body', 'Lower Body Workout');
  }

  static async generateUpperBodyWorkout(userId, difficulty = 'intermediate', equipment = []) {
    const structure = [
      { type: 'horizontal_push', name: 'Horizontal Push', category: 'push' },
      { type: 'horizontal_pull', name: 'Horizontal Pull', category: 'pull' },
      { type: 'vertical_push', name: 'Vertical Push', category: 'push' },
      { type: 'vertical_pull', name: 'Vertical Pull', category: 'pull' },
      { type: 'rear_delts_traps', name: 'Rear Delts/Traps', category: 'accessory' },
      { type: 'core', name: 'Core', category: 'core' }
    ];
    return this.runGenerationPipeline(userId, difficulty, equipment, structure, 'upper_body', 'Upper Body Workout');
  }

  static async generateConditioningWorkout(userId, executionStyle = 'Single Item', intensity = 'medium', duration = 30, specificExercises = null) {
    if (executionStyle === 'Circuit' || executionStyle === 'Circuit Item') {
      return this.generateCircuitWorkout(userId, intensity, duration, specificExercises);
    } else {
      return this.generateCardioWorkout(userId, intensity, duration);
    }
  }

  static async generateCardioWorkout(userId, intensity = 'medium', duration = 30) {
    try {
      const recentExercises = await this.getRecentExercises(userId, 30);
      const allExercises = await this.getConditioningExercises('Single Item', null);

      if (allExercises.length === 0) throw new Error(`No Cardio exercises found`);

      const availableExercises = allExercises.filter(ex => !this.isExerciseSimilar(ex.exercise_name, recentExercises));
      const pool = availableExercises.length > 0 ? availableExercises : allExercises;

      const selected = pool.sort(() => Math.random() - 0.5).slice(0, 1);
      const generatedExercises = selected.map(exercise => {
        // Parse duration from DB (e.g., "20 minutes") or use default
        let exerciseDuration = duration;
        if (exercise.duration) {
          const match = String(exercise.duration).match(/(\d+)/);
          if (match) exerciseDuration = parseInt(match[1], 10);
        }

        return {
          ...exercise,
          sets: 1,
          reps: `${exerciseDuration} min`,
          duration_seconds: exerciseDuration * 60,
          rest_time: 0,
          block_type: 'cardio',
          block_name: 'Cardio Session',
          category: 'conditioning',
          intensity: exercise.intensity || intensity // Pass intensity from DB
        };
      });

      // Calculate total estimated duration
      const totalDuration = generatedExercises.reduce((sum, ex) => sum + (ex.duration_seconds / 60), 0);

      return {
        workout_name: `Cardio - Single Focus`,
        workout_type: 'conditioning',
        difficulty: generatedExercises[0].intensity || intensity || 'intermediate', // Use exercise intensity
        estimated_duration: Math.ceil(totalDuration),
        exercises: generatedExercises,
        equipment_needed: [...new Set(generatedExercises.map(e => e.equipment).filter(e => e && e !== 'None'))],
        execution_style: 'Single Item',
      };
    } catch (error) {
      console.error('Error generating cardio workout:', error);
      throw error;
    }
  }

  static async generateCircuitWorkout(userId, intensity = 'medium', duration = 30, specificExercises = null) {
    try {
      const recentExercises = await this.getRecentExercises(userId, 30);

      // If specific exercises aren't provided, fetch them
      let selectedExercises = specificExercises;
      if (!selectedExercises) {
        const allExercises = await this.getConditioningExercises('Circuit Item', null);
        if (allExercises.length === 0) throw new Error(`No Circuit exercises found`);

        const availableExercises = allExercises.filter(ex => !this.isExerciseSimilar(ex.exercise_name, recentExercises));
        const pool = availableExercises.length > 0 ? availableExercises : allExercises;

        const targetCount = 4; // Fixed at 4 exercises
        const shuffled = [...pool].sort(() => Math.random() - 0.5);

        if (shuffled.length >= targetCount) {
          selectedExercises = shuffled.slice(0, targetCount);
        } else {
          // If not enough unique, fill with duplicates allowed or just use what we have
          selectedExercises = shuffled;
          // Logic to fill up to 4 if needed could go here, but assuming DB has enough
        }
      }

      const safeIntensity = (intensity || 'medium').toLowerCase();
      let protocol = { work: 30, rest: 30, rounds: 3, round_rest: 60, label: 'Medium' };

      if (safeIntensity.includes('high') || safeIntensity.includes('hard')) {
        protocol = { work: 40, rest: 20, rounds: 3, round_rest: 60, label: 'High' };
      } else if (safeIntensity.includes('low') || safeIntensity.includes('easy') || safeIntensity.includes('beginner')) {
        protocol = { work: 20, rest: 40, rounds: 3, round_rest: 60, label: 'Easy' };
      }

      const timeline = [];
      let totalSeconds = 0;

      for (let round = 1; round <= protocol.rounds; round++) {
        selectedExercises.forEach((ex, index) => {
          const isLastExerciseInRound = index === selectedExercises.length - 1;
          const isLastRound = round === protocol.rounds;

          // Work
          timeline.push({
            ...ex,
            step_type: 'work',
            name: ex.exercise_name,
            duration: protocol.work,
            round: round,
            total_rounds: protocol.rounds,
            video_url: ex.short_url,
            equipment: ex.equipment,
          });
          totalSeconds += protocol.work;

          // Rest
          if (isLastRound && isLastExerciseInRound) {
            // Finish - no rest after very last step
          } else {
            const restDuration = isLastExerciseInRound ? protocol.round_rest : protocol.rest;
            timeline.push({
              step_type: 'rest',
              name: isLastExerciseInRound ? 'Round Rest' : 'Rest',
              duration: restDuration,
              round: round,
              total_rounds: protocol.rounds,
              next_up: isLastExerciseInRound ? selectedExercises[0].exercise_name : selectedExercises[index + 1].exercise_name
            });
            totalSeconds += restDuration;
          }
        });
      }

      const circuitContainer = {
        exercise_name: `Circuit (${protocol.label})`,
        category: 'circuit',
        block_type: 'conditioning',
        block_name: 'Full Session',
        sets: protocol.rounds,
        reps: `${protocol.work}s On / ${protocol.rest}s Off`,
        rest_time: 0,
        duration_seconds: totalSeconds,
        circuit_timeline: timeline,
        circuit_exercises: selectedExercises,
        equipment_needed: [...new Set(selectedExercises.map(e => e.equipment).filter(e => e && e !== 'None'))],
      };

      return {
        workout_name: `Conditioning - Circuit (${safeIntensity})`,
        workout_type: 'conditioning',
        difficulty: safeIntensity,
        estimated_duration: Math.ceil(totalSeconds / 60),
        exercises: [circuitContainer],
        equipment_needed: circuitContainer.equipment_needed,
        execution_style: 'Circuit',
      };

    } catch (error) {
      console.error('Error generating circuit workout:', error);
      throw error;
    }
  }

  static async generateMobilityWorkout(userId, focusAreas = null, duration = 20) {
    try {
      const recentExercises = await this.getRecentExercises(userId, 30);
      const allExercises = await this.getMobilityExercises(focusAreas);

      if (allExercises.length === 0) throw new Error('No mobility exercises found');

      const availableExercises = allExercises.filter(ex => !this.isExerciseSimilar(ex.exercise_name, recentExercises));
      const pool = availableExercises.length > 0 ? availableExercises : allExercises;

      const numExercises = Math.min(10, Math.max(6, pool.length));
      const selectedExercises = [...pool].sort(() => Math.random() - 0.5).slice(0, numExercises);

      const generatedExercises = selectedExercises.map(ex => {
        // Parse duration string into seconds
        // Examples: "45", "45s", "30 secs", "1 min", "30-60s"
        let seconds = 45; // default fallback

        if (ex.duration) {
          const str = String(ex.duration).toLowerCase();
          const numMatch = str.match(/(\d+)/);

          if (numMatch) {
            let val = parseFloat(numMatch[1]);

            // Check for minute indicators - be more specific than just 'm'
            if (str.includes('min')) {
              val = val * 60;
            } else if (str.includes('m') && !str.includes('s')) {
              // Handle "1m" but not "10s" or "30ms"
              // Ensure 'm' isn't part of 'min' already handled, and not just a stray 'm'
              const mIndex = str.indexOf('m');
              const hasDigitBefore = mIndex > 0 && /\d/.test(str[mIndex - 1]);
              if (hasDigitBefore) {
                val = val * 60;
              }
            }

            seconds = Math.round(val);
          }
        }

        return {
          ...ex,
          sets: 1,
          reps: ex.duration || '45 sec',
          duration_seconds: seconds,
          rest_time: 15,
          block_type: 'mobility',
          block_name: ex.focus_area || 'Mobility'
        };
      });

      return {
        workout_name: 'Mobility & Flexibility',
        workout_type: 'mobility',
        difficulty: 'beginner',
        estimated_duration: Math.ceil(generatedExercises.reduce((sum, ex) => sum + (ex.duration_seconds + (ex.rest_time || 15)), 0) / 60),
        exercises: generatedExercises,
        equipment_needed: [...new Set(generatedExercises.map(e => e.equipment).filter(e => e && e !== 'None'))],
        focus_areas: focusAreas ? focusAreas.split(',') : null,
      };

    } catch (error) {
      console.error('Error generating mobility workout:', error);
      throw error;
    }
  }

  static async runGenerationPipeline(userId, difficulty, equipment, structure, workoutType, workoutNamePrefix) {
    try {
      const recentExercises = await this.getRecentExercises(userId, 30);
      const bodyPartFatigue = await this.getBodyPartFatigue(userId);
      const generatedExercises = [];
      let totalDuration = 0;

      console.log(`[WorkoutGen] Starting generation for ${workoutType}. Equipment: ${equipment.join(', ')}`);

      const fullCatalog = await this.getExercisesCatalog(difficulty);
      const equipmentFilteredCatalog = fullCatalog.filter(ex => this.exerciseUsesAvailableEquipment(ex, equipment));

      console.log(`[WorkoutGen] Catalog: ${fullCatalog.length} -> Filtered: ${equipmentFilteredCatalog.length}`);

      for (const block of structure) {
        let exercise = await this.selectExerciseGeneric(block, equipmentFilteredCatalog, recentExercises, bodyPartFatigue, generatedExercises);

        // Fallback: If no exercise found for a specific compound/accessory block, try a broader search
        if (!exercise) {
          console.log(`[WorkoutGen] Primary match failed for ${block.type}, attempting fallback...`);
          let fallbackBlock = { ...block };

          if (block.type.includes('lower')) fallbackBlock.type = 'lower_compound_any';
          else if (block.type.includes('upper')) fallbackBlock.type = 'upper_compound_any';
          else if (block.type === 'core') fallbackBlock.type = 'core'; // Core is already broad but just in case

          if (fallbackBlock.type !== block.type) {
            exercise = await this.selectExerciseGeneric(fallbackBlock, equipmentFilteredCatalog, recentExercises, bodyPartFatigue, generatedExercises);
          }

          // Final fallback: any exercise from the filtered catalog that hasn't been used
          if (!exercise && equipmentFilteredCatalog.length > 0) {
            console.log(`[WorkoutGen] Fallback failed for ${block.type}, selecting random active exercise...`);
            const unused = equipmentFilteredCatalog.filter(ex => !this.isExerciseInCurrentWorkout(ex.exercise_name, generatedExercises));
            if (unused.length > 0) exercise = unused[Math.floor(Math.random() * unused.length)];
          }
        }

        if (exercise) {
          let { sets, reps } = this.getSetsReps(block.type, difficulty, workoutType);
          let restTime = this.getRestTime(block.type, difficulty, workoutType);

          if (this.isTimeBasedExercise(exercise)) {
            reps = this.getTimeBasedDuration(difficulty);
          }

          generatedExercises.push({
            ...exercise,
            sets: this.generateSets(exercise, sets, reps),
            rest_time: restTime,
            block_type: block.type,
            block_name: block.name,
            suggested_reps: reps
          });

          totalDuration += this.calculateBlockDuration(sets, reps, restTime);
        } else {
          console.log(`[WorkoutGen] CRITICAL: No exercise found for block: ${block.type} after fallbacks.`);
        }
      }

      const addedDuration = await this.ensureCoreExerciseAtEnd(generatedExercises, equipmentFilteredCatalog, difficulty, workoutType, equipment);
      totalDuration += addedDuration;

      return {
        workout_name: `${workoutNamePrefix} - ${difficulty.charAt(0).toUpperCase() + difficulty.slice(1)}`,
        workout_type: workoutType,
        difficulty: difficulty,
        estimated_duration: totalDuration,
        exercises: generatedExercises,
        equipment_needed: equipment,
        body_parts_targeted: this.getTargetedBodyParts(generatedExercises)
      };

    } catch (error) {
      console.error(`Error generating ${workoutType}:`, error);
      throw error;
    }
  }

  static async selectExerciseGeneric(block, availableExercises, recentExercises, bodyPartFatigue, currentWorkout) {
    if (!availableExercises || availableExercises.length === 0) return null;

    const matches = availableExercises.filter(ex => this.exerciseMatchesBlock(ex, block));

    if (block.type === 'core') {
      console.log(`[WorkoutGen] Core Matches: ${matches.length}.`);
    }

    if (matches.length === 0) return null;

    const nonDuplicates = matches.filter(ex => !this.isExerciseInCurrentWorkout(ex.exercise_name, currentWorkout));
    if (nonDuplicates.length === 0) return null;

    if (block.type === 'core') {
      const selected = nonDuplicates[Math.floor(Math.random() * nonDuplicates.length)];
      return selected;
    }

    const scored = nonDuplicates.map(ex => ({
      ...ex,
      score: this.calculateScore(ex, recentExercises, bodyPartFatigue, block, currentWorkout) + (Math.random() * 5)
    })).sort((a, b) => b.score - a.score);

    if (block.type.includes('squat') || block.type.includes('hinge')) {
      console.log(`[WorkoutGen] Top candidates for ${block.type}:`, scored.slice(0, 5).map(s => `${s.exercise_name}(${Math.round(s.score)})`).join(', '));
    }

    const topScore = scored[0].score;
    const topTier = scored.filter(ex => ex.score >= topScore - 20);
    const midTier = scored.filter(ex => ex.score >= topScore - 40 && ex.score < topScore - 20);

    let candidatePool = [...topTier];
    if (candidatePool.length < 5) candidatePool = [...candidatePool, ...midTier.slice(0, 5)];
    candidatePool = candidatePool.slice(0, 15);

    const fresh = candidatePool.filter(ex => !this.isExerciseSimilar(ex.exercise_name, recentExercises));
    const finalPool = fresh.length >= 3 ? fresh : candidatePool;

    finalPool.sort((a, b) => b.score - a.score);
    const splitIndex = Math.ceil(finalPool.length / 2);
    const topHalf = finalPool.slice(0, splitIndex);
    const bottomHalf = finalPool.slice(splitIndex);

    const selectionPool = (Math.random() < 0.7 && topHalf.length > 0) ? topHalf : (bottomHalf.length > 0 ? bottomHalf : topHalf);

    const selected = selectionPool[Math.floor(Math.random() * selectionPool.length)];
    if (block.type.includes('squat') || block.type.includes('hinge') || block.type.includes('compound')) {
      console.log(`[WorkoutGen] Selected for ${block.type}: ${selected.exercise_name} (Score: ${Math.round(selected.score)})`);
    }
    return selected;
  }

  static calculateScore(exercise, recentExercises, bodyPartFatigue, block, currentWorkout) {
    let score = 100;
    const exName = exercise.exercise_name || exercise.name || '';
    if (!exName) return 0;

    const recentMatch = recentExercises.find(r => r.normalized_name === exName.toLowerCase().trim());
    if (recentMatch) {
      const daysAgo = (Date.now() - new Date(recentMatch.date).getTime()) / (86400000);
      score -= Math.max(0, 100 - (daysAgo * 10));
      score -= (recentMatch.frequency || 1) * 30;
    }
    if (this.isExerciseSimilar(exercise.exercise_name, recentExercises)) score -= 40;
    if (exercise.muscle_groups) {
      exercise.muscle_groups.forEach(mg => score += (10 - (bodyPartFatigue[mg] || 0)) * 5);
    }
    const equip = exercise.equipment_needed || [];
    if (block.type.includes('squat') || block.type.includes('hinge')) {
      if (equip.includes('barbell') || equip.includes('trap_bar')) score += 30;
      else if (equip.includes('dumbbells')) score += 20;
    } else {
      if (equip.includes('barbell')) score += 20;
      else if (equip.includes('dumbbells')) score += 15;
      else if (equip.includes('bodyweight')) score += 5;
    }
    const isUnilateral = exercise.exercise_name.toLowerCase().match(/single|split|lunge|one/);
    const bilateralCount = currentWorkout.filter(ex => ex.category === 'compound' && !ex.exercise_name.toLowerCase().match(/single|split|lunge/)).length;
    if (bilateralCount > 2 && isUnilateral) score += 20;
    if (block.type === 'power_primer' && exercise.exercise_name.match(/jump|swing/i)) score += 15;

    // Gold Standard Prioritization
    const normalizedExName = exName.toLowerCase().trim();
    const isGoldStandard = this.GOLD_STANDARD_EXERCISES.some(gs => {
      // Match exact or if the exercise name contains the gold standard phrase 
      // AND isn't a known specific variation that should be less favored (like Zercher)
      if (normalizedExName === gs) return true;
      if (normalizedExName.includes(gs)) {
        // Exclude specific variations from the generic bonus
        if (normalizedExName.includes('zercher')) return false;
        if (normalizedExName.includes('hack')) return false;
        if (normalizedExName.includes('split')) return false;
        if (normalizedExName.includes('single leg')) return false;
        return true;
      }
      return false;
    });

    if (isGoldStandard) {
      score += 60; // Significant boost for classic lifts

      // Exact Match "Tier 0" Bonus
      if (this.GOLD_STANDARD_EXERCISES.includes(normalizedExName)) {
        score += 20;
        console.log(`[WorkoutGen] Exact Match Bonus: ${exName} (+20)`);
      }

      console.log(`[WorkoutGen] Boosting Gold Standard: ${exName} (+60)`);
    }

    // Niche Variation Penalty for Primary Blocks
    if (block.type.includes('primary') || block.type.includes('compound')) {
      if (normalizedExName.includes('zercher') ||
        normalizedExName.includes('hack') ||
        normalizedExName.includes('split') ||
        normalizedExName.includes('jefferson') ||
        normalizedExName.includes('anderson')) {
        score -= 50;
        console.log(`[WorkoutGen] Penalizing variation in primary block: ${exName} (-50)`);
      }
    }

    return score;
  }

  static normalizeEquipmentList(equipmentStr) {
    if (!equipmentStr || !equipmentStr.trim()) return ['bodyweight'];
    return equipmentStr.split(',').map(e => {
      let norm = e.trim().toLowerCase();
      if (norm === 'body only' || norm === 'none' || norm === 'body weight' || norm === '-' || norm === 'n/a') return 'bodyweight';
      if (norm === 'dumbbell') return 'dumbbells';
      if (norm === 'kettlebells') return 'kettlebell';
      if (norm.includes('barbell')) return 'barbell';
      return norm;
    }).filter(Boolean);
  }

  static async getExercisesCatalog(difficulty) {
    try {
      const { data: raw, error: fbError } = await supabase
        .from('exercisedb')
        .select('"Exercise Name", URL, "Muscle Group", "Movement Pattern", Category, Equipment, Level, timed, "Est. Time Per Set (sec)"');
      if (fbError) throw fbError;

      let forcedCoreCount = 0;

      const processed = (raw || []).map((row) => {
        const muscleGroupStr = row['Muscle Group'] || '';
        const musclesRaw = muscleGroupStr.split(',').map(m => m.trim()).filter(Boolean);
        const muscle_groups = this.normalizeMuscleGroups(musclesRaw);

        const equipment_needed = this.normalizeEquipmentList(row.Equipment);

        const movementPattern = (row['Movement Pattern'] || '').toLowerCase();
        const dbCategory = (row.Category || '').toLowerCase();
        const nameLower = (row['Exercise Name'] || '').toLowerCase();

        let category = 'compound';

        if (nameLower.match(/crunch|sit(?:\s|-)?up|plank|leg raise|dead bug|russian twist|hollow|v(?:\s|-)?up|toe touch|wood\s?chop|pallof|bicycle/)) {
          category = 'core';
          forcedCoreCount++;
        }
        else if (dbCategory && ['core', 'isometric', 'isolation', 'compound', 'explosive'].some(c => dbCategory.includes(c))) {
          category = dbCategory;
        }
        else if (movementPattern.includes('isometric')) category = 'isometric';
        else if (movementPattern.includes('isolation')) category = 'isolation';
        else if (movementPattern.includes('core')) category = 'core';

        let body_region = 'full_body';
        if (muscle_groups.some(mg => ['chest', 'shoulders', 'biceps', 'triceps', 'back', 'lats'].includes(mg))) body_region = 'upper_body';
        else if (muscle_groups.some(mg => ['quadriceps', 'hamstrings', 'glutes', 'calves'].includes(mg))) body_region = 'lower_body';
        else if (muscle_groups.some(mg => ['core', 'abs', 'obliques'].includes(mg))) body_region = 'core';

        return {
          exercise_name: row['Exercise Name'],
          short_url: row.URL || null,
          muscle_groups,
          body_region,
          category,
          equipment_needed,
          difficulty_level: (row.Level || difficulty).toLowerCase(),
          is_active: true,
          timed: row.timed,
          est_time_per_set: row['Est. Time Per Set (sec)']
        };
      }).filter(e => {
        if (!e.exercise_name) return false;

        // 1. MUST have a video URL (User Requirement)
        if (!e.short_url) {
          // console.log(`[WorkoutGen] Excluded exercise WITHOUT URL: ${e.exercise_name}`);
          return false;
        }

        // 2. Exclude 'Advanced' level exercises from random generation
        if (e.difficulty_level === 'advanced') {
          console.log(`[WorkoutGen] Excluded Advanced exercise: ${e.exercise_name}`);
          return false;
        }

        // 3. Exclude niche/non-beginner variations from random generation pool
        const nameLower = e.exercise_name.toLowerCase().trim();
        if (this.EXCLUDED_FROM_RANDOM_GENERATION.some(ex => nameLower.includes(ex))) {
          console.log(`[WorkoutGen] Excluded Niche variation: ${e.exercise_name}`);
          return false;
        }

        return true;
      });
      return processed;

    } catch (e2) {
      console.error('Error querying exercisedb:', e2);
      return [];
    }
  }

  static async getConditioningExercises(executionStyle, intensity) {
    try {
      let query = supabase.from('conditioningdb').select('*');
      if (executionStyle) query = query.eq('"Execution Style"', executionStyle);
      const { data, error } = await query;
      if (error) throw error;

      return (data || []).map(row => ({
        exercise_name: row['Conditioning Name'],
        short_url: row['Video URL'],
        type: row.Type,
        intensity: row.Intensity,
        duration: row.Duration,
        equipment: row.Equipment || 'None',
        benefits: row.Benefits,
        execution_style: row['Execution Style'],
        category: 'conditioning',
        is_active: true
      }));
    } catch (error) {
      console.error('Error fetching conditioning:', error);
      return [];
    }
  }

  static async getMobilityExercises(focusArea) {
    try {
      const { data, error } = await supabase.from('mobilitydb').select('*');
      if (error) throw error;

      let rows = data || [];
      if (focusArea) {
        const areas = focusArea.split(',').map(f => f.trim().toLowerCase());
        rows = rows.filter(row => {
          const rowAreas = (row['Focus Area'] || '').toLowerCase();
          return areas.some(a => rowAreas.includes(a));
        });
      }

      return rows
        .filter(row => row.exercise_name)
        .map(row => ({
          exercise_name: row.exercise_name,
          short_url: row.url,
          focus_area: row.focus_area,
          type: row.type,
          equipment: row.equipment || 'None',
          duration: row.duration,
          category: 'mobility',
          is_active: true
        }));
    } catch (error) {
      console.error('Error fetching mobility:', error);
      return [];
    }
  }

  static async getRecentExercises(userId, days = 30) {
    try {
      const { data, error } = await supabase
        .from('user_created_workouts')
        .select('exercises, created_at')
        .eq('user_id', userId)
        .gte('created_at', new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString())
        .order('created_at', { ascending: false });
      if (error) throw error;
      const recentExercises = [];
      const counts = {};
      data.forEach(w => {
        if (w.exercises) w.exercises.forEach(e => {
          const n = (e.exercise_name || e.name || '').toLowerCase().trim();
          if (n) {
            recentExercises.push({ normalized_name: n, date: w.created_at });
            counts[n] = (counts[n] || 0) + 1;
          }
        });
      });
      return recentExercises.map(e => ({ ...e, frequency: counts[e.normalized_name] || 1 }));
    } catch (e) { return []; }
  }

  static async getBodyPartFatigue(userId) {
    try {
      const analytics = await BodyPartTrackingService.getUserBodyPartAnalytics(7);
      const fatigue = {};
      analytics.forEach(m => { fatigue[m.muscle_group] = Math.min(10, m.frequency * 2); });
      return fatigue;
    } catch (e) { return {}; }
  }

  static exerciseMatchesBlock(exercise, block) {
    if (!exercise.muscle_groups) return false;
    const name = exercise.exercise_name.toLowerCase();
    const muscles = exercise.muscle_groups;
    const region = exercise.body_region;
    const isLower = region === 'lower_body' || region === 'full_body';
    const isUpper = region === 'upper_body' || region === 'full_body';

    switch (block.type) {
      case 'lower_compound_a':
      case 'squat_primary':
        return isLower && muscles.includes('quadriceps') && exercise.category === 'compound' && !name.match(/single|split|lunge|step/);
      case 'lower_compound_b':
      case 'hinge_primary':
        return isLower && (muscles.includes('hamstrings') || muscles.includes('glutes')) && exercise.category === 'compound' && !name.match(/single|split|lunge|step/);
      case 'lower_compound_any':
        return isLower && exercise.category === 'compound' && !name.match(/single|split|lunge|step/);
      case 'unilateral_knee':
        return isLower && muscles.includes('quadriceps') && exercise.category === 'compound' && !!name.match(/single|split|lunge|step/);
      case 'unilateral_hip':
        return isLower && (muscles.includes('hamstrings') || muscles.includes('glutes')) && exercise.category === 'compound' && !!name.match(/single|split|lunge|step/);
      case 'lower_accessory':
        return isLower && (exercise.category === 'isolation' || exercise.category === 'accessory' || !!name.match(/single|split|lunge|step/));
      case 'horizontal_push':
        return isUpper && muscles.includes('chest') && exercise.category === 'compound';
      case 'horizontal_pull':
        return isUpper && muscles.includes('lats') && exercise.category === 'compound';
      case 'vertical_push':
        return isUpper && muscles.includes('shoulders') && exercise.category === 'compound';
      case 'vertical_pull':
        return isUpper && muscles.includes('lats') && exercise.category === 'compound';
      case 'upper_compound_any':
        return isUpper && exercise.category === 'compound' && !!name.match(/press|row|pull(?:\s|-)?up|push(?:\s|-)?up|dip/);
      case 'upper_accessory':
        return isUpper && (exercise.category === 'isolation' || exercise.category === 'accessory' || muscles.some(m => ['biceps', 'triceps', 'rear_delts', 'lateral_delts', 'shoulders', 'traps'].includes(m)));
      case 'rear_delts_traps':
        return isUpper && (muscles.includes('rear_delts') || muscles.includes('traps'));
      case 'calves_or_adductors':
        return isLower && (muscles.includes('calves') || muscles.includes('adductors'));
      case 'core':
        return this.isValidCoreExercise(exercise);
      case 'power_primer':
        return exercise.category === 'power';
      case 'finisher':
        return exercise.category === 'cardio' || exercise.category === 'power';
      default: return false;
    }
  }

  static async ensureCoreExerciseAtEnd(generatedExercises, allExercises, difficulty, workoutType, equipment) {
    const hasCore = generatedExercises.some(ex => ex.block_type === 'core');
    let existingCore = null;

    if (hasCore) {
      const idx = generatedExercises.findIndex(ex => ex.block_type === 'core');
      if (idx !== -1) {
        existingCore = generatedExercises[idx];
        generatedExercises.splice(idx, 1);
      }
    }

    const coreBlock = { type: 'core', name: 'Core', category: 'core' };
    let coreEx = await this.selectExerciseGeneric(coreBlock, allExercises, [], {}, generatedExercises);

    // If we failed to find a new core exercise, RETAIN the existing one if it was removed
    if (!coreEx && existingCore) {
      console.log(`[WorkoutGen] No new core exercise found, retaining existing: ${existingCore.exercise_name}`);
      coreEx = existingCore;
    }

    if (!coreEx) {
      coreEx = await this.getFallbackCoreExercise(equipment);
    }

    if (coreEx) {
      let { sets, reps } = this.getSetsReps('core', difficulty, workoutType);
      if (this.isTimeBasedExercise(coreEx)) reps = this.getTimeBasedDuration(difficulty);

      const addedDuration = this.calculateBlockDuration(sets, reps, 60);

      generatedExercises.push({
        ...coreEx,
        sets: coreEx.sets || this.generateSets(coreEx, sets, reps),
        rest_time: 60,
        block_type: 'core',
        block_name: 'Core Finisher',
        suggested_reps: reps
      });
      return addedDuration;
    }
    return 0;
  }

  static async getFallbackCoreExercise(equipment) {
    const fallbackExercises = [
      { exercise_name: 'Plank', muscle_groups: ['abs', 'core'], body_region: 'core', category: 'isometric', equipment_needed: ['bodyweight'] },
      { exercise_name: 'Dead Bug', muscle_groups: ['abs', 'core'], body_region: 'core', category: 'core', equipment_needed: ['bodyweight'] },
      { exercise_name: 'Russian Twist', muscle_groups: ['abs', 'core'], body_region: 'core', category: 'core', equipment_needed: ['bodyweight'] }
    ];
    const match = fallbackExercises.find(ex => this.exerciseUsesAvailableEquipment(ex, equipment));
    return match || fallbackExercises[0];
  }

  static isValidCoreExercise(exercise) {
    const name = (exercise.exercise_name || exercise.name || '').toLowerCase();
    if (!name) return false;

    // 1. Force inclusion if category matches
    if (exercise.category === 'core' || exercise.category === 'isometric') return true;

    // 2. Muscle group check with exclusion
    const muscles = exercise.muscle_groups || [];
    if (muscles.some(m => ['core', 'abs', 'obliques'].includes(m))) {
      // Safety: Don't allow heavy compounds that use core
      if (name.match(/squat|deadlift|bench|press|row|pull(?:\s|-)?up|chin(?:\s|-)?up|dip/)) return false;
      return true;
    }
    return false;
  }

  static isTimeBasedExercise(exercise) {
    const name = (exercise.exercise_name || exercise.name || '').toLowerCase();
    if (!name) return false;
    if (exercise.category === 'isometric') return true;
    if (name.includes('plank') || name.includes('hold') || name.includes('carry') || name.includes('wall sit')) return true;
    return false;
  }

  static getTimeBasedDuration(difficulty) {
    switch (difficulty) {
      case 'beginner': return '30-45s';
      case 'advanced': return '60-90s';
      default: return '45-60s';
    }
  }

  static isExerciseSimilar(exerciseName, recentExercises) {
    if (!exerciseName) return false;
    const normalized = exerciseName.toLowerCase().trim();
    if (recentExercises.some(recent => recent.normalized_name === normalized)) return true;
    const exerciseWords = normalized.split(/\s+/);
    return recentExercises.some(recent => {
      if (!recent.normalized_name) return false;
      const recentWords = recent.normalized_name.split(/\s+/);
      const commonWords = exerciseWords.filter(word =>
        word.length > 3 && !['barbell', 'dumbbell', 'with', 'using'].includes(word) && recentWords.includes(word)
      );
      return commonWords.length >= 2;
    });
  }

  static isExerciseInCurrentWorkout(exerciseName, currentWorkoutExercises) {
    if (!exerciseName || !currentWorkoutExercises || currentWorkoutExercises.length === 0) return false;
    const normalized = exerciseName.toLowerCase().trim();
    if (currentWorkoutExercises.some(c => (c.exercise_name || c.name || '').toLowerCase().trim() === normalized)) return true;
    return false;
  }

  static exerciseUsesAvailableEquipment(exercise, availableEquipment) {
    if (!exercise.equipment_needed || exercise.equipment_needed.length === 0) return true;
    if (exercise.equipment_needed.includes('bodyweight')) return true;
    return exercise.equipment_needed.some(e => availableEquipment.includes(e));
  }

  static normalizeMuscleGroups(labels) {
    const set = new Set();
    (labels || []).forEach(label => {
      const groups = typeof label === 'string' ? label.split(',') : [label];
      groups.forEach(g => {
        const clean = g.trim();
        if (!clean) return;
        if (this.MUSCLE_MAP[clean]) {
          this.MUSCLE_MAP[clean].forEach(m => set.add(m));
          return;
        }
        const key = Object.keys(this.MUSCLE_MAP).find(k => k.toLowerCase() === clean.toLowerCase());
        if (key) {
          this.MUSCLE_MAP[key].forEach(m => set.add(m));
        } else {
          set.add(clean.toLowerCase().replace(/\s+/g, '_'));
        }
      });
    });
    return Array.from(set);
  }

  static getSetsReps(blockType, difficulty, workoutType) {
    const defaults = { sets: 3, reps: '8-12' };
    if (difficulty === 'advanced') return { sets: 4, reps: '6-8' };
    return defaults;
  }

  static getRestTime(blockType, difficulty, workoutType) {
    if (blockType.includes('compound')) return 120;
    if (blockType === 'core') return 60;
    return 90;
  }

  static generateSets(exercise, numSets, repRange) {
    const sets = [];
    for (let i = 0; i < numSets; i++) {
      sets.push({ reps: repRange, weight: '', unit: 'kg', completed: false });
    }
    return sets;
  }

  static calculateBlockDuration(sets, repRange, restTime) {
    if (String(repRange).includes('s')) {
      const nums = String(repRange).match(/\d+/g);
      const avgSecs = nums ? (nums.reduce((a, b) => parseInt(a) + parseInt(b), 0) / nums.length) : 45;
      return (sets * avgSecs) + ((sets - 1) * restTime);
    }
    const parts = String(repRange).split('-');
    const avgReps = parts.length > 1 ? (parseInt(parts[0]) + parseInt(parts[1])) / 2 : parseInt(parts[0]) || 10;
    const timePerRep = 3;
    return (sets * avgReps * timePerRep) + ((sets - 1) * restTime);
  }

  static getTargetedBodyParts(exercises) {
    const bodyParts = new Set();
    exercises.forEach(ex => {
      if (ex.muscle_groups) ex.muscle_groups.forEach(g => bodyParts.add(g));
    });
    return Array.from(bodyParts);
  }
}