import React, { useState, useEffect } from 'react';
import { View, Text, TextInput, Alert, ScrollView, StyleSheet, Image, Platform, KeyboardAvoidingView } from 'react-native';
import { supabase } from '../supabaseClient';
import { Ionicons } from '@expo/vector-icons';
import { GoogleAuthService } from '../services/GoogleAuthService';
import { MacroCalculatorService } from '../services/MacroCalculatorService';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useUser } from '../context/UserContext';
import StepShell from '../components/onboarding/StepShell';
import SelectCard from '../components/onboarding/SelectCard';
import StepTransition from '../components/onboarding/StepTransition';
import Chip from '../components/onboarding/Chip';
import Stepper from '../components/onboarding/Stepper';
import PressableScale from '../components/onboarding/PressableScale';
import MacroAdjusterRow from '../components/onboarding/MacroAdjusterRow';
import { space, radius, type, screenPadding } from '../theme/tokens';

const steps = [
  'auth',
  'profile',
  'activity',
  'goal',
  'calculator',
  'training', // B-003 step 6 — training profile (T7). See docs/onboarding-context-capture.md §4.
  'intake',   // B-003 step 7 — conversational intake (T14). Optional, skippable.
];

const activityOptions = [
  { label: 'None', value: 'none', desc: '0-1 hrs/week' },
  { label: 'A little', value: 'alittle', desc: '1-3 hrs/week' },
  { label: 'A moderate amount', value: 'moderate', desc: '4-6 hrs/week' },
  { label: 'A lot', value: 'alot', desc: '7-9 hrs/week' },
  { label: 'A TON', value: 'aton', desc: '10+ hrs/week' },
];

