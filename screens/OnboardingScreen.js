import React, { useState, useEffect } from 'react';
import { View, Text, TextInput, Button, TouchableOpacity, Alert, ScrollView, StyleSheet, Linking, Switch, Image, Platform, KeyboardAvoidingView } from 'react-native';
import { supabase } from '../supabaseClient';
import { Ionicons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import { GoogleAuthService } from '../services/GoogleAuthService';
import { MacroCalculatorService } from '../services/MacroCalculatorService';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useUser } from '../context/UserContext';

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
  // B-003 step 7: conversational intake (T14). One optional free-text turn;
  // extraction happens server-side in the onboarding-intake edge function.
  const [intakeText, setIntakeText] = useState('');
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

      const text = intakeText.trim();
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

  // Step renderers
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
            value={email}
            onChangeText={setEmail}
            style={styles.input}
            autoCapitalize="none"
            keyboardType="email-address"
          />
          <TextInput
            placeholder="Password"
            value={password}
            onChangeText={setPassword}
            style={styles.input}
            secureTextEntry
          />
          {authMode === 'signup' && (
            <TextInput
              placeholder="Confirm Password"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              style={styles.input}
              secureTextEntry
            />
          )}
          <Text style={styles.helperText}>Minimum 6 characters</Text>
          <TouchableOpacity
            style={[styles.primaryButton, loading && styles.disabledButton]}
            onPress={handleAuth}
            disabled={loading}
          >
            <Text style={styles.primaryButtonText}>
              {loading ? 'Loading...' : (authMode === 'login' ? 'Login' : 'Sign Up')}
            </Text>
          </TouchableOpacity>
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
        <TouchableOpacity
          style={styles.googleButton}
          onPress={handleGoogleSignIn}
          disabled={loading}
        >
          <Ionicons name="logo-google" size={20} color="#4285F4" />
          <Text style={styles.googleButtonText}>Continue with Google</Text>
        </TouchableOpacity>



        {/* Toggle Auth Mode */}
        <TouchableOpacity
          onPress={() => setAuthMode(authMode === 'login' ? 'signup' : 'login')}
          style={styles.toggleButton}
          activeOpacity={0.7}
        >
          <Text style={styles.toggleButtonText}>
            {authMode === 'login' ? 'No account? Sign Up' : 'Have an account? Login'}
          </Text>
        </TouchableOpacity>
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

    // Convert display values based on units
    const displayHeight = units === 'imperial'
      ? `${heightFt}'${heightIn}"`
      : `${profile.height || 170} cm`;

    const displayWeight = units === 'imperial'
      ? `${weightLbs} lbs`
      : `${profile.weight || 70} kg`;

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
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: '#1A1A1A' }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: '#1A1A1A' }}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={{ fontSize: 20, fontWeight: '700', marginBottom: 16, color: '#F5F5F5' }}>Profile</Text>

        {/* Unit Toggle */}
        <View style={{ width: '100%', marginBottom: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ marginRight: 12, fontWeight: '600', color: units === 'metric' ? '#D4AF37' : '#64748b' }}>Metric</Text>
          <Switch
            value={units === 'imperial'}
            onValueChange={(value) => {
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
            }}
            trackColor={{ false: '#e2e8f0', true: '#D4AF37' }}
            thumbColor="#fff"
          />
          <Text style={{ marginLeft: 12, fontWeight: '600', color: units === 'imperial' ? '#D4AF37' : '#64748b' }}>Imperial</Text>
        </View>

        {/* Username Input */}
        <View style={{ width: '100%', marginBottom: 20 }}>
          <Text style={{ alignSelf: 'flex-start', marginBottom: 8, fontWeight: '600', fontSize: 16, color: '#F5F5F5' }}>Username</Text>
          <TextInput
            placeholder="Choose your username"
            placeholderTextColor="#AAAAAA"
            value={profile.username}
            onChangeText={text => setProfile({ ...profile, username: text })}
            style={{ width: '100%', borderWidth: 1, borderColor: '#404040', borderRadius: 8, padding: 12, fontSize: 16, backgroundColor: '#2A2A2A', color: '#F5F5F5' }}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        {/* Age Slider */}
        <View style={{ width: '100%', marginBottom: 20 }}>
          <Text style={{ alignSelf: 'flex-start', marginBottom: 8, fontWeight: '600', fontSize: 16, color: '#F5F5F5' }}>Age: {profile.age || 25}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <TouchableOpacity
              onPress={() => {
                const current = parseInt(profile.age || 25);
                if (current > 16) {
                  setProfile({ ...profile, age: (current - 1).toString() });
                }
              }}
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                backgroundColor: '#D4AF37',
                justifyContent: 'center',
                alignItems: 'center'
              }}
            >
              <Text style={{ color: '#fff', fontSize: 20, fontWeight: '700' }}>-</Text>
            </TouchableOpacity>
            <Slider
              style={{ flex: 1, height: 40 }}
              minimumValue={16}
              maximumValue={80}
              step={1}
              value={parseInt(profile.age) || 25}
              onValueChange={val => setProfile({ ...profile, age: val.toString() })}
              minimumTrackTintColor="#D4AF37"
              maximumTrackTintColor="#e2e8f0"
              thumbTintColor="#D4AF37"
            />
            <TouchableOpacity
              onPress={() => {
                const current = parseInt(profile.age || 25);
                if (current < 80) {
                  setProfile({ ...profile, age: (current + 1).toString() });
                }
              }}
              style={{
                width: 40,
                height: 40,
                borderRadius: 20,
                backgroundColor: '#D4AF37',
                justifyContent: 'center',
                alignItems: 'center'
              }}
            >
              <Text style={{ color: '#fff', fontSize: 20, fontWeight: '700' }}>+</Text>
            </TouchableOpacity>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
            <Text style={{ fontSize: 12, color: '#AAAAAA' }}>16</Text>
            <Text style={{ fontSize: 12, color: '#AAAAAA' }}>80</Text>
          </View>
        </View>

        {/* Gender Button Group */}
        <View style={{ flexDirection: 'row', marginBottom: 20 }}>
          {genderOptions.map(opt => (
            <TouchableOpacity
              key={opt}
              style={{
                paddingHorizontal: 16,
                paddingVertical: 8,
                borderRadius: 20,
                backgroundColor: profile.gender === opt.toLowerCase() ? '#D4AF37' : '#2A2A2A',
                borderWidth: 1,
                borderColor: profile.gender === opt.toLowerCase() ? '#D4AF37' : '#404040',
                marginRight: 8,
              }}
              onPress={() => setProfile({ ...profile, gender: opt.toLowerCase() })}
            >
              <Text style={{ color: profile.gender === opt.toLowerCase() ? '#fff' : '#F5F5F5', fontWeight: '600' }}>{opt}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Height Input */}
        {
          units === 'metric' ? (
            <View style={{ width: '100%', marginBottom: 20 }}>
              <Text style={{ alignSelf: 'flex-start', marginBottom: 8, fontWeight: '600', fontSize: 16, color: '#F5F5F5' }}>Height: {profile.height || 170} cm</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <TouchableOpacity
                  onPress={() => {
                    const current = parseInt(profile.height || 170);
                    if (current > 120) {
                      setProfile({ ...profile, height: (current - 1).toString() });
                    }
                  }}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: '#D4AF37',
                    justifyContent: 'center',
                    alignItems: 'center'
                  }}
                >
                  <Text style={{ color: '#fff', fontSize: 20, fontWeight: '700' }}>-</Text>
                </TouchableOpacity>
                <Slider
                  style={{ flex: 1, height: 40 }}
                  minimumValue={120}
                  maximumValue={220}
                  step={1}
                  value={parseInt(profile.height) || 170}
                  onValueChange={val => setProfile({ ...profile, height: val.toString() })}
                  minimumTrackTintColor="#D4AF37"
                  maximumTrackTintColor="#e2e8f0"
                  thumbTintColor="#D4AF37"
                />
                <TouchableOpacity
                  onPress={() => {
                    const current = parseInt(profile.height || 170);
                    if (current < 220) {
                      setProfile({ ...profile, height: (current + 1).toString() });
                    }
                  }}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: '#D4AF37',
                    justifyContent: 'center',
                    alignItems: 'center'
                  }}
                >
                  <Text style={{ color: '#fff', fontSize: 20, fontWeight: '700' }}>+</Text>
                </TouchableOpacity>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                <Text style={{ fontSize: 12, color: '#AAAAAA' }}>120 cm</Text>
                <Text style={{ fontSize: 12, color: '#AAAAAA' }}>220 cm</Text>
              </View>
            </View>
          ) : (
            <View style={{ width: '100%', marginBottom: 20 }}>
              <Text style={{ alignSelf: 'flex-start', marginBottom: 8, fontWeight: '600', fontSize: 16, color: '#F5F5F5' }}>Height</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ marginBottom: 4, fontSize: 14, color: '#AAAAAA' }}>Feet</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => {
                        const current = parseInt(profile.height_ft || heightFt);
                        if (current > 3) {
                          setProfile({ ...profile, height_ft: (current - 1).toString() });
                        }
                      }}
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        backgroundColor: '#D4AF37',
                        justifyContent: 'center',
                        alignItems: 'center'
                      }}
                    >
                      <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>-</Text>
                    </TouchableOpacity>
                    <TextInput
                      style={{ flex: 1, borderWidth: 1, borderColor: '#404040', borderRadius: 8, padding: 12, fontSize: 16, textAlign: 'center', backgroundColor: '#2A2A2A', color: '#F5F5F5' }}
                      value={profile.height_ft || heightFt.toString()}
                      onChangeText={text => setProfile({ ...profile, height_ft: text })}
                      keyboardType="numeric"
                      placeholder="5"
                      placeholderTextColor="#AAAAAA"
                    />
                    <TouchableOpacity
                      onPress={() => {
                        const current = parseInt(profile.height_ft || heightFt);
                        if (current < 8) {
                          setProfile({ ...profile, height_ft: (current + 1).toString() });
                        }
                      }}
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        backgroundColor: '#D4AF37',
                        justifyContent: 'center',
                        alignItems: 'center'
                      }}
                    >
                      <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>+</Text>
                    </TouchableOpacity>
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ marginBottom: 4, fontSize: 14, color: '#AAAAAA' }}>Inches</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => {
                        const current = parseInt(profile.height_in || heightIn);
                        if (current > 0) {
                          setProfile({ ...profile, height_in: (current - 1).toString() });
                        }
                      }}
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        backgroundColor: '#D4AF37',
                        justifyContent: 'center',
                        alignItems: 'center'
                      }}
                    >
                      <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>-</Text>
                    </TouchableOpacity>
                    <TextInput
                      style={{ flex: 1, borderWidth: 1, borderColor: '#404040', borderRadius: 8, padding: 12, fontSize: 16, textAlign: 'center', backgroundColor: '#2A2A2A', color: '#F5F5F5' }}
                      value={profile.height_in || heightIn.toString()}
                      onChangeText={text => setProfile({ ...profile, height_in: text })}
                      keyboardType="numeric"
                      placeholder="8"
                      placeholderTextColor="#AAAAAA"
                    />
                    <TouchableOpacity
                      onPress={() => {
                        const current = parseInt(profile.height_in || heightIn);
                        if (current < 11) {
                          setProfile({ ...profile, height_in: (current + 1).toString() });
                        }
                      }}
                      style={{
                        width: 32,
                        height: 32,
                        borderRadius: 16,
                        backgroundColor: '#D4AF37',
                        justifyContent: 'center',
                        alignItems: 'center'
                      }}
                    >
                      <Text style={{ color: '#fff', fontSize: 16, fontWeight: '700' }}>+</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </View>
          )
        }

        {/* Weight Input */}
        {
          units === 'metric' ? (
            <View style={{ width: '100%', marginBottom: 20 }}>
              <Text style={{ alignSelf: 'flex-start', marginBottom: 8, fontWeight: '600', fontSize: 16, color: '#F5F5F5' }}>Weight: {profile.weight || 70} kg</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <TouchableOpacity
                  onPress={() => {
                    const current = parseInt(profile.weight || 70);
                    if (current > 40) {
                      setProfile({ ...profile, weight: (current - 1).toString() });
                    }
                  }}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: '#D4AF37',
                    justifyContent: 'center',
                    alignItems: 'center'
                  }}
                >
                  <Text style={{ color: '#fff', fontSize: 20, fontWeight: '700' }}>-</Text>
                </TouchableOpacity>
                <Slider
                  style={{ flex: 1, height: 40 }}
                  minimumValue={40}
                  maximumValue={200}
                  step={1}
                  value={parseInt(profile.weight) || 70}
                  onValueChange={val => setProfile({ ...profile, weight: val.toString() })}
                  minimumTrackTintColor="#D4AF37"
                  maximumTrackTintColor="#e2e8f0"
                  thumbTintColor="#D4AF37"
                />
                <TouchableOpacity
                  onPress={() => {
                    const current = parseInt(profile.weight || 70);
                    if (current < 200) {
                      setProfile({ ...profile, weight: (current + 1).toString() });
                    }
                  }}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: '#D4AF37',
                    justifyContent: 'center',
                    alignItems: 'center'
                  }}
                >
                  <Text style={{ color: '#fff', fontSize: 20, fontWeight: '700' }}>+</Text>
                </TouchableOpacity>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                <Text style={{ fontSize: 12, color: '#AAAAAA' }}>40 kg</Text>
                <Text style={{ fontSize: 12, color: '#AAAAAA' }}>200 kg</Text>
              </View>
            </View>
          ) : (
            <View style={{ width: '100%', marginBottom: 20 }}>
              <Text style={{ alignSelf: 'flex-start', marginBottom: 8, fontWeight: '600', fontSize: 16, color: '#F5F5F5' }}>Weight: {profile.weight_lbs || weightLbs} lbs</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <TouchableOpacity
                  onPress={() => {
                    const current = parseInt(profile.weight_lbs || weightLbs);
                    if (current > 88) {
                      setProfile({ ...profile, weight_lbs: (current - 1).toString() });
                    }
                  }}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: '#D4AF37',
                    justifyContent: 'center',
                    alignItems: 'center'
                  }}
                >
                  <Text style={{ color: '#fff', fontSize: 20, fontWeight: '700' }}>-</Text>
                </TouchableOpacity>
                <Slider
                  style={{ flex: 1, height: 40 }}
                  minimumValue={88}
                  maximumValue={440}
                  step={1}
                  value={parseInt(profile.weight_lbs || weightLbs)}
                  onValueChange={val => setProfile({ ...profile, weight_lbs: val.toString() })}
                  minimumTrackTintColor="#D4AF37"
                  maximumTrackTintColor="#e2e8f0"
                  thumbTintColor="#D4AF37"
                />
                <TouchableOpacity
                  onPress={() => {
                    const current = parseInt(profile.weight_lbs || weightLbs);
                    if (current < 440) {
                      setProfile({ ...profile, weight_lbs: (current + 1).toString() });
                    }
                  }}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 20,
                    backgroundColor: '#D4AF37',
                    justifyContent: 'center',
                    alignItems: 'center'
                  }}
                >
                  <Text style={{ color: '#fff', fontSize: 20, fontWeight: '700' }}>+</Text>
                </TouchableOpacity>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                <Text style={{ fontSize: 12, color: '#AAAAAA' }}>88 lbs</Text>
                <Text style={{ fontSize: 12, color: '#AAAAAA' }}>440 lbs</Text>
              </View>
            </View>
          )
        }

        <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 8 }}>
          <TouchableOpacity
            style={isGenderSelected ? nextButtonStyle : { ...nextButtonStyle, backgroundColor: '#e2e8f0' }}
            onPress={isGenderSelected ? handleProfileNext : undefined}
            disabled={!isGenderSelected}
          >
            <Text style={{ ...nextButtonText, color: isGenderSelected ? '#fff' : '#64748b' }}>Next</Text>
          </TouchableOpacity>
          <TouchableOpacity style={backButtonStyle} onPress={() => setStep(step - 1)}><Text style={backButtonText}>Back</Text></TouchableOpacity>
        </View>
      </ScrollView >
      </KeyboardAvoidingView>
    );
  }
  if (steps[step] === 'activity') {
    return (
      <View style={stepStyle}>
        <Text style={stepTitle}>Activity Level</Text>
        <Text style={{ alignSelf: 'flex-start', marginBottom: 6, fontWeight: '600', fontSize: 14, color: '#AAAAAA' }}>
          How active are you on a weekly basis?
        </Text>
        <View style={{ width: '100%', marginTop: 20 }}>
          {activityOptions.map(opt => (
            <TouchableOpacity
              key={opt.value}
              style={{
                paddingHorizontal: 20,
                paddingVertical: 16,
                borderRadius: 12,
                backgroundColor: activityLevel === opt.value ? '#D4AF37' : '#2A2A2A',
                marginBottom: 12,
                borderWidth: 2,
                borderColor: activityLevel === opt.value ? '#D4AF37' : '#404040',
              }}
              onPress={() => setActivityLevel(opt.value)}
            >
              <Text style={{ color: activityLevel === opt.value ? '#fff' : '#F5F5F5', fontWeight: '600', fontSize: 16, marginBottom: 4 }}>
                {opt.label}
              </Text>
              <Text style={{ color: activityLevel === opt.value ? '#fff' : '#AAAAAA', fontSize: 14 }}>
                {opt.desc}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 24 }}>
          <TouchableOpacity
            style={activityLevel ? nextButtonStyle : { ...nextButtonStyle, backgroundColor: '#e2e8f0' }}
            onPress={() => activityLevel && setStep(step + 1)}
            disabled={!activityLevel}
          >
            <Text style={{ ...nextButtonText, color: activityLevel ? '#fff' : '#64748b' }}>Next</Text>
          </TouchableOpacity>
          <TouchableOpacity style={backButtonStyle} onPress={() => setStep(step - 1)}>
            <Text style={backButtonText}>Back</Text>
          </TouchableOpacity>
        </View>
      </View>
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
      <View style={stepStyle}>
        <Text style={stepTitle}>Fitness Goal</Text>
        <Text style={{ alignSelf: 'flex-start', marginBottom: 6, fontWeight: '600', fontSize: 14, color: '#AAAAAA' }}>
          What's your primary goal?
        </Text>
        <View style={{ width: '100%', marginTop: 20 }}>
          {goalOptions.map(opt => (
            <TouchableOpacity
              key={opt.value}
              style={{
                paddingHorizontal: 20,
                paddingVertical: 18,
                borderRadius: 12,
                backgroundColor: goal === opt.value ? '#D4AF37' : '#2A2A2A',
                marginBottom: 12,
                borderWidth: 2,
                borderColor: goal === opt.value ? '#D4AF37' : '#404040',
              }}
              onPress={() => handleGoalSelect(opt.value)}
            >
              <Text style={{ color: goal === opt.value ? '#fff' : '#F5F5F5', fontWeight: '600', fontSize: 18 }}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 24 }}>
          <TouchableOpacity
            style={goal ? nextButtonStyle : { ...nextButtonStyle, backgroundColor: '#e2e8f0' }}
            onPress={() => goal && setStep(step + 1)}
            disabled={!goal}
          >
            <Text style={{ ...nextButtonText, color: goal ? '#fff' : '#64748b' }}>Next</Text>
          </TouchableOpacity>
          <TouchableOpacity style={backButtonStyle} onPress={() => setStep(step - 1)}>
            <Text style={backButtonText}>Back</Text>
          </TouchableOpacity>
        </View>
      </View>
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

    const MacroAdjusterRow = ({ label, value, unit, percentage, onDecrease, onIncrease, disabled }) => (
      <View style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 16,
        paddingHorizontal: 20,
        backgroundColor: '#2A2A2A',
        borderRadius: 12,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: '#404040'
      }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 16, fontWeight: '600', color: '#F5F5F5' }}>
            {label}
          </Text>
          {percentage !== undefined && (
            <Text style={{ fontSize: 12, color: '#AAAAAA', marginTop: 2 }}>
              {percentage >= 0 ? '+' : ''}{Math.round(percentage * 100)}%
            </Text>
          )}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <TouchableOpacity
            onPress={onDecrease}
            disabled={disabled}
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: disabled ? '#e2e8f0' : '#D4AF37',
              justifyContent: 'center',
              alignItems: 'center'
            }}
          >
            <Text style={{ color: disabled ? '#666' : '#fff', fontSize: 20, fontWeight: '700' }}>-</Text>
          </TouchableOpacity>
          <Text style={{ fontSize: 18, fontWeight: '700', color: '#F5F5F5', minWidth: 80, textAlign: 'center' }}>
            {value} {unit}
          </Text>
          <TouchableOpacity
            onPress={onIncrease}
            disabled={disabled}
            style={{
              width: 40,
              height: 40,
              borderRadius: 20,
              backgroundColor: disabled ? '#404040' : '#D4AF37',
              justifyContent: 'center',
              alignItems: 'center'
            }}
          >
            <Text style={{ color: disabled ? '#666' : '#fff', fontSize: 20, fontWeight: '700' }}>+</Text>
          </TouchableOpacity>
        </View>
      </View>
    );

    return (
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24, paddingTop: 60, backgroundColor: '#1A1A1A' }}>
        <Text style={{ fontSize: 20, fontWeight: '700', marginBottom: 8, textAlign: 'center', color: '#F5F5F5' }}>
          Your Nutrition Plan
        </Text>

        {/* Informational Note */}
        <View style={{
          backgroundColor: '#2A2A2A',
          borderRadius: 12,
          padding: 16,
          marginBottom: 24,
          borderLeftWidth: 4,
          borderLeftColor: '#D4AF37'
        }}>
          <Text style={{ fontSize: 13, color: '#F5F5F5', lineHeight: 20 }}>
            <Text style={{ fontWeight: '700', color: '#D4AF37' }}>Recommended macros</Text> calculated from your goal ({goal === 'lose' ? 'Lose Fat' : goal === 'build' ? 'Build Muscle' : 'Maintain'}), body composition, and activity level. Feel free to adjust these values using the +/- buttons to match your preferences, dietary needs, or training schedule.
          </Text>
        </View>

        {/* BMR and TDEE Display */}
        <View style={{ backgroundColor: '#2A2A2A', borderRadius: 16, padding: 20, marginBottom: 24 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
            <Text style={{ fontSize: 14, color: '#AAAAAA' }}>BMR (Basal Metabolic Rate)</Text>
            <Text style={{ fontSize: 16, fontWeight: '700', color: '#F5F5F5' }}>{Math.round(bmr)} cal</Text>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 14, color: '#AAAAAA' }}>TDEE (Total Daily Energy)</Text>
            <Text style={{ fontSize: 16, fontWeight: '700', color: '#F5F5F5' }}>{Math.round(tdee)} cal</Text>
          </View>
        </View>

        {/* Target Calories Section */}
        <Text style={{ fontSize: 16, fontWeight: '600', marginBottom: 12, color: '#F5F5F5' }}>
          To achieve your goal, consume:
        </Text>

        {/* Macro Adjuster */}
        <View style={{ marginBottom: 24 }}>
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

        {/* Save Button */}
        <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 8 }}>
          <TouchableOpacity
            style={[nextButtonStyle, loading && { opacity: 0.7 }]}
            onPress={handleSaveCalculator}
            disabled={loading}
          >
            <Text style={nextButtonText}>
              {loading ? 'Saving...' : 'Save & Continue'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[backButtonStyle, loading && { opacity: 0.5 }]}
            onPress={() => setStep(step - 1)}
            disabled={loading}
          >
            <Text style={[backButtonText, loading && { color: '#94a3b8' }]}>Back</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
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

    // Local chip-row renderer — mirrors the activity step's pattern.
    const ChipRow = ({ options, value, onChange, testID }) => (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
        {options.map((opt) => {
          const selected = value === opt.value;
          return (
            <TouchableOpacity
              key={opt.value}
              testID={testID ? `${testID}-${opt.value}` : undefined}
              onPress={() => onChange(selected ? '' : opt.value)}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 10,
                borderRadius: 10,
                backgroundColor: selected ? '#D4AF37' : '#2A2A2A',
                borderWidth: 2,
                borderColor: selected ? '#D4AF37' : '#404040',
              }}
            >
              <Text style={{ color: selected ? '#fff' : '#F5F5F5', fontWeight: '600', fontSize: 14 }}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    );

    return (
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: '#1A1A1A' }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, padding: 24, paddingTop: 60, backgroundColor: '#1A1A1A', paddingBottom: 60 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={{ fontSize: 22, fontWeight: '700', marginBottom: 4, textAlign: 'center', color: '#F5F5F5' }}>
          Training Profile
        </Text>
        <Text style={{ fontSize: 14, color: '#AAAAAA', textAlign: 'center', marginBottom: 20, paddingHorizontal: 12 }}>
          A few quick questions so your coach can tailor programming. Skip anything — your coach reasons with sensible defaults.
        </Text>

        {/* Training experience */}
        <View style={{ marginBottom: 22 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: '#F5F5F5', marginBottom: 4 }}>
            Training experience
          </Text>
          <Text style={{ fontSize: 12, color: '#AAAAAA', marginBottom: 4 }}>
            How would you describe your strength-training background?
          </Text>
          <View style={{ marginTop: 8 }}>
            {levelOptions.map((opt) => {
              const selected = trainingLevel === opt.value;
              return (
                <TouchableOpacity
                  key={opt.value}
                  onPress={() => setTrainingLevel(selected ? '' : opt.value)}
                  style={{
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                    borderRadius: 10,
                    backgroundColor: selected ? '#D4AF37' : '#2A2A2A',
                    marginBottom: 8,
                    borderWidth: 2,
                    borderColor: selected ? '#D4AF37' : '#404040',
                  }}
                >
                  <Text style={{ color: selected ? '#fff' : '#F5F5F5', fontWeight: '700', fontSize: 15 }}>
                    {opt.label}
                  </Text>
                  <Text style={{ color: selected ? '#fff' : '#AAAAAA', fontSize: 12, marginTop: 2 }}>
                    {opt.desc}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Equipment access */}
        <View style={{ marginBottom: 22 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: '#F5F5F5', marginBottom: 4 }}>
            Equipment access
          </Text>
          <Text style={{ fontSize: 12, color: '#AAAAAA', marginBottom: 4 }}>
            What gear do you actually have? Your coach won't prescribe exercises you can't do.
          </Text>
          <ChipRow
            options={equipmentOptions}
            value={equipmentAccess}
            onChange={setEquipmentAccess}
            testID="equipment"
          />
        </View>

        {/* Days per week */}
        <View style={{ marginBottom: 22 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: '#F5F5F5', marginBottom: 4 }}>
            Days per week
          </Text>
          <Text style={{ fontSize: 12, color: '#AAAAAA', marginBottom: 4 }}>
            How many days a week can you realistically train?
          </Text>
          <ChipRow
            options={dayOptions.map((d) => ({ label: d, value: d }))}
            value={trainingDays}
            onChange={setTrainingDays}
            testID="days"
          />
        </View>

        {/* Session minutes (slider) */}
        <View style={{ marginBottom: 22 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: '#F5F5F5', marginBottom: 4 }}>
            Time per session
          </Text>
          <Text style={{ fontSize: 12, color: '#AAAAAA', marginBottom: 4 }}>
            Target session length in minutes: <Text style={{ color: '#D4AF37', fontWeight: '700' }}>{sessionMinutes} min</Text>
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8 }}>
            <Text style={{ color: '#AAAAAA', fontSize: 12, marginRight: 8 }}>15</Text>
            <Slider
              style={{ flex: 1, height: 40 }}
              minimumValue={15}
              maximumValue={120}
              step={5}
              value={sessionMinutes}
              onValueChange={setSessionMinutes}
              minimumTrackTintColor="#D4AF37"
              maximumTrackTintColor="#404040"
              thumbTintColor="#D4AF37"
            />
            <Text style={{ color: '#AAAAAA', fontSize: 12, marginLeft: 8 }}>120</Text>
          </View>
        </View>

        {/* Training window */}
        <View style={{ marginBottom: 22 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: '#F5F5F5', marginBottom: 4 }}>
            Preferred training time
          </Text>
          <Text style={{ fontSize: 12, color: '#AAAAAA', marginBottom: 4 }}>
            When do you usually train? (For proactive check-ins down the line.)
          </Text>
          <ChipRow
            options={windowOptions}
            value={trainingWindow}
            onChange={setTrainingWindow}
            testID="window"
          />
        </View>

        {/* Injuries */}
        <View style={{ marginBottom: 22 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: '#F5F5F5', marginBottom: 4 }}>
            Any current injuries or things to avoid?
          </Text>
          <Text style={{ fontSize: 12, color: '#AAAAAA', marginBottom: 8 }}>
            Your coach will steer clear of movements that load the affected area.
          </Text>
          <View style={{ flexDirection: 'row', gap: 10, marginBottom: 10 }}>
            <TouchableOpacity
              onPress={() => setHasInjury(hasInjury === true ? null : true)}
              style={{
                flex: 1,
                paddingVertical: 12,
                borderRadius: 10,
                backgroundColor: hasInjury === true ? '#D4AF37' : '#2A2A2A',
                borderWidth: 2,
                borderColor: hasInjury === true ? '#D4AF37' : '#404040',
                alignItems: 'center',
              }}
            >
              <Text style={{ color: hasInjury === true ? '#fff' : '#F5F5F5', fontWeight: '700' }}>Yes</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setHasInjury(hasInjury === false ? null : false)}
              style={{
                flex: 1,
                paddingVertical: 12,
                borderRadius: 10,
                backgroundColor: hasInjury === false ? '#D4AF37' : '#2A2A2A',
                borderWidth: 2,
                borderColor: hasInjury === false ? '#D4AF37' : '#404040',
                alignItems: 'center',
              }}
            >
              <Text style={{ color: hasInjury === false ? '#fff' : '#F5F5F5', fontWeight: '700' }}>No</Text>
            </TouchableOpacity>
          </View>
          {hasInjury === true && (
            <TextInput
              style={{
                borderWidth: 1,
                borderColor: '#404040',
                borderRadius: 10,
                padding: 12,
                backgroundColor: '#2A2A2A',
                color: '#F5F5F5',
                fontSize: 15,
                minHeight: 80,
                textAlignVertical: 'top',
              }}
              placeholder="e.g. right knee — avoid deep squats and lunges"
              placeholderTextColor="#666"
              value={injuryText}
              onChangeText={setInjuryText}
              multiline
              maxLength={500}
            />
          )}
        </View>

        {/* Continue / Back */}
        <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 12 }}>
          <TouchableOpacity
            style={[nextButtonStyle, loading && { opacity: 0.7 }]}
            onPress={handleTrainingProfileContinue}
            disabled={loading}
          >
            <Text style={nextButtonText}>
              {loading ? 'Saving...' : 'Continue'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[backButtonStyle, loading && { opacity: 0.5 }]}
            onPress={() => setStep(step - 1)}
            disabled={loading}
          >
            <Text style={[backButtonText, loading && { color: '#94a3b8' }]}>Back</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
      </KeyboardAvoidingView>
    );
  }

  // ── B-003 step 7: conversational intake (T14) ──
  // One optional free-text turn. The model extraction (dislikes, motivation,
  // durable memories) runs server-side in the onboarding-intake edge function,
  // invoked fire-and-forget from handleIntakeFinish. Skip carries no penalty.
  if (steps[step] === 'intake') {
    return (
      <KeyboardAvoidingView
        style={{ flex: 1, backgroundColor: '#1A1A1A' }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
      <ScrollView
        contentContainerStyle={{ flexGrow: 1, padding: 24, paddingTop: 80, backgroundColor: '#1A1A1A', paddingBottom: 60 }}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={{ fontSize: 22, fontWeight: '700', marginBottom: 4, textAlign: 'center', color: '#F5F5F5' }}>
          One last thing
        </Text>
        <Text style={{ fontSize: 14, color: '#AAAAAA', textAlign: 'center', marginBottom: 24, paddingHorizontal: 12 }}>
          Before we start — anything you want your coach to know about how you train, what you like or dislike, or why you're here?
        </Text>

        <View style={{ backgroundColor: '#2A2A2A', borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, borderColor: '#404040' }}>
          <Text style={{ fontSize: 13, color: '#D4AF37', fontWeight: '700', marginBottom: 6 }}>
            Your coach
          </Text>
          <Text style={{ fontSize: 14, color: '#F5F5F5', lineHeight: 20 }}>
            Tell me in your own words — "I hate running", "bad knee, no deep squats", "training for a comp in November", "mornings only". I'll remember.
          </Text>
        </View>

        <TextInput
          style={{
            borderWidth: 1,
            borderColor: '#404040',
            borderRadius: 12,
            padding: 14,
            backgroundColor: '#2A2A2A',
            color: '#F5F5F5',
            fontSize: 15,
            minHeight: 120,
            textAlignVertical: 'top',
            marginBottom: 20,
          }}
          placeholder="Type anything — or skip"
          placeholderTextColor="#666"
          value={intakeText}
          onChangeText={setIntakeText}
          multiline
          maxLength={2000}
          testID="intake-text"
        />

        <View style={{ flexDirection: 'row', justifyContent: 'center' }}>
          <TouchableOpacity
            style={[nextButtonStyle, loading && { opacity: 0.7 }]}
            onPress={() => handleIntakeFinish(true)}
            disabled={loading || intakeText.trim().length === 0}
            testID="intake-send"
          >
            <Text style={nextButtonText}>
              {loading ? 'Finishing...' : 'Send & finish'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[backButtonStyle, loading && { opacity: 0.5 }]}
            onPress={() => handleIntakeFinish(false)}
            disabled={loading}
            testID="intake-skip"
          >
            <Text style={[backButtonText, loading && { color: '#94a3b8' }]}>Skip</Text>
          </TouchableOpacity>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'center', marginTop: 8 }}>
          <TouchableOpacity onPress={() => setStep(step - 1)} disabled={loading}>
            <Text style={{ color: '#AAAAAA', fontSize: 14, padding: 8 }}>Back</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
      </KeyboardAvoidingView>
    );
  }
  return null;
}

