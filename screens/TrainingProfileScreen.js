// screens/TrainingProfileScreen.js
//
// T18 — "Update training profile" from ProfileScreen.
// A form mirroring onboarding step 6 (screens/OnboardingScreen.js `training`
// block, B-003 §4), pre-filled from user_profiles and saved with an upsert.
//
// The row-building logic intentionally duplicates the small inline mapping in
// OnboardingScreen.handleTrainingProfileContinue (which itself mirrors the
// server-side pure builder in supabase/functions/_shared/onboarding_training_profile.ts —
// a Deno TS module, not client-importable from Metro, so the few lines are
// duplicated here per the T18 spec).
//
// Every field is optional; nulls are written for blanks. Null-safe: the
// select may fail (columns not migrated) — the form still renders with
// defaults and the save degrades to a warning log, never a crash.

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import Slider from '@react-native-community/slider';
import { supabase } from '../supabaseClient';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';

// Same option sets as OnboardingScreen step 6 (keep values byte-identical —
// they are the user_profiles enum conventions the coach packet reads).
const LEVEL_OPTIONS = [
  { label: 'Beginner', value: '1', desc: 'New to strength training' },
  { label: 'Intermediate', value: '2', desc: '1–3 years, comfortable with main lifts' },
  { label: 'Advanced', value: '3', desc: '3+ years, periodized programming' },
];
const EQUIPMENT_OPTIONS = [
  { label: 'Commercial gym', value: 'commercial_gym' },
  { label: 'Home gym (bar + db)', value: 'home_gym_full' },
  { label: 'Barbell + dumbbells', value: 'barbell_dumbbells' },
  { label: 'Dumbbells only', value: 'dumbbells_only' },
  { label: 'Bodyweight only', value: 'bodyweight_only' },
  { label: 'Mixed / varies', value: 'mixed' },
];
const WINDOW_OPTIONS = [
  { label: 'Morning (5–11am)', value: 'morning' },
  { label: 'Midday (11am–3pm)', value: 'midday' },
  { label: 'Evening (3–8pm)', value: 'evening' },
  { label: 'Late (8pm+)', value: 'late' },
];
const DAY_OPTIONS = ['2', '3', '4', '5', '6', '7'];

