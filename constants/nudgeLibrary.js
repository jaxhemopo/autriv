export const NUDGE_LIBRARY = [
    // ==========================================
    // 🥗 NUTRITION NUDGES (13 Items)
    // ==========================================

    // --- PRIORITY 1: REACTIVE (Immediate Meal Feedback) ---
    {
        id: 'high_fat_ratio',
        category: 'nutrition',
        priority: 1,
        text: (data) => `That last meal was heavy on fats (${Math.round(data.latestMeal?.fat || 0)}g). 🥑 To keep your 'Anabolic' profile balanced, prioritize ultra-lean protein like chicken or white fish for the rest of the day.`,
        condition: (data) => data.latestMeal && data.latestMeal.fat > 40
    },
    {
        id: 'protein_punch',
        category: 'nutrition',
        priority: 1,
        text: (data) => `Solid protein hit! 🥩 You banked ${Math.round(data.latestMeal?.protein || 0)}g in one sitting. This is exactly what we need to keep your muscle protein synthesis peaked.`,
        condition: (data) => data.latestMeal && data.latestMeal.protein > 40
    },
    {
        id: 'carb_spike',
        category: 'nutrition',
        priority: 1,
        text: (data) => `Large carb intake logged (${Math.round(data.latestMeal?.carbs || 0)}g). 🍚 Great for energy, but if you aren't training in the next 2 hours, take a 10-minute walk to help manage that glucose spike.`,
        condition: (data) => data.latestMeal && data.latestMeal.carbs > 80 && !data.isPostWorkout
    },
    {
        id: 'balanced_elite',
        category: 'nutrition',
        priority: 1,
        text: (data) => `Perfectly balanced log. 🎯 That meal hit the 'Golden Ratio' of protein to carbs for your current weight of ${data.currentWeight}kg.`,
        condition: (data) => data.latestMeal && data.latestMeal.protein > 25 && data.latestMeal.carbs > 30 && data.latestMeal.fat < 20
    },
    {
        id: 'anabolic_window_hit',
        category: 'nutrition',
        priority: 1,
        text: (data) => `I see you just finished a lift. 🏋️‍♂️ That ${Math.round(data.latestMeal?.protein || 0)}g of protein is arriving at the perfect time to kickstart recovery.`,
        condition: (data) => data.isPostWorkout && data.latestMeal && data.latestMeal.protein > 25
    },

    // --- PRIORITY 2: CONTEXTUAL (Daily Nutrition) ---
    {
        id: 'protein_pacer',
        category: 'nutrition',
        priority: 2,
        text: (data) => `It’s 4 PM and you’re behind on protein. 📉 You still need to hit your ${Math.round(data.targetProtein)}g daily target. Let's ramp up the intake now.`,
        condition: (data) => data.currentTime >= 16 && data.currentTime < 20 && (data.latestMeal?.total_protein || 0) < (data.targetProtein * 0.7) // Generic check
    },
    {
        id: 'calorie_buffer',
        category: 'nutrition',
        priority: 2,
        text: (data) => {
            const remaining = Math.round(Math.max(0, data.goalCalories - data.totalCalories));
            return `You have ${remaining} kcal left for today. 🍽️ Make them count—focus on slow-digesting protein sources before you shut down for the night.`;
        },
        condition: (data) => data.currentTime >= 18 && (data.goalCalories - data.totalCalories) > 300
    },
    {
        id: 'macro_mismatch',
        category: 'nutrition',
        priority: 2,
        text: "You've hit your Fat goal for the day, but you're low on Protein. ⚠️ Focus on 'Zero-Fat' protein sources like egg whites or shakes for the evening.",
        condition: (data) => data.currentTime > 17 && (data.totalCalories / data.goalCalories > 0.8)
    },

    // --- PRIORITY 3: IDLE (Nutrition Education) ---
    {
        id: 'weight_trend',
        category: 'nutrition',
        priority: 3,
        text: (data) => `Current weight: ${Math.round(data.currentWeight)}kg. To maintain your current momentum toward your ${data.userGoal}, keep today's protein baseline at ${Math.round(data.targetProtein)}g.`,
        condition: (data) => true
    },
    {
        id: 'fasted_defense',
        category: 'nutrition',
        priority: 3,
        text: "Waking up in a catabolic state? ☀️ Your first meal is your best defense. Break the fast with at least 40g of high-quality protein.",
        condition: (data) => data.currentTime < 10
    },
    {
        id: 'meal_frequency',
        category: 'nutrition',
        priority: 3,
        text: (data) => `Research shows that spreading your ${Math.round(data.targetProtein)}g of protein across 4-5 meals is better for growth than doing it in 2 large sittings.`,
        condition: (data) => true
    },
    {
        id: 'energy_prediction',
        category: 'nutrition',
        priority: 3,
        text: "Low carb intake detected so far today. 🔋 If you're hitting a heavy session tonight, grab some rice or fruit now to ensure you have the 'Anabolic' fuel needed.",
        condition: (data) => data.currentTime > 14 && data.currentTime < 19
    },
    {
        id: 'sleep_fuel',
        category: 'nutrition',
        priority: 3,
        text: "Trying to get lean? 🌙 Aim to finish your last meal 2-3 hours before sleep to keep your Resting Heart Rate (RHR) low and recovery high.",
        condition: (data) => data.currentTime > 20
    },

    // --- PRIORITY 3: IDLE (Health & Metabolic Tips) ---
    {
        id: 'protein_anchor',
        category: 'nutrition',
        priority: 3,
        text: "Prioritize protein at every meal. It's the most satiating macronutrient and the building block for the muscle you're working hard to build.",
        condition: (data) => data.currentTime < 12
    },
    {
        id: 'neat_movement',
        category: 'nutrition',
        priority: 3,
        text: "Don't underestimate NEAT. A 10-minute walk after meals improves digestion and keeps your metabolism humming without adding stress.",
        condition: (data) => data.minutesSinceLastMeal < 45
    },
    {
        id: 'hydration_strength',
        category: 'nutrition',
        priority: 3,
        text: (data) => `Hydration check: Dehydration can lead to a 10% drop in strength. Drink half your weight (${Math.round(data.currentWeight * 2.2 / 2)}oz) in water daily.`,
        condition: (data) => true
    },
    {
        id: 'scale_trap',
        category: 'nutrition',
        priority: 3,
        text: "The scale is a liar. If you're building muscle, you might gain weight while losing fat. Judge progress by the mirror and your strength.",
        condition: (data) => data.program?.isAnabolic
    },
    {
        id: '80_20_rule',
        category: 'nutrition',
        priority: 3,
        text: "Consistency beats perfection. If you hit your targets 80% of the time, you'll reach your goal. Don't let one 'off' day derail your week.",
        condition: (data) => true
    },
    // --- NUTRITION MASTERY SERIES ---
    {
        id: 'fiber_first_rule',
        category: 'nutrition',
        priority: 3,
        text: "The Fiber First Rule: Eat your vegetables before your protein and carbs. 🥗 The fiber creates a 'mesh' in your gut that slows down sugar absorption and keeps you full much longer.",
        condition: (data) => true
    },
    {
        id: 'liquid_calorie_trap',
        category: 'nutrition',
        priority: 3,
        text: "The 'Liquid Calorie' Trap: Avoid drinking your calories. 🥤 Whole fruit is better than juice because the fiber protects your liver from a sugar spike. Stay hydrated with water, black coffee, or tea instead.",
        condition: (data) => true
    },
    {
        id: 'micronutrient_diversity',
        category: 'nutrition',
        priority: 3,
        text: "Micronutrient Diversity: Eat the rainbow. 🌈 Different colors represent different phytonutrients. Aim for at least 3 colors on your plate to ensure your nervous system has the minerals it needs for heavy lifting.",
        condition: (data) => true
    },
    {
        id: 'salt_secret',
        category: 'nutrition',
        priority: 3,
        text: "The Salt Secret: If you feel flat or lightheaded during a session, you might need more sodium. 🧂 A pinch of sea salt in your pre-workout water can significantly improve your muscle pump and power output.",
        condition: (data) => data.program?.isPerformance
    },
    {
        id: 'post_workout_myth',
        category: 'nutrition',
        priority: 3,
        text: "Post-Workout Window: Don't stress about the '30-minute anabolic window.' 🕒 What matters most is your total protein intake. However, a carb-protein mix within 2 hours of training helps kickstart muscle repair.",
        condition: (data) => data.isPostWorkout || data.currentTime > 12
    },


    // ==========================================
    // 🏋️‍♂️ TRAINING NUDGES (14 Items)
    // ==========================================

    // --- PRIORITY 1: REACTIVE (Post-Session Feedback) ---
    {
        id: 'cardio_compensation',
        category: 'training',
        priority: 1,
        text: (data) => `I see that ${data.lastCardio?.workout_type || 'cardio'} in Apple Health 🏃‍♂️. Since you burned ${Math.round(data.lastCardio?.calories || 300)} kcal, make sure to hit your carb target for max energy.`,
        condition: (data) => data.daysSinceCardio === 0 && data.lastCardio && (data.lastCardio.source === 'external' || data.lastCardio.source === 'healthkit')
    },
    {
        id: 'intensity_alert',
        category: 'training',
        priority: 1,
        text: "Low intensity logged for today's session ⚠️. If you're feeling fatigued, prioritize a 20-minute mobility flow tonight instead of more 'junk volume'.",
        // Trigger if workout completed but short duration/low calories (inferred)
        condition: (data) => data.isWorkoutLogged && data.todaysWorkoutVolume < 5000 && data.todaysWorkoutVolume > 0
    },
    {
        id: 'quick_flush',
        category: 'training',
        priority: 1,
        text: "Solid lifting session 🏋️‍♂️. Take 10 minutes for a slow walk now to help clear lactic acid and jumpstart your recovery heart rate.",
        condition: (data) => data.isPostWorkout
    },
    // --- PRIORITY 2: CONTEXTUAL (Activity & Volume Gaps) ---
    {
        id: 'sedentary_athlete',
        category: 'training',
        priority: 2,
        text: (data) => `Nice lift, but your NEAT is low today (${data.steps} steps) �️. Don't let your metabolism down-regulate just because you trained—hit a quick lap.`,
        condition: (data) => data.isWorkoutLogged && data.steps < 5000
    },
    {
        id: 'muscle_group_gap',
        category: 'training',
        priority: 2,
        text: (data) => {
            const weakPoint = data.bodyPartStats?.[0]?.body_part || 'Legs';
            return `Scout Report: Your ${weakPoint} volume is 20% lower than last week 📉. Let's prioritize it in your next session to avoid imbalances.`;
        },
        condition: (data) => data.bodyPartStats && data.bodyPartStats.length > 0 && data.workoutStreak > 0
    },
    {
        id: 'aerobic_maintenance',
        category: 'training',
        priority: 2,
        text: "It’s been 48 hours since your last run 🏃‍♂️. A 15-minute Zone 2 session today will keep your work capacity high for your heavy lifting days.",
        condition: (data) => data.daysSinceCardio >= 2
    },
    {
        id: 'step_goal_push',
        category: 'training',
        priority: 2,
        text: (data) => `7:00 PM check-in: You’re at ${data.steps} / 10,000 steps 🏁. A short walk around the block now will close the gap and keep your daily burn on target.`,
        condition: (data) => data.currentTime >= 19 && data.steps < 10000
    },
    {
        id: 'overtraining_warning',
        category: 'training',
        priority: 2,
        text: "You've trained 5 days straight with high intensity 🛡️. Your 'Foundation' data suggests a deload or mobility-only day is needed to stay in the growth zone.",
        condition: (data) => data.workoutStreak >= 5
    },

    // --- PRIORITY 3: IDLE (Mindset & Preparation) ---
    {
        id: 'phase_transition',
        category: 'training',
        priority: 3,
        text: (data) => `You are officially in ${data.currentPhase || 'General Prep'} ⚡. The weights are getting heavier, and the recovery demands are higher. Stay disciplined with your sleep.`,
        condition: (data) => !!data.currentPhase
    },
    {
        id: 'cns_preparation',
        category: 'training',
        priority: 3,
        text: "Big lifting day tomorrow 🏋️‍♂️. Ensure you're hitting your hydration targets tonight so your central nervous system is primed for peak output.",
        condition: (data) => data.currentTime > 20
    },
    {
        id: 'foundation_focus',
        category: 'training',
        priority: 3,
        text: "The 'Foundation' Focus: Remember: Your program is built on progressive overload 📈. Even adding 1kg to your top sets today is a win for the long-term plan.",
        condition: (data) => true
    },
    {
        id: 'mobility_reminder',
        category: 'training',
        priority: 3,
        text: "Static desk work detected �️. Spend 2 minutes on 'Hip Openers' now to ensure your squat depth isn't compromised in your next session.",
        condition: (data) => data.steps < 3000 && data.currentTime >= 12 && data.currentTime < 18
    },
    {
        id: 'consistency_anchor',
        category: 'training',
        priority: 3,
        text: (data) => `Results are a lagging indicator of your habits ⚓. You've logged ${data.totalWorkouts || 50} total sessions—every single one of them is paying off.`,
        condition: (data) => true
    },

    // --- PRIORITY 2: CONTEXTUAL (Program Specific) ---
    {
        id: 'foundation_check',
        category: 'training',
        priority: 2,
        text: "It's been 2 days since your last Foundational Workout. Phase 1 is all about adaptation—don't let the momentum slide.",
        condition: (data) => (data.program?.isAnabolic || data.program?.isPerformance) && data.program?.phaseNumber === 1 && data.program?.daysSinceLastFoundational >= 2
    },
    {
        id: 'the_architect_badge',
        category: 'training',
        priority: 2,
        text: "You're only 2 weeks away from earning 'The Architect' badge. Finish this week strong to lock in those strength gains.",
        condition: (data) => data.program?.isAnabolic && data.program?.weeksRemaining <= 2 && data.program?.weeksRemaining > 0
    },
    {
        id: 'trigger_reminder',
        category: 'training',
        priority: 2,
        text: "Non-foundational day? Knock out a 10-minute Trigger Session to keep your metabolism primed.",
        condition: (data) => !data.program?.isFoundationalDay && (data.program?.isAnabolic || data.program?.isPerformance)
    },
    {
        id: 'mobility_whisper',
        category: 'training',
        priority: 2,
        text: "Feeling stiff? Our Performance Program relies on multi-planar movement. Spend 20 minutes on a Mobility Session today.",
        condition: (data) => data.program?.isPerformance && data.currentTime >= 10 && data.currentTime < 20
    },
    {
        id: 'gas_tank_nudge',
        category: 'training',
        priority: 2,
        text: "Strength is great, but how's the endurance? Tap the Apple Fitness button for a quick 15-minute interval session.",
        condition: (data) => data.program?.isPerformance && data.daysSinceCardio >= 1
    },
    {
        id: 'iron_lung_chase',
        category: 'training',
        priority: 2,
        text: (data) => `You're ${Math.round(300 - data.totalActiveCaloriesToday)} calories away from triggering your next 'Iron Lung' badge. A brisk walk will get you there.`,
        condition: (data) => data.totalActiveCaloriesToday > 100 && data.totalActiveCaloriesToday < 300
    },
    {
        id: 'sculptor_prompt',
        category: 'training',
        priority: 2,
        text: "Today is a Focus Session day. Which lagging body part are we sharpening today? Symmetry is key.",
        condition: (data) => data.program?.isAesthetic && data.program?.isFocusSession
    },
    {
        id: 'granite_goal',
        category: 'training',
        priority: 2,
        text: "Phase 2 is all about building those full, round muscle bellies. Focus on the 'pump' and mind-muscle connection today.",
        condition: (data) => data.program?.isAesthetic && data.program?.phaseNumber === 2
    },
    {
        id: 'aesthetic_detail',
        category: 'training',
        priority: 2,
        text: "Don't skip the small stuff. Calves and Abs are the difference between looking good and looking 'Aesthetic'.",
        condition: (data) => data.program?.isAesthetic
    },

    // --- PRIORITY 2: CONTEXTUAL (Usage & Safety) ---
    {
        id: 'ai_efficiency',
        category: 'training',
        priority: 2,
        text: (data) => `You have ${data.aiLimit - data.usage.ai_calls_today} AI Analysis calls left for today. Use them wisely for your most complex nutrition labels!`,
        condition: (data) => data.usage.ai_calls_today >= (data.aiLimit - 5) && data.usage.ai_calls_today < data.aiLimit
    },
    {
        id: 'safety_stop',
        category: 'training',
        priority: 2,
        text: "You've logged 3 workouts today. Recovery is where the actual growth happens. Take the rest of the day to hydrate and refuel.",
        condition: (data) => data.usage.workouts_today >= 3
    },
    {
        id: 'reset_tease',
        category: 'training',
        priority: 2,
        text: "Daily limits reset soon. Get your workout plan ready for a fresh start at midnight!",
        condition: (data) => data.currentTime >= 22
    },

    // --- PRIORITY 3: IDLE (Recovery & Mindset) ---
    {
        id: '10_3_2_1_rule',
        category: 'training',
        priority: 3,
        text: "For better sleep: No caffeine 10h before bed, no food 3h before, no work 2h before, and no screens 1h before.",
        condition: (data) => data.currentTime >= 19
    },
    {
        id: 'magnesium_magic',
        category: 'training',
        priority: 3,
        text: "Feeling extra sore? Try a magnesium supplement or an Epsom salt bath to help your muscles relax tonight.",
        condition: (data) => data.isPostWorkout
    },
    {
        id: 'dark_room_protocol',
        category: 'training',
        priority: 3,
        text: "Maximize recovery by sleeping in a pitch-black, cool room. Muscle isn't built in the gym; it's built while you sleep.",
        condition: (data) => data.currentTime >= 21
    },
    {
        id: 'nasal_breathing',
        category: 'training',
        priority: 3,
        text: "Try breathing only through your nose during your next walk. It lowers your heart rate and improves oxygen uptake.",
        condition: (data) => data.steps > 1000
    }
];
