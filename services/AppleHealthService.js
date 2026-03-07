import AppleHealthKit from 'react-native-health';
import { Platform, NativeModules } from 'react-native';

// --- PATCH FOR NEW ARCHITECTURE / LAZY LOADING ---
// Instead of patching the library object (which might be frozen or getter-only), 
// we'll define a helper to get the native module directly.
const getNativeHealth = () => {
    if (NativeModules.AppleHealthKit) return NativeModules.AppleHealthKit;
    // Return dummy if not available to prevent crashes
    return {
        getStepCount: (opts, cb) => cb && cb('HealthKit NativeModule missing'),
        getSleepSamples: (opts, cb) => cb && cb('HealthKit NativeModule missing'),
        getActiveEnergyBurned: (opts, cb) => cb && cb('HealthKit NativeModule missing'),
        getAppleExerciseTime: (opts, cb) => cb && cb('HealthKit NativeModule missing'),
        getHeartRateSamples: (opts, cb) => cb && cb('HealthKit NativeModule missing'),
        getAnchoredWorkouts: (opts, cb) => cb && cb('HealthKit NativeModule missing'),
        initHealthKit: (opts, cb) => cb && cb('HealthKit NativeModule missing'),
        Constants: {}
    };
};

const NativeHealth = getNativeHealth();

// Permissions
const PERMISSIONS = { permissions: { read: ["StepCount"] } };

export class AppleHealthService {
    static isInitialized = false;

    static async initHealthKit() {
        if (Platform.OS !== 'ios') {
            return false;
        }

        // Permissions object
        // Permissions object
        const permissions = {
            permissions: {
                read: ["StepCount", "SleepAnalysis", "ActiveEnergyBurned", "AppleExerciseTime", "HeartRate", "Workout"],
            },
        };

        return new Promise((resolve, reject) => {
            // Try wrapper first, else native
            const initFn = AppleHealthKit.initHealthKit || NativeHealth.initHealthKit;
            if (!initFn) {
                console.error('[AppleHealthService] No initHealthKit function found.');
                resolve(false);
                return;
            }

            initFn(permissions, (error) => {
                if (error) {
                    console.error('[AppleHealthService] Error initializing HealthKit:', error);
                    resolve(false);
                    return;
                }
                console.log('[AppleHealthService] HealthKit Initialized Successfully');
                this.isInitialized = true;
                resolve(true);
            });
        });
    }

    static async getStepCount(date) {
        if (Platform.OS !== 'ios') return 0;
        if (!this.isInitialized) {
            const success = await this.initHealthKit();
            if (!success) return 0;
        }

        return new Promise((resolve) => {
            const options = {
                date: new Date(date).toISOString(),
                includeManuallyAdded: true
            };

            const getStepsFn = AppleHealthKit.getStepCount || NativeHealth.getStepCount;
            if (!getStepsFn) { resolve(0); return; }

            getStepsFn(options, (err, results) => {
                if (err) {
                    console.error('[AppleHealthService] Step Error:', err);
                    resolve(0);
                } else {
                    resolve(results?.value || 0);
                }
            });
        });
    }

    static async getWeeklySteps(startDate) {
        if (Platform.OS !== 'ios') {
            return [];
        }

        if (!this.isInitialized) {
            console.log('[AppleHealthService] Not initialized, trying init...');
            const success = await this.initHealthKit();
            if (!success) {
                console.warn('[AppleHealthService] Init failed, returning 0 steps.');
                return [];
            }
        }

        console.log('[AppleHealthService] Fetching weekly steps via loop...');
        const start = new Date(startDate);
        const stepsData = [];

        // Helper promise wrapper for getStepCount
        // Now we can use the static method we just defined!
        const getStepsForDay = async (dateStr) => {
            return await this.getStepCount(dateStr);
        };

        // Loop 7 days
        // Parallelize for performance
        const datesToCheck = [];
        for (let i = 0; i < 7; i++) {
            const d = new Date(start);
            d.setDate(start.getDate() + i);
            datesToCheck.push(d.toISOString().split('T')[0]);
        }

        const results = await Promise.all(datesToCheck.map(dateStr => getStepsForDay(dateStr)));

        results.forEach((count, index) => {
            stepsData.push({
                date: datesToCheck[index],
                steps: count
            });
        });

        const total = stepsData.reduce((sum, d) => sum + d.steps, 0);
        console.log(`[AppleHealthService] Total Weekly Steps: ${total}`);

        return stepsData;
    }