export default function TrainingProfileScreen({ navigation }) {
  const { colors, isDarkMode } = useTheme();
  const { user } = useUser();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const [trainingLevel, setTrainingLevel] = useState('');       // '' | '1' | '2' | '3'
  const [equipmentAccess, setEquipmentAccess] = useState('');   // '' | EquipmentAccess enum
  const [trainingDays, setTrainingDays] = useState('');         // '' | '2'..'7'
  const [sessionMinutes, setSessionMinutes] = useState(45);     // 15..120
  const [trainingWindow, setTrainingWindow] = useState('');     // '' | TrainingWindow enum
  const [movementDislikes, setMovementDislikes] = useState([]); // string[] from jsonb
  // Only write movement_dislikes back if the select succeeded — a failed load
  // renders an empty chip list, and saving [] over real data would wipe
  // dislikes the coach captured elsewhere.
  const [dislikesLoaded, setDislikesLoaded] = useState(false);

  // ── Pre-fill from user_profiles (null-safe: any failure keeps defaults) ──
  const loadProfile = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    try {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('level, equipment_access, training_days_per_week, preferred_session_minutes, preferred_training_window, movement_dislikes')
        .eq('user_id', user.id)
        .maybeSingle();
      if (error) {
        console.warn('[TrainingProfileScreen] profile select warning (columns may not exist yet):', error.message);
        return;
      }
      if (!data) return;
      if (data.level === 1 || data.level === 2 || data.level === 3) {
        setTrainingLevel(String(data.level));
      }
      if (typeof data.equipment_access === 'string' && data.equipment_access) {
        setEquipmentAccess(data.equipment_access);
      }
      const days = parseInt(data.training_days_per_week, 10);
      if (days >= 2 && days <= 7) setTrainingDays(String(days));
      const mins = parseInt(data.preferred_session_minutes, 10);
      if (mins >= 15 && mins <= 120) setSessionMinutes(mins);
      if (typeof data.preferred_training_window === 'string' && data.preferred_training_window) {
        setTrainingWindow(data.preferred_training_window);
      }
      // movement_dislikes is jsonb — expect string[]; filter defensively.
      if (Array.isArray(data.movement_dislikes)) {
        setMovementDislikes(data.movement_dislikes.filter((d) => typeof d === 'string' && d.trim().length > 0));
      }
      setDislikesLoaded(true);
    } catch (err) {
      console.warn('[TrainingProfileScreen] profile select threw:', err?.message || err);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const removeDislike = (dislike) => {
    setMovementDislikes((prev) => prev.filter((d) => d !== dislike));
  };

  // ── Save (upsert, same row shape as onboarding step 6) ──
  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const { data: { user: authedUser } = {} } = await supabase.auth.getUser();
      const userId = authedUser?.id || user?.id;
      if (!userId) {
        Alert.alert('Error', 'Session expired — please sign in again.');
        setSaving(false);
        return;
      }
      const row = {
        user_id: userId,
        // level column is integer (1=beginner, 2=intermediate, 3=advanced).
        level: trainingLevel === '1' ? 1 : trainingLevel === '2' ? 2 : trainingLevel === '3' ? 3 : null,
        equipment_access: equipmentAccess || null,
        training_days_per_week: trainingDays ? parseInt(trainingDays, 10) : null,
        preferred_session_minutes: (sessionMinutes >= 15 && sessionMinutes <= 120) ? sessionMinutes : 45,
        preferred_training_window: trainingWindow || null,
      };
      if (dislikesLoaded) {
        row.movement_dislikes = Array.isArray(movementDislikes) ? movementDislikes : [];
      }
      const { error } = await supabase
        .from('user_profiles')
        .upsert(row, { onConflict: 'user_id' });
      if (error) {
        // Columns may not exist yet — degrade to a friendly message, never crash.
        console.warn('[TrainingProfileScreen] save warning:', error.message);
        Alert.alert('Could not save', 'Your training profile could not be saved right now. Please try again later.');
        return;
      }
      // Success state, then back.
      setSaved(true);
      setTimeout(() => {
        navigation.goBack();
      }, 700);
    } catch (err) {
      console.warn('[TrainingProfileScreen] save threw:', err?.message || err);
      Alert.alert('Could not save', 'Your training profile could not be saved right now. Please try again later.');
    } finally {
      setSaving(false);
    }
  };

  // Chip row — mirrors the onboarding step-6 ChipRow pattern, themed.
  const ChipRow = ({ options, value, onChange }) => (
    <View style={styles.chipRow}>
      {options.map((opt) => {
        const selected = value === opt.value;
        return (
          <TouchableOpacity
            key={opt.value}
            onPress={() => onChange(selected ? '' : opt.value)}
            style={[
              styles.chip,
              {
                backgroundColor: selected ? '#D4AF37' : (isDarkMode ? '#2A2A2A' : '#FFFFFF'),
                borderColor: selected ? '#D4AF37' : (isDarkMode ? '#404040' : colors.border),
              },
            ]}
          >
            <Text style={{ color: selected ? '#FFFFFF' : colors.text, fontWeight: '600', fontSize: 14 }}>
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  const SectionLabel = ({ title, hint }) => (
    <>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>{title}</Text>
      {hint ? <Text style={[styles.sectionHint, { color: colors.textSecondary }]}>{hint}</Text> : null}
    </>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Top bar — same convention as MemoriesScreen. */}
      <View style={[styles.topBar, { borderBottomColor: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)' }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backButton}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Ionicons name="chevron-back" size={26} color={colors.text} />
        </TouchableOpacity>
        <Text style={[styles.topBarTitle, { color: colors.text }]}>Training Profile</Text>
        <View style={{ width: 36 }} />
      </View>

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#D4AF37" />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading your training profile…</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <Text style={[styles.intro, { color: colors.textSecondary }]}>
            What your coach uses to tailor programming. Everything is optional — blank fields fall back to sensible defaults.
          </Text>

          {/* Training experience */}
          <View style={styles.section}>
            <SectionLabel title="Training experience" hint="How would you describe your strength-training background?" />
            {LEVEL_OPTIONS.map((opt) => {
              const selected = trainingLevel === opt.value;
              return (
                <TouchableOpacity
                  key={opt.value}
                  onPress={() => setTrainingLevel(selected ? '' : opt.value)}
                  style={[
                    styles.levelOption,
                    {
                      backgroundColor: selected ? '#D4AF37' : (isDarkMode ? '#2A2A2A' : '#FFFFFF'),
                      borderColor: selected ? '#D4AF37' : (isDarkMode ? '#404040' : colors.border),
                    },
                  ]}
                >
                  <Text style={{ color: selected ? '#FFFFFF' : colors.text, fontWeight: '700', fontSize: 15 }}>
                    {opt.label}
                  </Text>
                  <Text style={{ color: selected ? '#FFFFFF' : colors.textSecondary, fontSize: 12, marginTop: 2 }}>
                    {opt.desc}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Equipment access */}
          <View style={styles.section}>
            <SectionLabel title="Equipment access" hint="Your coach won't prescribe exercises you can't do." />
            <ChipRow options={EQUIPMENT_OPTIONS} value={equipmentAccess} onChange={setEquipmentAccess} />
          </View>

          {/* Days per week */}
          <View style={styles.section}>
            <SectionLabel title="Days per week" hint="How many days a week can you realistically train?" />
            <ChipRow
              options={DAY_OPTIONS.map((d) => ({ label: d, value: d }))}
              value={trainingDays}
              onChange={setTrainingDays}
            />
          </View>

          {/* Session minutes */}
          <View style={styles.section}>
            <SectionLabel title="Time per session" />
            <Text style={[styles.sectionHint, { color: colors.textSecondary }]}>
              Target session length: <Text style={{ color: '#D4AF37', fontWeight: '700' }}>{sessionMinutes} min</Text>
            </Text>
            <View style={styles.sliderRow}>
              <Text style={[styles.sliderBound, { color: colors.textSecondary }]}>15</Text>
              <Slider
                style={{ flex: 1, height: 40 }}
                minimumValue={15}
                maximumValue={120}
                step={5}
                value={sessionMinutes}
                onValueChange={setSessionMinutes}
                minimumTrackTintColor="#D4AF37"
                maximumTrackTintColor={isDarkMode ? '#404040' : '#E2E8F0'}
                thumbTintColor="#D4AF37"
              />
              <Text style={[styles.sliderBound, { color: colors.textSecondary }]}>120</Text>
            </View>
          </View>

          {/* Training window */}
          <View style={styles.section}>
            <SectionLabel title="Preferred training time" hint="When do you usually train?" />
            <ChipRow options={WINDOW_OPTIONS} value={trainingWindow} onChange={setTrainingWindow} />
          </View>

          {/* Movement dislikes — removable chips from user_profiles.movement_dislikes */}
          <View style={styles.section}>
            <SectionLabel
              title="Movements you dislike"
              hint="Captured from your coach conversations. Tap × to remove one — your coach will consider prescribing it again."
            />
            {movementDislikes.length === 0 ? (
              <Text style={[styles.emptyDislikes, { color: colors.textSecondary }]}>
                None yet — tell your coach "I hate burpees" and it will land here.
              </Text>
            ) : (
              <View style={styles.chipRow}>
                {movementDislikes.map((d) => (
                  <View
                    key={d}
                    style={[
                      styles.dislikeChip,
                      {
                        backgroundColor: isDarkMode ? '#2A2A2A' : '#FFFFFF',
                        borderColor: isDarkMode ? '#404040' : colors.border,
                      },
                    ]}
                  >
                    <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }}>{d}</Text>
                    <TouchableOpacity
                      onPress={() => removeDislike(d)}
                      hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
                      style={{ marginLeft: 6 }}
                    >
                      <Ionicons name="close-circle" size={16} color={colors.textSecondary} />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* Save */}
          <TouchableOpacity
            onPress={handleSave}
            disabled={saving || saved}
            style={[styles.saveButton, (saving || saved) && { opacity: 0.7 }]}
            activeOpacity={0.8}
          >
            {saving ? (
              <ActivityIndicator size="small" color="#1A1A1A" />
            ) : saved ? (
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Ionicons name="checkmark-circle" size={20} color="#1A1A1A" style={{ marginRight: 6 }} />
                <Text style={styles.saveButtonText}>Saved</Text>
              </View>
            ) : (
              <Text style={styles.saveButtonText}>Save</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  backButton: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBarTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 40,
  },
  intro: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 20,
  },
  section: {
    marginBottom: 22,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  sectionHint: {
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 4,
  },
  levelOption: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 10,
    marginTop: 8,
    borderWidth: 2,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 2,
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  sliderBound: {
    fontSize: 12,
    marginHorizontal: 8,
  },
  dislikeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
  },
  emptyDislikes: {
    fontSize: 13,
    fontStyle: 'italic',
    marginTop: 8,
  },
  saveButton: {
    backgroundColor: '#D4AF37',
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  saveButtonText: {
    color: '#1A1A1A',
    fontWeight: '700',
    fontSize: 16,
    letterSpacing: 0.5,
  },
});
