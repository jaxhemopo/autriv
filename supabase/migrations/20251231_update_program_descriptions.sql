-- Update descriptions for the core programs
UPDATE workout_plans
SET description = 'The essential starting point for the Autriv journey. This program focuses on building a "hard and dense" foundation of strength and correcting muscle imbalances. It uses a high-frequency approach to prime your metabolism and set the stage for more advanced sculpting or athletic work.'
WHERE name = 'Anabolic';

UPDATE workout_plans
SET description = 'Once you have your foundation, move here to focus on symmetry and detail. This program is designed to build "full, round muscle bellies" and sharpen definition. It introduces "Focus Sessions" to target lagging areas and create a polished, granite-hard look.'
WHERE name = 'Aesthetic';

UPDATE workout_plans
SET description = 'For those who want their strength to move in the real world. This program shifts the focus to multi-planar movement and explosive power. It bridges the gap between looking strong and being truly athletic, increasing your "strength gas tank" and agility.'
WHERE name = 'Performance';