    // --- SLEEP ---
    static async getSleepDuration(date) {
        if (Platform.OS !== 'ios') return 0;
        if (!this.isInitialized) await this.initHealthKit();

        return new Promise((resolve) => {
            const startDate = new Date(date);
            startDate.setHours(0, 0, 0, 0);
            const endDate = new Date(date);
            endDate.setHours(23, 59, 59, 999);

            const options = {
                startDate: startDate.toISOString(),
                endDate: endDate.toISOString(),
                limit: 10,
            };

            const getSleepFn = AppleHealthKit.getSleepSamples || NativeHealth.getSleepSamples;
            if (!getSleepFn) { resolve(0); return; }

            getSleepFn(options, (err, results) => {
                if (err) {
                    console.error('[AppleHealthService] Sleep Error:', err);
                    resolve(0);
                    return;
                }

                // Sum up duration of 'ASLEEP' samples (value 'ASLEEP' or 'INBED' depending on granularity)
                // Typically we filter for value 'ASLEEP' (depending on library version constants)
                if (!results || results.length === 0) {
                    resolve(0);
                    return;
                }

                // Calculate total duration in hours
                let totalMinutes = 0;
                results.forEach(sample => {
                    // Check if sample is effectively "sleep" (usually checking value or source)
                    // For simplicity, sum all returned sleep samples in the window
                    const start = new Date(sample.startDate);
                    const end = new Date(sample.endDate);
                    const diff = (end - start) / (1000 * 60); // minutes
                    totalMinutes += diff;
                });

                const totalHours = Math.round((totalMinutes / 60) * 10) / 10;
                resolve(totalHours);
            });
        });
    }

    // --- ACTIVE ENERGY ---
    // --- ACTIVE ENERGY ---
    static async getActiveEnergyBurned(date) {
        if (Platform.OS !== 'ios') return 0;
        if (!this.isInitialized) await this.initHealthKit();

        return new Promise((resolve) => {
            const startDate = new Date(date);
            startDate.setHours(0, 0, 0, 0);
            const endDate = new Date(date);
            endDate.setHours(23, 59, 59, 999);

            const queryOptions = {
                startDate: startDate.toISOString(),
                endDate: endDate.toISOString(),
            };

            const getEnergyFn = AppleHealthKit.getActiveEnergyBurned || NativeHealth.getActiveEnergyBurned;
            if (!getEnergyFn) { resolve(0); return; }

            getEnergyFn(queryOptions, (err, results) => {
                if (err) {
                    console.error('[AppleHealthService] Energy Error:', err);
                    resolve(0);
                    return;
                }
                // Results typically array of samples. Sum them?
                if (!results || !Array.isArray(results)) {
                    resolve(0);
                    return;
                }
                const total = results.reduce((sum, r) => sum + (r.value || 0), 0);
                resolve(Math.round(total));
            });
        });
    }