export default function OnboardingScreen({ navigation }) {
  const [step, setStep] = useState(0);
  const [authMode, setAuthMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [user, setUser] = useState(null);
  // Onboarding data
  const [profile, setProfile] = useState({
    age: '25',
    gender: '',
    height: '170',
    weight: '70',
    username: '',
    // Imperial fields (for display/conversion)
    height_ft: '5',
    height_in: '8',
    weight_lbs: '154'
  });
  const [units, setUnits] = useState('metric'); // 'metric' or 'imperial'
  const [usernameFocused, setUsernameFocused] = useState(false); // UI-only: gold focus ring on the profile username input
  const [authFocusField, setAuthFocusField] = useState(null); // UI-only: gold focus ring on the auth inputs ('email' | 'password' | 'confirm')
  const [activityLevel, setActivityLevel] = useState('');
  const [goal, setGoal] = useState('');
  const [calorieModifier, setCalorieModifier] = useState(0);
  const [macroSplit, setMacroSplit] = useState({
    protein: 0.30,
    carbs: 0.40,
    fat: 0.30
  });
  const [loading, setLoading] = useState(false);
  const [isAppleAuthAvailable, setIsAppleAuthAvailable] = useState(false);
  // B-003 step 6: training profile (all fields skippable; see docs/onboarding-context-capture.md §4).
  // The pure row-builder + validation live in
  // supabase/functions/_shared/onboarding_training_profile.ts so the unit
  // test suite regression-guards the enum shapes and the upsert row.
  const [trainingLevel, setTrainingLevel] = useState('');        // '' | '1' | '2' | '3' (int convention for user_profiles.level)
  const [equipmentAccess, setEquipmentAccess] = useState('');   // '' | EquipmentAccess enum
  const [trainingDays, setTrainingDays] = useState('');         // '' | '2'..'7'
  const [sessionMinutes, setSessionMinutes] = useState(45);      // 15..120, slider default per B-003 §7
  const [trainingWindow, setTrainingWindow] = useState('');     // '' | TrainingWindow enum
  const [hasInjury, setHasInjury] = useState(null);             // null | true | false
  const [injuryText, setInjuryText] = useState('');             // free-text (body-part + description, single field for v1)
  // B-003 step 7: conversational intake (T14). All fields optional;
  // extraction happens server-side in the onboarding-intake edge function.
  const [eventText, setEventText] = useState('');       // optional: specific event/challenge (what + when)
  const [weaknessText, setWeaknessText] = useState(''); // optional: weakness / nagging area to work on
  const [freeText, setFreeText] = useState('');          // the open "anything else" turn (was intakeText)
  const [intakeFocusField, setIntakeFocusField] = useState(null); // UI-only: gold focus ring ('event' | 'weakness')
  const { refreshData, showPaywall } = useUser();

  useEffect(() => {
    (async () => {
      if (typeof AppleAuthentication?.isAvailableAsync === 'function') {
        const isAvailable = await AppleAuthentication.isAvailableAsync();
        setIsAppleAuthAvailable(isAvailable);
      }
    })();
  }, []);

  const handleAppleSignIn = async () => {
    setLoading(true);
    try {
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });

      if (credential.identityToken) {
        const { data, error } = await supabase.auth.signInWithIdToken({
          provider: 'apple',
          token: credential.identityToken,
        });

        if (error) throw error;

        if (data.user) {
          // Handle Name Update if provided (First login only)
          if (credential.fullName && (credential.fullName.givenName || credential.fullName.familyName)) {
            const name = [credential.fullName.givenName, credential.fullName.familyName].filter(Boolean).join(' ');
            if (name) {
              try {
                // Upsert into user_profiles. 
                // Note: user_profiles schema must support full_name or we might need to rely on username/metadata
                await supabase.from('user_profiles').upsert({
                  user_id: data.user.id,
                  full_name: name,
                  username: credential.fullName.givenName || undefined
                }, { onConflict: 'user_id' });
              } catch (profileError) {
                // non-fatal: name save can fail on repeat logins
              }
            }
          }
          setUser(data.user);
          await handlePostAuth(data.user);
        }
      }
    } catch (e) {
      if (e.code === 'ERR_REQUEST_CANCELED') {
        // user canceled
      } else {
        console.error('Apple Sign-In Error:', e);
        Alert.alert('Apple Sign-In Error', e.message || 'Failed to sign in with Apple');
      }
    } finally {
      setLoading(false);
    }
  };

  // Check if user is already authenticated when component mounts
  useEffect(() => {
    const checkAuthStatus = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        setUser(session.user);
        await handlePostAuth(session.user);
      }
    };
    checkAuthStatus();
  }, []);


  // Auth handlers
  const handleAuth = async () => {
    setLoading(true);
    let result;
    if (authMode === 'login') {
      result = await supabase.auth.signInWithPassword({ email, password });
    } else {
      if (password !== confirmPassword) {
        setLoading(false);
        Alert.alert('Error', 'Passwords do not match');
        return;
      }
      result = await supabase.auth.signUp({ email, password });
    }
    setLoading(false);
    if (result.error) {
      if (result.error.message.toLowerCase().includes('weak')) {
        Alert.alert('Password Too Weak', 'Please choose a stronger password. Avoid common passwords like "password", patterns like "123", or words that may have appeared in data breaches.');
      } else {
        Alert.alert('Auth Error', result.error.message);
      }
    } else {
      setUser(result.data.user);
      await handlePostAuth(result.data.user);
    }
  };

  // Google Sign-In handler
  const handleGoogleSignIn = async () => {
    // Since we're using Supabase OAuth, we don't need to check for client ID
    // The configuration is handled in Supabase dashboard

    setLoading(true);
    try {
      const result = await GoogleAuthService.signInWithGoogle();

      if (result.success && result.session) {
        // Successfully signed in with Google
        setUser(result.session.user);
        await handlePostAuth(result.session.user);
      } else {
        throw new Error('No session received from Google sign-in');
      }
    } catch (error) {
      console.error('Google Sign-In Error:', error);
      Alert.alert('Google Sign-In Error', error.message || 'Failed to sign in with Google');
    } finally {
      setLoading(false);
    }
  };



  // Handle post-authentication logic
  const handlePostAuth = async (user) => {
    try {
      // Check onboarding_complete
      const { data: onboardingData, error: onboardingError } = await supabase
        .from('users')
        .select('onboarding_complete')
        .eq('user_id', user.id)
        .single();

      if (onboardingData && onboardingData.onboarding_complete) {
        navigation.replace('LiabilityWaiver'); // Enforce waiver check
      } else {
        setStep(1); // Start onboarding
      }
    } catch (error) {
      console.error('Post-auth error:', error);
      // If user doesn't exist in users table, start onboarding
      setStep(1);
    }
  };

  // Save calculator results and complete onboarding
  const handleSaveCalculator = async () => {
    setLoading(true);
    try {
      // Ensure we have all required data
      if (!profile.gender || !profile.age || !profile.height || !profile.weight || !activityLevel || !goal) {
        Alert.alert('Error', 'Please complete all previous steps.');
        setLoading(false);
        return;
      }

      // Profile values are already in metric (converted in handleProfileNext)
      const weightKg = parseFloat(profile.weight);
      const heightCm = parseFloat(profile.height);

      // Calculate macros using the service
      const results = MacroCalculatorService.calculateComplete({
        weightKg,
        heightCm,
        age: parseInt(profile.age),
        gender: profile.gender,
        activityLevel,
        goal,
        calorieModifier,
        macroSplit
      });

      // Save to nutrition_targets
      const { data } = await supabase.auth.getUser();
      if (data && data.user) {
        const macroTargets = {
          user_id: data.user.id,
          calorie_target: results.targetCalories,
          base_calorie_target: results.targetCalories, // Set base as well
          protein_target: results.macros.protein,
          carbs_target: results.macros.carbs,
          fat_target: results.macros.fat,
        };
        const { error: ntError } = await supabase
          .from('nutrition_targets')
          .upsert(macroTargets, { onConflict: 'user_id' });

        if (ntError) {
          console.error('Error upserting nutrition_targets:', ntError);
          Alert.alert('Error', 'Failed to save nutrition targets.');
          setLoading(false);
          return;
        }

        // Map activity level to daily burn assumption
        const burnMap = {
          none: 0,
          alittle: 200,
          moderate: 400,
          alot: 600,
          aton: 800
        };
        const dailyBurnAssumption = burnMap[activityLevel] || 0;

        // Save goal and activity details to user_profiles
        const { error: profileGoalError } = await supabase
          .from('user_profiles')
          .upsert({
            user_id: data.user.id,
            goal: goal,
            activity_level_choice: activityLevel,
            daily_burn_assumption: dailyBurnAssumption
          }, { onConflict: 'user_id' });

        if (profileGoalError) {
          console.error('Error saving goal to user_profiles:', profileGoalError);
        }
      }

      // B-003 step 6: advance to the new training-profile step instead of
      // completing onboarding here. The training profile write + the
      // legacy `onboarding_complete=true` flip happen in
      // handleTrainingProfileContinue so the legacy flag is set only
      // after both forms have been visited.
      setLoading(false);
      setStep(step + 1);
    } catch (e) {
      setLoading(false);
      Alert.alert('Error', e.message || 'Failed to save your nutrition goals.');
    }
  };

  // B-003 step 6 — training profile (T7). Every field is skippable; the
  // null-safe upserts match the design doc §5.1 column list. The migration
  // may not have landed yet, so the training-profile upsert is wrapped in
  // a try/catch and logs warnings without blocking onboarding — the
  // legacy `onboarding_complete=true` flag is set unconditionally so the
  // app can still proceed to LiabilityWaiver / paywall on either path.
  const handleTrainingProfileContinue = async () => {
    setLoading(true);
    try {
      const { data: { user: authedUser } } = await supabase.auth.getUser();
      const trainingUserId = authedUser?.id || user?.id;
      if (!trainingUserId) {
        Alert.alert('Error', 'Session expired — please sign in again.');
        setLoading(false);
        return;
      }

      // ── 1) Training profile upsert (null-safe) ──
      // The columns may not exist yet (migration not applied). The try/catch
      // mirrors the `isMissingRelationError` pattern in _shared/coach.ts:
      // log the warning, do not throw, do not block onboarding.
      const trainingProfileRow = {
        user_id: trainingUserId,
        // level column is integer (1=beginner, 2=intermediate, 3=advanced)
        // per production_schema.sql:4151. See onboarding_training_profile.ts.
        level: trainingLevel === '1' ? 1 : trainingLevel === '2' ? 2 : trainingLevel === '3' ? 3 : null,
        equipment_access: equipmentAccess || null,
        training_days_per_week: trainingDays ? parseInt(trainingDays, 10) : null,
        preferred_session_minutes: (sessionMinutes >= 15 && sessionMinutes <= 120) ? sessionMinutes : 45,
        preferred_training_window: trainingWindow || null,
        onboarding_complete_v2: true,
      };
      try {
        const { error: tpError } = await supabase
          .from('user_profiles')
          .upsert(trainingProfileRow, { onConflict: 'user_id' });
        if (tpError) {
          console.warn('[onboarding] training profile upsert warning (columns may not exist yet):', tpError.message);
        }
      } catch (e) {
        // Network / schema-cache / RLS / unknown — log and continue. Per
        // B-003 hard constraint, never block onboarding on this path.
        console.warn('[onboarding] training profile upsert threw:', e?.message || e);
      }

      // ── 2) Optional injury upsert to biomechanics_ledger (best-effort) ──
      // Skipped entirely if the user said "no" or left the field blank.
      // Same null-safe envelope: log warnings, never block.
      if (hasInjury === true && injuryText.trim().length > 0) {
        const trimmedInjury = injuryText.trim();
        try {
          const { error: injError } = await supabase
            .from('biomechanics_ledger')
            .insert({
              user_id: trainingUserId,
              body_part: trimmedInjury.slice(0, 200),
              description: trimmedInjury.slice(0, 500),
              // Must be one of 'note' | 'active' | 'severe' —
              // biomechanics_ledger_severity_check rejects anything else
              // (the previous 'moderate' made this insert fail every time).
              severity: 'active',
              status: 'active',
            });
          if (injError) {
            console.warn('[onboarding] injury upsert warning:', injError.message);
          }
        } catch (e) {
          console.warn('[onboarding] injury upsert threw:', e?.message || e);
        }
      }

      // ── 3) Advance to step 7 (conversational intake, T14) ──
      // The completion sequence (legacy flag + paywall + waiver) moved to
      // finishOnboarding so it runs after the intake step — whether the
      // user typed something or hit Skip.
      setLoading(false);
      setStep(step + 1);
    } catch (e) {
      setLoading(false);
      Alert.alert('Error', e?.message || 'Failed to save your training profile.');
    }
  };

  // ── Completion sequence (was the tail of handleTrainingProfileContinue) ──
  // Marks the legacy onboarding_complete flag, refreshes user data, shows the
  // paywall, and routes to the liability waiver. Called from the intake step.
  const finishOnboarding = async (finishUserId) => {
    const { error: updateError } = await supabase
      .from('users')
      .update({ onboarding_complete: true })
      .eq('user_id', finishUserId);

    if (updateError) {
      console.error('[onboarding] users.onboarding_complete update error:', updateError);
      Alert.alert('Error', 'Failed to complete onboarding.');
      setLoading(false);
      return;
    }

    // Force refresh of user data so MainTabs has correct info immediately
    await refreshData();

    // Trigger Paywall (will show if they don't have entitlement yet)
    // This allows them to start their free trial
    // Set to non-closable to ensure they have to make a choice
    await showPaywall(false);

    // Navigate to Liability Waiver to ensure legal check
    navigation.replace('LiabilityWaiver');
  };

  // B-003 step 7 — conversational intake (T14). `send=true` fires the
  // onboarding-intake edge function with whatever the user typed; `send=false`
  // is the Skip path. Either way the flow completes: the invoke is
  // fire-and-forget (the extraction writes are server-side and never block
  // onboarding — mirror of the coach-chat fire-and-forget contract).
  const handleIntakeFinish = async (send) => {
    setLoading(true);
    try {
      const { data: { user: authedUser } } = await supabase.auth.getUser();
      const intakeUserId = authedUser?.id || user?.id;
      if (!intakeUserId) {
        Alert.alert('Error', 'Session expired — please sign in again.');
        setLoading(false);
        return;
      }

      // TODO: eventText / weaknessText are collected but not yet sent — they
      // get wired into the plan generator in the next step.
      const text = freeText.trim();
      if (send && text.length > 0) {
        // Best-effort fallback: if the edge function is unreachable or errors,
        // stash the raw text in user_profiles.onboarding_tags so the user's
        // answer isn't silently lost. Read-merge-write so we never clobber
        // tags the intake extractor (or a previous run) already wrote.
        const stashIntakeFallback = async (invokeErr) => {
          console.warn('[onboarding] intake invoke warning:', invokeErr?.message || invokeErr);
          try {
            const { data: existingProfile } = await supabase
              .from('user_profiles')
              .select('onboarding_tags')
              .eq('user_id', intakeUserId)
              .single();
            const existingTags =
              (existingProfile && typeof existingProfile.onboarding_tags === 'object' && existingProfile.onboarding_tags) || {};
            await supabase
              .from('user_profiles')
              .update({ onboarding_tags: { ...existingTags, intake_fallback_text: text } })
              .eq('user_id', intakeUserId);
          } catch (stashErr) {
            console.warn('[onboarding] intake fallback stash failed:', stashErr?.message || stashErr);
          }
        };

        // Fire-and-forget: don't await. The function 200-noops on every
        // failure path; onboarding never waits on a model call. NOTE:
        // supabase-js resolves invoke() with { error } on HTTP failures
        // (it only rejects on thrown/network errors), so both paths route
        // to the fallback stash.
        supabase.functions
          .invoke('onboarding-intake', { body: { user_id: intakeUserId, text } })
          .then(({ error: invokeError }) => {
            if (invokeError) return stashIntakeFallback(invokeError);
          })
          .catch((e) => stashIntakeFallback(e));
      }

      await finishOnboarding(intakeUserId);
    } catch (e) {
      setLoading(false);
      Alert.alert('Error', e?.message || 'Failed to complete onboarding.');
    }
  };

  // Step renderers — each branch below returns the body for the current step,
  // unchanged. They're wrapped in renderStepBody so the single return at the
  // bottom can mount the StepTransition slide/fade container keyed by step.
  const renderStepBody = () => {
  if (steps[step] === 'auth') {
    return (
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: '#1A1A1A' }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
      <ScrollView
        contentContainerStyle={styles.authContainer}
        keyboardShouldPersistTaps="handled"
      >
        <Image
          source={require('../assets/autriv_logo.png')}
          style={styles.logo}
          resizeMode="contain"
        />
        <Text style={styles.authTitle}>Welcome to Autriv</Text>
        <Text style={styles.authSubtitle}>Your fitness journey starts here</Text>

        {/* Email/Password Form */}
        <View style={styles.formContainer}>
          <TextInput
            placeholder="Email"
            placeholderTextColor="#AAAAAA"
            value={email}
            onChangeText={setEmail}
            style={[styles.input, authFocusField === 'email' && styles.inputFocused]}
            onFocus={() => setAuthFocusField('email')}
            onBlur={() => setAuthFocusField(null)}
            autoCapitalize="none"
            keyboardType="email-address"
          />
          <TextInput
            placeholder="Password"
            placeholderTextColor="#AAAAAA"
            value={password}
            onChangeText={setPassword}
            style={[styles.input, authFocusField === 'password' && styles.inputFocused]}
            onFocus={() => setAuthFocusField('password')}
            onBlur={() => setAuthFocusField(null)}
            secureTextEntry
          />
          {authMode === 'signup' && (
            <TextInput
              placeholder="Confirm Password"
              placeholderTextColor="#AAAAAA"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              style={[styles.input, authFocusField === 'confirm' && styles.inputFocused]}
              onFocus={() => setAuthFocusField('confirm')}
              onBlur={() => setAuthFocusField(null)}
              secureTextEntry
            />
          )}
          <Text style={styles.helperText}>Minimum 6 characters</Text>
          <PressableScale
            style={[styles.primaryButton, loading && styles.disabledButton]}
            onPress={handleAuth}
            disabled={loading}
            accessibilityRole="button"
            accessibilityState={{ disabled: !!loading }}
          >
            <Text style={styles.primaryButtonText}>
              {loading ? 'Loading...' : (authMode === 'login' ? 'Login' : 'Sign Up')}
            </Text>
          </PressableScale>
        </View>

        {/* Divider */}
        <View style={styles.dividerContainer}>
          <View style={styles.divider} />
          <Text style={styles.dividerText}>or</Text>
          <View style={styles.divider} />
        </View>

        {/* Apple Sign-In Button */}
        {isAppleAuthAvailable && (
          <AppleAuthentication.AppleAuthenticationButton
            buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
            buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
            cornerRadius={5}
            style={{ width: '100%', height: 50, marginBottom: 12 }}
            onPress={handleAppleSignIn}
          />
        )}

        {/* Google Sign-In Button */}
        <PressableScale
          style={[styles.googleButton, loading && styles.disabledButton]}
          onPress={handleGoogleSignIn}
          disabled={loading}
          accessibilityRole="button"
          accessibilityState={{ disabled: !!loading }}
        >
          <Ionicons name="logo-google" size={20} color="#4285F4" />
          <Text style={styles.googleButtonText}>Continue with Google</Text>
        </PressableScale>

        {/* Toggle Auth Mode */}
        <PressableScale
          onPress={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
          style={styles.toggleButton}
          accessibilityRole="button"
        >
          <Text style={styles.toggleButtonText}>
            {authMode === 'login' ? 'No account? Sign Up' : 'Have an account? Login'}
          </Text>
        </PressableScale>
      </ScrollView>
      </KeyboardAvoidingView>
    );
  }
  if (steps[step] === 'profile') {
    const genderOptions = ['Male', 'Female'];
    const isGenderSelected = !!profile.gender;

    // Initialize imperial values if switching to imperial
    const heightFt = profile.height_ft || 5;
    const heightIn = profile.height_in || 8;
    const weightLbs = profile.weight_lbs || 154;

    // Unit switch — identical conversion logic to the old Switch's
    // onValueChange (value=true → imperial). The Chips below guard so this
    // only fires on an actual change, matching Switch semantics.
    const handleUnitsChange = (value) => {
      setUnits(value ? 'imperial' : 'metric');
      // Convert values when switching
      if (value) {
        // Switching to imperial - convert from metric
        const currentWeightKg = parseFloat(profile.weight || 70);
        const currentHeightCm = parseFloat(profile.height || 170);
        const weightLbs = MacroCalculatorService.kgToLbs(currentWeightKg);
        const { ft, inches } = MacroCalculatorService.cmToFtIn(currentHeightCm);
        setProfile({
          ...profile,
          weight_lbs: Math.round(weightLbs).toString(),
          height_ft: ft.toString(),
          height_in: inches.toString()
        });
      } else {
        // Switching to metric - convert from imperial
        const currentWeightLbs = parseFloat(profile.weight_lbs || weightLbs);
        const currentHeightFt = parseInt(profile.height_ft || heightFt);
        const currentHeightIn = parseInt(profile.height_in || heightIn);
        const weightKg = MacroCalculatorService.lbsToKg(currentWeightLbs);
        const heightCm = MacroCalculatorService.ftInToCm(currentHeightFt, currentHeightIn);
        setProfile({
          ...profile,
          weight: weightKg.toFixed(1),
          height: Math.round(heightCm).toString()
        });
      }
    };

    const handleProfileNext = async () => {
      const { data } = await supabase.auth.getUser();
      if (!data || !data.user) {
        Alert.alert('Error', 'User not authenticated.');
        return;
      }
      if (!profile.username || profile.username.length < 3) {
        Alert.alert('Invalid Username', 'Please enter a username with at least 3 characters.');
        return;
      }
      if (!profile.gender) {
        Alert.alert('Required', 'Please select your gender.');
        return;
      }

      // Convert to metric before saving
      let weightKg, heightCm;
      if (units === 'imperial') {
        weightKg = MacroCalculatorService.lbsToKg(parseFloat(profile.weight_lbs || weightLbs));
        heightCm = MacroCalculatorService.ftInToCm(
          parseInt(profile.height_ft || heightFt),
          parseInt(profile.height_in || heightIn)
        );
      } else {
        weightKg = parseFloat(profile.weight || 70);
        heightCm = parseFloat(profile.height || 170);
      }

      const userId = data.user.id;
      const userProfilePayload = {
        user_id: userId,
        age: profile.age || null,
        weight: weightKg,
        height: heightCm,
        gender: profile.gender || null,
        username: profile.username || null,
      };

      const { data: userProfileData, error: profileError } = await supabase.from('user_profiles').upsert(
        userProfilePayload,
        { onConflict: 'user_id' }
      );
      if (profileError) {
        console.error('user_profiles upsert error (profile step):', profileError);
        if (profileError.code === '23505') {
          Alert.alert('Username Taken', 'This username is already in use. Please choose another one.');
        } else {
          Alert.alert('Error', profileError.message);
        }
        return;
      }

      // Update profile state with metric values
      setProfile({
        ...profile,
        weight: weightKg.toString(),
        height: heightCm.toString()
      });

      setStep(step + 1);
    };

    return (
      <StepShell
        stepIndex={step}
        totalSteps={steps.length}
        coachLine="Tell me about you — I'll calibrate everything to your body."
        title="Profile"
        onNext={handleProfileNext}
        nextDisabled={!isGenderSelected}
      >
        {/* Units toggle */}
        <View style={profileStyles.section}>
          <Text style={profileStyles.fieldLabel}>Units</Text>
          <View style={profileStyles.chipRow}>
            <Chip
              label="Metric"
              selected={units === 'metric'}
              onPress={() => units !== 'metric' && handleUnitsChange(false)}
            />
            <Chip
              label="Imperial"
              selected={units === 'imperial'}
              onPress={() => units !== 'imperial' && handleUnitsChange(true)}
            />
          </View>
        </View>

        {/* Username */}
        <View style={profileStyles.section}>
          <Text style={profileStyles.fieldLabel}>Username</Text>
          <TextInput
            placeholder="Choose your username"
            placeholderTextColor="#AAAAAA"
            value={profile.username}
            onChangeText={text => setProfile({ ...profile, username: text })}
            style={[profileStyles.input, usernameFocused && profileStyles.inputFocused]}
            onFocus={() => setUsernameFocused(true)}
            onBlur={() => setUsernameFocused(false)}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        {/* Age */}
        <View style={profileStyles.section}>
          <Text style={profileStyles.fieldLabel}>Age</Text>
          <Stepper
            value={parseInt(profile.age) || 25}
            onChange={val => setProfile({ ...profile, age: val.toString() })}
            min={16}
            max={80}
            step={1}
            slider={{ min: 16, max: 80, step: 1 }}
          />
        </View>

        {/* Gender */}
        <View style={profileStyles.section}>
          <Text style={profileStyles.fieldLabel}>Gender</Text>
          <View style={profileStyles.chipRow}>
            {genderOptions.map(opt => (
              <Chip
                key={opt}
                label={opt}
                selected={profile.gender === opt.toLowerCase()}
                onPress={() => setProfile({ ...profile, gender: opt.toLowerCase() })}
              />
            ))}
          </View>
        </View>

        {/* Height */}
        {
          units === 'metric' ? (
            <View style={profileStyles.section}>
              <Text style={profileStyles.fieldLabel}>Height</Text>
              <Stepper
                value={parseInt(profile.height) || 170}
                onChange={val => setProfile({ ...profile, height: val.toString() })}
                min={120}
                max={220}
                step={1}
                slider={{ min: 120, max: 220, step: 1 }}
                format={v => `${v} cm`}
              />
            </View>
          ) : (
            <View style={profileStyles.section}>
              <Text style={profileStyles.fieldLabel}>Height</Text>
              <View style={profileStyles.ftInRow}>
                <View style={profileStyles.ftInCol}>
                  <Text style={profileStyles.ftInLabel}>Feet</Text>
                  <View style={profileStyles.ftInControls}>
                    <PressableScale
                      style={profileStyles.miniButton}
                      onPress={() => {
                        const current = parseInt(profile.height_ft || heightFt);
                        if (current > 3) {
                          setProfile({ ...profile, height_ft: (current - 1).toString() });
                        }
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Decrease feet"
                    >
                      <Text style={profileStyles.miniGlyph}>−</Text>
                    </PressableScale>
                    <TextInput
                      style={profileStyles.ftInInput}
                      value={profile.height_ft || heightFt.toString()}
                      onChangeText={text => setProfile({ ...profile, height_ft: text })}
                      keyboardType="numeric"
                      placeholder="5"
                      placeholderTextColor="#AAAAAA"
                    />
                    <PressableScale
                      style={profileStyles.miniButton}
                      onPress={() => {
                        const current = parseInt(profile.height_ft || heightFt);
                        if (current < 8) {
                          setProfile({ ...profile, height_ft: (current + 1).toString() });
                        }
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Increase feet"
                    >
                      <Text style={profileStyles.miniGlyph}>+</Text>
                    </PressableScale>
                  </View>
                </View>
                <View style={profileStyles.ftInCol}>
                  <Text style={profileStyles.ftInLabel}>Inches</Text>
                  <View style={profileStyles.ftInControls}>
                    <PressableScale
                      style={profileStyles.miniButton}
                      onPress={() => {
                        const current = parseInt(profile.height_in || heightIn);
                        if (current > 0) {
                          setProfile({ ...profile, height_in: (current - 1).toString() });
                        }
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Decrease inches"
                    >
                      <Text style={profileStyles.miniGlyph}>−</Text>
                    </PressableScale>
                    <TextInput
                      style={profileStyles.ftInInput}
                      value={profile.height_in || heightIn.toString()}
                      onChangeText={text => setProfile({ ...profile, height_in: text })}
                      keyboardType="numeric"
                      placeholder="8"
                      placeholderTextColor="#AAAAAA"
                    />
                    <PressableScale
                      style={profileStyles.miniButton}
                      onPress={() => {
                        const current = parseInt(profile.height_in || heightIn);
                        if (current < 11) {
                          setProfile({ ...profile, height_in: (current + 1).toString() });
                        }
                      }}
                      accessibilityRole="button"
                      accessibilityLabel="Increase inches"
                    >
                      <Text style={profileStyles.miniGlyph}>+</Text>
                    </PressableScale>
                  </View>
                </View>
              </View>
            </View>
          )
        }

        {/* Weight */}
        {
          units === 'metric' ? (
            <View style={profileStyles.section}>
              <Text style={profileStyles.fieldLabel}>Weight</Text>
              <Stepper
                value={parseInt(profile.weight) || 70}
                onChange={val => setProfile({ ...profile, weight: val.toString() })}
                min={40}
                max={200}
                step={1}
                slider={{ min: 40, max: 200, step: 1 }}
                format={v => `${v} kg`}
              />
            </View>
          ) : (
            <View style={profileStyles.section}>
              <Text style={profileStyles.fieldLabel}>Weight</Text>
              <Stepper
                value={parseInt(profile.weight_lbs || weightLbs)}
                onChange={val => setProfile({ ...profile, weight_lbs: val.toString() })}
                min={88}
                max={440}
                step={1}
                slider={{ min: 88, max: 440, step: 1 }}
                format={v => `${v} lbs`}
              />
            </View>
          )
        }

      </StepShell>
    );
  }
  if (steps[step] === 'activity') {
    return (
      <StepShell
        stepIndex={step}
        totalSteps={steps.length}
        coachLine="How active are you day to day?"
        title="Activity Level"
        subtitle="How active are you on a weekly basis?"
        onNext={() => activityLevel && setStep(step + 1)}
        onBack={() => setStep(step - 1)}
        nextDisabled={!activityLevel}
      >
        {activityOptions.map(opt => (
          <SelectCard
            key={opt.value}
            label={opt.label}
            description={opt.desc}
            selected={activityLevel === opt.value}
            onPress={() => setActivityLevel(opt.value)}
          />
        ))}
      </StepShell>
    );
  }

  if (steps[step] === 'goal') {
    const goalOptions = [
      { label: 'Lose Fat', value: 'lose' },
      { label: 'Build Muscle', value: 'build' },
      { label: 'Maintain', value: 'maintain' }
    ];

    const handleGoalSelect = (selectedGoal) => {
      setGoal(selectedGoal);
      const modifier = MacroCalculatorService.getInitialCalorieModifier(selectedGoal);
      setCalorieModifier(modifier);

      // Set macro split based on goal (Autriv Macro Cheat Sheet)
      switch (selectedGoal) {
        case 'lose':
          // Lose Fat: 40% Protein / 35% Carbs / 25% Fat
          setMacroSplit({ protein: 0.40, carbs: 0.35, fat: 0.25 });
          break;
        case 'build':
          // Build Muscle: 25% Protein / 50% Carbs / 25% Fat
          setMacroSplit({ protein: 0.25, carbs: 0.50, fat: 0.25 });
          break;
        case 'maintain':
        default:
          // Maintain: 30% Protein / 40% Carbs / 30% Fat
          setMacroSplit({ protein: 0.30, carbs: 0.40, fat: 0.30 });
          break;
      }
    };

    return (
      <StepShell
        stepIndex={step}
        totalSteps={steps.length}
        coachLine="First — what are we chasing?"
        title="Fitness Goal"
        subtitle="What's your primary goal?"
        onNext={() => goal && setStep(step + 1)}
        onBack={() => setStep(step - 1)}
        nextDisabled={!goal}
      >
        {goalOptions.map(opt => (
          <SelectCard
            key={opt.value}
            label={opt.label}
            selected={goal === opt.value}
            onPress={() => handleGoalSelect(opt.value)}
          />
        ))}
      </StepShell>
    );
  }
  if (steps[step] === 'calculator') {
    // Calculate BMR and TDEE
    // Note: profile.weight and profile.height are always in metric (converted in handleProfileNext)
    const weightKg = parseFloat(profile.weight || 70);
    const heightCm = parseFloat(profile.height || 170);

    const bmr = MacroCalculatorService.calculateBMR(
      weightKg,
      heightCm,
      parseInt(profile.age || 25),
      profile.gender
    );

    const tdee = MacroCalculatorService.calculateTDEE(bmr, activityLevel);
    const targetCalories = Math.round(tdee * (1 + calorieModifier));
    const macros = MacroCalculatorService.calculateMacros(targetCalories, macroSplit);

    const handleCalorieAdjust = (adjustment) => {
      const result = MacroCalculatorService.adjustCalories(adjustment, calorieModifier, tdee, macroSplit);
      setCalorieModifier(result.calorieModifier);
    };

    const handleMacroAdjust = (macroType, adjustment) => {
      const result = MacroCalculatorService.adjustMacroPercentage(
        macroType,
        adjustment,
        macroSplit,
        targetCalories
      );
      setMacroSplit(result.macroSplit);
      // Update calorie modifier to match new total calories
      const newModifier = (result.totalCalories / tdee) - 1;
      setCalorieModifier(newModifier);
    };

    return (
      <StepShell
        stepIndex={step}
        totalSteps={steps.length}
        coachLine="Here's where your numbers land — tweak if you want."
        title="Your Nutrition Plan"
        onNext={handleSaveCalculator}
        onBack={() => { if (!loading) setStep(step - 1); }}
        nextLabel={loading ? 'Saving...' : 'Save & Continue'}
        nextDisabled={loading}
      >
        {/* Informational Note */}
        <View style={calcStyles.noteCard}>
          <Text style={calcStyles.noteText}>
            <Text style={calcStyles.noteLead}>Recommended macros</Text> calculated from your goal ({goal === 'lose' ? 'Lose Fat' : goal === 'build' ? 'Build Muscle' : 'Maintain'}), body composition, and activity level. Feel free to adjust these values using the +/- buttons to match your preferences, dietary needs, or training schedule.
          </Text>
        </View>

        {/* BMR and TDEE Display */}
        <View style={calcStyles.statsCard}>
          <View style={calcStyles.statsRow}>
            <Text style={calcStyles.statsLabel}>BMR (Basal Metabolic Rate)</Text>
            <Text style={calcStyles.statsValue}>{Math.round(bmr)} cal</Text>
          </View>
          <View style={calcStyles.statsDivider} />
          <View style={calcStyles.statsRow}>
            <Text style={calcStyles.statsLabel}>TDEE (Total Daily Energy)</Text>
            <Text style={calcStyles.statsValue}>{Math.round(tdee)} cal</Text>
          </View>
        </View>

        {/* Target Calories Section */}
        <Text style={calcStyles.sectionLabel}>
          To achieve your goal, consume:
        </Text>

        {/* Macro Adjuster */}
        <View style={calcStyles.adjusterGroup}>
          <MacroAdjusterRow
            label="Calories"
            value={targetCalories}
            unit="cal"
            percentage={calorieModifier}
            onDecrease={() => handleCalorieAdjust(-0.05)}
            onIncrease={() => handleCalorieAdjust(0.05)}
            disabled={loading}
          />
          <MacroAdjusterRow
            label="Protein"
            value={macros.protein}
            unit="g"
            percentage={macroSplit.protein}
            onDecrease={() => handleMacroAdjust('protein', -0.05)}
            onIncrease={() => handleMacroAdjust('protein', 0.05)}
            disabled={loading}
          />
          <MacroAdjusterRow
            label="Carbs"
            value={macros.carbs}
            unit="g"
            percentage={macroSplit.carbs}
            onDecrease={() => handleMacroAdjust('carbs', -0.05)}
            onIncrease={() => handleMacroAdjust('carbs', 0.05)}
            disabled={loading}
          />
          <MacroAdjusterRow
            label="Fat"
            value={macros.fat}
            unit="g"
            percentage={macroSplit.fat}
            onDecrease={() => handleMacroAdjust('fat', -0.05)}
            onIncrease={() => handleMacroAdjust('fat', 0.05)}
            disabled={loading}
          />
        </View>
      </StepShell>
    );
  }
  // ── B-003 step 6: training profile (T7) ──
  // Every field is skippable per B-003 §4 drop-off safety. The user can hit
  // "Continue" with everything blank and the onboarding still completes;
  // the column writes are no-ops (null) and the legacy onboarding_complete
  // flag is set so the app proceeds. The migration may not be applied yet
  // — the null-safe envelopes in handleTrainingProfileContinue handle that.
  if (steps[step] === 'training') {
    const levelOptions = [
      { label: 'Beginner',     value: '1', desc: 'New to strength training' },
      { label: 'Intermediate', value: '2', desc: '1–3 years, comfortable with main lifts' },
      { label: 'Advanced',     value: '3', desc: '3+ years, periodized programming' },
    ];
    const equipmentOptions = [
      { label: 'Commercial gym',           value: 'commercial_gym' },
      { label: 'Home gym (bar + db)',      value: 'home_gym_full' },
      { label: 'Barbell + dumbbells',      value: 'barbell_dumbbells' },
      { label: 'Dumbbells only',           value: 'dumbbells_only' },
      { label: 'Bodyweight only',          value: 'bodyweight_only' },
      { label: 'Mixed / varies',           value: 'mixed' },
    ];
    const windowOptions = [
      { label: 'Morning (5–11am)',  value: 'morning' },
      { label: 'Midday (11am–3pm)', value: 'midday' },
      { label: 'Evening (3–8pm)',   value: 'evening' },
      { label: 'Late (8pm+)',       value: 'late' },
    ];
    const dayOptions = ['2', '3', '4', '5', '6', '7'];

    return (
      <StepShell
        stepIndex={step}
        totalSteps={steps.length}
        coachLine="How do you like to train?"
        title="Training Profile"
        subtitle="A few quick questions so your coach can tailor programming. Skip anything — your coach reasons with sensible defaults."
        onNext={handleTrainingProfileContinue}
        onBack={() => { if (!loading) setStep(step - 1); }}
        nextLabel={loading ? 'Saving...' : 'Continue'}
        nextDisabled={loading}
      >
        {/* Training experience */}
        <View style={trainingStyles.section}>
          <Text style={trainingStyles.fieldLabel}>Training experience</Text>
          <Text style={trainingStyles.fieldHint}>
            How would you describe your strength-training background?
          </Text>
          {levelOptions.map((opt) => (
            <SelectCard
              key={opt.value}
              label={opt.label}
              description={opt.desc}
              selected={trainingLevel === opt.value}
              onPress={() => setTrainingLevel(trainingLevel === opt.value ? '' : opt.value)}
            />
          ))}
        </View>

        {/* Equipment access */}
        <View style={trainingStyles.section}>
          <Text style={trainingStyles.fieldLabel}>Equipment access</Text>
          <Text style={trainingStyles.fieldHint}>
            What gear do you actually have? Your coach won't prescribe exercises you can't do.
          </Text>
          <View style={trainingStyles.chipWrap}>
            {equipmentOptions.map((opt) => (
              <Chip
                key={opt.value}
                testID={`equipment-${opt.value}`}
                label={opt.label}
                selected={equipmentAccess === opt.value}
                onPress={() => setEquipmentAccess(equipmentAccess === opt.value ? '' : opt.value)}
              />
            ))}
          </View>
        </View>

        {/* Days per week */}
        <View style={trainingStyles.section}>
          <Text style={trainingStyles.fieldLabel}>Days per week</Text>
          <Text style={trainingStyles.fieldHint}>
            How many days a week can you realistically train?
          </Text>
          <View style={trainingStyles.chipWrap}>
            {dayOptions.map((d) => (
              <Chip
                key={d}
                testID={`days-${d}`}
                label={d}
                selected={trainingDays === d}
                onPress={() => setTrainingDays(trainingDays === d ? '' : d)}
              />
            ))}
          </View>
        </View>

        {/* Session minutes (stepper + slider) */}
        <View style={trainingStyles.section}>
          <Text style={trainingStyles.fieldLabel}>Time per session</Text>
          <Text style={trainingStyles.fieldHint}>
            Target session length in minutes.
          </Text>
          <Stepper
            value={sessionMinutes}
            onChange={setSessionMinutes}
            min={15}
            max={120}
            step={5}
            slider={{ min: 15, max: 120, step: 5 }}
            format={(v) => `${v} min`}
            accent
          />
        </View>

        {/* Training window */}
        <View style={trainingStyles.section}>
          <Text style={trainingStyles.fieldLabel}>Preferred training time</Text>
          <Text style={trainingStyles.fieldHint}>
            When do you usually train? (For proactive check-ins down the line.)
          </Text>
          <View style={trainingStyles.chipWrap}>
            {windowOptions.map((opt) => (
              <Chip
                key={opt.value}
                testID={`window-${opt.value}`}
                label={opt.label}
                selected={trainingWindow === opt.value}
                onPress={() => setTrainingWindow(trainingWindow === opt.value ? '' : opt.value)}
              />
            ))}
          </View>
        </View>

        {/* Injuries */}
        <View style={trainingStyles.section}>
          <Text style={trainingStyles.fieldLabel}>Any current injuries or things to avoid?</Text>
          <Text style={trainingStyles.fieldHint}>
            Your coach will steer clear of movements that load the affected area.
          </Text>
          <View style={trainingStyles.chipWrap}>
            <Chip
              label="Yes"
              selected={hasInjury === true}
              onPress={() => setHasInjury(hasInjury === true ? null : true)}
            />
            <Chip
              label="No"
              selected={hasInjury === false}
              onPress={() => setHasInjury(hasInjury === false ? null : false)}
            />
          </View>
          {hasInjury === true && (
            <TextInput
              style={trainingStyles.multilineInput}
              placeholder="e.g. right knee — avoid deep squats and lunges"
              placeholderTextColor="#AAAAAA"
              value={injuryText}
              onChangeText={setInjuryText}
              multiline
              maxLength={500}
            />
          )}
        </View>
      </StepShell>
    );
  }

  // ── B-003 step 7: conversational intake (T14) ──
  // Two optional targeted prompts (event/challenge, weakness) stacked above
  // one optional open turn. The model extraction (dislikes, motivation,
  // durable memories) runs server-side in the onboarding-intake edge function,
  // invoked fire-and-forget from handleIntakeFinish. Skip carries no penalty.
  if (steps[step] === 'intake') {
    return (
      <StepShell
        stepIndex={step}
        totalSteps={steps.length}
        coachLine="Last thing — anything else I should know?"
        title="One last thing"
        subtitle="Before we start — anything you want your coach to know about how you train, what you like or dislike, or why you're here?"
        onNext={() => handleIntakeFinish(true)}
        onBack={() => { if (!loading) setStep(step - 1); }}
        nextLabel={loading ? 'Finishing...' : 'Send & finish'}
        nextDisabled={
          loading ||
          (freeText.trim().length === 0 &&
            eventText.trim().length === 0 &&
            weaknessText.trim().length === 0)
        }
        nextTestID="intake-send"
        secondaryLabel="Skip"
        onSecondary={() => handleIntakeFinish(false)}
        secondaryDisabled={loading}
        secondaryTestID="intake-skip"
      >
        <View style={intakeStyles.coachCard}>
          <Text style={intakeStyles.coachCardLabel}>Your coach</Text>
          <Text style={intakeStyles.coachCardText}>
            Tell me in your own words — "I hate running", "bad knee, no deep squats", "training for a comp in November", "mornings only". I'll remember.
          </Text>
        </View>

        {/* Optional targeted prompts — calm stacked set above the open turn. */}
        <View style={intakeStyles.fieldSection}>
          <View style={intakeStyles.fieldLabelRow}>
            <View style={intakeStyles.fieldAccent} />
            <Text style={intakeStyles.fieldLabel}>
              Are you training for a specific event or challenge? (a match, a race, a trip — tell me what and when)
            </Text>
          </View>
          <TextInput
            style={[
              intakeStyles.fieldInput,
              intakeFocusField === 'event' && intakeStyles.fieldInputFocused,
            ]}
            placeholder="e.g. rugby season opener in March"
            placeholderTextColor="#AAAAAA"
            value={eventText}
            onChangeText={setEventText}
            onFocus={() => setIntakeFocusField('event')}
            onBlur={() => setIntakeFocusField(null)}
            maxLength={200}
            testID="intake-event"
          />
        </View>

        <View style={intakeStyles.fieldSection}>
          <View style={intakeStyles.fieldLabelRow}>
            <View style={intakeStyles.fieldAccent} />
            <Text style={intakeStyles.fieldLabel}>
              Any weakness or nagging area you want to work on?
            </Text>
          </View>
          <TextInput
            style={[
              intakeStyles.fieldInput,
              intakeFocusField === 'weakness' && intakeStyles.fieldInputFocused,
            ]}
            placeholder="e.g. weak hamstrings, tight shoulders"
            placeholderTextColor="#AAAAAA"
            value={weaknessText}
            onChangeText={setWeaknessText}
            onFocus={() => setIntakeFocusField('weakness')}
            onBlur={() => setIntakeFocusField(null)}
            maxLength={200}
            testID="intake-weakness"
          />
        </View>

        <TextInput
          style={intakeStyles.input}
          placeholder="Type anything — or skip"
          placeholderTextColor="#AAAAAA"
          value={freeText}
          onChangeText={setFreeText}
          multiline
          maxLength={2000}
          testID="intake-text"
        />
      </StepShell>
    );
  }
  return null;
  };

  // Single mount point: the step body slides + fades on step changes
  // (forward: in from the right; back: in from the left).
  return (
    <StepTransition stepIndex={step}>
      {renderStepBody()}
    </StepTransition>
  );
}

// Profile step (StepShell conversion) — dark-only palette matching the
// onboarding kit (components/onboarding/*); spacing/type/radius from tokens.
const P = {
  bg: '#1A1A1A',
  card: '#2A2A2A',
  text: '#F5F5F5',
  textDim: '#AAAAAA',
  gold: '#D4AF37',
  goldInk: '#1A1A1A',
  hairline: 'rgba(255,255,255,0.08)',
};
const profileStyles = StyleSheet.create({
  section: {
    marginBottom: space.xl,
  },
  fieldLabel: {
    ...type.label,
    color: P.textDim,
    marginBottom: space.sm,
  },
  chipRow: {
    flexDirection: 'row',
    gap: space.sm,
  },
  input: {
    width: '100%',
    borderWidth: 1,
    borderColor: P.hairline,
    borderRadius: radius.card,
    paddingHorizontal: space.lg,
    paddingVertical: space.md + 2,
    fontSize: type.body.fontSize,
    backgroundColor: P.card,
    color: P.text,
  },
  inputFocused: {
    borderColor: P.gold,
  },
  ftInRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  ftInCol: {
    flex: 1,
  },
  ftInLabel: {
    ...type.caption,
    color: P.textDim,
    marginBottom: space.xs,
  },
  ftInControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  ftInInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: P.hairline,
    borderRadius: radius.card,
    padding: space.md,
    fontSize: type.body.fontSize,
    textAlign: 'center',
    backgroundColor: P.card,
    color: P.text,
  },
  miniButton: {
    width: 32,
    height: 32,
    borderRadius: radius.pill,
    backgroundColor: P.gold,
    justifyContent: 'center',
    alignItems: 'center',
  },
  miniGlyph: {
    color: P.goldInk,
    fontSize: 16,
    fontWeight: '700',
    lineHeight: 20,
  },
});

// Calculator step (StepShell conversion) — same dark-only palette + tokens.
const calcStyles = StyleSheet.create({
  noteCard: {
    backgroundColor: P.card,
    borderRadius: radius.card,
    padding: space.lg,
    marginBottom: space.xl,
    borderWidth: 1,
    borderColor: P.hairline,
    borderLeftWidth: 3,
    borderLeftColor: P.gold,
  },
  noteText: {
    ...type.caption,
    fontSize: 13,
    fontWeight: '400',
    color: P.text,
    lineHeight: 20,
  },
  noteLead: {
    fontWeight: '700',
    color: P.gold,
  },
  statsCard: {
    backgroundColor: P.card,
    borderRadius: radius.card,
    paddingHorizontal: space.lg + space.xs,
    marginBottom: space.xl,
    borderWidth: 1,
    borderColor: P.hairline,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: space.lg,
  },
  statsDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: P.hairline,
  },
  statsLabel: {
    ...type.label,
    fontWeight: '500',
    color: P.textDim,
  },
  statsValue: {
    ...type.heading,
    color: P.gold,
    fontVariant: ['tabular-nums'],
  },
  sectionLabel: {
    ...type.label,
    fontSize: 16,
    color: P.text,
    marginBottom: space.md,
  },
  adjusterGroup: {
    marginBottom: space.xl,
  },
});

// Training-profile step (StepShell conversion) — same dark-only palette + tokens.
const trainingStyles = StyleSheet.create({
  section: {
    marginBottom: space.xl,
  },
  fieldLabel: {
    ...type.label,
    fontSize: 15,
    color: P.text,
    marginBottom: space.xs,
  },
  fieldHint: {
    ...type.caption,
    color: P.textDim,
    marginBottom: space.md,
    lineHeight: 17,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
  },
  multilineInput: {
    borderWidth: 1,
    borderColor: P.hairline,
    borderRadius: radius.card,
    padding: space.md,
    backgroundColor: P.card,
    color: P.text,
    fontSize: 15,
    minHeight: 80,
    textAlignVertical: 'top',
    marginTop: space.md,
  },
});

// Intake step (StepShell conversion) — same dark-only palette + tokens.
const intakeStyles = StyleSheet.create({
  coachCard: {
    backgroundColor: P.card,
    borderRadius: radius.card,
    padding: space.lg,
    marginBottom: space.md,
    borderWidth: 1,
    borderColor: P.hairline,
    borderLeftWidth: 3,
    borderLeftColor: P.gold,
  },
  coachCardLabel: {
    ...type.caption,
    fontWeight: '700',
    color: P.gold,
    marginBottom: space.xs + 2,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  coachCardText: {
    ...type.label,
    fontWeight: '400',
    color: P.text,
    lineHeight: 20,
  },
  fieldSection: {
    marginBottom: space.lg,
  },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
    marginBottom: space.sm,
  },
  fieldAccent: {
    width: 3,
    alignSelf: 'stretch',
    borderRadius: 2,
    backgroundColor: P.gold,
  },
  fieldLabel: {
    ...type.caption,
    flex: 1,
    color: P.textDim,
    lineHeight: 17,
  },
  fieldInput: {
    borderWidth: 1,
    borderColor: P.hairline,
    borderRadius: radius.card,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    backgroundColor: P.card,
    color: P.text,
    fontSize: 15,
  },
  fieldInputFocused: {
    borderColor: P.gold,
  },
  input: {
    borderWidth: 1,
    borderColor: P.hairline,
    borderRadius: radius.card,
    padding: space.lg - 2,
    backgroundColor: P.card,
    color: P.text,
    fontSize: 15,
    minHeight: 120,
    textAlignVertical: 'top',
    marginBottom: space.lg,
  },
});

// Styles for the auth welcome screen — dark-only palette matching the
// onboarding kit (components/onboarding/*); spacing/type/radius from tokens.
const styles = StyleSheet.create({
  authContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: screenPadding,
    backgroundColor: P.bg,
  },
  logo: {
    width: 120,
    height: 120,
    marginBottom: space.xxl,
  },
  authTitle: {
    ...type.title,
    fontSize: 28,
    color: P.text,
    marginBottom: space.sm,
    textAlign: 'center',
  },
  authSubtitle: {
    ...type.body,
    color: P.textDim,
    marginBottom: space.xxl,
    textAlign: 'center',
  },
  formContainer: {
    width: '100%',
    maxWidth: 320,
    marginBottom: space.xl,
  },
  input: {
    width: '100%',
    borderWidth: 1,
    borderColor: P.hairline,
    borderRadius: radius.card,
    paddingHorizontal: space.lg,
    paddingVertical: space.md + 2,
    fontSize: type.body.fontSize,
    marginBottom: space.md,
    backgroundColor: P.card,
    color: P.text,
  },
  inputFocused: {
    borderColor: P.gold,
  },
  primaryButton: {
    backgroundColor: P.gold,
    borderRadius: radius.pill,
    paddingVertical: space.md + 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: space.sm,
  },
  primaryButtonText: {
    ...type.label,
    fontSize: 16,
    color: P.goldInk,
  },
  disabledButton: {
    opacity: 0.4,
  },
  dividerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    maxWidth: 320,
    marginVertical: space.xl,
  },
  divider: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: P.hairline,
  },
  dividerText: {
    ...type.label,
    marginHorizontal: space.lg,
    color: P.textDim,
  },
  googleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.card,
    borderWidth: 1,
    borderColor: P.hairline,
    borderRadius: radius.pill,
    paddingVertical: space.md + 2,
    width: '100%',
    maxWidth: 320,
    marginBottom: space.xl,
  },
  googleButtonText: {
    ...type.label,
    fontSize: 16,
    color: P.text,
    marginLeft: space.sm,
  },
  toggleButton: {
    marginTop: space.sm,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
  },
  toggleButtonText: {
    ...type.label,
    fontSize: 15,
    color: P.gold,
    textDecorationLine: 'underline',
  },
  helperText: {
    ...type.caption,
    color: P.textDim,
    marginBottom: space.sm,
    alignSelf: 'flex-start',
    marginLeft: space.xs,
  },
}); 