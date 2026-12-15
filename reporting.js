// Local, opt-in practice reporting. No DOM, engine, network or storage dependency.
// This module is an in-memory prototype, not an authentication mechanism.
const reporting = (() => {
    "use strict";
    let session = null;
    let active = false;
    let serial = 0;
    let exercises = new Map();
    const copy = value => JSON.parse(JSON.stringify(value));
    const now = () => new Date().toISOString();
    const fields = ["rootStep", "register", "category", "structure", "inversion"];
    const isActive = () => active;

    function startSession() {
        if (active) throw new Error("End the current reporting test session first.");
        exercises = new Map();
        session = { schemaVersion: 1, sessionId: `test-${Date.now()}-${++serial}`,
            mode: "local-test", startedAt: now(), endedAt: null, nextOrder: 0 };
        active = true;
        return { sessionId: session.sessionId, startedAt: session.startedAt };
    }

    function stamp(type, data = {}) {
        return { ...copy(data), type, order: ++session.nextOrder, at: now() };
    }

    // All required coordinates and frequencies are supplied by the service.
    function transition(a, b, divisions) {
        const mod = n => ((n % divisions) + divisions) % divisions;
        const cents = (from, to) => 1200 * Math.log2(to / from);
        const aSteps = a.absoluteSteps, bSteps = b.absoluteSteps;
        const aClasses = new Set(aSteps.map(mod));
        const bClasses = new Set(bSteps.map(mod));
        return {
            fromIndex: a.index, toIndex: b.index,
            sameSound: aSteps.length === bSteps.length && aSteps.every((s, i) => s === bSteps[i]),
            sameRoot: a.rootStep === b.rootStep,
            sameRegister: a.expectedAnswer.register === b.expectedAnswer.register,
            sameCategory: a.categoryId === b.categoryId,
            sameStructure: a.categoryId === b.categoryId && a.structure.id === b.structure.id,
            sameInversion: a.inversion === b.inversion,
            rootClassChange: mod(b.rootStep - a.rootStep),
            rootMovementSteps: b.soundingRootStep - a.soundingRootStep,
            rootMovementCents: cents(a.soundingRootFrequency, b.soundingRootFrequency),
            bassMovementSteps: bSteps[0] - aSteps[0],
            bassMovementCents: cents(a.frequencies[0], b.frequencies[0]),
            highestMovementSteps: bSteps[bSteps.length - 1] - aSteps[aSteps.length - 1],
            registerChange: b.expectedAnswer.register - a.expectedAnswer.register,
            spanChangeSteps: b.voicingSpanSteps - a.voicingSpanSteps,
            pitchCountChange: bSteps.length - aSteps.length,
            commonPitchClasses: [...aClasses].filter(s => bClasses.has(s)),
            commonAbsoluteSteps: [...new Set(aSteps)].filter(s => bSteps.includes(s))
        };
    }

    function record(type, data) {
        if (!active) return;
        if (type === "exercise_generated") {
            if (exercises.has(data.exerciseId)) return;
            const exercise = copy(data);
            exercise.generatedAt = now();
            exercise.generatedOrder = ++session.nextOrder;
            exercise.completedAt = null;
            exercise.closedAt = null;
            exercise.closeReason = null;
            exercise.actions = [];
            exercise.relationships = exercise.events.slice(1).map((event, i) =>
                transition(exercise.events[i], event, exercise.tuning.divisions));
            // Internal bookkeeping is not included in exported records.
            exercises.set(exercise.exerciseId, { exercise, solved: new Set(), lastAnswers: new Map() });
            return;
        }
        const item = exercises.get(data.exerciseId);
        if (!item || item.exercise.closedAt) return;
        const { exercise, solved, lastAnswers } = item;
        if (type === "exercise_closed") {
            exercise.closedAt = now();
            exercise.closeReason = data.reason;
            exercise.actions.push(stamp(type, { reason: data.reason }));
            return;
        }
        if (type === "answer_checked") {
            const { eventIndex, answer, correct } = data;
            if (!Number.isInteger(eventIndex) || eventIndex < 1 || eventIndex >= exercise.events.length ||
                typeof correct !== "boolean" || !answer || fields.some(key => answer[key] == null || answer[key] === "")) return;
            const submitted = Object.fromEntries(fields.map(key => [key, answer[key]]));
            const expected = exercise.events[eventIndex].expectedAnswer;
            const previous = lastAnswers.get(eventIndex);
            const unchanged = !!previous && fields.every(key => previous[key] === submitted[key]);
            const firstCorrect = correct && !solved.has(eventIndex);
            exercise.actions.push(stamp(type, { eventIndex, answer: submitted, correct,
                unchanged, firstCorrect, afterFirstCorrect: solved.has(eventIndex),
                // Descriptive differences only: not a per-field skill diagnosis.
                canonicalDifferences: correct ? [] : fields.filter(key => submitted[key] !== expected[key]) }));
            lastAnswers.set(eventIndex, submitted);
            if (correct) solved.add(eventIndex);
            if (exercise.events.length > 1 && solved.size === exercise.events.length - 1 && !exercise.completedAt) {
                exercise.completedAt = now();
                exercise.actions.push(stamp("exercise_completed"));
            }
            return;
        }
        if (!["sequence_played", "event_played", "event_arpeggiated"].includes(type)) return;
        if (type !== "sequence_played" && (!Number.isInteger(data.eventIndex) ||
            data.eventIndex < 0 || data.eventIndex >= exercise.events.length)) return;
        exercise.actions.push(stamp(type, {
            ...(type === "sequence_played" ? {} : { eventIndex: data.eventIndex }),
            playback: data.playback
        }));
    }

    function summarize(exercise) {
        const eventStats = exercise.events.map(event => {
            const actions = exercise.actions;
            const attempts = actions.filter(a => a.type === "answer_checked" && a.eventIndex === event.index);
            const first = attempts.find(a => a.correct);
            const before = actions.filter(a => !first || a.order < first.order);
            const count = (type, index, source = before) => source.filter(a => a.type === type &&
                (index === undefined || a.eventIndex === index)).length;
            return {
                eventIndex: event.index, isReference: event.index === 0,
                firstCorrectAt: first?.at ?? null,
                firstAttemptCorrect: attempts.length ? attempts[0].correct : null,
                attempts: attempts.length,
                incorrectAttempts: attempts.filter(a => !a.correct).length,
                incorrectBeforeFirstCorrect: attempts.filter(a => !a.correct && !a.afterFirstCorrect).length,
                changedIncorrectBeforeFirstCorrect: attempts.filter(a => !a.correct && !a.unchanged && !a.afterFirstCorrect).length,
                latestCheckedCorrect: attempts.length ? attempts[attempts.length - 1].correct : null,
                playsBeforeFirstCorrect: count("event_played", event.index),
                arpeggiationsBeforeFirstCorrect: count("event_arpeggiated", event.index),
                sequencePlaysBeforeFirstCorrect: count("sequence_played"),
                referencePlaysBeforeFirstCorrect: count("event_played", 0),
                referenceArpeggiationsBeforeFirstCorrect: count("event_arpeggiated", 0),
                totalPlays: count("event_played", event.index, actions),
                totalArpeggiations: count("event_arpeggiated", event.index, actions)
            };
        });
        const targets = eventStats.filter(e => !e.isReference);
        const attempted = targets.filter(e => e.attempts > 0);
        const resolved = targets.filter(e => e.firstCorrectAt !== null).length;
        const status = !targets.length ? "listening_only" : exercise.completedAt ? "completed" :
            exercise.closedAt ? "unfinished" : exercise.actions.length ? "in_progress" : "generated";
        return { ...exercise, summary: { status, completed: !!exercise.completedAt,
            targetEvents: targets.length, resolvedEvents: resolved, attemptedEvents: attempted.length,
            firstAttemptCorrectEvents: attempted.filter(e => e.firstAttemptCorrect).length,
            totalAttempts: targets.reduce((n, e) => n + e.attempts, 0),
            incorrectAttempts: targets.reduce((n, e) => n + e.incorrectAttempts, 0),
            sequencePlays: exercise.actions.filter(a => a.type === "sequence_played").length,
            events: eventStats } };
    }

    function getSnapshot() {
        if (!session) return null;
        const { nextOrder, ...metadata } = session;
        const records = [...exercises.values()].map(({ exercise }) => summarize(exercise));
        return copy({ ...metadata, active, exercises: records,
            summary: { exercisesGenerated: records.length,
                exercisesCompleted: records.filter(e => e.summary.completed).length,
                listeningOnlyExercises: records.filter(e => e.summary.status === "listening_only").length,
                targetEvents: records.reduce((n, e) => n + e.summary.targetEvents, 0),
                resolvedEvents: records.reduce((n, e) => n + e.summary.resolvedEvents, 0),
                totalAttempts: records.reduce((n, e) => n + e.summary.totalAttempts, 0),
                incorrectAttempts: records.reduce((n, e) => n + e.summary.incorrectAttempts, 0) } });
    }

    function endSession() {
        if (active) {
            for (const [exerciseId, { exercise }] of exercises) {
                if (!exercise.closedAt) record("exercise_closed", { exerciseId, reason: "session_ended" });
            }
            session.endedAt = now();
            active = false;
        }
        return getSnapshot();
    }

    function clearSession() {
        active = false;
        session = null;
        exercises.clear();
    }

    return Object.freeze({ isActive, startSession, record, getSnapshot, endSession, clearSession });
})();