    // --- EXPERCISE TIME ---
    static async getExerciseDuration(date) {
        if (Platform.OS !== 'ios') return 0;
        if (!this.isInitialized) await this.initHealthKit();

        return new Promise((resolve) => {
            const startDate = new Date(date);
            startDate.setHours(0, 0, 0, 0);
            const endDate = new Date(date);
            endDate.setHours(23, 59, 59, 999);

            const queryOptions = {
                startDate: startDate.toISOString(),
                endDate: endDate.toISOString(),
            };

            const getExerciseFn = AppleHealthKit.getAppleExerciseTime || NativeHealth.getAppleExerciseTime;
            if (!getExerciseFn) { resolve(0); return; }

            getExerciseFn(queryOptions, (err, results) => {
                if (err) {
                    console.error('[AppleHealthService] Exercise Time Error:', err);
                    resolve(0);
                    return;
                }
                // Results typically array of samples. Sum them?
                if (!results || !Array.isArray(results)) {
                    resolve(0);
                    return;
                }
                const total = results.reduce((sum, r) => sum + (r.value || 0), 0);
                resolve(Math.round(total));
            });
        });
    }

    // --- HEART RATE (Apex Predator) ---
    static async getPeakHeartRateMinutes(date, threshold = 165) {
        if (Platform.OS !== 'ios') return 0;
        if (!this.isInitialized) await this.initHealthKit();

        return new Promise((resolve) => {
            const startDate = new Date(date);
            startDate.setHours(0, 0, 0, 0);
            const endDate = new Date(date);
            endDate.setHours(23, 59, 59, 999);

            const options = {
                startDate: startDate.toISOString(),
                endDate: endDate.toISOString(),
                limit: 1000, // Fetch enough samples
                ascending: true
            };

            const getHRFn = AppleHealthKit.getHeartRateSamples || NativeHealth.getHeartRateSamples;
            if (!getHRFn) { resolve(0); return; }

            getHRFn(options, (err, results) => {
                if (err) {
                    console.error('[AppleHealthService] HR Error:', err);
                    resolve(0);
                    return;
                }
                if (!results || !Array.isArray(results)) {
                    resolve(0);
                    return;
                }

                // Count minutes where HR > threshold.
                // Samples might be instantaneous. 
                // Simple logic: Count number of samples > threshold. 
                // If sampling rate is e.g. 1 per min, this works. If continuous, we might over/under count.
                // "Minutes" usually implies duration.
                // Let's assume each sample covers ~1 minute or we count distinct minutes.
                const highSamples = results.filter(r => r.value >= threshold);
                const distinctMinutes = new Set(highSamples.map(r => new Date(r.startDate).getMinutes()));
                // But multiple hours?
                // Be precise: Map to "Hour:Minute" string
                const distinctSlots = new Set(highSamples.map(r => {
                    const d = new Date(r.startDate);
                    return `${d.getHours()}:${d.getMinutes()}`;
                }));

                resolve(distinctSlots.size);
            });
        });
    }

    // --- WORKOUTS (Iron Lung) ---
    static async getWorkouts(date) {
        if (Platform.OS !== 'ios') return [];
        if (!this.isInitialized) await this.initHealthKit();

        return new Promise((resolve) => {
            const startDate = new Date(date);
            startDate.setHours(0, 0, 0, 0);
            const endDate = new Date(date);
            endDate.setHours(23, 59, 59, 999);

            const options = {
                startDate: startDate.toISOString(),
                endDate: endDate.toISOString(),
                limit: 20
            };

            const getWorkoutsFn = AppleHealthKit.getAnchoredWorkouts || NativeHealth.getAnchoredWorkouts;
            // NativeModules might have getSamples? React-native-health usually uses getAnchoredWorkouts or getSamples
            // Let's rely on getAnchoredWorkouts if available, or try standard call if library exposes it.
            // If strictly using NativeModules, commonly `getSamples` with type 'Workout' is used, or `getAnchoredWorkouts`.
            // Let's assume react-native-health wrapper is preferred if available.
            // Actually, `getAnchoredWorkouts` is the method name in the library.

            if (!getWorkoutsFn) { resolve([]); return; }

            getWorkoutsFn(options, (err, results) => {
                if (err) {
                    console.error('[AppleHealthService] Workout Error:', err);
                    resolve([]);
                    return;
                }
                // Results structure: { data: [...] } or [...] depending on method
                const workouts = results?.data || results || [];
                resolve(Array.isArray(workouts) ? workouts : []);
            });
        });
    }
}
