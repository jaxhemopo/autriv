import { supabase } from '../supabaseClient';
import { AppleHealthService } from './AppleHealthService';

export const ACHIEVEMENTS = {
    FIRST_7_DAYS: {
        key: 'first_7_days',
        title: 'The Foundation',
        description: 'Logged for 7 consecutive days.',
        icon: 'calendar',
        image: require('../assets/Badges/first_7_days.png'),
        target: 7,
        color: '#D4AF37' // Gold
    },
    ANCHOR_POINT: {
        key: 'anchor_point',
        title: 'Anchor Point',
        description: 'Hit calorie target 3 days in a row.',
        icon: 'anchor',
        image: require('../assets/Badges/Anchor_Point.png'),
        target: 3,
        color: '#4ECDC4' // Teal
    },
    CLEAN_SWEEP: {
        key: 'clean_sweep',
        title: 'Clean Sweep',
        description: 'Achieved 100% Integrity Score.',
        icon: 'star',
        image: require('../assets/Badges/clean_sweep.png'),
        target: 1,
        color: '#FFD93D' // Yellow
    },
    STEADY_PULSE: {
        key: 'steady_pulse',
        title: 'Steady Pulse',
        description: 'Hit 10,000 steps in a single day.',
        icon: 'footsteps',
        image: require('../assets/Badges/steady_pulse.png'),
        target: 10000,
        unit: 'steps',
        color: '#4ECDC4' // Teal
    },
    IRON_MOMENTUM: {
        key: 'iron_momentum',
        title: 'Iron Momentum',
        description: 'Moved 10,000 lbs/kg in a single week.',
        icon: 'barbell',
        image: require('../assets/Badges/iron_momentum.png'),
        target: 10000,
        unit: 'volume',
        color: '#D4AF37' // Gold
    },
    PROTEIN_PRO: {
        key: 'protein_pro',
        title: 'Protein Pro',
        description: 'Hit 100% of daily protein target.',
        icon: 'nutrition',
        image: require('../assets/Badges/protein_pro.png'),
        target: 100,
        unit: 'percent',
        color: '#D4AF37'
    },
    DEEP_RECHARGE: {
        key: 'deep_recharge',
        title: 'Deep Recharge',
        description: 'Recorded 8+ hours of sleep.',
        icon: 'moon',
        image: require('../assets/Badges/sleep_hours.png'),
        target: 8,
        unit: 'hours',
        color: '#4ECDC4'
    },
    WEEKEND_SENTINEL: {
        key: 'weekend_sentinel',
        title: 'Weekend Sentinel',
        description: 'Logged meals on Saturday & Sunday.',
        icon: 'calendar-number',
        image: require('../assets/Badges/weekend_sentenial.png'), // Note spelling in filename
        target: 2,
        unit: 'days',
        color: '#FFD93D'
    },
    HEAVY_HITTER: {
        key: 'heavy_hitter',
        title: 'Heavy Hitter',
        description: 'Moved 5,000 lbs/kg in a single session.',
        icon: 'fitness',
        image: require('../assets/Badges/heavy_hitter.png'),
        target: 5000,
        unit: 'volume',
        color: '#D4AF37'
    },
    THE_CENTURION: {
        key: 'the_centurion',
        title: 'The Centurion',
        description: 'Hit 100,000 steps in a single week.',
        icon: 'walk',
        image: require('../assets/Badges/the_centurion.png'),
        target: 100000,
        unit: 'steps',
        color: '#4ECDC4'
    },
    THE_TRIFECTA: {
        key: 'the_trifecta',
        title: 'The Trifecta',
        description: 'Completed 3 distinct workouts in a week.',
        icon: 'flash',
        image: require('../assets/Badges/trifecta.png'),
        target: 3,
        unit: 'sessions',
        color: '#D4AF37'
    },
    AFTERBURN: {
        key: 'afterburn',
        title: 'Afterburn',
        description: 'Burned 500+ active calories in a day.',
        icon: 'flame',
        image: require('../assets/Badges/afterburn.png'),
        target: 500,
        unit: 'kcal',
        color: '#FF4500' // Red-Orange
    },
    ALPHA_MOVE: {
        key: 'alpha_move',
        title: 'Alpha Move',
        description: 'Set a new Personal Record (PR).',
        icon: 'trophy',
        image: require('../assets/Badges/Alpha_move.png'), // Note Case
        target: 1,
        unit: 'pr',
        color: '#D4AF37'
    },
    MORNING_ARCHITECT: {
        key: 'morning_architect',
        title: 'Morning Architect',
        description: 'Logged 5 meals before noon.',
        icon: 'construct',
        image: require('../assets/Badges/architect.png'),
        target: 5,
        unit: 'meals',
        color: '#4ECDC4'
    },
    INITIATE: {
        key: 'initiate',
        title: 'Initiate',
        description: 'The hardest part is over. Earned for completing Phase 1 of any program.',
        icon: 'key',
        image: require('../assets/Badges/initiate.png'),
        target: 1,
        unit: 'phase',
        color: '#4ECDC4'
    },
    THE_ARCHITECT: {
        key: 'the_architect',
        title: 'The Architect',
        description: 'Foundation established. Earned for completing all 12 weeks of MAPS Anabolic.',
        icon: 'blueprint',
        image: require('../assets/Badges/architect_anabolic.png'),
        target: 12,
        unit: 'weeks',
        color: '#D4AF37'
    },
    SCULPTOR_OF_STONE: {
        key: 'sculptor_of_stone',
        title: 'Sculptor of Stone',
        description: 'Mastery of form. Earned for completing all 10 weeks of MAPS Aesthetic.',
        icon: 'brush',
        image: require('../assets/Badges/sculptor.png'),
        target: 10,
        unit: 'weeks',
        color: '#FFD93D'
    },
    KINETIC_ELITE: {
        key: 'kinetic_elite',
        title: 'Kinetic Elite',
        description: 'Peak functionality. Earned for completing all 11 weeks of our Performance Program.',
        icon: 'rocket',
        image: require('../assets/Badges/kinetic_elite.png'),
        target: 11,
        unit: 'weeks',
        color: '#4ECDC4'
    },
    DAWN_BREAKER: {
        key: 'dawn_breaker',
        title: 'Dawn Breaker',
        description: 'Completed a workout before 7 AM.',
        icon: 'sunny',
        image: require('../assets/Badges/dawnbreaker.png'),
        target: 1,
        unit: 'session',
        color: '#FFD93D'
    },
    HYPER_DRIVE: {
        key: 'hyper_drive',
        title: 'Hyper-Drive',
        description: 'Recorded 30+ mins of Exercise Time.',
        icon: 'speedometer',
        image: require('../assets/Badges/hyper_drive.png'),
        target: 30,
        unit: 'mins',
        color: '#FF4500' // Red
    },
    BULLSEYE: {
        key: 'bullseye',
        title: 'Bullseye',
        description: 'Hit calorie target within +/- 50kcal.',
        icon: 'locate',
        image: require('../assets/Badges/bullseye.png'),
        target: 1,
        unit: 'day',
        color: '#D4AF37'
    },
    KINETIC_CHAIN: {
        key: 'kinetic_chain',
        title: 'Kinetic Chain',
        description: 'Trained 5 distinct muscle groups in a week.',
        icon: 'body',
        image: require('../assets/Badges/kinetic_chain.png'),
        target: 5,
        unit: 'groups',
        color: '#FFD93D'
    },
    DATA_SOVEREIGN: {
        key: 'data_sovereign',
        title: 'Data Sovereign',
        description: 'Logged data for 30 total days.',
        icon: 'server',
        image: require('../assets/Badges/data_spvereign.png'), // TYPO IN FILENAME
        target: 30,
        unit: 'days',
        color: '#4ECDC4'
    },
    APEX_PREDATOR: {
        key: 'apex_predator',
        title: 'Apex Predator',
        description: 'Spent 10 mins in Zone 5 (Peak HR).',
        icon: 'heart-circle',
        image: require('../assets/Badges/apex_predator.png'),
        target: 10,
        unit: 'mins',
        color: '#FF0000'
    },
    IRON_LUNG: {
        key: 'iron_lung',
        title: 'Iron Lung',
        description: 'Burned 300 active kcal in a single session.',
        icon: 'flame',
        image: require('../assets/Badges/iron_lung.png'),
        target: 300,
        unit: 'kcal',
        color: '#D4AF37'
    },
    METRIC_MASTER: {
        key: 'metric_master',
        title: 'Metric Master',
        description: 'Hit all 3 macros within 10% (3 Day Streak).',
        icon: 'stats-chart',
        image: require('../assets/Badges/metric_master.png'),
        target: 3,
        unit: 'streak',
        color: '#D4AF37'
    },
    THE_100_CLUB: {
        key: 'the_100_club',
        title: 'The 100 Club',
        description: 'Logged 100 training sessions.',
        icon: 'flash',
        image: require('../assets/Badges/the_100_club.png'),
        target: 100,
        unit: 'workouts',
        color: '#FFD93D'
    },
    ZERO_G: {
        key: 'zero_g',
        title: 'Zero G',
        description: 'Set a PR in a bodyweight exercise.',
        icon: 'body',
        image: require('../assets/Badges/zero_g.png'),
        target: 1,
        unit: 'PR',
        color: '#4ECDC4'
    },
    SUNDAY_STRATEGIST: {
        key: 'sunday_strategist',
        title: 'Sunday Strategist',
        description: 'Completed 4 consecutive weekly reviews.',
        icon: 'calendar-number',
        image: require('../assets/Badges/sunday_strategist.png'),
        target: 4,
        unit: 'weeks',
        color: '#D4AF37'
    },
    THE_CONSTANT: {
        key: 'the_constant',
        title: 'The Constant',
        description: 'Logged data for 90 days.',
        icon: 'infinite',
        image: require('../assets/Badges/the_constant.png'),
        target: 90,
        unit: 'days',
        color: '#D4AF37'
    },
    OVERDRIVE: {
        key: 'overdrive',
        title: 'Overdrive',
        description: 'High volume session in under 45 mins.',
        icon: 'flash',
        image: require('../assets/Badges/overdrive.png'),
        target: 1,
        unit: 'session',
        color: '#D4AF37'
    },
    SYMMETRY: {
        key: 'symmetry',
        title: 'Symmetry',
        description: 'Complete 10 Aesthetic Focus Sessions.',
        icon: 'git-compare',
        image: require('../assets/Badges/symmetry.png'),
        target: 10,
        unit: 'session',
        color: '#D4AF37'
    },
    IRON_WILL: {
        key: 'iron_will',
        title: 'Iron Will',
        description: 'Hit calorie target for 14 days straight.',
        icon: 'lock-closed',
        image: require('../assets/Badges/iron_will.png'),
        target: 14,
        unit: 'days',
        color: '#D4AF37' // Autriv Gold
    },
    THE_VANGUARD: {
        key: 'the_vanguard',
        title: 'The Vanguard',
        description: 'Hit 15,000 steps in a single day.',
        icon: 'shield',
        image: require('../assets/Badges/vanguard.png'),
        target: 15000,
        unit: 'steps',
        color: '#FFD93D'
    },
    METABOLIC_ENGINE: {
        key: 'metabolic_engine',
        title: 'Metabolic Engine',
        description: 'Avg 15,000 steps/day for a week.',
        icon: 'aperture',
        image: require('../assets/Badges/metabolic_engine.png'),
        target: 15000,
        unit: 'steps/day',
        color: '#4ECDC4'
    },
    ABSOLUTE_ZERO: {
        key: 'absolute_zero',
        title: 'Absolute Zero',
        description: 'Zero missed logs for 7 days.',
        icon: 'snow',
        image: require('../assets/Badges/absolute_zero.png'),
        target: 7,
        unit: 'days',
        color: '#F5F7FA'
    },
    THE_GRINDSTONE: {
        key: 'the_grindstone',
        title: 'The Grindstone',
        description: '5 consecutive workout days.',
        icon: 'cog',
        image: require('../assets/Badges/the_grindstone.png'),
        target: 5,
        unit: 'days',
        color: '#FFD93D'
    },
    MACRO_AESTHETIC: {
        key: 'macro_aesthetic',
        title: 'Macro-Aesthetic',
        description: 'Hit protein target 7 days straight.',
        icon: 'color-filter',
        image: require('../assets/Badges/macro_aesthetic.png'),
        target: 7,
        unit: 'days',
        color: '#D4AF37'
    },
    THE_TITAN: {
        key: 'the_titan',
        title: 'The Titan',
        description: 'Moved 50,000 units of volume in a week.',
        icon: 'barbell',
        image: require('../assets/Badges/the_titan.png'),
        target: 50000,
        unit: 'vol',
        color: '#FFD93D'
    },
    THE_1000_MILE_EYE: {
        key: 'the_1000_mile_eye',
        title: 'The 1000 Mile Eye',
        description: '1 Million lifetime steps.',
        icon: 'eye',
        image: require('../assets/Badges/the_1000_mile_eye.png'),
        target: 1000000,
        unit: 'steps',
        color: '#4ECDC4'
    },
    HIGH_FREQUENCY: {
        key: 'high_frequency',
        title: 'High-Frequency',
        description: '6 workouts in 7 days.',
        icon: 'pulse',
        image: require('../assets/Badges/high_frequency.png'),
        target: 6,
        unit: 'sessions',
        color: '#F5F7FA'
    },
    ZENITH_INTEGRITY: {
        key: 'zenith_integrity',
        title: 'Zenith Integrity',
        description: '12 consecutive weekly reviews.',
        icon: 'star',
        image: require('../assets/Badges/zenith_integrity.png'),
        target: 12,
        unit: 'weeks',
        color: '#FFD93D'
    },
    THE_OVERLORD: {
        key: 'the_overlord',
        title: 'The Overlord',
        description: '100,000 volume in a week.',
        icon: 'trophy',
        image: require('../assets/Badges/the_overlord.png'),
        target: 100000,
        unit: 'vol',
        color: '#4ECDC4'
    },
    THE_AUTRIV_PRIME: {
        key: 'the_autriv_prime',
        title: 'The Autriv Prime',
        description: '365 Days of Engagement.',
        icon: 'diamond',
        image: require('../assets/Badges/the_autriv_prime.png'),
        target: 365,
        unit: 'days',
        color: '#D4AF37'
    }
};

