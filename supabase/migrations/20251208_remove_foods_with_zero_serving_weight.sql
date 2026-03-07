-- Remove foods where serving_weight_grams is 0 to prevent division by zero errors in analysis
DELETE FROM food_database 
WHERE serving_weight_grams = 0 OR serving_weight_grams IS NULL;
