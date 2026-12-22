// Free Ear: assessment workflow policy and summary. Not a second planner.
// Pure functions: no DOM, timers, persistence, scheduling, or musical assumptions.
const assessmentWorkflow = (() => {
    "use strict";

    const DEFAULT_LIMITS = Object.freeze({
        minimumSurveyObservations: 3,
        minimumFocusObservations: 6,
        minimumFocusMisses: 3,
        minimumSeparateMissedExercises: 2,
        minimumPlacementObservations: 6,
        minimumPlacementExercises: 2,
        minimumPlacementMisses: 2,
        minimumDistinctMissedSounds: 2,
        noEvidencePromptExercises: 3
    });

    function normalizeLimits(options = {}) {
        const limits = {...DEFAULT_LIMITS, ...options};
        for (const key of Object.keys(DEFAULT_LIMITS)) {
            if (!Number.isSafeInteger(limits[key]) || limits[key] < 1)
                throw new Error("Invalid assessment limit: " + key);
        }
        return Object.fromEntries(Object.keys(DEFAULT_LIMITS).map(k => [k, limits[k]]));
    }

    const stable = value => JSON.stringify(value, (_, v) =>
        v && typeof v === "object" && !Array.isArray(v)
            ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
    const equal = (a, b) => stable(a) === stable(b);

    // Restricted movement diagnostics or other non-baseline configurations
    // cannot establish a weakness under the ordinary training conditions.
    function comparable(config) {
        const {structureIds, inversionsByCategory, ...selection} = config.selection;
        return {...config, selection: {...selection, roots: [...selection.roots].sort((a,b) => a-b)}};
    }

    function heardTargets(result, base) {
        // Playback requests indicate an opportunity to listen, not proof that
        // audio was heard successfully. Reference-only playback is insufficient.
        return result.exercises.filter(exercise => exercise.playbackSettings.length === 1 &&
            equal(exercise.playbackSettings[0], base.playback)).map(exercise => ({
                exercise,
                targets: exercise.targets.filter(target => target.attempted &&
                    (target.playback.sequencePlaysBeforeFirstCorrect > 0 ||
                     target.playback.playsBeforeFirstCorrect > 0 ||
                     target.playback.arpeggiationsBeforeFirstCorrect > 0))
            }));
    }

    function observationRows(result, base) {
        if (!Array.isArray(result?.exercises))
            throw new Error("Assessment decisions require detailed session analysis.");
        const metric = base.voicing.mode === "expanded" ? "pitchClassContent" : "exactSound";
        const rows = [];
        for (const {exercise, targets} of heardTargets(result, base)) {
            const baseline = equal(comparable(exercise.conditions.configuration), comparable(base));
            for (const target of targets) {
                const first = target.firstAttempt;
                if (!target.attempted || target.choiceVariety[metric] !== true ||
                    typeof first?.dimensions[metric] !== "boolean") continue;
                // A complete answer is counted once, even when retried later.
                const measure = key => target.choiceVariety[key] === true &&
                    typeof first.dimensions[key] === "boolean" ? first.dimensions[key] : null;
                rows.push({
                    exerciseId: exercise.exerciseId,
                    categoryId: target.structure.categoryId,
                    structureId: target.structure.id,
                    inversion: target.expectedAnswer.inversion,
                    correct: first.correct,
                    sound: JSON.stringify(target.absoluteSteps),
                    shapeCorrect: measure(base.voicing.mode === "expanded" ? "relativePitchClassShape" : "definedStepShape"),
                    bassPlacementCorrect: measure("bassPlacement"),
                    pitchClassContentCorrect: measure("pitchClassContent"),
                    baseline
                });
            }
        }
        return rows;
    }

    // The shared planner remains the authority for qualification and for
    // choosing exercises. A placement recommendation is a lower-confidence
    // decision: the suggested contrast set is useful to practice now.
    function placementEvidence(plan, baseline, limits) {
        const focus = plan.focus;
        if (!focus) return null;
        // Tie the evidence to the actual contrast set the planner would use
        // for ordinary practice, not to unrelated material or diagnostic contexts.
        const ordinary = plan.entries.find(e => e.purpose !== "movement_reassessment");
        if (!ordinary) return null;
        const selection = ordinary.configuration.selection;
        const selectedIds = selection.structureIds;
        const inversionMenu = selection.inversionsByCategory[focus.categoryId] ?? [];
        const targets = baseline.filter(row => row.categoryId === focus.categoryId &&
            selectedIds.includes(row.structureId) && inversionMenu.includes(row.inversion));
        const misses = targets.filter(row => !row.correct);
        const exercises = new Set(targets.map(row => row.exerciseId)).size;
        const distinctMissedSounds = new Set(misses.map(row => row.sound)).size;
        const accuracy = targets.length ? (targets.length - misses.length) / targets.length : null;
        // A high score with a couple of incidental mistakes is not necessarily
        // a placement boundary. Use the shared accuracy policy rather than a
        // new independent definition of musical proficiency.
        if (targets.length < limits.minimumPlacementObservations ||
            exercises < limits.minimumPlacementExercises ||
            misses.length < limits.minimumPlacementMisses ||
            distinctMissedSounds < limits.minimumDistinctMissedSounds ||
            accuracy >= plan.policy.minimumAccuracy) return null;
        const signals = [
            {id:"pitch_placement", label:"Pitch placement", rows:misses.filter(r =>
                r.bassPlacementCorrect === false && r.shapeCorrect !== false)},
            {id:"structure_shape", label:"Structure shape", rows:misses.filter(r =>
                r.shapeCorrect === false)},
            {id:"pitch_class_content", label:"Pitch-class content", rows:misses.filter(r =>
                r.pitchClassContentCorrect === false && r.shapeCorrect === null &&
                r.bassPlacementCorrect !== false)}
        ].map(signal => ({
            id: signal.id, label: signal.label,
            missedTargets: signal.rows.length,
            distinctSounds: new Set(signal.rows.map(r => r.sound)).size
        })).filter(signal => signal.missedTargets >= limits.minimumPlacementMisses &&
            signal.distinctSounds >= limits.minimumDistinctMissedSounds)
            .sort((a,b) => b.missedTargets-a.missedTargets);
        return {
            categoryId: focus.categoryId,
            structureIds: [...new Set(targets.map(r => r.structureId))],
            observations: targets.length, exercises,
            firstAttemptCorrect: targets.length - misses.length, misses: misses.length,
            accuracy, distinctMissedSounds,
            signals,
            // Mixed errors justify further practice of the contrast set, not
            // a specific unmeasured perceptual deficit.
            primarySignal: signals[0]?.id ?? "mixed_recognition"
        };
    }

    function evaluate({plan, result, base, elapsedMs = 0, limits: options = {}}) {
        const limits = normalizeLimits(options);
        if (!plan || !Array.isArray(plan.progress))
            throw new Error("Assessment requires the shared planner result.");
        const rows = observationRows(result, base);
        const baseline = rows.filter(r => r.baseline);
        const focus = plan.focus;
        const weakInversions = (focus?.inversions ?? []).filter(i => i.status === "needs_practice");
        const confirmations = weakInversions.map(inversion => {
            const targets = baseline.filter(r => r.categoryId === focus.categoryId &&
                r.structureId === focus.structureId && r.inversion === inversion.inversion);
            const misses = targets.filter(r => !r.correct);
            return {
                categoryId: focus.categoryId,
                structureId: focus.structureId,
                inversion: inversion.inversion,
                observations: targets.length,
                misses: misses.length,
                missedExercises: new Set(misses.map(r => r.exerciseId)).size
            };
        });
        const confirmation = confirmations.find(c =>
            c.observations >= limits.minimumFocusObservations &&
            c.misses >= limits.minimumFocusMisses &&
            c.missedExercises >= limits.minimumSeparateMissedExercises);
        const evidence = placementEvidence(plan, baseline, limits);
        let reason = "continue";
        if (!plan.entries.length)
            reason = "no_feasible_exercise";
        else if (plan.goalSurveyed && baseline.length >= limits.minimumSurveyObservations)
            reason = "surveyed";
        else if (focus?.status === "needs_practice" && confirmation)
            reason = "confirmed_focus";
        else if (evidence)
            reason = "actionable_focus";
        // Time spent, replay count, and number of exercises NEVER determine
        // whether an assessment ends. If there's no evidence, invite the user
        // to listen/answer or finish voluntarily; don't create a false result.
        const recent = result.exercises.slice(-limits.noEvidencePromptExercises);
        const observedIds = new Set(rows.map(row => row.exerciseId));
        const noRecentEvidence = recent.length === limits.noEvidencePromptExercises &&
            recent.every(exercise => !observedIds.has(exercise.exerciseId));
        return {
            reason,
            stop: reason !== "continue",
            consensus: ["surveyed", "confirmed_focus", "actionable_focus"].includes(reason),
            usableObservations: rows.length,
            baselineObservations: baseline.length,
            confirmation: confirmation ?? null,
            placementEvidence: evidence,
            noRecentEvidence,
            exercises: result.summary.exercisesGenerated,
            elapsedMs,
            limits
        };
    }

    // A survey samples categories in explicit stage order. Its finite coverage
    // is defined by the goal/library, not by a clock or a fixed attempt budget.
    // Probe selection is workflow policy; the shared planner builds all
    // actual configurations and checks feasibility.
    function nextProbe({library, goal={}, steps=[], result=null, base, policy}) {
        const categories=[...library.categories].sort((a,b)=>a.stage-b.stage)
            .filter(c=>!goal.categoryIds||goal.categoryIds.includes(c.id))
            .filter(c=>!goal.structureIds||c.structures.some(s=>goal.structureIds.includes(s.id)));
        const tried=(type,id)=>steps.some(s=>s.probe?.type===type&&(!id||s.probe.categoryId===id));
        const category=categories.find(c=>!tried("category_survey",c.id));
        if(category)return {type:"category_survey",categoryId:category.id};
        if(!result)return null;
        const heard=heardTargets(result,base);
        const rows=observationRows(result,base);
        if(!rows.length)return null; // don't ask for ever more evidence after a wholly skipped survey
        const rootRows=heard.filter(({exercise})=>{
            const c=exercise.conditions.configuration;
            return c.selection.structureIds.length===1&&c.selection.roots.length>1&&
                Object.values(c.selection.inversionsByCategory).flat().every(i=>i===0)&&c.relationships.root!=="same";
        }).flatMap(x=>x.targets).filter(t=>t.choiceVariety.bassPlacement===true&&
            typeof t.firstAttempt?.dimensions.bassPlacement==="boolean");
        const rootCorrect=rootRows.filter(t=>t.firstAttempt.dimensions.bassPlacement).length;
        // Isolate root placement when the running survey has not yet shown
        // a sufficiently clear strong sample under a fixed structure.
        if(!tried("root_movement")&&(rootRows.length<policy.fastTrackAttempts||
            rootCorrect/rootRows.length<policy.minimumAccuracy))return {type:"root_movement"};
        if(!tried("inversion_recognition"))return {type:"inversion_recognition"};
        // When shape misses occurred, isolate one of the most advanced sampled
        // weak categories so movement mistakes cannot masquerade as shape
        // difficulty. A single uncertain sample is only a practice signal.
        if(!tried("harmonic_recognition")){
            const weak=[...categories].reverse().find(c=>{
                const shape=rows.filter(r=>r.categoryId===c.id&&r.shapeCorrect!==null);
                return shape.length>0&&shape.some(r=>r.shapeCorrect===false)&&
                    shape.filter(r=>r.shapeCorrect).length/shape.length<policy.minimumAccuracy;
            });
            if(weak)return {type:"harmonic_recognition",categoryId:weak.id};
        }
        return null;
    }

    function evaluateSurvey({plan,result,base,library,steps,elapsedMs=0,limits:options={}}) {
        const limits=normalizeLimits(options);
        const rows=observationRows(result,base);
        const survey=steps.filter(s=>s.probe?.type==="category_survey").map(s=>({
            categoryId:s.probe.categoryId, available:!s.unavailable,
            observations:rows.filter(r=>r.exerciseId===s.exerciseId&&r.categoryId===s.probe.categoryId).length
        }));
        const probes=steps.filter(s=>s.probe?.type!=="category_survey").map(s=>({
            type:s.probe.type, categoryId:s.probe.categoryId??null, available:!s.unavailable,
            observations:rows.filter(r=>r.exerciseId===s.exerciseId).length
        }));
        const next=nextProbe({library,goal:plan.goal,steps,result,base,policy:plan.policy});
        const completedSurvey=!next;
        const evidence=rows.length>=limits.minimumSurveyObservations;
        const coverage=survey.filter(s=>s.available);
        const consensus=completedSurvey&&evidence&&coverage.length>0&&coverage.every(s=>s.observations>0)&&
            probes.filter(p=>p.available).every(p=>p.observations>0)&&plan.entries.length>0;
        const recent=result.exercises.slice(-limits.noEvidencePromptExercises);
        const observedIds=new Set(rows.map(r=>r.exerciseId));
        const noRecentEvidence=recent.length===limits.noEvidencePromptExercises&&recent.every(e=>!observedIds.has(e.exerciseId));
        return {reason:!completedSurvey?"continue":consensus?"placement_ready":"survey_partial",
            stop:completedSurvey,consensus,usableObservations:rows.length,
            baselineObservations:rows.filter(r=>r.baseline).length,
            survey,probes,noRecentEvidence,placementEvidence:null,elapsedMs,limits,
            exercises:result.summary.exercisesGenerated};
    }

    const LABELS = {
        placement_ready: "The library survey and indicated follow-up probes provide a starting point for independent training tracks. Findings are provisional, not mastery certification.",
        survey_partial: "The survey has ended with limited or missing evidence. Any suggested training is provisional; skipped or unavailable material stays unassessed.",
        surveyed: "The selected structural stages have been surveyed. Provisional results still need confirmation.",
        confirmed_focus: "Repeated difficulty identified a useful starting point for development. Later material may remain unassessed.",
        actionable_focus: "Enough evidence for an initial training recommendation. This is a provisional practice focus, not a final proficiency judgment.",
        manual: "Assessment ended early. These are partial placement results.",
        no_feasible_exercise: "No further feasible assessment exercise was found. These are partial placement results.",
        generation_failed: "Assessment stopped before the next exercise could be generated. These are partial placement results.",
        continue: "Assessment is still collecting evidence."
    };

    function classify(task) {
        if (task.status === "blocked") return "blocked";
        if (["qualified", "provisional", "needs_practice"].includes(task.status)) return task.status;
        return task.inversions.some(i => i.attemptedEvents > 0) ? "limited" : "unassessed";
    }

    function structureName(library, task) {
        const category = library.categories.find(c => c.id === task.categoryId);
        return category?.structures.find(s => s.id === task.structureId)?.name ?? task.structureId;
    }

    function summary({plan, developmentPlan, result, decision, library, tuning, base}) {
        const counts = () => ({qualified: 0, provisional: 0, needs_practice: 0,
            limited: 0, unassessed: 0, blocked: 0});
        const categories = [...library.categories].sort((a, b) => a.stage - b.stage)
            .map(category => {
                const tasks = plan.progress.filter(t => t.categoryId === category.id);
                const coverage = counts();
                for (const task of tasks) coverage[classify(task)]++;
                return {categoryId: category.id, name: category.name, coverage};
            }).filter(c => Object.values(c.coverage).some(n => n > 0));

        const list = states => plan.progress.filter(t => states.includes(classify(t))).map(t => ({
            categoryId: t.categoryId,
            category: library.categories.find(c => c.id === t.categoryId)?.name ?? t.categoryId,
            structureId: t.structureId,
            structure: structureName(library, t),
            status: classify(t),
            inversions: t.inversions.map(i => ({
                inversion: i.inversion, status: i.status,
                observations: i.placementSamples, accuracy: i.firstAttemptAccuracy
            }))
        }));

        // Report observed acoustic dimensions rather than canonical answer
        // differences, which can be ambiguous for equivalent interpretations.
        // These are current-session descriptive metrics, not extra mastery tests.
        const dimensions = [
            ["definedStepShape", "Structure shape"],
            ["bassPlacement", "Bass pitch placement"],
            ["pitchClassContent", "Pitch-class content"]
        ];
        const measuredTargets = heardTargets(result, base).flatMap(x => x.targets);
        const observations = dimensions.map(([key, label]) => {
            const measurable = measuredTargets.filter(t => t.choiceVariety[key] === true &&
                typeof t.firstAttempt?.dimensions[key] === "boolean");
            return {key, label, measured: measurable.length,
                correct: measurable.filter(t => t.firstAttempt.dimensions[key]).length};
        }).filter(d => d.measured > 0);

        const placement = decision.placementEvidence;
        const placementFocus = placement ? {
            ...placement,
            category: library.categories.find(c => c.id === placement.categoryId)?.name ?? placement.categoryId,
            structures: placement.structureIds.map(id => structureName(library, {
                categoryId: placement.categoryId, structureId: id
            }))
        } : null;
        const focus = developmentPlan?.focus;
        const recommendation = focus ? {
            categoryId: focus.categoryId,
            category: library.categories.find(c => c.id === focus.categoryId)?.name ?? focus.categoryId,
            structure: structureName(library, focus), status: classify(focus),
            exercises: (developmentPlan.entries ?? []).map(entry => ({
                purpose: entry.purpose, reason: entry.reason, repetitions: entry.repetitions,
                events: entry.configuration.events,
                structures: entry.configuration.selection.structureIds.map(id =>
                    library.categories.flatMap(c => c.structures).find(s => s.id === id)?.name ?? id),
                bassMovement: entry.purpose === "movement_reassessment"
                    ? {...entry.configuration.movement.bass} : null
            })),
            warnings: developmentPlan.warnings ?? []
        } : null;

        return {
            schemaVersion: 1,
            tuning: {id: tuning.id, name: tuning.name},
            library: {id: library.id, name: library.name},
            reason: decision.reason, consensus: decision.consensus,
            explanation: LABELS[decision.reason] ?? LABELS.manual,
            session: {
                exercises: result.summary.exercisesGenerated,
                attempted: result.summary.attemptedEvents,
                firstAttemptAccuracy: result.summary.firstAttemptAccuracy,
                informative: decision.usableObservations
            },
            // The coverage is from the combined matching profile, not the
            // current session alone; conditions outside it remain unknown.
            categories,
            strengths: list(["qualified", "provisional"]),
            priorities: list(["needs_practice"]),
            observations,
            placementFocus,
            scope: {
                inversionGoal: plan.goal.inversionsByCategory ?? null,
                defaultRootPosition: !plan.goal.inversionsByCategory && !plan.tracks,
                surveyRootPosition: !!plan.tracks,
                playback: {...base.playback},
                endpoints: {...base.selection.endpoints},
                voicing: {...base.voicing}
            },
            recommendation,
            tracks: developmentPlan?.tracks ?? plan.tracks ?? null,
            survey: decision.survey ?? null,
            probes: decision.probes ?? null
        };
    }

    return Object.freeze({defaultLimits: DEFAULT_LIMITS, evaluate, summary, nextProbe, evaluateSurvey});
})();
if (typeof module !== "undefined" && module.exports) module.exports = assessmentWorkflow;
