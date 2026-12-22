// Local implementation of Free Ear's asynchronous service contract.
// The client sees only JSON-compatible requests and responses.
// Replace these operations with HTTP calls for a future remote service.
const service = (() => {
    "use strict";

    let tuningCatalog = [];
    let structureCatalog = [];
    const tunings = new Map();
    const libraries = new Map();
    let activeExercise = null;
    let nextExerciseId = 0;

    // Simulate the value boundary of a JSON API (no shared mutable references).
    const copy = value => JSON.parse(JSON.stringify(value));

    // Reporting failures must never affect the musical service.
    function safeReport(type, makeData) {
        try {
            if (typeof reporting !== "undefined" && reporting.isActive()) {
                reporting.record(type, makeData());
            }
        } catch (error) {
            console.warn("Free Ear reporting failed:", error);
        }
    }

    function closeActiveExercise(reason) {
        if (activeExercise) {
            safeReport("exercise_closed", () => ({ exerciseId: activeExercise.id, reason }));
        }
        activeExercise = null;
    }

    // Browser-only observations. No network or persistence in this local adapter.
    function reportActivity(type, data) {
        if (!activeExercise || activeExercise.id !== data?.exerciseId) return;
        if (type === "exercise_closed") {
            closeActiveExercise(data.reason);
        } else if (["sequence_played", "event_played", "event_arpeggiated"].includes(type)) {
            safeReport(type, () => data);
        }
    }

    // Developer-only controls, not a user authentication system.
    async function startReportingSession() { return reporting.startSession(); }
    async function getReportingSnapshot() { return reporting.getSnapshot(); }
    async function endReportingSession() { return reporting.endSession(); }
    async function clearReportingSession() { reporting.clearSession(); }

    async function fetchJSON(path) {
        const response = await fetch(path);
        if (!response.ok) throw new Error(`Unable to load ${path}`);
        return response.json();
    }

    async function getCatalogs() {
        [tuningCatalog, structureCatalog] = await Promise.all([
            fetchJSON("tunings/index.json"),
            fetchJSON("structures/index.json")
        ]);
        tunings.clear();
        libraries.clear();
        closeActiveExercise("catalogs_reloaded");
        return copy([tuningCatalog, structureCatalog]);
    }

    async function loadTuning(id) {
        const entry = tuningCatalog.find(item => item.id === id);
        if (!entry) throw new Error("Unknown tuning system.");
        const tuning = await fetchJSON(`tunings/${entry.file}`);
        if (tuning.id !== entry.id) {
            throw new Error("Tuning ID does not match its catalog.");
        }
        engine.validateTuning(tuning);
        tunings.set(id, tuning);
        closeActiveExercise("tuning_changed");
        return copy(tuning);
    }

    async function loadLibrary(tuningId, id) {
        const tuning = tunings.get(tuningId);
        const entry = structureCatalog.find(item =>
            item.id === id && item.tuning === tuningId
        );
        if (!tuning || !entry) throw new Error("Incompatible structure library.");
        const library = await fetchJSON(`structures/${entry.file}`);
        if (library.id !== entry.id || library.tuning !== tuningId ||
            !Array.isArray(library.categories)) {
            throw new Error("Invalid or incompatible structure library.");
        }
        libraries.set(id, library);
        closeActiveExercise("library_changed");
        return copy({
            id: library.id,
            categories: library.categories.map(category => ({
                id: category.id,
                name: category.name,
                structures: category.structures.map(({ id, name }) => ({ id, name })),
                maxInversions: Math.max(0, ...category.structures.map(structure =>
                    engine.getInversionBassIntervals(structure, tuning).length
                ))
            }))
        });
    }

    // Full cached definitions for opt-in local guided testing. The planner
    // needs unselected structures and stage metadata, not just renderer options.
    async function getPlanningDefinitions(tuningId, libraryId) {
        const tuning = tunings.get(tuningId);
        const library = libraries.get(libraryId);
        if (!tuning || !library || library.tuning !== tuningId) {
            throw new Error("Load a compatible tuning and structure library first.");
        }
        return copy({ tuning, library });
    }

    // Null denotes an unlimited maximum on the wire; Infinity is engine-only.
    function movementRule(rule = {}) {
        return { ...rule, max: rule.max ?? Infinity };
    }

    async function generateExercise(request) {
        closeActiveExercise("new_exercise");
        const { tuningId, libraryId, selection, events, distribution,
            relationships = {}, movement = {}, voicing = {} } = copy(request);
        const tuning = tunings.get(tuningId);
        const library = libraries.get(libraryId);
        if (!tuning || !library || library.tuning !== tuningId) {
            throw new Error("Invalid or incompatible structure library.");
        }
        const system = { tuning, categories: library.categories };
        const engineSelection = {
            roots: selection.roots,
            structureIds: selection.structureIds,
            inversionsByCategory: selection.inversionsByCategory,
            range: engine.getPitchRange(tuning, selection.endpoints)
        };
        const sequence = engine.generateSequence(
            system, engineSelection, events, distribution, relationships,
            { root: movementRule(movement.root), bass: movementRule(movement.bass) },
            { ...voicing, maxSpan: voicing.maxSpan ?? Infinity }
        );
        const answerOptions = engine.getAnswerOptions(system, engineSelection);
        const id = String(++nextExerciseId);
        const publicSequence = sequence.map((event, index) => {
            const result = { frequencies: engine.getStructureFrequencies(event, tuning) };
            if (index === 0) {
                result.referenceAnswer = {
                    rootStep: event.rootStep,
                    register: engine.getSoundedRootRegister(event.absoluteSteps, event.rootStep, tuning),
                    category: event.categoryId,
                    structure: event.structure.id,
                    inversion: event.inversion
                };
            }
            return result;
        });
        activeExercise = { id, system, sequence };
        safeReport("exercise_generated", () => ({
            exerciseId: id,
            configuration: request,
            range: engineSelection.range,
            tuning,
            library: { id: library.id, name: library.name, version: library.version ?? null,
                categories: library.categories.map(category => ({ ...category,
                    structures: category.structures.filter(structure => selection.structureIds.includes(structure.id))
                })).filter(category => category.structures.length) },
            engineVersion: engine.version ?? null,
            answerOptions,
            events: sequence.map((event, index) => {
                const soundingRootStep = engine.getSoundedRootStep(event.absoluteSteps, event.rootStep, tuning);
                const frequencies = publicSequence[index].frequencies;
                return { ...event, index, isReference: index === 0, frequencies, soundingRootStep,
                    soundingRootFrequency: frequencies[event.absoluteSteps.indexOf(soundingRootStep)],
                    bassStep: event.absoluteSteps[0],
                    voicingSpanSteps: event.absoluteSteps[event.absoluteSteps.length - 1] - event.absoluteSteps[0],
                    expectedAnswer: { rootStep: event.rootStep,
                        register: engine.getSoundedRootRegister(event.absoluteSteps, event.rootStep, tuning),
                        category: event.categoryId, structure: event.structure.id, inversion: event.inversion }
                };
            })
        }));
        return copy({ id, sequence: publicSequence, answerOptions });
    }

    async function checkAnswer(exerciseId, index, answer) {
        if (!activeExercise || activeExercise.id !== exerciseId) {
            throw new Error("This exercise is no longer available. Generate a new sequence.");
        }
        if (!Number.isInteger(index) || index < 1 || index >= activeExercise.sequence.length) {
            throw new Error("Invalid exercise event.");
        }
        const submitted = copy(answer);
        const correct = engine.checkEventAnswer(activeExercise.system,
            activeExercise.sequence[index], submitted);
        safeReport("answer_checked", () => ({ exerciseId, eventIndex: index, answer: submitted, correct }));
        return correct;
    }

    return Object.freeze({ getCatalogs, loadTuning, loadLibrary, getPlanningDefinitions, generateExercise, checkAnswer, reportActivity,
        startReportingSession, getReportingSnapshot, endReportingSession, clearReportingSession });
})();
