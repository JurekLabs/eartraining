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
        activeExercise = null;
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
        activeExercise = null;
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
        activeExercise = null;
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

    // Null denotes an unlimited maximum on the wire; Infinity is engine-only.
    function movementRule(rule = {}) {
        return { ...rule, max: rule.max ?? Infinity };
    }

    async function generateExercise(request) {
        activeExercise = null;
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
        return copy({ id, sequence: publicSequence, answerOptions });
    }

    async function checkAnswer(exerciseId, index, answer) {
        if (!activeExercise || activeExercise.id !== exerciseId) {
            throw new Error("This exercise is no longer available. Generate a new sequence.");
        }
        if (!Number.isInteger(index) || index < 1 || index >= activeExercise.sequence.length) {
            throw new Error("Invalid exercise event.");
        }
        return engine.checkEventAnswer(activeExercise.system,
            activeExercise.sequence[index], copy(answer));
    }

    return Object.freeze({ getCatalogs, loadTuning, loadLibrary, generateExercise, checkAnswer });
})();
