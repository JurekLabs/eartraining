// Free Ear: environment-independent analysis of schema-v1 reporting snapshots.
// Uses the musical engine rather than maintaining a second pitch/inversion implementation.
// No browser state, clock, network, persistence, user model, or planning policy.
const analysis = ((musicalEngine) => {
    "use strict";

    const VERSION = 1;
    const fields = ["rootStep", "register", "category", "structure", "inversion"];
    const dimensions = [
        "pitchCount", "relativePitchClassShape", "pitchClassContent",
        "bassPitchClass", "definedStepShape", "definedAcousticShape",
        "bassPlacement", "exactSound"
    ];
    const playTypes = new Set(["event_played", "event_arpeggiated", "sequence_played"]);
    const copy = value => JSON.parse(JSON.stringify(value));
    const mod = (n, period) => ((n % period) + period) % period;
    const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
    const cents = (from, to) => 1200 * Math.log2(to / from);
    const shape = steps => steps.map(step => step - steps[0]);
    const classes = (steps, n) => steps.map(step => mod(step, n)).sort((a,b) => a-b);
    const acousticShape = frequencies => frequencies.map(f => cents(frequencies[0], f));
    const ratio = (n, d) => d ? n / d : null;
    const stable = value => JSON.stringify(value, (_, v) =>
        v && typeof v === "object" && !Array.isArray(v)
            ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
    const completeAnswer = a => a && fields.every(k => a[k] !== undefined && a[k] !== null && a[k] !== "");
    const durationMs = (a, b) => {
        const delta = Date.parse(b) - Date.parse(a);
        return Number.isFinite(delta) && delta >= 0 ? delta : null;
    };
    const blankDimensions = () => Object.fromEntries(dimensions.map(k => [k, null]));

    function findStructure(library, answer) {
        return library.categories.find(c => c.id === answer.category)
            ?.structures.find(s => s.id === answer.structure);
    }

    // Anchor the lowest sounding occurrence of the named root in the chosen register.
    // For expanded voicing this is a nominal defined form ONLY, not the user's
    // implied exact voicing. Exact-placement/spacing metrics are not scored there.
    function interpretAnswer(answer, library, tuning) {
        if (!completeAnswer(answer) || !Number.isInteger(answer.rootStep) ||
            answer.rootStep < 0 || answer.rootStep >= tuning.divisions ||
            !Number.isSafeInteger(answer.register) || !Number.isInteger(answer.inversion)) {
            return null;
        }
        const structure = findStructure(library, answer);
        if (!structure) return null;
        try {
            const intervals = musicalEngine.getInvertedIntervals(structure, answer.inversion, tuning);
            const relativeRoot = musicalEngine.getSoundedRootStep(intervals, 0, tuning);
            const root = musicalEngine.getAbsoluteStep(answer.rootStep, answer.register, tuning);
            const steps = intervals.map(i => root - relativeRoot + i);
            if (!steps.every(Number.isSafeInteger)) return null;
            const frequencies = steps.map(s => musicalEngine.getAbsoluteFrequency(s, tuning));
            if (!frequencies.every(f => Number.isFinite(f) && f > 0)) return null;
            return { steps, frequencies };
        } catch {
            return null;
        }
    }

    function signatures(steps, frequencies, tuning, expanded) {
        const n = tuning.divisions;
        return {
            pitchCount: steps.length,
            relativePitchClassShape: classes(shape(steps), n),
            pitchClassContent: classes(steps, n),
            bassPitchClass: mod(steps[0], n),
            definedStepShape: expanded ? null : shape(steps),
            definedAcousticShape: expanded ? null : acousticShape(frequencies),
            bassPlacement: expanded ? null : steps[0],
            exactSound: expanded ? null : steps
        };
    }

    function compareAnswer(exercise, event, action) {
        const { tuning, library } = exercise;
        const expanded = event.voicingMode === "expanded";
        const answer = action.answer;
        const accepted = action.correct;
        const interpretation = interpretAnswer(answer, library, tuning);
        const differences = fields.filter(k => answer[k] !== event.expectedAnswer[k]);
        const result = {
            order: action.order, at: action.at, answer: copy(answer),
            correct: accepted,
            alternateInterpretation: accepted && differences.length > 0,
            canonicalDifferences: accepted ? [] : differences,
            reconstruction: interpretation ? (expanded ? "defined-form-only" : "defined") : "unavailable",
            dimensions: blankDimensions(),
            bassDisplacementSteps: null, bassDisplacementCents: null,
            interpretationWarning: null
        };
        if (!interpretation) {
            result.interpretationWarning = "Submitted interpretation could not be reconstructed.";
            return result;
        }
        const expected = signatures(event.absoluteSteps, event.frequencies, tuning, expanded);
        const guessed = signatures(interpretation.steps, interpretation.frequencies, tuning, expanded);
        for (const key of dimensions) {
            const a = expected[key], b = guessed[key];
            if (a === null || b === null) continue;
            result.dimensions[key] = key === "definedAcousticShape"
                // Numerical tolerance only, not an auditory threshold.
                ? a.length === b.length && a.every((v,i) => Math.abs(v-b[i]) <= 1e-6)
                : Array.isArray(a) ? same(a,b) : a === b;
        }
        if (!expanded) {
            result.bassDisplacementSteps = interpretation.steps[0] - event.absoluteSteps[0];
            result.bassDisplacementCents = cents(event.frequencies[0], interpretation.frequencies[0]);
        }
        // Keep the recorded engine verdict authoritative. A data/engine version
        // mismatch must never turn a valid alternate answer into a wrong diagnosis.
        if (accepted && dimensions.some(k => result.dimensions[k] === false)) {
            result.interpretationWarning = "Accepted answer disagrees with reconstruction; diagnostic comparisons suppressed.";
            result.dimensions = blankDimensions();
            result.bassDisplacementSteps = result.bassDisplacementCents = null;
        }
        return result;
    }

    // Merely the diversity of interpretations exposed by the answer selectors.
    // Does not prove that all choices were possible under the generating range,
    // prior events, relationships or movement constraints. Unknown is null.
    function choiceVariety(exercise, expanded) {
        const opts = exercise.answerOptions;
        if (!opts || !Array.isArray(opts.categories) || !Array.isArray(opts.roots) ||
            !Array.isArray(opts.registers)) return blankDimensions();
        const sets = Object.fromEntries(dimensions.map(k => [k, new Set()]));
        for (const category of opts.categories) {
            for (const structure of category.structures ?? []) {
                for (const inversion of structure.inversions ?? []) {
                    for (const root of opts.roots) {
                        for (const register of opts.registers) {
                            const proposed = interpretAnswer({
                                rootStep: root.step, register,
                                category: category.id, structure: structure.id, inversion
                            }, exercise.library, exercise.tuning);
                            if (!proposed) continue;
                            const sig = signatures(proposed.steps, proposed.frequencies, exercise.tuning, expanded);
                            for (const k of dimensions) {
                                const v = sig[k], set = sets[k];
                                if (v === null || set.size >= 2) continue;
                                const repr = k === "definedAcousticShape"
                                    ? v.map(x => Math.round(x * 1e6)) : v;
                                set.add(JSON.stringify(repr));
                            }
                        }
                    }
                }
            }
        }
        return Object.fromEntries(dimensions.map(k => [k, sets[k].size ? sets[k].size > 1 : null]));
    }

    function movement(from, to) {
        const a = from.absoluteSteps, b = to.absoluteSteps;
        return {
            fromIndex: from.index, toIndex: to.index,
            fromStructure: { categoryId: from.categoryId, structureId: from.structure.id },
            toStructure: { categoryId: to.categoryId, structureId: to.structure.id },
            rootMovementSteps: to.soundingRootStep - from.soundingRootStep,
            rootMovementCents: cents(from.soundingRootFrequency, to.soundingRootFrequency),
            bassMovementSteps: b[0] - a[0],
            bassMovementCents: cents(from.frequencies[0], to.frequencies[0]),
            highestMovementSteps: b.at(-1) - a.at(-1),
            highestMovementCents: cents(from.frequencies.at(-1), to.frequencies.at(-1))
        };
    }

    function analyzeTarget(exercise, event, actions, variety) {
        const i = event.index;
        const checks = actions.filter(a => a.type === "answer_checked" && a.eventIndex === i &&
            completeAnswer(a.answer) && typeof a.correct === "boolean");
        const firstCorrect = checks.find(a => a.correct);
        const pre = actions.filter(a => !firstCorrect || a.order < firstCorrect.order);
        const beforeChecks = checks.filter(a => !firstCorrect || a.order < firstCorrect.order);
        const attempts = checks.map(a => ({ ...compareAnswer(exercise, event, a),
            unchanged: a.unchanged === true,
            afterFirstCorrect: !!firstCorrect && a.order > firstCorrect.order }));
        const count = (type, index, list = pre) => list.filter(a => a.type === type &&
            (index === undefined || a.eventIndex === index)).length;
        const targetRequest = a => a.type === "sequence_played" ||
            ((a.type === "event_played" || a.type === "event_arpeggiated") && a.eventIndex === i);
        const firstRequest = actions.find(a => targetRequest(a) && (!firstCorrect || a.order < firstCorrect.order));
        const otherRequests = pre.filter(a =>
            (a.type === "event_played" || a.type === "event_arpeggiated") && a.eventIndex !== i);
        const lastOther = otherRequests.at(-1);
        const lastOtherKnown = lastOther && (lastOther.eventIndex === 0 ||
            actions.some(a => a.type === "answer_checked" && a.eventIndex === lastOther.eventIndex &&
                a.correct === true && completeAnswer(a.answer) && a.order < lastOther.order));
        const previous = exercise.events[i - 1];
        return {
            eventIndex: i,
            expectedAnswer: copy(event.expectedAnswer),
            absoluteSteps: [...event.absoluteSteps],
            frequencies: [...event.frequencies],
            voicingMode: event.voicingMode,
            structure: { categoryId: event.categoryId, id: event.structure.id,
                name: event.structure.name, intervals: [...event.structure.intervals] },
            attempted: checks.length > 0,
            resolved: !!firstCorrect,
            firstAttemptCorrect: checks.length ? checks[0].correct : null,
            firstCorrectAt: firstCorrect?.at ?? null,
            latestCheckedCorrect: checks.at(-1)?.correct ?? null,
            totalAttempts: checks.length,
            incorrectAttempts: checks.filter(a => !a.correct).length,
            incorrectBeforeFirstCorrect: beforeChecks.filter(a => !a.correct).length,
            changedIncorrectBeforeFirstCorrect: beforeChecks.filter(a => !a.correct && a.unchanged !== true).length,
            attemptsAfterFirstCorrect: firstCorrect ? checks.filter(a => a.order > firstCorrect.order).length : 0,
            playback: {
                playsBeforeFirstCorrect: count("event_played", i),
                arpeggiationsBeforeFirstCorrect: count("event_arpeggiated", i),
                sequencePlaysBeforeFirstCorrect: count("sequence_played"),
                referencePlaysBeforeFirstCorrect: count("event_played", 0),
                referenceArpeggiationsBeforeFirstCorrect: count("event_arpeggiated", 0),
                totalPlays: count("event_played", i, actions),
                totalArpeggiations: count("event_arpeggiated", i, actions)
            },
            elapsedFromFirstPlaybackRequestMs: firstCorrect && firstRequest
                ? durationMs(firstRequest.at, firstCorrect.at) : null,
            elapsedFromGenerationMs: firstCorrect ? durationMs(exercise.generatedAt, firstCorrect.at) : null,
            choiceVariety: variety,
            firstAttempt: attempts[0] ?? null,
            attempts,
            context: {
                fromPreviousEvent: { ...movement(previous, event),
                    sameSound: same(previous.absoluteSteps,event.absoluteSteps),
                    ...(exercise.relationships?.find(r => r.fromIndex === previous.index && r.toIndex === i) ?? {}) },
                fromReference: movement(exercise.events[0], event),
                lastOtherPlaybackRequestBeforeResolution: lastOther ? {
                    eventIndex: lastOther.eventIndex, type: lastOther.type,
                    order: lastOther.order, alreadyKnownAtRequest: Boolean(lastOtherKnown),
                    movementToTarget: movement(exercise.events[lastOther.eventIndex], event)
                } : null
            }
        };
    }

    function eventStats(events) {
        const attempted = events.filter(e => e.attempted);
        const resolved = events.filter(e => e.resolved);
        const firstCorrect = attempted.filter(e => e.firstAttemptCorrect).length;
        const sum = (key, list = events) => list.reduce((n, e) => n + (e[key] ?? 0), 0);
        const firstAttemptDimensions = Object.fromEntries(dimensions.map(key => {
            const measured = attempted.filter(e => typeof e.firstAttempt?.dimensions[key] === "boolean");
            const correct = measured.filter(e => e.firstAttempt.dimensions[key]).length;
            const withVariety = measured.filter(e => e.choiceVariety[key] === true);
            const correctWithVariety = withVariety.filter(e => e.firstAttempt.dimensions[key]).length;
            return [key, { measured: measured.length, correct, accuracy: ratio(correct, measured.length),
                variedChoicesMeasured: withVariety.length, variedChoicesCorrect: correctWithVariety,
                variedChoicesAccuracy: ratio(correctWithVariety, withVariety.length) }];
        }));
        const changedIncorrect = events.flatMap(e => e.attempts.filter(a =>
            !a.correct && !a.unchanged && !a.afterFirstCorrect));
        const changedIncorrectDimensions = Object.fromEntries(dimensions.map(key => {
            const measured = changedIncorrect.filter(a => typeof a.dimensions[key] === "boolean");
            return [key, { measured: measured.length,
                matches: measured.filter(a => a.dimensions[key]).length,
                mismatches: measured.filter(a => !a.dimensions[key]).length }];
        }));
        const time = resolved.map(e => e.elapsedFromFirstPlaybackRequestMs).filter(n => n !== null);
        return {
            targetEvents: events.length, attemptedEvents: attempted.length,
            resolvedEvents: resolved.length, firstAttemptCorrectEvents: firstCorrect,
            firstAttemptAccuracy: ratio(firstCorrect, attempted.length),
            totalAttempts: sum("totalAttempts"), incorrectAttempts: sum("incorrectAttempts"),
            incorrectBeforeFirstCorrect: sum("incorrectBeforeFirstCorrect"),
            changedIncorrectBeforeFirstCorrect: sum("changedIncorrectBeforeFirstCorrect"),
            attemptsAfterFirstCorrect: sum("attemptsAfterFirstCorrect"),
            firstAttemptDimensions,
            changedIncorrectDimensions,
            playbackBeforeResolutionOrEnd: {
                individualPlayRequests: events.reduce((n,e) => n + e.playback.playsBeforeFirstCorrect,0),
                arpeggiationRequests: events.reduce((n,e) => n + e.playback.arpeggiationsBeforeFirstCorrect,0),
                // A sequence request can expose multiple targets: do not sum it here.
                elapsedFromFirstPlaybackRequestMs: { measured: time.length,
                    sum: time.reduce((a,b) => a+b,0),
                    mean: time.length ? time.reduce((a,b) => a+b,0)/time.length : null }
            }
        };
    }

    function groups(events, getKey) {
        const map = new Map();
        for (const event of events) {
            const key = getKey(event);
            const id = stable(key);
            if (!map.has(id)) map.set(id, { key, events: [] });
            map.get(id).events.push(event);
        }
        return [...map.values()].map(({key,events}) => ({ ...key, ...eventStats(events) }));
    }

    function exerciseStats(exercises) {
        const count = status => exercises.filter(e => e.status === status).length;
        return {
            exercisesGenerated: exercises.length,
            exercisesCompleted: count("completed"),
            listeningOnlyExercises: count("listening_only"),
            unfinishedExercises: count("unfinished"),
            inProgressExercises: count("in_progress"),
            generatedOnlyExercises: count("generated"),
            playbackRequests: Object.fromEntries([...playTypes].map(type => [
                type, exercises.reduce((n,e) => n + e.playbackRequests[type],0)
            ])),
            ...eventStats(exercises.flatMap(e => e.targets))
        };
    }

    function validateExercise(exercise) {
        if (!exercise || typeof exercise.exerciseId !== "string" || !exercise.configuration ||
            !exercise.tuning || !Array.isArray(exercise.library?.categories) ||
            !Array.isArray(exercise.events) || !exercise.events.length ||
            !Array.isArray(exercise.actions)) throw new Error("Invalid schema-v1 exercise.");
        musicalEngine.validateTuning(exercise.tuning);
        for (let i = 0; i < exercise.events.length; i++) {
            const e = exercise.events[i];
            if (e.index !== i || !Array.isArray(e.absoluteSteps) || !e.absoluteSteps.length ||
                !e.absoluteSteps.every(Number.isSafeInteger) ||
                !Array.isArray(e.frequencies) || e.frequencies.length !== e.absoluteSteps.length ||
                !e.frequencies.every(f => Number.isFinite(f) && f > 0) ||
                !completeAnswer(e.expectedAnswer) || !Array.isArray(e.structure?.intervals) ||
                !Number.isSafeInteger(e.soundingRootStep) ||
                !(Number.isFinite(e.soundingRootFrequency) && e.soundingRootFrequency > 0) ||
                !["defined", "expanded"].includes(e.voicingMode)) {
                throw new Error(`Invalid event ${i} in exercise ${exercise.exerciseId}.`);
            }
        }
        if (new Set(exercise.actions.map(a => a.order)).size !== exercise.actions.length ||
            exercise.actions.some(a => !Number.isSafeInteger(a.order) || typeof a.type !== "string")) {
            throw new Error("Actions require unique chronological order values.");
        }
        for (const a of exercise.actions) {
            if (["answer_checked", "event_played", "event_arpeggiated"].includes(a.type) &&
                (!Number.isInteger(a.eventIndex) || a.eventIndex < (a.type === "answer_checked" ? 1 : 0) ||
                    a.eventIndex >= exercise.events.length)) throw new Error("Action references an invalid event.");
        }
    }

    function analyzeExercise(exercise, sessionId) {
        validateExercise(exercise);
        const actions = [...exercise.actions].sort((a,b) => a.order-b.order);
        const varietyByMode = new Map();
        const targets = exercise.events.slice(1).map(event => {
            if (!varietyByMode.has(event.voicingMode)) {
                varietyByMode.set(event.voicingMode, choiceVariety(exercise, event.voicingMode === "expanded"));
            }
            return analyzeTarget(exercise,event,actions,varietyByMode.get(event.voicingMode));
        });
        const computedCompleted = targets.length > 0 && targets.every(t => t.resolved);
        const status = !targets.length ? "listening_only" : computedCompleted ? "completed" :
            exercise.closedAt ? "unfinished" : actions.length ? "in_progress" : "generated";
        const conditions = {
            tuning: copy(exercise.tuning),
            library: { id: exercise.library.id, name: exercise.library.name,
                version: exercise.library.version ?? null,
                selectedDefinitions: exercise.library.categories.map(c => ({ id:c.id,
                    structures:c.structures.map(s => ({ id:s.id, intervals:s.intervals })) })) },
            engineVersion: exercise.engineVersion ?? null,
            configuration: copy(exercise.configuration),
            range: copy(exercise.range ?? null)
        };
        const playbackSettings = [...new Map(actions.filter(a => playTypes.has(a.type) && a.playback)
            .map(a => [stable(a.playback), copy(a.playback)])).values()];
        return {
            sessionId, exerciseId: exercise.exerciseId,
            generatedAt: exercise.generatedAt ?? null, completedAt: exercise.completedAt ?? null,
            closedAt: exercise.closedAt ?? null, closeReason: exercise.closeReason ?? null,
            status, conditions,
            playbackSettings,
            ignoredIncompleteChecks: actions.filter(a => a.type === "answer_checked" &&
                (!completeAnswer(a.answer) || typeof a.correct !== "boolean")).length,
            playbackRequests: Object.fromEntries([...playTypes].map(type => [type, actions.filter(a => a.type === type).length])),
            targets,
            summary: eventStats(targets)
        };
    }

    function conditionStats(exercises) {
        const events = exercises.flatMap(e => e.targets);
        const conditions = exercises[0].conditions;
        const byBassMovement = groups(events,e => ({steps:e.context.fromPreviousEvent.bassMovementSteps}));
        for (const group of byBassMovement) {
            const distances = events.filter(e => e.context.fromPreviousEvent.bassMovementSteps === group.steps)
                .map(e => e.context.fromPreviousEvent.bassMovementCents);
            group.signedCents = { min:Math.min(...distances), max:Math.max(...distances),
                mean:distances.reduce((a,b)=>a+b,0)/distances.length };
        }
        const validChecks = events.flatMap(e => e.attempts).map(a => Date.parse(a.at)).filter(Number.isFinite);
        const lastCheckedAt = validChecks.length ? new Date(Math.max(...validChecks)).toISOString() : null;
        const struct = e => ({ categoryId:e.structure.categoryId, structureId:e.structure.id,
            intervals:e.structure.intervals });
        return {
            ...conditions,
            // Actual playback may change within an exercise. Preserve separate
            // settings sets instead of claiming all observations use initial settings.
            observedPlaybackSettings: [...new Map(exercises.flatMap(e => e.playbackSettings)
                .map(v => [stable(v),v])).values()],
            lastCheckedAt,
            summary: exerciseStats(exercises),
            byCategory: groups(events,e => ({categoryId:e.structure.categoryId})),
            byStructure: groups(events,struct),
            byInversion: groups(events,e => ({...struct(e),inversion:e.expectedAnswer.inversion})),
            byRoot: groups(events,e => ({rootStep:e.expectedAnswer.rootStep})),
            byBassMovement,
            byStructureTransition: groups(events,e => ({
                from:e.context.fromPreviousEvent.fromStructure,
                to:e.context.fromPreviousEvent.toStructure
            }))
        };
    }

    // Accept an exported reporting session or an array of sessions.
    // Reject overlapping snapshots of the same session rather than double-counting.
    function analyze(input, { includeDetails = true } = {}) {
        const sessions = Array.isArray(input) ? input : [input];
        const sessionIds = new Set();
        const exercises = [];
        for (const session of sessions) {
            if (!session || session.schemaVersion !== 1 || typeof session.sessionId !== "string" ||
                !Array.isArray(session.exercises)) throw new Error("Expected schema-v1 reporting session(s).");
            if (sessionIds.has(session.sessionId)) throw new Error("Duplicate session snapshot: " + session.sessionId);
            sessionIds.add(session.sessionId);
            const ids = new Set();
            for (const exercise of session.exercises) {
                if (ids.has(exercise.exerciseId)) throw new Error("Duplicate exercise ID in session.");
                ids.add(exercise.exerciseId);
                exercises.push(analyzeExercise(exercise, session.sessionId));
            }
        }
        const buckets = new Map();
        for (const exercise of exercises) {
            const key = stable(exercise.conditions);
            if (!buckets.has(key)) buckets.set(key, []);
            buckets.get(key).push(exercise);
        }
        const dated = exercises.map(e => Date.parse(e.generatedAt)).filter(Number.isFinite);
        return {
            schemaVersion: VERSION,
            analysisVersion: "1.0.0",
            source: {
                sessionCount: sessions.length,
                sessionIds: [...sessionIds],
                firstExerciseGeneratedAt: dated.length ? new Date(Math.min(...dated)).toISOString() : null,
                lastExerciseGeneratedAt: dated.length ? new Date(Math.max(...dated)).toISOString() : null
            },
            summary: exerciseStats(exercises),
            conditions: [...buckets.values()].map(conditionStats),
            ...(includeDetails ? { exercises } : {})
        };
    }

    return Object.freeze({ analyze });
})(typeof module !== "undefined" && module.exports ? require("./engine.js") : engine);

if (typeof module !== "undefined" && module.exports) module.exports = analysis;
