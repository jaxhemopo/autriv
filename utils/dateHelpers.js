/**
 * Utilities for handling timezone-aware date operations.
 * 
 * The app stores dates in the DB as ISO strings (UTC).
 * However, we want to query and display data based on the USER'S LOCAL DAY.
 * 
 * Example:
 * User in JST (UTC+9).
 * "Today" is 2025-12-11.
 * Local Start: 2025-12-11 00:00:00 JST
 * UTC Start:   2025-12-10 15:00:00 UTC
 * 
 * Local End:   2025-12-11 23:59:59.999 JST
 * UTC End:     2025-12-11 14:59:59.999 UTC
 * 
 * If we just query `created_at >= '2025-12-11T00:00:00Z'`, we miss the period between 15:00 previous day and 00:00 UTC.
 */

/**
 * Returns the UTC ISO string corresponding to the START of the given local date (00:00:00).
 * @param {Date|string} dateObj - Date object or date string (YYYY-MM-DD or ISO)
 * @returns {string} UTC ISO string
 */
export const getLocalStartOfDayInUTC = (dateObj) => {
    const d = new Date(dateObj);
    // Reset to start of day in LOCAL time
    d.setHours(0, 0, 0, 0);
    // Return the corresponding UTC time
    return d.toISOString();
};

/**
 * Returns the UTC ISO string corresponding to the END of the given local date (23:59:59.999).
 * @param {Date|string} dateObj - Date object or date string (YYYY-MM-DD or ISO)
 * @returns {string} UTC ISO string
 */
export const getLocalEndOfDayInUTC = (dateObj) => {
    const d = new Date(dateObj);
    // Reset to end of day in LOCAL time
    d.setHours(23, 59, 59, 999);
    // Return the corresponding UTC time
    return d.toISOString();
};

/**
 * Converts a UTC ISO string to a local YYYY-MM-DD string.
 * This ensures that a timestamp like "2025-12-10T23:00:00Z" (which is 8AM JST next day)
 * correctly maps to "2025-12-11".
 * @param {string} isoString - UTC ISO string from DB
 * @returns {string} YYYY-MM-DD string in local time
 */
export const toLocalDateString = (isoString) => {
    if (!isoString) return new Date().toLocaleDateString('en-CA');
    const d = new Date(isoString);
    // toLocaleDateString('en-CA') returns YYYY-MM-DD in local timezone
    return d.toLocaleDateString('en-CA');
};

/**
 * Gets "today" in YYYY-MM-DD local format.
 * @returns {string} YYYY-MM-DD
 */
export const getTodayDateString = () => {
    return new Date().toLocaleDateString('en-CA');
};
