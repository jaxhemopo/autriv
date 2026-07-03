// Quick debug — run standalone
import { parseDedupeResponse } from "./memory_dedupe.ts";

const knownIds = ["id-a", "id-b", "id-c"];

// Test 1: passing string (correct usage — simulate model returning JSON text)
const r1 = parseDedupeResponse('{"same_as":"id-b"}', knownIds);
console.log("Test 1 (string input):", JSON.stringify(r1));

// Test 2: passing object (incorrect — simulating the test bug)
const r2 = parseDedupeResponse({ same_as: "id-b" }, knownIds);
console.log("Test 2 (object input):", JSON.stringify(r2));
