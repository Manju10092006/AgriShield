/* Optional configured AI advisory, page-local cache; no provider fallback. */
(function () {
    'use strict';
    const AI_BASE = window.resolveAgriShieldAiBase?.() || null;
    const memoryCache = new Map();
    const pendingRequests = new Map();
    const text = value => typeof value === 'string' ? value.trim() : '';
    const list = value => Array.isArray(value)
        ? value.filter(item => typeof item === 'string').map(text).filter(Boolean)
        : text(value).split(/(?:\d+\.\s+|[-•]\s+|\n)/).map(text).filter(Boolean);

    function makeCacheKey(crop, disease, confidence, language) {
        return JSON.stringify([AI_BASE, crop, disease, confidence ?? null, language || 'English']);
    }

    async function getAdvisory(crop, disease, confidence, region, language) {
        if (!AI_BASE) throw new Error('Optional AI service not configured.');
        language = language || 'English';
        const key = makeCacheKey(crop, disease, confidence, language);
        if (memoryCache.has(key)) return memoryCache.get(key);
        if (pendingRequests.has(key)) return pendingRequests.get(key);
        const promise = fetchAdvisory(crop, disease, confidence, language, key);
        pendingRequests.set(key, promise);
        try { return await promise; }
        finally { pendingRequests.delete(key); }
    }

    async function fetchAdvisory(crop, disease, confidence, language, key) {
        const response = await fetch(AI_BASE + '/advisory', {
            method: 'POST', credentials: 'omit', cache: 'no-store', redirect: 'error',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                plant: crop, disease, confidence: typeof confidence === 'number' ? confidence.toFixed(1) + '%' : confidence,
                language
            })
        });
        if (!response.ok) throw new Error('Configured AI advisory unavailable.');
        const result = await response.json();
        if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Invalid AI advisory.');
        const advisory = {
            crop, disease, confidence,
            organicTreatment: list(result.organic), chemicalTreatment: list(result.chemical),
            fertilizerRecommendation: text(result.fertilizer),
            preventionTips: list(result.prevention),
            recoveryTimeline: text(result.recovery),
            severity: 'Not assessed', immediate: text(result.immediate),
            advisoryMarkdown: text(result.advisory_markdown),
            generatedAt: new Date().toISOString(), source: 'configured-ai', cacheKey: key
        };
        if (!advisory.advisoryMarkdown && !advisory.immediate &&
            !advisory.organicTreatment.length && !advisory.chemicalTreatment.length &&
            !advisory.preventionTips.length && !advisory.fertilizerRecommendation) {
            throw new Error('Configured AI returned no usable advisory.');
        }
        // Do not read or write legacy persisted advisory content. Keep a bounded
        // page-local cache scoped to the provider, exact candidate, score and language.
        if (memoryCache.size >= 32) memoryCache.delete(memoryCache.keys().next().value);
        memoryCache.set(key, advisory);
        return advisory;
    }

    function clearAdvisoryCache(crop, disease) {
        if (crop && disease) {
            for (const key of memoryCache.keys()) {
                const [, cachedCrop, cachedDisease] = JSON.parse(key);
                if (cachedCrop === crop && cachedDisease === disease) memoryCache.delete(key);
            }
        } else memoryCache.clear();
    }

    function getCacheStats() {
        return { memoryEntries: memoryCache.size, localStorageEntries: 0, pendingRequests: pendingRequests.size };
    }

    window.GeminiAdvisory = { getAdvisory, clearAdvisoryCache, getCacheStats, makeCacheKey };
})();
