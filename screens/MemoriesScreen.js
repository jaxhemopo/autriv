// screens/MemoriesScreen.js
//
// T11 — "What your coach remembers" UI.
// Spec: docs/coach-memory-map-design.md §3 + titan-brief-memory-map.md T11.
//
// Reads agent_coach_memories (RLS-scoped to current user). View, edit, delete.
// Edit writes set source='user_edit' and bump last_affirmed_at.
// Null-safe: any fetch failure (table missing, RLS deny, network) renders an
// empty state — no crash, no thrown error to the user beyond a console log.
//
// Hard cap (40 active rows/user) is enforced server-side in the write path
// (see supabase/functions/_shared/memory_write.ts); this screen just renders
// whatever the server returns, with a "(N/40)" hint in the header.

import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  RefreshControl,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { supabase } from '../supabaseClient';
import { useTheme } from '../context/ThemeContext';
import { useUser } from '../context/UserContext';

const MEMORY_ACTIVE_CAP = 40;
const MAX_CONTENT_LEN = 200;

const CATEGORY_LABELS = {
  lifestyle: 'Lifestyle',
  schedule: 'Schedule',
  preference: 'Preference',
  history: 'History',
  equipment: 'Equipment',
  motivation: 'Motivation',
  constraint: 'Constraint',
};

// Coarse relative-time formatter — Intl.RelativeTimeFormat isn't reliably
// available across the supported Expo/React Native versions, so keep this
// self-contained. Returns short forms like "just now", "3d ago", "2w ago".
function formatRelativeAgo(iso) {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const now = Date.now();
  const deltaSec = Math.max(0, Math.round((now - then) / 1000));
  if (deltaSec < 60) return 'just now';
  const deltaMin = Math.round(deltaSec / 60);
  if (deltaMin < 60) return `${deltaMin}m ago`;
  const deltaHr = Math.round(deltaMin / 60);
  if (deltaHr < 24) return `${deltaHr}h ago`;
  const deltaDay = Math.round(deltaHr / 24);
  if (deltaDay < 7) return `${deltaDay}d ago`;
  const deltaWk = Math.round(deltaDay / 7);
  if (deltaWk < 5) return `${deltaWk}w ago`;
  const deltaMo = Math.round(deltaDay / 30);
  if (deltaMo < 12) return `${deltaMo}mo ago`;
  const deltaYr = Math.round(deltaDay / 365);
  return `${deltaYr}y ago`;
}