const inputStyle = { width: 240, borderWidth: 1, borderColor: '#404040', borderRadius: 8, marginBottom: 12, padding: 8, backgroundColor: '#2A2A2A', color: '#F5F5F5' };
const stepStyle = { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: '#1A1A1A' };
const stepTitle = { fontSize: 20, fontWeight: '700', marginBottom: 16, color: '#F5F5F5' };
const buttonStyle = {
  paddingHorizontal: 28,
  paddingVertical: 12,
  borderRadius: 24,
  alignItems: 'center',
  justifyContent: 'center',
  marginHorizontal: 6,
  marginVertical: 8,
  minWidth: 100,
};
const nextButtonStyle = {
  ...buttonStyle,
  backgroundColor: '#D4AF37',
  shadowColor: '#D4AF37',
  shadowOffset: { width: 0, height: 2 },
  shadowOpacity: 0.12,
  shadowRadius: 8,
  elevation: 2,
};
const nextButtonText = {
  color: '#fff',
  fontWeight: '700',
  fontSize: 16,
  letterSpacing: 0.5,
};
const backButtonStyle = {
  ...buttonStyle,
  backgroundColor: '#1A1A1A',
  borderWidth: 1,
  borderColor: '#D4AF37',
};
const backButtonText = {
  color: '#D4AF37',
  fontWeight: '700',
  fontSize: 16,
  letterSpacing: 0.5,
};

