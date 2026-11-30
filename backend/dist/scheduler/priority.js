"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.calculatePriorityScore = calculatePriorityScore;
exports.classifyPriority = classifyPriority;
exports.compareRequestsForScheduling = compareRequestsForScheduling;
function calculatePriorityScore(urgencyScore, agentImportanceScore, urgencyWeight = 0.6, importanceWeight = 0.4) {
    const score = urgencyWeight * urgencyScore + importanceWeight * agentImportanceScore;
    return Number(Math.max(0, Math.min(100, score)).toFixed(4));
}
function classifyPriority(priorityScore) {
    if (priorityScore >= 70)
        return 'High';
    if (priorityScore >= 40)
        return 'Medium';
    return 'Low';
}
const PRIORITY_RANK = {
    High: 3,
    Medium: 2,
    Low: 1,
};
/**
 * Sorts requests by:
 * 1. Priority tier (High > Medium > Low)
 * 2. Priority score descending
 * 3. FIFO tie-breaker (queued_at ascending, then timestamp ascending, then id ascending)
 */
function compareRequestsForScheduling(a, b) {
    const tierDiff = PRIORITY_RANK[b.assigned_priority] - PRIORITY_RANK[a.assigned_priority];
    if (tierDiff !== 0)
        return tierDiff;
    const scoreDiff = b.priority_score - a.priority_score;
    if (Math.abs(scoreDiff) > 1e-9)
        return scoreDiff;
    if (a.queued_at !== b.queued_at)
        return a.queued_at - b.queued_at;
    if (a.timestamp !== b.timestamp)
        return a.timestamp - b.timestamp;
    return a.id.localeCompare(b.id);
}