export default function MemoriesScreen({ navigation }) {
  const { colors, isDarkMode } = useTheme();
  const { user } = useUser();

  const [memories, setMemories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [fetchError, setFetchError] = useState(null);
  const [tableMissing, setTableMissing] = useState(false);

  const [editingMemory, setEditingMemory] = useState(null); // row being edited
  const [editContent, setEditContent] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  const fetchMemories = useCallback(async () => {
    if (!user?.id) {
      // No user → empty list, done loading. Never crash the screen on auth edge.
      setMemories([]);
      setLoading(false);
      return;
    }
    try {
      const { data, error } = await supabase
        .from('agent_coach_memories')
        .select('id, category, content, salience, source, status, last_affirmed_at, created_at, updated_at')
        .eq('user_id', user.id)
        .eq('status', 'active')
        .order('salience', { ascending: false })
        .order('last_affirmed_at', { ascending: false })
        .limit(MEMORY_ACTIVE_CAP + 1); // +1 to detect overflow client-side (informational only)

      if (error) {
        // 42P01 = undefined_table (table missing). PGRST... = RLS / network.
        // Treat all of them as "table unavailable" — render empty-state, don't crash.
        console.warn('[MemoriesScreen] fetch error:', error);
        setFetchError(error.message || 'Could not load memories.');
        if (error.code === '42P01' || /relation.*does not exist/i.test(error.message || '')) {
          setTableMissing(true);
        }
        setMemories([]);
        return;
      }

      setFetchError(null);
      setTableMissing(false);
      setMemories(Array.isArray(data) ? data : []);
    } catch (err) {
      // Defensive: supabase JS sometimes throws rather than returning { error }.
      console.warn('[MemoriesScreen] fetch threw:', err);
      setFetchError(err?.message || 'Could not load memories.');
      setMemories([]);
    }
  }, [user?.id]);

  // Initial + on-focus load. T11 spec: "screen handles empty-state and 40-row state."
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        setLoading(true);
        await fetchMemories();
        if (!cancelled) setLoading(false);
      })();
      return () => { cancelled = true; };
    }, [fetchMemories]),
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchMemories();
    setRefreshing(false);
  }, [fetchMemories]);

  const beginEdit = (row) => {
    setEditingMemory(row);
    setEditContent(row.content || '');
  };

  const cancelEdit = () => {
    if (editSaving) return;
    setEditingMemory(null);
    setEditContent('');
  };

  const saveEdit = async () => {
    if (!editingMemory) return;
    const trimmed = editContent.trim();
    if (!trimmed) {
      Alert.alert('Empty memory', 'Memory content cannot be empty.');
      return;
    }
    if (trimmed.length > MAX_CONTENT_LEN) {
      Alert.alert('Too long', `Memory must be ${MAX_CONTENT_LEN} characters or fewer (currently ${trimmed.length}).`);
      return;
    }
    if (trimmed === (editingMemory.content || '').trim()) {
      // No-op — same content. Close without a write to avoid bumping last_affirmed_at needlessly.
      cancelEdit();
      return;
    }

    setEditSaving(true);
    try {
      // Ownership-checked update: both id AND user_id — RLS is the source of truth,
      // but the explicit .eq('user_id', ...) is belt-and-braces and helps us avoid
      // accidentally writing into another user's row if RLS is ever misconfigured.
      const { error } = await supabase
        .from('agent_coach_memories')
        .update({
          content: trimmed,
          source: 'user_edit',
          last_affirmed_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', editingMemory.id)
        .eq('user_id', user.id);

      if (error) {
        console.warn('[MemoriesScreen] update error:', error);
        Alert.alert('Update failed', error.message || 'Could not save this memory. Please try again.');
        return;
      }
      setEditingMemory(null);
      setEditContent('');
      await fetchMemories();
    } catch (err) {
      console.warn('[MemoriesScreen] update threw:', err);
      Alert.alert('Update failed', err?.message || 'Could not save this memory.');
    } finally {
      setEditSaving(false);
    }
  };

  const confirmDelete = (row) => {
    Alert.alert(
      'Delete memory?',
      `"${(row.content || '').slice(0, 80)}${(row.content || '').length > 80 ? '…' : ''}"\n\nThis will permanently remove this memory from your coach's view of you.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => doDelete(row),
        },
      ],
    );
  };

  const doDelete = async (row) => {
    if (!row?.id || !user?.id) return;
    setDeletingId(row.id);
    try {
      const { error } = await supabase
        .from('agent_coach_memories')
        .delete()
        .eq('id', row.id)
        .eq('user_id', user.id);

      if (error) {
        console.warn('[MemoriesScreen] delete error:', error);
        Alert.alert('Delete failed', error.message || 'Could not delete this memory.');
        return;
      }
      // Optimistic local removal; refetch on next focus will reconcile.
      setMemories((prev) => prev.filter((m) => m.id !== row.id));
    } catch (err) {
      console.warn('[MemoriesScreen] delete threw:', err);
      Alert.alert('Delete failed', err?.message || 'Could not delete this memory.');
    } finally {
      setDeletingId(null);
    }
  };

  const renderEmpty = () => (
    <View style={styles.emptyContainer}>
      <Ionicons name="bulb-outline" size={56} color={isDarkMode ? '#666666' : '#AAAAAA'} />
      <Text style={[styles.emptyTitle, { color: colors.text }]}>
        No memories yet
      </Text>
      <Text style={[styles.emptyBody, { color: isDarkMode ? '#AAAAAA' : '#666666' }]}>
        {tableMissing
          ? "Your coach's memory table isn't reachable right now. Once the backend is provisioned, your memories will appear here."
          : 'As you chat with your coach, it will pick up durable facts about your schedule, equipment, preferences, and history. They will show up here.'}
      </Text>
      {fetchError && !tableMissing && (
        <Text style={[styles.fetchErrorText, { color: isDarkMode ? '#FF8888' : '#D93025' }]}>
          {fetchError}
        </Text>
      )}
    </View>
  );

  const renderHeader = () => {
    const count = memories.length;
    const atCap = count >= MEMORY_ACTIVE_CAP;
    return (
      <View style={styles.headerCard}>
        <View style={styles.headerTopRow}>
          <Ionicons name="bulb" size={22} color="#D4AF37" style={{ marginRight: 8 }} />
          <Text style={[styles.headerTitle, { color: colors.text }]}>
            What your coach remembers
          </Text>
        </View>
        <Text style={[styles.headerSubtitle, { color: isDarkMode ? '#AAAAAA' : '#666666' }]}>
          Durable facts your coach has learned about you. Tap to edit, long-press to delete.
          {' '}
          <Text style={{ color: atCap ? '#D93025' : '#D4AF37', fontWeight: '700' }}>
            {count}/{MEMORY_ACTIVE_CAP}
          </Text>
        </Text>
        <Text style={[styles.headerNote, { color: isDarkMode ? '#777777' : '#888888' }]}>
          Edits set the source to "user_edit" and refresh the "last affirmed" timestamp — your coach will treat them as freshly stated.
        </Text>
      </View>
    );
  };

  const renderRow = (row) => {
    const cat = row.category || 'preference';
    const catLabel = CATEGORY_LABELS[cat] || cat;
    const salience = Number(row.salience) || 0;
    const isDeleting = deletingId === row.id;
    return (
      <TouchableOpacity
        key={row.id}
        activeOpacity={0.7}
        onPress={() => beginEdit(row)}
        onLongPress={() => confirmDelete(row)}
        disabled={isDeleting}
        style={[
          styles.rowCard,
          {
            backgroundColor: isDarkMode ? '#222222' : '#FFFFFF',
            borderColor: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)',
          },
        ]}
      >
        <View style={styles.rowHeader}>
          <View style={[styles.categoryChip, { borderColor: '#D4AF37' }]}>
            <Text style={styles.categoryChipText}>{catLabel}</Text>
          </View>
          <View style={styles.salienceRow}>
            {Array.from({ length: 5 }).map((_, i) => (
              <Ionicons
                key={i}
                name={i < salience ? 'star' : 'star-outline'}
                size={12}
                color={i < salience ? '#D4AF37' : isDarkMode ? '#444444' : '#CCCCCC'}
                style={{ marginRight: 1 }}
              />
            ))}
          </View>
        </View>
        <Text style={[styles.rowContent, { color: colors.text }]}>{row.content}</Text>
        <View style={styles.rowFooter}>
          <Text style={[styles.rowFooterText, { color: isDarkMode ? '#888888' : '#888888' }]}>
            {formatRelativeAgo(row.last_affirmed_at)}
            {row.source === 'user_edit' ? ' · edited' : ''}
          </Text>
          <View style={styles.rowActions}>
            <TouchableOpacity
              onPress={() => beginEdit(row)}
              style={styles.rowActionButton}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="create-outline" size={18} color="#D4AF37" />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => confirmDelete(row)}
              style={styles.rowActionButton}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="trash-outline" size={18} color={isDarkMode ? '#FF8888' : '#D93025'} />
            </TouchableOpacity>
          </View>
        </View>
        {isDeleting && (
          <View style={styles.deletingOverlay}>
            <ActivityIndicator size="small" color="#D4AF37" />
          </View>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Header bar — fixed at top with back button + title. */}
        <View style={[styles.topBar, { borderBottomColor: isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)' }]}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.backButton}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          >
            <Ionicons name="chevron-back" size={26} color={colors.text} />
          </TouchableOpacity>
          <Text style={[styles.topBarTitle, { color: colors.text }]}>Memories</Text>
          <View style={{ width: 36 }} />
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="#D4AF37"
              colors={['#D4AF37']}
            />
          }
        >
          {loading ? (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="large" color="#D4AF37" />
              <Text style={[styles.loadingText, { color: isDarkMode ? '#AAAAAA' : '#666666' }]}>
                Loading memories…
              </Text>
            </View>
          ) : (
            <>
              {renderHeader()}
              {memories.length === 0 ? renderEmpty() : memories.map(renderRow)}
              <View style={{ height: 24 }} />
            </>
          )}
        </ScrollView>

        {/* Edit modal */}
        <Modal
          visible={!!editingMemory}
          transparent
          animationType="fade"
          onRequestClose={cancelEdit}
        >
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, { backgroundColor: isDarkMode ? '#1A1A1A' : '#FFFFFF' }]}>
              <View style={styles.modalHeader}>
                <Text style={[styles.modalTitle, { color: colors.text }]}>Edit memory</Text>
                <TouchableOpacity onPress={cancelEdit} disabled={editSaving} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Ionicons name="close" size={24} color={colors.text} />
                </TouchableOpacity>
              </View>
              {editingMemory && (
                <>
                  <View style={[styles.modalCategoryChip, { borderColor: '#D4AF37' }]}>
                    <Text style={styles.categoryChipText}>
                      {CATEGORY_LABELS[editingMemory.category] || editingMemory.category || 'preference'}
                    </Text>
                  </View>
                  <TextInput
                    style={[
                      styles.modalInput,
                      {
                        color: colors.text,
                        borderColor: isDarkMode ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)',
                        backgroundColor: isDarkMode ? '#0E0E0E' : '#F7F7F7',
                      },
                    ]}
                    value={editContent}
                    onChangeText={setEditContent}
                    multiline
                    autoFocus
                    maxLength={MAX_CONTENT_LEN}
                    placeholder="What should your coach remember?"
                    placeholderTextColor={isDarkMode ? '#666666' : '#999999'}
                    editable={!editSaving}
                  />
                  <Text style={[styles.charCount, { color: editContent.length > MAX_CONTENT_LEN * 0.9 ? '#D93025' : isDarkMode ? '#888888' : '#666666' }]}>
                    {editContent.length}/{MAX_CONTENT_LEN}
                  </Text>
                  <Text style={[styles.modalNote, { color: isDarkMode ? '#AAAAAA' : '#666666' }]}>
                    Saving will mark this memory as "user_edit" and refresh its "last affirmed" timestamp.
                  </Text>
                  <View style={styles.modalButtonRow}>
                    <TouchableOpacity
                      onPress={cancelEdit}
                      disabled={editSaving}
                      style={[styles.modalButton, { borderColor: isDarkMode ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.12)' }]}
                    >
                      <Text style={[styles.modalButtonText, { color: colors.text }]}>Cancel</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={saveEdit}
                      disabled={editSaving}
                      style={[styles.modalButton, styles.modalButtonPrimary, editSaving && { opacity: 0.5 }]}
                    >
                      {editSaving ? (
                        <ActivityIndicator size="small" color="#1A1A1A" />
                      ) : (
                        <Text style={[styles.modalButtonText, { color: '#1A1A1A', fontWeight: '700' }]}>Save</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>
          </View>
        </Modal>
      </KeyboardAvoidingView>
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
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
  },
  loadingContainer: {
    paddingVertical: 60,
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
  },
  headerCard: {
    marginBottom: 16,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  headerSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 6,
  },
  headerNote: {
    fontSize: 12,
    lineHeight: 17,
    fontStyle: 'italic',
  },
  rowCard: {
    borderRadius: 14,
    borderWidth: 1,
    padding: 14,
    marginBottom: 10,
    overflow: 'hidden',
  },
  rowHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  categoryChip: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  categoryChipText: {
    color: '#D4AF37',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  salienceRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowContent: {
    fontSize: 15,
    lineHeight: 21,
    marginBottom: 8,
  },
  rowFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowFooterText: {
    fontSize: 12,
    flex: 1,
  },
  rowActions: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowActionButton: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  deletingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 48,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginTop: 16,
    marginBottom: 8,
  },
  emptyBody: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  fetchErrorText: {
    fontSize: 12,
    marginTop: 12,
    fontStyle: 'italic',
    textAlign: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    borderRadius: 18,
    padding: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  modalCategoryChip: {
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
    marginBottom: 12,
  },
  modalInput: {
    minHeight: 100,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    lineHeight: 20,
    textAlignVertical: 'top',
  },
  charCount: {
    fontSize: 11,
    textAlign: 'right',
    marginTop: 6,
    marginBottom: 8,
  },
  modalNote: {
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 16,
    fontStyle: 'italic',
  },
  modalButtonRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  modalButton: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 10,
    marginLeft: 8,
    minWidth: 90,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalButtonPrimary: {
    backgroundColor: '#D4AF37',
    borderColor: '#D4AF37',
  },
  modalButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
});