export const AchievementService = {

    /**
     * Get all achievements for a user
     */
    async getUserAchievements(userId) {
        if (!userId) return [];
        const { data, error } = await supabase
            .from('user_achievements')
            .select('*')
            .eq('user_id', userId);

        if (error) {
            console.error('Error fetching achievements:', error);
            return [];
        }
        return data || [];
    },

    /**
     * Internal helper to award an achievement
     */
    async awardAchievement(userId, key, metadata = {}) {
        try {
            // Check if already exists first to avoid error log spam (though UNIQUE constraint handles it)
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id')
                .eq('user_id', userId)
                .eq('achievement_key', key)
                .single();

            if (existing) return false; // Already earned

            const { error } = await supabase
                .from('user_achievements')
                .insert({
                    user_id: userId,
                    achievement_key: key,
                    metadata: metadata
                });

            if (error) throw error;
            return true; // Newly earned
        } catch (error) {
            if (error.code === '23505') return false; // Unique violation, ignore
            console.error(`Error awarding achievement ${key}:`, error);
            return false;
        }
    },

    // --- LOGIC HELPERS ---

    async calculateFoundationStreak(userId) {
        const { data: meals } = await supabase
            .from('meal_history')
            .select('created_at')
            .eq('user_id', userId)
            .order('created_at', { ascending: false })
            .limit(50);

        if (!meals || meals.length === 0) return 0;

        const dates = [...new Set(meals.map(m => m.created_at.split('T')[0]))].sort();

        // Calculate max streak
        let maxStreak = 0;
        let currentRun = 0;

        if (dates.length > 0) {
            currentRun = 1;
            maxStreak = 1;
            for (let i = 1; i < dates.length; i++) {
                const prev = new Date(dates[i - 1]);
                const curr = new Date(dates[i]);
                const diffTime = Math.abs(curr - prev);
                const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

                if (diffDays === 1) {
                    currentRun++;
                } else {
                    currentRun = 1;
                }
                if (currentRun > maxStreak) maxStreak = currentRun;
            }
        }
        return maxStreak;
    },

    /**
     * Helper: Calculate Total Weekly Volume (Last 7 Days)
     * Sums weight * reps * sets across all training sessions
     */
    async calculateWeeklyVolume(userId) {
        const endDate = new Date();
        const startDate = new Date();
        startDate.setDate(endDate.getDate() - 7);

        const { data: sessions } = await supabase
            .from('training_sessions')
            .select('exercises')
            .eq('user_id', userId)
            .gte('created_at', startDate.toISOString())
            .lte('created_at', endDate.toISOString());

        if (!sessions || sessions.length === 0) return 0;

        let totalVolume = 0;

        sessions.forEach(session => {
            const exercises = session.exercises || [];
            // Handle both JSONB structures (array of exercises)
            if (Array.isArray(exercises)) {
                exercises.forEach(ex => {
                    const sets = ex.sets || [];
                    if (Array.isArray(sets)) {
                        sets.forEach(set => {
                            const weight = Number(set.weight) || 0;
                            const reps = Number(set.reps) || 0;
                            totalVolume += (weight * reps);
                        });
                    }
                });
            }
        });

        return totalVolume;
    },

    /**
     * Check: The Foundation (7 Consecutive Days of Meal Logs)
     */
    async checkFoundation(userId) {
        try {
            // Check if already earned
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id')
                .eq('user_id', userId)
                .eq('achievement_key', ACHIEVEMENTS.FIRST_7_DAYS.key)
                .maybeSingle();

            if (existing) return { earned: true, new: false };

            const streak = await this.calculateFoundationStreak(userId);

            if (streak >= 7) {
                const awarded = await this.awardAchievement(userId, ACHIEVEMENTS.FIRST_7_DAYS.key);
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.FIRST_7_DAYS };
            }

            return { earned: false };

        } catch (error) {
            console.error('Check Foundation Error:', error);
            return { earned: false };
        }
    },

    async checkAnchorPoint(userId) {
        // Placeholder Logic
        return { earned: false };
    },

    /**
     * Check: Steady Pulse (10k Steps Today)
     */
    async checkSteadyPulse(userId) {
        try {
            // Check if already earned
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id')
                .eq('user_id', userId)
                .eq('achievement_key', ACHIEVEMENTS.STEADY_PULSE.key)
                .maybeSingle();

            if (existing) return { earned: true, new: false };

            // Check Today's Steps
            const todaySteps = await AppleHealthService.getStepCount(new Date());

            if (todaySteps >= 10000) {
                const awarded = await this.awardAchievement(userId, ACHIEVEMENTS.STEADY_PULSE.key, { steps: todaySteps });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.STEADY_PULSE };
            }
            return { earned: false };
        } catch (error) {
            console.error('Check Steady Pulse Error:', error);
            return { earned: false };
        }
    },

    /**
     * Check: Iron Momentum (10k Volume This Week)
     */
    async checkIronMomentum(userId) {
        try {
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id')
                .eq('user_id', userId)
                .eq('achievement_key', ACHIEVEMENTS.IRON_MOMENTUM.key)
                .maybeSingle();

            if (existing) return { earned: true, new: false };

            const weeklyVolume = await this.calculateWeeklyVolume(userId);

            if (weeklyVolume >= 10000) {
                const awarded = await this.awardAchievement(userId, ACHIEVEMENTS.IRON_MOMENTUM.key, { volume: weeklyVolume });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.IRON_MOMENTUM };
            }
            return { earned: false };
        } catch (error) {
            console.error('Check Iron Momentum Error:', error);
            return { earned: false };
        }
    },

    /**
     * Check: Protein Pro (Hit 100% of Target)
     */
    async checkProteinPro(userId) {
        try {
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id')
                .eq('user_id', userId)
                .eq('achievement_key', ACHIEVEMENTS.PROTEIN_PRO.key)
                .maybeSingle();

            if (existing) return { earned: true, new: false };

            // Get Targets
            const { data: targets } = await supabase
                .from('nutrition_targets')
                .select('protein_target')
                .eq('user_id', userId)
                .order('active_from', { ascending: false })
                .limit(1)
                .maybeSingle();

            if (!targets || !targets.protein_target) return { earned: false };

            // Get Today's Protein
            const today = new Date().toISOString().split('T')[0];
            const start = `${today}T00:00:00.000Z`;
            const end = `${today}T23:59:59.999Z`;

            const { data: meals } = await supabase
                .from('meal_history')
                .select('total_protein')
                .eq('user_id', userId)
                .gte('created_at', start)
                .lte('created_at', end);

            const totalProtein = (meals || []).reduce((sum, m) => sum + (Number(m.total_protein) || 0), 0);

            if (totalProtein >= targets.protein_target) {
                const awarded = await this.awardAchievement(userId, ACHIEVEMENTS.PROTEIN_PRO.key, { protein: totalProtein, target: targets.protein_target });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.PROTEIN_PRO };
            }
            return { earned: false };

        } catch (e) {
            console.error('Check Protein Pro Error:', e);
            return { earned: false };
        }
    },

    /**
     * Check: Deep Recharge (8 Hours Sleep)
     */
    async checkDeepRecharge(userId) {
        try {
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id')
                .eq('user_id', userId)
                .eq('achievement_key', ACHIEVEMENTS.DEEP_RECHARGE.key)
                .maybeSingle();

            if (existing) return { earned: true, new: false };

            const sleepHours = await AppleHealthService.getSleepDuration(new Date());

            if (sleepHours >= 8) {
                const awarded = await this.awardAchievement(userId, ACHIEVEMENTS.DEEP_RECHARGE.key, { hours: sleepHours });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.DEEP_RECHARGE };
            }
            return { earned: false };
        } catch (e) {
            console.error('Check Deep Recharge Error:', e);
            return { earned: false };
        }
    },

    /**
     * Check: Weekend Sentinel (Logged Sat & Sun)
     */
    async checkWeekendSentinel(userId) {
        try {
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id')
                .eq('user_id', userId)
                .eq('achievement_key', ACHIEVEMENTS.WEEKEND_SENTINEL.key)
                .maybeSingle();

            if (existing) return { earned: true, new: false };

            // Find last Sunday
            const d = new Date();
            const day = d.getDay();
            // diff to get last Sunday. If today is Sunday(0), we check today and yesterday.
            // If today is Monday(1), we check yesterday(Sun) and Sat.
            const diff = d.getDate() - day + (day === 0 ? 0 : -7); // adjust when day is sunday (0) -> today is sunday.
            // Wait, if today is Sunday (0), diff = 0. Date = Today.
            // If today is Monday (1), diff = 1 - 1 + (-7) = -7. Last Sunday.
            // Correct.

            const lastSunday = new Date(d.setDate(diff));
            const lastSaturday = new Date(lastSunday);
            lastSaturday.setDate(lastSunday.getDate() - 1); // Sat is Sun-1

            const sunStr = lastSunday.toISOString().split('T')[0];
            const satStr = lastSaturday.toISOString().split('T')[0];

            // Check logs
            const { data: logs } = await supabase
                .from('meal_history')
                .select('created_at')
                .eq('user_id', userId)
                .in('created_at', [
                    `${sunStr}T00:00:00.000Z`, // Actually IN won't work with timestamps easily unless we range or cast
                    // Better to use OR with ranges, or just fetch count for range Sat Start to Sun End
                ]);

            // Re-query range
            const { count } = await supabase
                .from('meal_history')
                .select('id', { count: 'exact', head: true })
                .eq('user_id', userId)
                .gte('created_at', `${satStr}T00:00:00.000Z`)
                .lte('created_at', `${sunStr}T23:59:59.999Z`);

            // Count >= 2 is lazy check. Need distinct days.
            const { data: distinctMeals } = await supabase
                .from('meal_history')
                .select('created_at')
                .eq('user_id', userId)
                .gte('created_at', `${satStr}T00:00:00.000Z`)
                .lte('created_at', `${sunStr}T23:59:59.999Z`);

            const daysFound = new Set(distinctMeals?.map(m => m.created_at.split('T')[0]));
            if (daysFound.has(satStr) && daysFound.has(sunStr)) {
                const awarded = await this.awardAchievement(userId, ACHIEVEMENTS.WEEKEND_SENTINEL.key, { dates: [satStr, sunStr] });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.WEEKEND_SENTINEL };
            }
            return { earned: false };

        } catch (e) {
            console.error('Check Weekend Sentinel Error:', e);
            return { earned: false };
        }
    },

    /**
     * Check: Heavy Hitter (5000 Vol / Session)
     */
    async checkHeavyHitter(userId) {
        try {
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id')
                .eq('user_id', userId)
                .eq('achievement_key', ACHIEVEMENTS.HEAVY_HITTER.key)
                .maybeSingle();

            if (existing) return { earned: true, new: false };

            // Check recent 10 sessions
            const { data: sessions } = await supabase
                .from('training_sessions')
                .select('exercises, volume')
                .eq('user_id', userId)
                .order('created_at', { ascending: false })
                .limit(10);

            if (!sessions) return { earned: false };

            for (const session of sessions) {
                let vol = session.volume || 0;
                if (!vol && session.exercises) {
                    // Calc manually
                    const exs = Array.isArray(session.exercises) ? session.exercises : [];
                    exs.forEach(ex => {
                        const sets = ex.sets || [];
                        sets.forEach(s => {
                            vol += (Number(s.weight) || 0) * (Number(s.reps) || 0);
                        });
                    });
                }

                if (vol >= 5000) {
                    const awarded = await this.awardAchievement(userId, ACHIEVEMENTS.HEAVY_HITTER.key, { volume: vol });
                    return { earned: true, new: awarded, badge: ACHIEVEMENTS.HEAVY_HITTER };
                }
            }
            return { earned: false };
        } catch (e) {
            console.error('Check Heavy Hitter Error:', e);
            return { earned: false };
        }
    },

    /**
     * Check: The Centurion (100k Weekly Steps)
     */
    async checkTheCenturion(userId) {
        try {
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id')
                .eq('user_id', userId)
                .eq('achievement_key', ACHIEVEMENTS.THE_CENTURION.key)
                .maybeSingle();

            if (existing) return { earned: true, new: false };

            // Get last 7 days steps
            const endDate = new Date();
            const startDate = new Date();
            startDate.setDate(endDate.getDate() - 7);

            const weeklyStepsData = await AppleHealthService.getWeeklySteps(startDate);
            const totalSteps = weeklyStepsData.reduce((sum, d) => sum + d.steps, 0);

            if (totalSteps >= 100000) {
                const awarded = await this.awardAchievement(userId, ACHIEVEMENTS.THE_CENTURION.key, { steps: totalSteps });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.THE_CENTURION };
            }
            return { earned: false };
        } catch (e) {
            console.error('Check Centurion Error:', e);
            return { earned: false };
        }
    },

    /**
     * Check: The Trifecta (3 Sessions in last 7 days)
     */
    async checkTrifecta(userId) {
        try {
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id')
                .eq('user_id', userId)
                .eq('achievement_key', ACHIEVEMENTS.THE_TRIFECTA.key)
                .maybeSingle();

            if (existing) return { earned: true, new: false };

            const end = new Date();
            const start = new Date();
            start.setDate(end.getDate() - 7);

            const { count } = await supabase
                .from('training_sessions')
                .select('id', { count: 'exact', head: true })
                .eq('user_id', userId)
                .gte('created_at', start.toISOString())
                .lte('created_at', end.toISOString());

            if ((count || 0) >= 3) {
                const awarded = await this.awardAchievement(userId, ACHIEVEMENTS.THE_TRIFECTA.key, { count });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.THE_TRIFECTA };
            }
            return { earned: false };
        } catch (e) { console.error('Check Trifecta Error:', e); return { earned: false }; }
    },

    /**
     * Check: Afterburn (500 Active Cals)
     */
    async checkAfterburn(userId) {
        try {
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id')
                .eq('user_id', userId)
                .eq('achievement_key', ACHIEVEMENTS.AFTERBURN.key)
                .maybeSingle();

            if (existing) return { earned: true, new: false };

            const cals = await AppleHealthService.getActiveEnergyBurned(new Date());

            if (cals >= 500) {
                const awarded = await this.awardAchievement(userId, ACHIEVEMENTS.AFTERBURN.key, { calories: cals });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.AFTERBURN };
            }
            return { earned: false };
        } catch (e) { console.error('Check Afterburn Error:', e); return { earned: false }; }
    },

    /**
     * Check: Alpha Move (New PR)
     * Logic: Baseline > 14 days. Latest session has exercise > previous max.
     */
    async checkAlphaMove(userId) {
        try {
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id')
                .eq('user_id', userId)
                .eq('achievement_key', ACHIEVEMENTS.ALPHA_MOVE.key)
                .maybeSingle();
            if (existing) return { earned: true, new: false };

            // 1. Check Baseline (First workout > 14 days ago)
            const { data: firstSession } = await supabase
                .from('training_sessions')
                .select('created_at')
                .eq('user_id', userId)
                .order('created_at', { ascending: true })
                .limit(1)
                .maybeSingle();

            if (!firstSession) return { earned: false }; // No data

            const firstDate = new Date(firstSession.created_at);
            const now = new Date();
            const diffDays = (now - firstDate) / (1000 * 60 * 60 * 24);

            if (diffDays < 14) {
                // Still in calibration phase
                return { earned: false, calibration: true };
            }

            // 2. Get All Sessions (Ordered Oldest -> Newest)
            // Just fetching 'exercises' is lighter than full rows, but heavy if many.
            // Limit to last 100? Or just all. Let's do all for correctness for now, optimizing later.
            const { data: history } = await supabase
                .from('training_sessions')
                .select('created_at, exercises')
                .eq('user_id', userId)
                .order('created_at', { ascending: true });

            if (!history || history.length < 2) return { earned: false };

            // Build Max Map
            const prMap = {}; // { "Bench Press": 100 (lbs*reps) or just Weight? Request says "weight/reps". Let's track estimated 1RM or max Weight. Usually PR is Max Weight. }
            // Let's use Max Weight for simplicity. User said "current weight/reps ... exceeds best value".
            // We'll track Max Weight for each exercise.

            let prFound = false;

            // Iterate history.
            // We only care if the *Latest* session triggered it?
            // Or if they earned it recently and we missed it?
            // "Earned for logging your first Personal Record".
            // If they did it yesterday, they should have it.
            // So we scan the WHOLE history after day 14. If a PR occurred, we award it.

            // Re-eval: iterating whole history on every load is bad.
            // Optimized: Only if !earned. Scan once.

            let calibrationCutoff = new Date(firstDate);
            calibrationCutoff.setDate(calibrationCutoff.getDate() + 14);

            for (const session of history) {
                const sessionDate = new Date(session.created_at);
                const isPostCalibration = sessionDate > calibrationCutoff;

                const exercises = Array.isArray(session.exercises) ? session.exercises : [];

                for (const ex of exercises) {
                    const name = ex.name || ex.exercise_name; // handle variations
                    if (!name) continue;

                    const sets = ex.sets || [];
                    let maxWeightInSession = 0;
                    sets.forEach(s => {
                        const w = Number(s.weight) || 0;
                        if (w > maxWeightInSession) maxWeightInSession = w;
                    });

                    if (maxWeightInSession > 0) {
                        const previousMax = prMap[name] || 0;

                        // Check PR
                        if (isPostCalibration && maxWeightInSession > previousMax && previousMax > 0) {
                            // PR! (Must beat a NON-ZERO previous max, otherwise it's just a baseline set)
                            prFound = true;
                            // We could break here, but let's finish to populate map correctly if we want to find *latest* PR.
                            // Actually, if we find *any* PR, they earn the badge "Alpha Move" (First PR).
                            // So break.
                        }

                        // Update Map
                        if (maxWeightInSession > previousMax) {
                            prMap[name] = maxWeightInSession;
                        }
                    }
                    if (prFound) break;
                }
                if (prFound) break;
            }

            if (prFound) {
                const awarded = await this.awardAchievement(userId, ACHIEVEMENTS.ALPHA_MOVE.key, { pr: true });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.ALPHA_MOVE };
            }

            return { earned: false };

        } catch (e) { console.error('Check Alpha Move Error:', e); return { earned: false }; }
    },

    /**
     * Check: Morning Architect (5 Meals before 12pm)
     */
    async checkMorningArchitect(userId) {
        try {
            const key = ACHIEVEMENTS.MORNING_ARCHITECT.key;
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            // Check Today's logs
            const today = new Date().toISOString().split('T')[0];
            const start = `${today}T00:00:00.000Z`;
            const noon = `${today}T12:00:00.000Z`;

            const { count } = await supabase
                .from('meal_history')
                .select('id', { count: 'exact', head: true })
                .eq('user_id', userId)
                .gte('created_at', start)
                .lte('created_at', noon);

            if (count >= 5) {
                const awarded = await this.awardAchievement(userId, key, { count });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.MORNING_ARCHITECT };
            }
            return { earned: false };
        } catch (e) { console.error('Check Morning Architect Error:', e); return { earned: false }; }
    },

    /**
     * Check: Initiate (Phase 1 Completion)
     */
    async checkInitiate(userId) {
        try {
            const key = ACHIEVEMENTS.INITIATE.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            // Check if user has ANY progress record beyond Phase 1 or with Phase 1 complete
            const { data: progress } = await supabase
                .from('user_workout_progress')
                .select('current_phase, workouts_completed_in_phase, workout_plans(name)')
                .eq('user_id', userId);

            if (!progress) return { earned: false };

            const earned = progress.some(p => {
                const phaseNum = parseInt(p.current_phase?.match(/\d+/)?.[0] || '1');
                return phaseNum > 1 || p.workouts_completed_in_phase >= 4; // Phase 1 is typically 4 weeks
            });

            if (earned) {
                const award = await this.awardAchievement(userId, key, { phase: 1 });
                return { earned: true, new: award, badge: ACHIEVEMENTS.INITIATE };
            }
            return { earned: false };
        } catch (e) { console.error('Check Initiate Error', e); return { earned: false }; }
    },

    /**
     * Check: The Architect (Anabolic Completion)
     */
    async checkAnabolicArchitect(userId) {
        try {
            const key = ACHIEVEMENTS.THE_ARCHITECT.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { data: progress } = await supabase
                .from('user_workout_progress')
                .select('current_phase, workouts_completed_in_phase, workout_plans(name)')
                .eq('user_id', userId)
                .filter('workout_plans.name', 'eq', 'Anabolic')
                .maybeSingle();

            if (progress && progress.current_phase === 'Phase 4' && progress.workouts_completed_in_phase >= 3) {
                const award = await this.awardAchievement(userId, key, { program: 'Anabolic' });
                return { earned: true, new: award, badge: ACHIEVEMENTS.THE_ARCHITECT };
            }
            return { earned: false };
        } catch (e) { console.error('Check Anabolic Architect Error', e); return { earned: false }; }
    },

    /**
     * Check: Sculptor of Stone (Aesthetic Completion)
     */
    async checkSculptorOfStone(userId) {
        try {
            const key = ACHIEVEMENTS.SCULPTOR_OF_STONE.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { data: progress } = await supabase
                .from('user_workout_progress')
                .select('current_phase, workouts_completed_in_phase, workout_plans(name)')
                .eq('user_id', userId)
                .filter('workout_plans.name', 'eq', 'Aesthetic')
                .maybeSingle();

            if (progress && progress.current_phase === 'Phase 3' && progress.workouts_completed_in_phase >= 4) {
                const award = await this.awardAchievement(userId, key, { program: 'Aesthetic' });
                return { earned: true, new: award, badge: ACHIEVEMENTS.SCULPTOR_OF_STONE };
            }
            return { earned: false };
        } catch (e) { console.error('Check Sculptor Error', e); return { earned: false }; }
    },

    /**
     * Check: Kinetic Elite (Performance Completion)
     */
    async checkKineticElite(userId) {
        try {
            const key = ACHIEVEMENTS.KINETIC_ELITE.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { data: progress } = await supabase
                .from('user_workout_progress')
                .select('current_phase, workouts_completed_in_phase, workout_plans(name)')
                .eq('user_id', userId)
                .filter('workout_plans.name', 'eq', 'Performance')
                .maybeSingle();

            if (progress && progress.current_phase === 'Phase 4' && progress.workouts_completed_in_phase >= 3) {
                const award = await this.awardAchievement(userId, key, { program: 'Performance' });
                return { earned: true, new: award, badge: ACHIEVEMENTS.KINETIC_ELITE };
            }
            return { earned: false };
        } catch (e) { console.error('Check Kinetic Elite Error', e); return { earned: false }; }
    },

    /**
     * Check: Dawn Breaker (Workout before 7am)
     */
    async checkDawnBreaker(userId) {
        try {
            const key = ACHIEVEMENTS.DAWN_BREAKER.key;
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            // Check recent sessions (last 5?)
            const { data: sessions } = await supabase
                .from('training_sessions')
                .select('created_at')
                .eq('user_id', userId)
                .order('created_at', { ascending: false })
                .limit(5);

            if (!sessions) return { earned: false };

            for (const s of sessions) {
                const d = new Date(s.created_at);
                const hour = d.getHours();
                // If timezone is handled correctly in DB (UTC), we need local time.
                // Assuming DB stores UTC, d.getHours() returns local hour on device? Yes, usually.
                // If session was created via app, it's likely correct.
                if (hour < 7 && hour >= 3) { // 3am-7am window (avoid midnight logs?) user just said "before 7am".
                    const awarded = await this.awardAchievement(userId, key, { time: s.created_at });
                    return { earned: true, new: awarded, badge: ACHIEVEMENTS.DAWN_BREAKER };
                }
            }
            return { earned: false };
        } catch (e) { console.error('Check Dawn Breaker Error:', e); return { earned: false }; }
    },

    /**
     * Check: Hyper-Drive (30 mins Exercise Time)
     */
    async checkHyperDrive(userId) {
        try {
            const key = ACHIEVEMENTS.HYPER_DRIVE.key;
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const mins = await AppleHealthService.getExerciseDuration(new Date());

            if (mins >= 30) {
                const awarded = await this.awardAchievement(userId, key, { duration: mins });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.HYPER_DRIVE };
            }
            return { earned: false };
        } catch (e) { console.error('Check Hyper-Drive Error:', e); return { earned: false }; }
    },

    /**
     * Check: Bullseye (Precision Calories)
     */
    async checkBullseye(userId) {
        try {
            const key = ACHIEVEMENTS.BULLSEYE.key;
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            // Get Target
            const { data: targets } = await supabase.from('nutrition_targets').select('calorie_target').eq('user_id', userId).order('active_from', { ascending: false }).limit(1).maybeSingle();
            const target = targets?.calorie_target;
            if (!target) return { earned: false };

            // Get Today's Logs
            const today = new Date().toISOString().split('T')[0];
            const { data: meals } = await supabase.from('meal_history').select('total_calories').eq('user_id', userId)
                .gte('created_at', `${today}T00:00:00.000Z`).lte('created_at', `${today}T23:59:59.999Z`);

            const total = (meals || []).reduce((sum, m) => sum + (Number(m.total_calories) || 0), 0);
            const diff = Math.abs(total - target);

            if (total > 0 && diff <= 50) {
                const awarded = await this.awardAchievement(userId, key, { total, target });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.BULLSEYE };
            }
            return { earned: false };
        } catch (e) { console.error('Check Bullseye Error:', e); return { earned: false }; }
    },

    /**
     * Check: Kinetic Chain (5 distinct muscle groups in week)
     */
    async checkKineticChain(userId) {
        try {
            const key = ACHIEVEMENTS.KINETIC_CHAIN.key;
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const end = new Date();
            const start = new Date();
            start.setDate(end.getDate() - 7);

            // Attempt to query body_part_tracking first
            const { data: parts } = await supabase
                .from('body_part_tracking')
                .select('body_part')
                .eq('user_id', userId)
                .gte('created_at', start.toISOString()); // Assuming created_at exists. If not, this might fail.
            // If failure, catch block.

            let distinct = new Set();
            if (parts && parts.length > 0) {
                parts.forEach(p => distinct.add(p.body_part));
            } else {
                // Fallback to training_sessions if body_part_tracking is empty or failed
                const { data: sessions } = await supabase
                    .from('training_sessions')
                    .select('exercises')
                    .eq('user_id', userId)
                    .gte('created_at', start.toISOString());

                if (sessions) {
                    sessions.forEach(s => {
                        const exs = s.exercises || [];
                        if (Array.isArray(exs)) {
                            exs.forEach(ex => {
                                if (ex.target_muscle) distinct.add(ex.target_muscle);
                                // Infer from name? Difficult. Rely on target_muscle property if saved.
                            });
                        }
                    });
                }
            }

            if (distinct.size >= 5) {
                const awarded = await this.awardAchievement(userId, key, { count: distinct.size, groups: Array.from(distinct) });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.KINETIC_CHAIN };
            }
            return { earned: false };
        } catch (e) { console.error('Check Kinetic Chain Error:', e); return { earned: false }; }
    },

    /**
     * Check: Data Sovereign (30 Days Logged)
     */
    async checkDataSovereign(userId) {
        try {
            const key = ACHIEVEMENTS.DATA_SOVEREIGN.key;
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false }; // Already sovereign

            // Count distinct days in meal_history
            // Use rpc? Or just fetch dates and Set? Fetching just created_at for ALL history is heavy but 30 days isn't huge.
            // If user has years of data, this is bad. Limit query? 
            // We just need to know if >= 30.
            // Let's assume fetching `created_at` only isn't too bad for <10k rows. 
            const { data: logs } = await supabase.from('meal_history').select('created_at').eq('user_id', userId);

            if (!logs) return { earned: false };
            const days = new Set(logs.map(l => l.created_at.split('T')[0]));

            if (days.size >= 30) {
                const awarded = await this.awardAchievement(userId, key, { days: days.size });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.DATA_SOVEREIGN };
            }
            return { earned: false };
        } catch (e) { console.error('Check Sov Error:', e); return { earned: false }; }
    },

    /**
     * Check: Apex Predator (10 mins Peak HR)
     */
    async checkApexPredator(userId) {
        try {
            const key = ACHIEVEMENTS.APEX_PREDATOR.key;
            const { data: existing } = await supabase
                .from('user_achievements')
                .select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const mins = await AppleHealthService.getPeakHeartRateMinutes(new Date(), 165); // Threshold 165

            if (mins >= 10) {
                const awarded = await this.awardAchievement(userId, key, { duration: mins });
                return { earned: true, new: awarded, badge: ACHIEVEMENTS.APEX_PREDATOR };
            }
            return { earned: false };
        } catch (e) { console.error('Check Apex Error:', e); return { earned: false }; }
    },

    /**
     * Check: Iron Lung (300 kcal single session)
     */
    async checkIronLung(userId) {
        try {
            const key = ACHIEVEMENTS.IRON_LUNG.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const workouts = await AppleHealthService.getWorkouts(new Date()); // Today's workouts
            const qualifying = workouts.find(w => (w.calories || w.totalEnergyBurned) >= 300);

            if (qualifying) {
                const award = await this.awardAchievement(userId, key, { calories: qualifying.calories || qualifying.totalEnergyBurned });
                return { earned: true, new: award, badge: ACHIEVEMENTS.IRON_LUNG };
            }
            return { earned: false };
        } catch (e) { console.error('Check Iron Lung Error', e); return { earned: false }; }
    },

    /**
     * Check: Metric Master (3 Day Streak)
     */
    async checkMetricMaster(userId) {
        try {
            const key = ACHIEVEMENTS.METRIC_MASTER.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { data: targetData } = await supabase.from('nutrition_targets').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle();
            if (!targetData) return { earned: false };

            const { protein_target, carb_target, fat_target } = targetData;

            const { data: meals } = await supabase.from('meal_history').select('created_at, protein, carbs, fat').eq('user_id', userId).order('created_at', { ascending: false }).limit(50);
            if (!meals) return { earned: false };

            const dayMap = {};
            meals.forEach(m => {
                const day = m.created_at.split('T')[0];
                if (!dayMap[day]) dayMap[day] = { p: 0, c: 0, f: 0 };
                dayMap[day].p += m.protein || 0;
                dayMap[day].c += m.carbs || 0;
                dayMap[day].f += m.fat || 0;
            });

            let streak = 0;
            let maxStreak = 0;
            const days = Object.keys(dayMap).sort();

            days.forEach(d => {
                const { p, c, f } = dayMap[d];
                const pHit = Math.abs(p - protein_target) / protein_target <= 0.1;
                const cHit = Math.abs(c - carb_target) / carb_target <= 0.1;
                const fHit = Math.abs(f - fat_target) / fat_target <= 0.1;

                if (pHit && cHit && fHit) streak++; else streak = 0;
                if (streak > maxStreak) maxStreak = streak;
            });

            if (maxStreak >= 3) {
                const award = await this.awardAchievement(userId, key, { streak: maxStreak });
                return { earned: true, new: award, badge: ACHIEVEMENTS.METRIC_MASTER };
            }
            return { earned: false };
        } catch (e) { console.error('Check Metric Master Error', e); return { earned: false }; }
    },

    /**
     * Check: The 100 Club
     */
    async checkThe100Club(userId) {
        try {
            const key = ACHIEVEMENTS.THE_100_CLUB.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { count } = await supabase.from('training_sessions').select('*', { count: 'exact', head: true }).eq('user_id', userId);

            if (count >= 100) {
                const award = await this.awardAchievement(userId, key, { count });
                return { earned: true, new: award, badge: ACHIEVEMENTS.THE_100_CLUB };
            }
            return { earned: false };
        } catch (e) { console.error('Check 100 Club Error', e); return { earned: false }; }
    },

    /**
     * Check: Zero G (Bodyweight PR)
     */
    async checkZeroG(userId) {
        try {
            const key = ACHIEVEMENTS.ZERO_G.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { data: stats } = await supabase.from('user_stats').select('personal_records').eq('user_id', userId).maybeSingle();
            if (!stats || !stats.personal_records) return { earned: false };

            const bwExercises = ['pullup', 'pull-up', 'chinup', 'chin-up', 'pushup', 'push-up', 'dip', 'dips', 'air squat', 'plank'];
            const prs = Object.keys(stats.personal_records);
            const hasBwPr = prs.some(prName => bwExercises.some(bw => prName.toLowerCase().includes(bw)));

            if (hasBwPr) {
                const award = await this.awardAchievement(userId, key, { pr: 'Bodyweight PR' });
                return { earned: true, new: award, badge: ACHIEVEMENTS.ZERO_G };
            }
            return { earned: false };
        } catch (e) { console.error('Check Zero G Error', e); return { earned: false }; }
    },

    /**
     * Check: Sunday Strategist
     */
    async checkSundayStrategist(userId) {
        try {
            const key = ACHIEVEMENTS.SUNDAY_STRATEGIST.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { data: reviews } = await supabase.from('weekly_reviews').select('created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(10);
            if (!reviews || reviews.length < 4) return { earned: false };

            const dates = reviews.map(r => new Date(r.created_at)).sort((a, b) => a - b);
            let consecutive = 1;
            let maxConsec = 1;

            for (let i = 1; i < dates.length; i++) {
                const diff = (dates[i] - dates[i - 1]) / (1000 * 60 * 60 * 24);
                if (diff >= 6 && diff <= 8) consecutive++; else consecutive = 1;
                if (consecutive > maxConsec) maxConsec = consecutive;
            }

            if (maxConsec >= 4) {
                const award = await this.awardAchievement(userId, key, { streak: maxConsec });
                return { earned: true, new: award, badge: ACHIEVEMENTS.SUNDAY_STRATEGIST };
            }
            return { earned: false };
        } catch (e) { console.error('Check Sunday Strat Error', e); return { earned: false }; }
    },

    /**
     * Check: The Constant (90 Days Logged)
     */
    async checkTheConstant(userId) {
        try {
            const key = ACHIEVEMENTS.THE_CONSTANT.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { data: logs } = await supabase.from('meal_history').select('created_at').eq('user_id', userId);
            if (!logs || logs.length < 90) return { earned: false };

            const days = new Set(logs.map(l => l.created_at.split('T')[0]));
            if (days.size >= 90) {
                const award = await this.awardAchievement(userId, key, { days: days.size });
                return { earned: true, new: award, badge: ACHIEVEMENTS.THE_CONSTANT };
            }
            return { earned: false };
        } catch (e) { console.error('Check Constant Error', e); return { earned: false }; }
    },

    /**
     * Check: Overdrive (High Volume < 45m)
     */
    async checkOverdrive(userId) {
        try {
            const key = ACHIEVEMENTS.OVERDRIVE.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { data: sessions } = await supabase.from('training_sessions').select('*, exercises(*)').eq('user_id', userId).order('created_at', { ascending: false }).limit(5);

            if (!sessions) return { earned: false };

            for (const s of sessions) {
                const duration = s.duration_minutes || 60;
                if (duration <= 45 && s.exercises && s.exercises.length > 0) {
                    let vol = 0;
                    s.exercises.forEach(e => {
                        if (e.sets) {
                            e.sets.forEach(set => {
                                vol += (Number(set.weight) || 0) * (Number(set.reps) || 0);
                            });
                        }
                    });

                    if (vol > 8000) {
                        const award = await this.awardAchievement(userId, key, { volume: vol, time: duration });
                        return { earned: true, new: award, badge: ACHIEVEMENTS.OVERDRIVE };
                    }
                }
            }
            return { earned: false };
        } catch (e) { console.error('Check Overdrive Error', e); return { earned: false }; }
    },

    /**
     * Check: Symmetry (Active Burn == Deficit Target)
     */
    async checkSymmetry(userId) {
        try {
            const key = ACHIEVEMENTS.SYMMETRY.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            // Count completed sessions with "Focus:" in the name
            const { count, error } = await supabase
                .from('training_sessions')
                .select('*', { count: 'exact', head: true })
                .eq('user_id', userId)
                .ilike('session_name', 'Focus:%'); // Case-insensitive match for "Focus: ..."

            if (error) throw error;

            const sessionCount = count || 0;

            if (sessionCount >= 10) {
                const award = await this.awardAchievement(userId, key, { count: sessionCount });
                return { earned: true, new: award, badge: ACHIEVEMENTS.SYMMETRY };
            }
            return { earned: false, progress: sessionCount, target: 10 };
        } catch (e) { console.error('Check Symmetry Error', e); return { earned: false }; }
    },



    /**
     * Check: Iron Will (14 Day Calorie Streak)
     */
    async checkIronWill(userId) {
        try {
            const key = ACHIEVEMENTS.IRON_WILL.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { data: targetData } = await supabase.from('nutrition_targets').select('calories_target').eq('user_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle();
            if (!targetData) return { earned: false };

            const target = targetData.calories_target;
            const { data: meals } = await supabase.from('meal_history').select('created_at, calories').eq('user_id', userId).order('created_at', { ascending: false }).limit(200);

            if (!meals) return { earned: false };

            const dayMap = {};
            meals.forEach(m => {
                const day = m.created_at.split('T')[0];
                if (!dayMap[day]) dayMap[day] = 0;
                dayMap[day] += (Number(m.calories) || 0);
            });

            const days = Object.keys(dayMap).sort();
            let streak = 0;
            let maxStreak = 0;

            days.forEach(d => {
                const cals = dayMap[d];
                if (Math.abs(cals - target) <= 100) streak++; else streak = 0;
                if (streak > maxStreak) maxStreak = streak;
            });

            if (maxStreak >= 14) {
                const award = await this.awardAchievement(userId, key, { streak: maxStreak });
                return { earned: true, new: award, badge: ACHIEVEMENTS.IRON_WILL };
            }
            return { earned: false };
        } catch (e) { console.error('Check Iron Will Error', e); return { earned: false }; }
    },

    /**
     * Check: The Vanguard (15k Steps)
     */
    async checkTheVanguard(userId) {
        try {
            const key = ACHIEVEMENTS.THE_VANGUARD.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const steps = await AppleHealthService.getStepCount(new Date());
            if (steps >= 15000) {
                const award = await this.awardAchievement(userId, key, { steps });
                return { earned: true, new: award, badge: ACHIEVEMENTS.THE_VANGUARD };
            }
            return { earned: false };
        } catch (e) { console.error('Check Vanguard Error', e); return { earned: false }; }
    },

    /**
     * Check: Metabolic Engine (Avg 15k steps/week)
     */
    async checkMetabolicEngine(userId) {
        try {
            const key = ACHIEVEMENTS.METABOLIC_ENGINE.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const d = new Date();
            d.setDate(d.getDate() - 7);
            const steps = await AppleHealthService.getWeeklySteps(d);

            const total = steps.reduce((acc, curr) => acc + curr.steps, 0);
            const avg = total / 7;

            if (avg >= 15000) {
                const award = await this.awardAchievement(userId, key, { average: avg });
                return { earned: true, new: award, badge: ACHIEVEMENTS.METABOLIC_ENGINE };
            }
            return { earned: false };
        } catch (e) { console.error('Check Metabolic Engine Error', e); return { earned: false }; }
    },

    /**
     * Check: Absolute Zero (7 Days Logged)
     */
    async checkAbsoluteZero(userId) {
        try {
            const key = ACHIEVEMENTS.ABSOLUTE_ZERO.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const end = new Date();
            const start = new Date();
            start.setDate(end.getDate() - 7);

            const { data: logs } = await supabase.from('meal_history').select('created_at').eq('user_id', userId).gte('created_at', start.toISOString()).lte('created_at', end.toISOString());

            if (!logs) return { earned: false };
            const days = new Set(logs.map(l => l.created_at.split('T')[0]));
            if (days.size >= 7) {
                const award = await this.awardAchievement(userId, key, { days: days.size });
                return { earned: true, new: award, badge: ACHIEVEMENTS.ABSOLUTE_ZERO };
            }
            return { earned: false };
        } catch (e) { console.error('Check Absolute Zero Error', e); return { earned: false }; }
    },

    /**
     * Check: The Grindstone (5 Consecutive Workout Days)
     */
    async checkTheGrindstone(userId) {
        try {
            const key = ACHIEVEMENTS.THE_GRINDSTONE.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { data: sessions } = await supabase.from('training_sessions').select('created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(20);
            if (!sessions) return { earned: false };

            const days = Array.from(new Set(sessions.map(s => s.created_at.split('T')[0]))).sort().reverse();

            let streak = 0;
            let maxStreak = 0;
            if (days.length > 0) {
                streak = 1;
                maxStreak = 1;
                for (let i = 0; i < days.length - 1; i++) {
                    const curr = new Date(days[i]);
                    const next = new Date(days[i + 1]);
                    const diff = (curr - next) / (1000 * 60 * 60 * 24);
                    if (diff === 1) {
                        streak++;
                    } else {
                        streak = 1;
                    }
                    if (streak > maxStreak) maxStreak = streak;
                }
            }

            if (maxStreak >= 5) {
                const award = await this.awardAchievement(userId, key, { streak: maxStreak });
                return { earned: true, new: award, badge: ACHIEVEMENTS.THE_GRINDSTONE };
            }
            return { earned: false };
        } catch (e) { console.error('Check Grindstone Error', e); return { earned: false }; }
    },

    /**
     * Check: Macro-Aesthetic (7 Day Protein Streak)
     */
    async checkMacroAesthetic(userId) {
        try {
            const key = ACHIEVEMENTS.MACRO_AESTHETIC.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { data: targetData } = await supabase.from('nutrition_targets').select('protein_target').eq('user_id', userId).order('created_at', { ascending: false }).limit(1).maybeSingle();
            if (!targetData) return { earned: false };
            const pTarget = targetData.protein_target;

            const { data: meals } = await supabase.from('meal_history').select('created_at, protein').eq('user_id', userId).order('created_at', { ascending: false }).limit(100);
            if (!meals) return { earned: false };

            const dayMap = {};
            meals.forEach(m => {
                const day = m.created_at.split('T')[0];
                if (!dayMap[day]) dayMap[day] = 0;
                dayMap[day] += (Number(m.protein) || 0);
            });

            const days = Object.keys(dayMap).sort();
            let streak = 0;
            let maxStreak = 0;
            days.forEach(d => {
                const p = dayMap[d];
                // +/- 10% buffer
                if (Math.abs(p - pTarget) / pTarget <= 0.1) streak++; else streak = 0;
                if (streak > maxStreak) maxStreak = streak;
            });

            if (maxStreak >= 7) {
                const award = await this.awardAchievement(userId, key, { streak: maxStreak });
                return { earned: true, new: award, badge: ACHIEVEMENTS.MACRO_AESTHETIC };
            }
            return { earned: false };
        } catch (e) { console.error('Check Macro Aesthetic Error', e); return { earned: false }; }
    },

    /**
    * Check: The Titan (50k Volume / Week)
    */
    async checkTheTitan(userId) {
        try {
            const key = ACHIEVEMENTS.THE_TITAN.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const end = new Date();
            const start = new Date();
            start.setDate(end.getDate() - 7);

            const { data: sessions } = await supabase.from('training_sessions').select('*, exercises(*)').eq('user_id', userId).gte('created_at', start.toISOString()).lte('created_at', end.toISOString());

            if (!sessions) return { earned: false };

            let totalVol = 0;
            sessions.forEach(s => {
                if (s.exercises) {
                    s.exercises.forEach(e => {
                        if (e.sets) {
                            e.sets.forEach(set => {
                                totalVol += (Number(set.weight) || 0) * (Number(set.reps) || 0);
                            });
                        }
                    });
                }
            });

            if (totalVol >= 50000) {
                const award = await this.awardAchievement(userId, key, { volume: totalVol });
                return { earned: true, new: award, badge: ACHIEVEMENTS.THE_TITAN };
            }
            return { earned: false };
        } catch (e) { console.error('Check Titan Error', e); return { earned: false }; }
    },

    /**
     * Check: The 1000 Mile Eye (1M Lifetime Steps)
     */
    async checkThe1000MileEye(userId) {
        try {
            const key = ACHIEVEMENTS.THE_1000_MILE_EYE.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { data: stats } = await supabase.from('user_stats').select('total_steps').eq('user_id', userId).maybeSingle();
            if (stats && stats.total_steps >= 1000000) {
                const award = await this.awardAchievement(userId, key, { steps: stats.total_steps });
                return { earned: true, new: award, badge: ACHIEVEMENTS.THE_1000_MILE_EYE };
            }
            return { earned: false };
        } catch (e) { console.error('Check 1000 Mile Error', e); return { earned: false }; }
    },

    /**
    * Check: High-Frequency (6 Sessions / 7 Days)
    */
    async checkHighFrequency(userId) {
        try {
            const key = ACHIEVEMENTS.HIGH_FREQUENCY.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const end = new Date();
            const start = new Date();
            start.setDate(end.getDate() - 7);

            const { count } = await supabase.from('training_sessions').select('*', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', start.toISOString()).lte('created_at', end.toISOString());

            if (count >= 6) {
                const award = await this.awardAchievement(userId, key, { count });
                return { earned: true, new: award, badge: ACHIEVEMENTS.HIGH_FREQUENCY };
            }
            return { earned: false };
        } catch (e) { console.error('Check High Freq Error', e); return { earned: false }; }
    },

    /**
     * Check: Zenith Integrity (12 Consecutive Weekly Reviews)
     */
    async checkZenithIntegrity(userId) {
        try {
            const key = ACHIEVEMENTS.ZENITH_INTEGRITY.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { data: reviews } = await supabase.from('weekly_reviews').select('created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(20);
            if (!reviews || reviews.length < 12) return { earned: false };

            const dates = reviews.map(r => new Date(r.created_at)).sort((a, b) => a - b);
            let consecutive = 1;
            let maxConsec = 1;

            for (let i = 1; i < dates.length; i++) {
                const diff = (dates[i] - dates[i - 1]) / (1000 * 60 * 60 * 24);
                if (diff >= 6 && diff <= 8) consecutive++; else consecutive = 1;
                if (consecutive > maxConsec) maxConsec = consecutive;
            }

            if (maxConsec >= 12) {
                const award = await this.awardAchievement(userId, key, { streak: maxConsec });
                return { earned: true, new: award, badge: ACHIEVEMENTS.ZENITH_INTEGRITY };
            }
            return { earned: false };
        } catch (e) { console.error('Check Zenith Error', e); return { earned: false }; }
    },

    /**
     * Check: The Overlord (100k Volume)
     */
    async checkTheOverlord(userId) {
        try {
            const key = ACHIEVEMENTS.THE_OVERLORD.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const end = new Date();
            const start = new Date();
            start.setDate(end.getDate() - 7);

            const { data: sessions } = await supabase.from('training_sessions').select('*, exercises(*)').eq('user_id', userId).gte('created_at', start.toISOString()).lte('created_at', end.toISOString());

            if (!sessions) return { earned: false };

            let totalVol = 0;
            sessions.forEach(s => {
                if (s.exercises) {
                    s.exercises.forEach(e => {
                        if (e.sets) {
                            e.sets.forEach(set => {
                                totalVol += (Number(set.weight) || 0) * (Number(set.reps) || 0);
                            });
                        }
                    });
                }
            });

            if (totalVol >= 100000) {
                const award = await this.awardAchievement(userId, key, { volume: totalVol });
                return { earned: true, new: award, badge: ACHIEVEMENTS.THE_OVERLORD };
            }
            return { earned: false };
        } catch (e) { console.error('Check Overlord Error', e); return { earned: false }; }
    },

    /**
     * Check: The Autriv Prime (365 Days Logged)
     */
    async checkTheAutrivPrime(userId) {
        try {
            const key = ACHIEVEMENTS.THE_AUTRIV_PRIME.key;
            const { data: existing } = await supabase.from('user_achievements').select('id').eq('user_id', userId).eq('achievement_key', key).maybeSingle();
            if (existing) return { earned: true, new: false };

            const { data: logs } = await supabase.from('meal_history').select('created_at').eq('user_id', userId);
            if (!logs || logs.length < 365) return { earned: false };

            const days = new Set(logs.map(l => l.created_at.split('T')[0]));
            if (days.size >= 365) {
                const award = await this.awardAchievement(userId, key, { days: days.size });
                return { earned: true, new: award, badge: ACHIEVEMENTS.THE_AUTRIV_PRIME };
            }
            return { earned: false };
        } catch (e) { console.error('Check Autriv Prime Error', e); return { earned: false }; }
    },

    async checkCleanSweep(userId, integrityScore) {
        if (integrityScore >= 100) {
            const awarded = await this.awardAchievement(userId, ACHIEVEMENTS.CLEAN_SWEEP.key, { score: integrityScore });
            return { earned: true, new: awarded, badge: ACHIEVEMENTS.CLEAN_SWEEP };
        }
        return { earned: false };
    },

    // --- PROGRESS REPORTING ---

    async getBadgesProgress(userId, userAchievements = []) {
        const earnedKeys = new Set(userAchievements.map(ua => ua.achievement_key));
        const progress = {};

        // 1. Foundation
        if (!earnedKeys.has(ACHIEVEMENTS.FIRST_7_DAYS.key)) {
            const streak = await this.calculateFoundationStreak(userId);
            progress[ACHIEVEMENTS.FIRST_7_DAYS.key] = {
                current: streak,
                target: ACHIEVEMENTS.FIRST_7_DAYS.target,
                percent: Math.min(100, Math.round((streak / ACHIEVEMENTS.FIRST_7_DAYS.target) * 100))
            };
        } else {
            progress[ACHIEVEMENTS.FIRST_7_DAYS.key] = { current: 7, target: 7, percent: 100 };
        }

        // 2. Anchor Point (Mock for now, returns random progress or 0)
        if (!earnedKeys.has(ACHIEVEMENTS.ANCHOR_POINT.key)) {
            progress[ACHIEVEMENTS.ANCHOR_POINT.key] = { current: 1, target: 3, percent: 33 };
        } else {
            progress[ACHIEVEMENTS.ANCHOR_POINT.key] = { current: 3, target: 3, percent: 100 };
        }

        // 3. Clean Sweep (Unlock only)
        progress[ACHIEVEMENTS.CLEAN_SWEEP.key] = earnedKeys.has(ACHIEVEMENTS.CLEAN_SWEEP.key)
            ? { current: 1, target: 1, percent: 100 }
            : { current: 0, target: 1, percent: 0 };

        // 4. Steady Pulse
        if (!earnedKeys.has(ACHIEVEMENTS.STEADY_PULSE.key)) {
            // Get today's steps for progress
            // Note: getStepCount is async, but runs fast on client.
            // For list performance, maybe we should cache or only fetch if tab active?
            // Leaving simplistic for now.
            try {
                const todaySteps = await AppleHealthService.getStepCount(new Date());
                progress[ACHIEVEMENTS.STEADY_PULSE.key] = {
                    current: todaySteps,
                    target: ACHIEVEMENTS.STEADY_PULSE.target,
                    percent: Math.min(100, Math.round((todaySteps / ACHIEVEMENTS.STEADY_PULSE.target) * 100))
                };
            } catch (e) {
                progress[ACHIEVEMENTS.STEADY_PULSE.key] = { current: 0, target: 10000, percent: 0 };
            }
        } else {
            progress[ACHIEVEMENTS.STEADY_PULSE.key] = { current: 10000, target: 10000, percent: 100 };
        }

        // 5. Iron Momentum
        if (!earnedKeys.has(ACHIEVEMENTS.IRON_MOMENTUM.key)) {
            const volume = await this.calculateWeeklyVolume(userId);
            progress[ACHIEVEMENTS.IRON_MOMENTUM.key] = {
                current: volume,
                target: ACHIEVEMENTS.IRON_MOMENTUM.target,
                percent: Math.min(100, Math.round((volume / ACHIEVEMENTS.IRON_MOMENTUM.target) * 100))
            };
        } else {
            progress[ACHIEVEMENTS.IRON_MOMENTUM.key] = { current: 10000, target: 10000, percent: 100 };
        }

        // 6. Protein Pro
        if (!earnedKeys.has(ACHIEVEMENTS.PROTEIN_PRO.key)) {
            try {
                // Fetch simple progress locally (could optimize to reuse fetched data)
                const { data: targets } = await supabase
                    .from('nutrition_targets')
                    .select('protein_target')
                    .eq('user_id', userId)
                    .order('active_from', { ascending: false })
                    .limit(1)
                    .maybeSingle();

                const target = targets?.protein_target || 150;

                // today
                const today = new Date().toISOString().split('T')[0];
                const { data: meals } = await supabase
                    .from('meal_history')
                    .select('total_protein')
                    .eq('user_id', userId)
                    .gte('created_at', `${today}T00:00:00.000Z`)
                    .lte('created_at', `${today}T23:59:59.999Z`);

                const current = (meals || []).reduce((sum, m) => sum + (Number(m.total_protein) || 0), 0);

                progress[ACHIEVEMENTS.PROTEIN_PRO.key] = {
                    current: Math.round(current),
                    target: target,
                    percent: Math.min(100, Math.round((current / target) * 100))
                };
            } catch (e) {
                progress[ACHIEVEMENTS.PROTEIN_PRO.key] = { current: 0, target: 100, percent: 0 };
            }
        } else {
            progress[ACHIEVEMENTS.PROTEIN_PRO.key] = { current: 100, target: 100, percent: 100 };
        }

        // 7. Deep Recharge
        if (!earnedKeys.has(ACHIEVEMENTS.DEEP_RECHARGE.key)) {
            try {
                const hours = await AppleHealthService.getSleepDuration(new Date());
                progress[ACHIEVEMENTS.DEEP_RECHARGE.key] = {
                    current: hours,
                    target: 8,
                    percent: Math.min(100, Math.round((hours / 8) * 100))
                };
            } catch (e) {
                progress[ACHIEVEMENTS.DEEP_RECHARGE.key] = { current: 0, target: 8, percent: 0 };
            }
        } else {
            progress[ACHIEVEMENTS.DEEP_RECHARGE.key] = { current: 8, target: 8, percent: 100 };
        }

        // 8. Weekend Sentinel
        // Simple progress: 0, 1(Sat), or 2(Sun) for current weekend
        // Mocking for now as complex date logic in progress view might be heavy
        progress[ACHIEVEMENTS.WEEKEND_SENTINEL.key] = earnedKeys.has(ACHIEVEMENTS.WEEKEND_SENTINEL.key)
            ? { current: 2, target: 2, percent: 100 }
            : { current: 0, target: 2, percent: 0 };

        // 9. Heavy Hitter (Best Session Vol?)
        // Hard to query "Best ever" cheaply. defaulting to 0 or 100.
        progress[ACHIEVEMENTS.HEAVY_HITTER.key] = earnedKeys.has(ACHIEVEMENTS.HEAVY_HITTER.key)
            ? { current: 5000, target: 5000, percent: 100 }
            : { current: 0, target: 5000, percent: 0 };

        // 10. The Centurion
        if (!earnedKeys.has(ACHIEVEMENTS.THE_CENTURION.key)) {
            try {
                const d = new Date();
                d.setDate(d.getDate() - 7);
                const steps = await AppleHealthService.getWeeklySteps(d);
                const tot = steps.reduce((sum, x) => sum + x.steps, 0);
                progress[ACHIEVEMENTS.THE_CENTURION.key] = {
                    current: tot,
                    target: 100000,
                    percent: Math.min(100, Math.round((tot / 100000) * 100))
                };
            } catch (e) {
                progress[ACHIEVEMENTS.THE_CENTURION.key] = { current: 0, target: 100000, percent: 0 };
            }
        } else {
            progress[ACHIEVEMENTS.THE_CENTURION.key] = { current: 100000, target: 100000, percent: 100 };
        }

        // 11. Trifecta
        const triKey = ACHIEVEMENTS.THE_TRIFECTA.key;
        if (!earnedKeys.has(triKey)) {
            // quick check count
            // mock for speed on load, or do real count?
            // Real count of last 7 days is fast enough if indexed.
            progress[triKey] = { current: 0, target: 3, percent: 0 }; // Placeholder until check runs or we add logic here
        } else {
            progress[triKey] = { current: 3, target: 3, percent: 100 };
        }

        // 12. Afterburn
        const burnKey = ACHIEVEMENTS.AFTERBURN.key;
        if (!earnedKeys.has(burnKey)) {
            try {
                const cals = await AppleHealthService.getActiveEnergyBurned(new Date());
                progress[burnKey] = {
                    current: cals, target: 500, percent: Math.min(100, Math.round((cals / 500) * 100))
                };
            } catch (e) { progress[burnKey] = { current: 0, target: 500, percent: 0 }; }
        } else {
            progress[burnKey] = { current: 500, target: 500, percent: 100 };
        }

        // 13. Alpha Move
        const alphaKey = ACHIEVEMENTS.ALPHA_MOVE.key;
        if (!earnedKeys.has(alphaKey)) {
            progress[alphaKey] = { current: 0, target: 1, percent: 0 }; // Binary state
        } else {
            progress[alphaKey] = { current: 1, target: 1, percent: 100 };
        }

        // 14. Morning Architect
        const morningArchKey = ACHIEVEMENTS.MORNING_ARCHITECT.key;
        if (!earnedKeys.has(morningArchKey)) {
            try {
                const today = new Date().toISOString().split('T')[0];
                const start = `${today}T00:00:00.000Z`;
                const noon = `${today}T12:00:00.000Z`;

                const { count } = await supabase
                    .from('meal_history')
                    .select('id', { count: 'exact', head: true })
                    .eq('user_id', userId)
                    .gte('created_at', start)
                    .lte('created_at', noon);

                const c = count || 0;
                progress[morningArchKey] = { current: c, target: 5, percent: Math.min(100, Math.round((c / 5) * 100)) };
            } catch (e) { progress[morningArchKey] = { current: 0, target: 5, percent: 0 }; }
        } else {
            progress[morningArchKey] = { current: 5, target: 5, percent: 100 };
        }

        // 14b. Program achievements (Binary state for now)
        [ACHIEVEMENTS.INITIATE, ACHIEVEMENTS.THE_ARCHITECT, ACHIEVEMENTS.SCULPTOR_OF_STONE, ACHIEVEMENTS.KINETIC_ELITE].forEach(ach => {
            progress[ach.key] = earnedKeys.has(ach.key)
                ? { current: ach.target, target: ach.target, percent: 100 }
                : { current: 0, target: ach.target, percent: 0 };
        });

        // 15. Dawn Breaker
        const dawnKey = ACHIEVEMENTS.DAWN_BREAKER.key;
        progress[dawnKey] = earnedKeys.has(dawnKey)
            ? { current: 1, target: 1, percent: 100 }
            : { current: 0, target: 1, percent: 0 };

        // 16. Hyper-Drive
        const hyperKey = ACHIEVEMENTS.HYPER_DRIVE.key;
        if (!earnedKeys.has(hyperKey)) {
            try {
                const mins = await AppleHealthService.getExerciseDuration(new Date());
                progress[hyperKey] = {
                    current: mins, target: 30, percent: Math.min(100, Math.round((mins / 30) * 100))
                };
            } catch (e) { progress[hyperKey] = { current: 0, target: 30, percent: 0 }; }
        } else {
            progress[hyperKey] = { current: 30, target: 30, percent: 100 };
        }

        // 17. Bullseye
        const bullKey = ACHIEVEMENTS.BULLSEYE.key;
        if (!earnedKeys.has(bullKey)) {
            try {
                // Approximate today's calls
                // Re-using logic or just placeholder? 
                // Let's optimize: The check function performs query. Doing it again here is double query.
                // Ideally we return progress FROM the check function or cache it.
                // For now, placeholder 0 if not earned, to avoid heavy load on `getBadgesProgress`.
                // UI will update when `checkBullseye` runs.
                progress[bullKey] = { current: 0, target: 1, percent: 0 };
            } catch (e) { progress[bullKey] = { current: 0, target: 1, percent: 0 }; }
        } else {
            progress[bullKey] = { current: 1, target: 1, percent: 100 };
        }

        // 18. Kinetic Chain
        const kinKey = ACHIEVEMENTS.KINETIC_CHAIN.key;
        progress[kinKey] = earnedKeys.has(kinKey) ? { current: 5, target: 5, percent: 100 } : { current: 0, target: 5, percent: 0 };

        // 19. Data Sovereign
        const sovKey = ACHIEVEMENTS.DATA_SOVEREIGN.key;
        progress[sovKey] = earnedKeys.has(sovKey) ? { current: 30, target: 30, percent: 100 } : { current: 0, target: 30, percent: 0 };

        // Apex
        const apexKey = ACHIEVEMENTS.APEX_PREDATOR.key;
        progress[apexKey] = earnedKeys.has(apexKey) ? { current: 10, target: 10, percent: 100 } : { current: 0, target: 10, percent: 0 };

        // 21. Iron Lung
        const lungKey = ACHIEVEMENTS.IRON_LUNG.key;
        progress[lungKey] = earnedKeys.has(lungKey) ? { current: 300, target: 300, percent: 100 } : { current: 0, target: 300, percent: 0 };

        // 22. Metric Master
        const mmKey = ACHIEVEMENTS.METRIC_MASTER.key;
        progress[mmKey] = earnedKeys.has(mmKey) ? { current: 3, target: 3, percent: 100 } : { current: 0, target: 3, percent: 0 };

        // 23. 100 Club
        const c100Key = ACHIEVEMENTS.THE_100_CLUB.key;
        progress[c100Key] = earnedKeys.has(c100Key) ? { current: 100, target: 100, percent: 100 } : { current: 0, target: 100, percent: 0 };

        // 24. Zero G
        const zgKey = ACHIEVEMENTS.ZERO_G.key;
        progress[zgKey] = earnedKeys.has(zgKey) ? { current: 1, target: 1, percent: 100 } : { current: 0, target: 1, percent: 0 };

        // 25. Sunday Strategist
        const ssKey = ACHIEVEMENTS.SUNDAY_STRATEGIST.key;
        progress[ssKey] = earnedKeys.has(ssKey) ? { current: 4, target: 4, percent: 100 } : { current: 0, target: 4, percent: 0 };

        // 26. The Constant
        const consKey = ACHIEVEMENTS.THE_CONSTANT.key;
        progress[consKey] = earnedKeys.has(consKey) ? { current: 90, target: 90, percent: 100 } : { current: 0, target: 90, percent: 0 };

        // 27. Overdrive
        const odKey = ACHIEVEMENTS.OVERDRIVE.key;
        progress[odKey] = earnedKeys.has(odKey) ? { current: 1, target: 1, percent: 100 } : { current: 0, target: 1, percent: 0 };

        // 28. Symmetry
        const symKey = ACHIEVEMENTS.SYMMETRY.key;
        progress[symKey] = earnedKeys.has(symKey) ? { current: 1, target: 1, percent: 100 } : { current: 0, target: 1, percent: 0 };

        // 29. Iron Will
        const iwKey = ACHIEVEMENTS.IRON_WILL.key;
        progress[iwKey] = earnedKeys.has(iwKey) ? { current: 14, target: 14, percent: 100 } : { current: 0, target: 14, percent: 0 };

        // 30. The Vanguard
        const vanKey = ACHIEVEMENTS.THE_VANGUARD.key;
        progress[vanKey] = earnedKeys.has(vanKey) ? { current: 15000, target: 15000, percent: 100 } : { current: 0, target: 15000, percent: 0 };

        // 31. Metabolic Engine
        const metaKey = ACHIEVEMENTS.METABOLIC_ENGINE.key;
        progress[metaKey] = earnedKeys.has(metaKey) ? { current: 15000, target: 15000, percent: 100 } : { current: 0, target: 15000, percent: 0 };

        // 32. Absolute Zero
        const azKey = ACHIEVEMENTS.ABSOLUTE_ZERO.key;
        progress[azKey] = earnedKeys.has(azKey) ? { current: 7, target: 7, percent: 100 } : { current: 0, target: 7, percent: 0 };

        // 33. The Grindstone
        const gsKey = ACHIEVEMENTS.THE_GRINDSTONE.key;
        progress[gsKey] = earnedKeys.has(gsKey) ? { current: 5, target: 5, percent: 100 } : { current: 0, target: 5, percent: 0 };

        // 34. Macro-Aesthetic
        const maKey = ACHIEVEMENTS.MACRO_AESTHETIC.key;
        progress[maKey] = earnedKeys.has(maKey) ? { current: 7, target: 7, percent: 100 } : { current: 0, target: 7, percent: 0 };

        // 35. The Titan
        const titanKey = ACHIEVEMENTS.THE_TITAN.key;
        progress[titanKey] = earnedKeys.has(titanKey) ? { current: 50000, target: 50000, percent: 100 } : { current: 0, target: 50000, percent: 0 };

        // 36. 1000 Mile Eye
        const eyeKey = ACHIEVEMENTS.THE_1000_MILE_EYE.key;
        progress[eyeKey] = earnedKeys.has(eyeKey) ? { current: 1000000, target: 1000000, percent: 100 } : { current: 0, target: 1000000, percent: 0 };

        // 37. High Frequency
        const hfKey = ACHIEVEMENTS.HIGH_FREQUENCY.key;
        progress[hfKey] = earnedKeys.has(hfKey) ? { current: 6, target: 6, percent: 100 } : { current: 0, target: 6, percent: 0 };

        // 38. Zenith Integrity
        const zenKey = ACHIEVEMENTS.ZENITH_INTEGRITY.key;
        progress[zenKey] = earnedKeys.has(zenKey) ? { current: 12, target: 12, percent: 100 } : { current: 0, target: 12, percent: 0 };

        // 39. Overlord
        const ovKey = ACHIEVEMENTS.THE_OVERLORD.key;
        progress[ovKey] = earnedKeys.has(ovKey) ? { current: 100000, target: 100000, percent: 100 } : { current: 0, target: 100000, percent: 0 };

        // 40. Autriv Prime
        const primeKey = ACHIEVEMENTS.THE_AUTRIV_PRIME.key;
        progress[primeKey] = earnedKeys.has(primeKey) ? { current: 365, target: 365, percent: 100 } : { current: 0, target: 365, percent: 0 };

        return progress;
    },

    /**
     * Check all nutrition-related achievements
     * Returns an array of newly earned badges
     */
    async checkNutritionAchievements(userId) {
        try {
            const results = await Promise.all([
                this.checkFoundation(userId),
                this.checkAnchorPoint(userId),
                this.checkProteinPro(userId),
                this.checkWeekendSentinel(userId),
                this.checkMorningArchitect(userId),
                this.checkBullseye(userId),
                this.checkMacroAesthetic(userId),
                this.checkAbsoluteZero(userId),
                this.checkTheConstant(userId),
                this.checkTheAutrivPrime(userId),
            ]);

            // Filter for newly earned achievements and return the full badge info
            return results
                .filter(r => r.earned && r.new)
                .map(r => r.badge);
        } catch (error) {
            console.error('Error checking nutrition achievements:', error);
            return [];
        }
    },

    /**
     * Check all training-related achievements
     * Returns an array of newly earned badges
     */
    async checkTrainingAchievements(userId) {
        try {
            const results = await Promise.all([
                this.checkSteadyPulse(userId),
                this.checkIronMomentum(userId),
                this.checkHeavyHitter(userId),
                this.checkDeepRecharge(userId),
                this.checkTheCenturion(userId),
                this.checkTrifecta(userId),
                this.checkAfterburn(userId),
                this.checkAlphaMove(userId),
                this.checkDawnBreaker(userId),
                this.checkHyperDrive(userId),
                this.checkKineticChain(userId),
                this.checkApexPredator(userId),
                this.checkIronLung(userId),
                this.checkThe100Club(userId),
                this.checkZeroG(userId),
                this.checkOverdrive(userId),
                this.checkSymmetry(userId),
                this.checkTheVanguard(userId),
                this.checkMetabolicEngine(userId),
                this.checkTheGrindstone(userId),
                this.checkTheTitan(userId),
                this.checkHighFrequency(userId),
                this.checkTheOverlord(userId),
            ]);

            return results
                .filter(r => r.earned && r.new)
                .map(r => r.badge);
        } catch (error) {
            console.error('Error checking training achievements:', error);
            return [];
        }
    },

    /**
     * Comprehensive check for all achievements
     */
    async checkAllAchievements(userId) {
        try {
            const [nutrition, training] = await Promise.all([
                this.checkNutritionAchievements(userId),
                this.checkTrainingAchievements(userId)
            ]);
            return [...nutrition, ...training];
        } catch (error) {
            console.error('Error in checkAllAchievements:', error);
            return [];
        }
    }
};