// Styles for the auth screen
const styles = StyleSheet.create({
  authContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    backgroundColor: '#1A1A1A',
  },
  logo: {
    width: 120,
    height: 120,
    marginBottom: 32,
  },
  authTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: '#F5F5F5',
    marginBottom: 8,
    textAlign: 'center',
  },
  authSubtitle: {
    fontSize: 16,
    color: '#AAAAAA',
    marginBottom: 32,
    textAlign: 'center',
  },
  formContainer: {
    width: '100%',
    maxWidth: 320,
    marginBottom: 24,
  },
  input: {
    width: '100%',
    borderWidth: 1,
    borderColor: '#404040',
    borderRadius: 12,
    padding: 16,
    fontSize: 16,
    marginBottom: 12,
    backgroundColor: '#2A2A2A',
    color: '#F5F5F5',
  },
  primaryButton: {
    backgroundColor: '#D4AF37',
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    marginTop: 8,
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  disabledButton: {
    opacity: 0.6,
  },
  dividerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    maxWidth: 320,
    marginVertical: 24,
  },
  divider: {
    flex: 1,
    height: 1,
    backgroundColor: '#404040',
  },
  dividerText: {
    marginHorizontal: 16,
    color: '#AAAAAA',
    fontSize: 14,
    fontWeight: '500',
  },
  googleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2A2A2A',
    borderWidth: 1,
    borderColor: '#404040',
    borderRadius: 12,
    padding: 16,
    width: '100%',
    maxWidth: 320,
    marginBottom: 24,
  },
  googleButtonText: {
    color: '#F5F5F5',
    fontSize: 16,
    fontWeight: '500',
    marginLeft: 8,
  },

  comingSoonButton: {
    opacity: 0.6,
  },
  comingSoonText: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '500',
    marginTop: 4,
  },

  toggleButton: {
    marginTop: 8,
  },
  toggleButtonText: {
    color: '#D4AF37',
    fontWeight: '600',
    fontSize: 15,
    textDecorationLine: 'underline',
  },
  helperText: {
    color: '#AAAAAA',
    fontSize: 12,
    marginBottom: 8,
    alignSelf: 'flex-start',
    marginLeft: 4,
  },
}); 