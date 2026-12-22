// Free Ear: compact, bounded evidence profile. No persistence or planning rules.
const proficiency = (() => {
    "use strict";
    const VERSION = 1;
    const POLICY = Object.freeze({ batchesPerCondition: 3, conditionsPerScope: 128, scopes: 32 });
    const GROUPS = ["byStructure", "byInversion", "byRoot", "byBassMovement", "byStructureTransition"];
    // Store only necessary counts, not percentages or raw answers/actions.
    const METRICS = ["pitchCount", "relativePitchClassShape", "pitchClassContent",
        "bassPitchClass", "definedStepShape", "definedAcousticShape", "bassPlacement", "exactSound"];
    const COUNTS = ["targetEvents", "attemptedEvents", "firstAttemptCorrectEvents", "resolvedEvents",
        "incorrectAttempts", "changedIncorrectBeforeFirstCorrect"];
    const copy = v => JSON.parse(JSON.stringify(v));
    const stable = v => JSON.stringify(v, (_, x) => x && typeof x === "object" && !Array.isArray(x)
        ? Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])) : x);
    const time = s => typeof s === "string" && Number.isFinite(Date.parse(s)) ? Date.parse(s) : null;
    const count = n => { if (!Number.isSafeInteger(n) || n < 0) throw new Error("Invalid analysis counter."); return n; };
    const metricKeys = ["measured", "correct", "variedChoicesMeasured", "variedChoicesCorrect"];
    // The sound-defining tuning data, not cosmetic names or stage annotations.
    function scope(tuning, library, engineVersion = null) {
        return {
            tuning: {
                id: tuning.id, type: tuning.type ?? "equal", divisions: tuning.divisions,
                frequencyMultiplier: tuning.frequencyMultiplier, reference: copy(tuning.reference),
                pitches: [...tuning.pitches].sort((a,b)=>a.step-b.step).map(p =>
                    ({step:p.step,...(tuning.type==="explicit"?{cents:p.cents}:{})}))
            },
            library: { id: library.id, version: library.version ?? null },
            engineVersion: engineVersion ?? null
        };
    }
    function policyWith(input = {}) {
        const p = {...POLICY,...input};
        for (const k of Object.keys(POLICY)) if (!Number.isSafeInteger(p[k]) || p[k]<1)
            throw new Error("Invalid retention limit: "+k);
        return Object.fromEntries(Object.keys(POLICY).map(k=>[k,p[k]]));
    }
    function create(retention = {}) {
        return {schemaVersion:VERSION, profileVersion:"1.0.0", retention:policyWith(retention),
            lastExerciseGeneratedAt:null, scopes:[], evictedConditions:0, evictedScopes:0};
    }
    function compactStats(row) {
        const stats = Object.fromEntries(COUNTS.map(k=>[k,count(row[k])]));
        if (stats.firstAttemptCorrectEvents>stats.attemptedEvents || stats.attemptedEvents>stats.targetEvents ||
            stats.resolvedEvents>stats.attemptedEvents) throw new Error("Inconsistent analysis counts.");
        stats.dimensions = {};
        for (const m of METRICS) {
            const src=row.firstAttemptDimensions?.[m];
            if (!src) continue;
            const d=Object.fromEntries(metricKeys.map(k=>[k,count(src[k])]));
            if (d.correct>d.measured || d.variedChoicesCorrect>d.variedChoicesMeasured ||
                d.variedChoicesMeasured>d.measured || d.measured>stats.attemptedEvents ||
                d.variedChoicesCorrect>d.correct) throw new Error("Inconsistent dimension counts.");
            stats.dimensions[m]=d;
        }
        return stats;
    }
    function groupKey(name,row) {
        switch(name) {
            case "byStructure": return {categoryId:row.categoryId,structureId:row.structureId,intervals:row.intervals};
            case "byInversion": return {categoryId:row.categoryId,structureId:row.structureId,intervals:row.intervals,inversion:row.inversion};
            case "byRoot": return {rootStep:row.rootStep};
            case "byBassMovement": return {steps:row.steps};
            case "byStructureTransition": return {from:row.from,to:row.to};
            default: throw new Error("Unknown profile group.");
        }
    }
    function compactBatch(c,source) {
        const data = {observedAt:c.lastCheckedAt ?? source.lastExerciseGeneratedAt,
            sourceSessionCount:source.sessionIds.length, summary:compactStats(c.summary)};
        for (const group of GROUPS) data[group]=(c[group]??[])
            .filter(r=>r.attemptedEvents>0)
            .map(r=>({...groupKey(group,r),...compactStats(r),
                ...(group==="byBassMovement" && r.signedCents?{signedCents:copy(r.signedCents)}:{})}));
        return data;
    }
    function context(c) {
        return {configuration:copy(c.configuration),range:copy(c.range),
            definitions:copy(c.library.selectedDefinitions),
            observedPlaybackSettings:copy(c.observedPlaybackSettings??[])};
    }
    function newest(records,key) {
        return records.sort((a,b)=>(time(b[key])??-Infinity)-(time(a[key])??-Infinity));
    }
    // Input: one NONOVERLAPPING, finalized analysis batch (full or compact).
    // The generation watermark rejects re-ingestion and older/overlapping batches
    // without retaining an ever-growing ledger of session IDs.
    function update(previous, result) {
        const state=previous===null || previous===undefined ? create() : copy(previous);
        if (state.schemaVersion!==VERSION || !Array.isArray(state.scopes)) throw new Error("Invalid proficiency profile.");
        const limits=policyWith(state.retention);
        if (result?.schemaVersion!==1 || !Array.isArray(result.conditions) ||
            !Array.isArray(result.source?.sessionIds) ||
            new Set(result.source.sessionIds).size!==result.source.sessionIds.length)
            throw new Error("Expected analysis schema version 1.");
        if (!result.conditions.length) return state;
        const first=time(result.source.firstExerciseGeneratedAt), last=time(result.source.lastExerciseGeneratedAt);
        const watermark=time(state.lastExerciseGeneratedAt);
        if (first===null || last===null || first>last) throw new Error("Analysis generation window is missing or invalid.");
        if (watermark!==null && first<=watermark)
            throw new Error("Overlapping or older analysis batch. Use new exercises/sessions, or recompute an interim profile from the pre-session profile.");
        for (const c of result.conditions) {
            // Listening-only or abandoned without attempts: no new proficiency evidence.
            if (!count(c.summary.attemptedEvents)) continue;
            if (!Array.isArray(c.library?.selectedDefinitions)) throw new Error("Missing analysis structure definitions.");
            const identity=scope(c.tuning,c.library,c.engineVersion);
            let bucket=state.scopes.find(s=>stable(s.identity)===stable(identity));
            if (!bucket) {bucket={identity,lastObservedAt:null,conditions:[]};state.scopes.push(bucket);}
            const key=context(c);
            let condition=bucket.conditions.find(k=>stable(k.context)===stable(key));
            if (!condition) {condition={context:key,lastObservedAt:null,batches:[]};bucket.conditions.push(condition);}
            const batch=compactBatch(c,result.source);
            if (time(batch.observedAt)===null) throw new Error("Invalid assessment date.");
            condition.batches.push(batch);
            newest(condition.batches,"observedAt");
            condition.batches=condition.batches.slice(0,limits.batchesPerCondition);
            condition.lastObservedAt=condition.batches[0].observedAt;
            newest(bucket.conditions,"lastObservedAt");
            const excess=Math.max(0,bucket.conditions.length-limits.conditionsPerScope);
            state.evictedConditions+=excess;
            bucket.conditions=bucket.conditions.slice(0,limits.conditionsPerScope);
            bucket.lastObservedAt=bucket.conditions[0]?.lastObservedAt??null;
        }
        newest(state.scopes,"lastObservedAt");
        const removed=Math.max(0,state.scopes.length-limits.scopes);
        state.evictedScopes+=removed;
        state.scopes=state.scopes.slice(0,limits.scopes);
        state.lastExerciseGeneratedAt=result.source.lastExerciseGeneratedAt;
        return state;
    }

    // Aggregate independent first-attempt counts; never average percentages.
    function combine(rows) {
        const out=Object.fromEntries(COUNTS.map(k=>[k,0]));
        out.dimensions={};
        for(const row of rows) {
            for(const k of COUNTS) out[k]+=count(row[k]);
            for(const [name,d] of Object.entries(row.dimensions??{})) {
                const existing=out.dimensions[name]??={measured:0,correct:0,variedChoicesMeasured:0,variedChoicesCorrect:0};
                for(const k of metricKeys) existing[k]+=count(d[k]);
            }
        }
        return out;
    }
    return Object.freeze({create,update,scope,combine});
})();
if(typeof module!=="undefined" && module.exports) module.exports=proficiency;
