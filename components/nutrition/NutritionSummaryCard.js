import React, { memo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Svg, { Circle, Defs, LinearGradient as SvgLinearGradient, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';

const NutritionSummaryCard = ({
    today,
    nutritionGoals,
    selectedDate,
    goToPreviousDay,
    goToNextDay,
    isDarkMode,
    colors,
}) => {
    const isToday = selectedDate === new Date().toLocaleDateString('en-CA');

    return (
        <View style={styles.summaryCardContainer}>
            <LinearGradient
                colors={isDarkMode ? ['#333333', '#222222'] : ['#FFFFFF', '#FFFFFF']}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[
                    styles.cardGradient,
                    {
                        borderColor: isDarkMode ? 'rgba(255, 255, 255, 0.1)' : colors.border,
                        shadowColor: isDarkMode ? '#000' : '#000',
                        shadowOpacity: isDarkMode ? 0 : 0.05,
                    }
                ]}
            >
                {/* Date Header Inside Card */}
                <View style={styles.summaryCardHeader}>
                    <Text style={[styles.summaryCardHeaderText, { color: colors.text }]}>
                        {isToday ? 'Today' :
                            new Date(selectedDate).toLocaleDateString('en-US', {
                                weekday: 'short',
                                month: 'short',
                                day: 'numeric'
                            })}
                    </Text>
                    <View style={styles.summaryCardHeaderNav}>
                        <TouchableOpacity
                            style={styles.summaryCardNavButton}
                            onPress={goToPreviousDay}
                            accessibilityRole="button"
                            accessibilityLabel="Go to previous day"
                        >
                            <Ionicons name="chevron-back" size={18} color={colors.text} />
                        </TouchableOpacity>
                        <TouchableOpacity
                            style={styles.summaryCardNavButton}
                            onPress={goToNextDay}
                            disabled={selectedDate >= new Date().toLocaleDateString('en-CA')}
                            accessibilityRole="button"
                            accessibilityLabel="Go to next day"
                        >
                            <Ionicons
                                name="chevron-forward"
                                size={18}
                                color={selectedDate >= new Date().toLocaleDateString('en-CA') ? colors.textSecondary : colors.text}
                            />
                        </TouchableOpacity>
                    </View>
                </View>

                <View style={styles.summaryCardContent}>
                    {/* LEFT SIDE: Calorie Ring (40%) */}
                    <View style={styles.summaryCardLeft}>
                        <View style={styles.ringWrapperCompact}>
                            <View style={styles.ringGlowContainerCompact}>
                                <Svg width={140} height={140} style={styles.ringSvgCompact}>
                                    <Defs>
                                        <SvgLinearGradient id="goldGradient" x1="0%" y1="0%" x2="100%" y2="0%" gradientUnits="userSpaceOnUse">
                                            <Stop offset="0%" stopColor="#D4AF37" stopOpacity="1" />
                                            <Stop offset="100%" stopColor="#BF953F" stopOpacity="1" />
                                        </SvgLinearGradient>
                                    </Defs>

                                    {/* Background Track */}
                                    <Circle
                                        cx="70"
                                        cy="70"
                                        r="62"
                                        stroke={isDarkMode ? "#333333" : "#E5E5EA"}
                                        strokeWidth="10"
                                        fill="none"
                                        strokeLinecap="round"
                                    />

                                    {/* Progress Arc */}
                                    {(() => {
                                        const caloriePercent = (today.calories / (nutritionGoals.calories || 2000)) * 100;
                                        const isOver = caloriePercent > 100;
                                        const displayPercent = Math.min(caloriePercent, 100);
                                        const circumference = 2 * Math.PI * 62;
                                        const strokeDashoffset = isOver ? 0 : circumference - (displayPercent / 100) * circumference;
                                        const rotation = -90; // Start from top

                                        return (
                                            <Circle
                                                cx="70"
                                                cy="70"
                                                r="62"
                                                stroke={isOver ? "#FF4444" : "url(#goldGradient)"}
                                                strokeWidth="10"
                                                fill="none"
                                                strokeLinecap="round"
                                                strokeDasharray={circumference}
                                                strokeDashoffset={strokeDashoffset}
                                                transform={`rotate(${rotation} 70 70)`}
                                            />
                                        );
                                    })()}
                                </Svg>
                            </View>

                            {/* Center Text - Remaining Calories */}
                            <View style={styles.ringCenterTextCompact}>
                                {(() => {
                                    const remaining = Math.round((nutritionGoals.calories || 2000) - (today.calories || 0));
                                    const isOver = remaining < 0;
                                    return (
                                        <>
                                            <Text style={[
                                                styles.ringNumberCompact,
                                                styles.monospaceText,
                                                {
                                                    color: isOver ? '#FF4444' : colors.text,
                                                    fontWeight: isOver ? '800' : '700'
                                                }
                                            ]}>
                                                {isOver ? Math.abs(remaining) : remaining}
                                            </Text>
                                            <Text style={[
                                                styles.ringLabelCompact,
                                                {
                                                    color: isOver ? '#FF6666' : '#AAAAAA'
                                                }
                                            ]}>
                                                {isOver ? 'Over' : 'Remaining'}
                                            </Text>
                                            <Text style={[styles.ringGoalText, { color: '#666666' }]}>
                                                Goal: {Math.round(nutritionGoals.calories || 2000)} kcal
                                            </Text>
                                        </>
                                    );
                                })()}
                            </View>
                        </View>
                    </View>

                    {/* RIGHT SIDE: Macro Bars (60%) */}
                    <View style={styles.summaryCardRight}>
                        {/* Protein Bar */}
                        <View style={styles.macroBarCompact}>
                            <View style={styles.macroBarLabelRow}>
                                <Text style={[styles.macroBarLabel, { color: colors.text }]}>Protein</Text>
                                <Text style={[styles.macroBarValue, styles.monospaceText, { color: colors.primary }]}>
                                    {Math.round(today.protein || 0)} / {Math.round(nutritionGoals.protein || 150)}g
                                </Text>
                            </View>
                            <View style={styles.macroBarWrapperCompact}>
                                <View style={[styles.macroBarBackgroundCompact, { backgroundColor: isDarkMode ? '#333333' : '#E5E5EA' }]}>
                                    <View
                                        style={[
                                            styles.macroBarFillCompact,
                                            {
                                                width: `${Math.min((today.protein / (nutritionGoals.protein || 150)) * 100, 100)}%`,
                                            }
                                        ]}
                                    >
                                        <LinearGradient
                                            colors={isDarkMode ? ['#D4AF37', '#BF953F'] : ['#D4AF37', '#C9A227']}
                                            start={{ x: 0, y: 0 }}
                                            end={{ x: 1, y: 0 }}
                                            style={styles.macroBarGradientCompact}
                                        />
                                    </View>
                                </View>
                            </View>
                        </View>

                        {/* Carbs Bar */}
                        <View style={styles.macroBarCompact}>
                            <View style={styles.macroBarLabelRow}>
                                <Text style={[styles.macroBarLabel, { color: colors.text }]}>Carbs</Text>
                                <Text style={[styles.macroBarValue, styles.monospaceText, { color: isDarkMode ? '#D97706' : '#B45309' }]}>
                                    {Math.round(today.carbs || 0)} / {Math.round(nutritionGoals.carbs || 250)}g
                                </Text>
                            </View>
                            <View style={styles.macroBarWrapperCompact}>
                                <View style={[styles.macroBarBackgroundCompact, { backgroundColor: isDarkMode ? '#333333' : '#E5E5EA' }]}>
                                    <View
                                        style={[
                                            styles.macroBarFillCompact,
                                            {
                                                width: `${Math.min((today.carbs / (nutritionGoals.carbs || 250)) * 100, 100)}%`,
                                            }
                                        ]}
                                    >
                                        <LinearGradient
                                            colors={isDarkMode ? ['#D97706', '#B45309'] : ['#F59E0B', '#D97706']}
                                            start={{ x: 0, y: 0 }}
                                            end={{ x: 1, y: 0 }}
                                            style={styles.macroBarGradientCompact}
                                        />
                                    </View>
                                </View>
                            </View>
                        </View>

                        {/* Fat Bar */}
                        <View style={styles.macroBarCompact}>
                            <View style={styles.macroBarLabelRow}>
                                <Text style={[styles.macroBarLabel, { color: colors.text }]}>Fat</Text>
                                <Text style={[styles.macroBarValue, styles.monospaceText, { color: isDarkMode ? '#F87171' : '#DC2626' }]}>
                                    {Math.round(today.fat || 0)} / {Math.round(nutritionGoals.fat || 70)}g
                                </Text>
                            </View>
                            <View style={styles.macroBarWrapperCompact}>
                                <View style={[styles.macroBarBackgroundCompact, { backgroundColor: isDarkMode ? '#333333' : '#E5E5EA' }]}>
                                    <View
                                        style={[
                                            styles.macroBarFillCompact,
                                            {
                                                width: `${Math.min((today.fat / (nutritionGoals.fat || 70)) * 100, 100)}%`,
                                            }
                                        ]}
                                    >
                                        <LinearGradient
                                            colors={isDarkMode ? ['#F87171', '#EF4444'] : ['#DC2626', '#B91C1C']}
                                            start={{ x: 0, y: 0 }}
                                            end={{ x: 1, y: 0 }}
                                            style={styles.macroBarGradientCompact}
                                        />
                                    </View>
                                </View>
                            </View>
                        </View>
                    </View>
                </View>
            </LinearGradient>
        </View>
    );
};

const styles = StyleSheet.create({
    summaryCardContainer: {
        marginVertical: 12,
        borderRadius: 24,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.15,
        shadowRadius: 12,
        elevation: 8,
    },
    cardGradient: {
        borderRadius: 24,
        padding: 20,
        borderWidth: 1,
    },
    summaryCardHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 20,
    },
    summaryCardHeaderText: {
        fontSize: 22,
        fontWeight: '800',
        letterSpacing: 0.5,
    },
    summaryCardHeaderNav: {
        flexDirection: 'row',
        gap: 12,
    },
    summaryCardNavButton: {
        padding: 8,
        borderRadius: 12,
        backgroundColor: 'rgba(0,0,0,0.05)',
    },
    summaryCardContent: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 24,
    },
    summaryCardLeft: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    ringWrapperCompact: {
        width: 140,
        height: 140,
        alignItems: 'center',
        justifyContent: 'center',
    },
    ringGlowContainerCompact: {
        position: 'absolute',
        width: 140,
        height: 140,
        alignItems: 'center',
        justifyContent: 'center',
    },
    ringCenterTextCompact: {
        position: 'absolute',
        alignItems: 'center',
        justifyContent: 'center',
    },
    ringNumberCompact: {
        fontSize: 28,
        lineHeight: 34,
        includeFontPadding: false,
    },
    monospaceText: {
        fontVariant: ['tabular-nums'],
        letterSpacing: -0.5,
    },
    ringLabelCompact: {
        fontSize: 10,
        fontWeight: '600',
        marginTop: -2,
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    ringGoalText: {
        fontSize: 10,
        marginTop: 4,
        opacity: 0.8,
    },
    summaryCardRight: {
        flex: 1,
        justifyContent: 'center',
        gap: 16,
    },
    macroBarCompact: {
        width: '100%',
    },
    macroBarLabelRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginBottom: 6,
        alignItems: 'center',
    },
    macroBarLabel: {
        fontSize: 13,
        fontWeight: '600',
    },
    macroBarValue: {
        fontSize: 12,
        fontWeight: '700',
    },
    macroBarWrapperCompact: {
        height: 8,
        borderRadius: 4,
        overflow: 'hidden',
    },
    macroBarBackgroundCompact: {
        flex: 1,
        borderRadius: 4,
    },
    macroBarFillCompact: {
        height: '100%',
        borderRadius: 4,
        overflow: 'hidden',
    },
    macroBarGradientCompact: {
        flex: 1,
        borderRadius: 4,
    },
});

export default memo(NutritionSummaryCard);
