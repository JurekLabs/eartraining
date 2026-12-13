let tuningCatalog = [];
let structureCatalog = [];
let selectedTuning = null;

async function fetchMusicalJSON(path) {
    const response = await fetch(path);

    if (!response.ok) {
        throw new Error(`Unable to load ${path}`);
    }

    return response.json();
}

function populateCatalog(select, entries) {
    select.replaceChildren();

    for (const entry of entries) {
        select.appendChild(new Option(entry.name, entry.id));
    }
}

async function loadMusicalCatalogs(
    preferredTuning = null,
    preferredLibrary = null
) {
    [tuningCatalog, structureCatalog] = await Promise.all([
        fetchMusicalJSON("tunings/index.json"),
        fetchMusicalJSON("structures/index.json")
    ]);

    const select = document.getElementById("tuning");
    populateCatalog(select, tuningCatalog);

    select.value = preferredSettingsOption(
        select,
        preferredTuning
    );

    if (!select.value) {
        throw new Error("No tuning systems available.");
    }

    await loadTuning(select.value, preferredLibrary);
}

async function loadTuning(id, preferredLibrary = null) {
    selectedTuning = null;

    const librarySelect =
        document.getElementById("structureLibrary");

    librarySelect.replaceChildren();
    document.getElementById("roots").replaceChildren();

    for (const registerId of [
        "minimumRegister",
        "maximumRegister"
    ]) {
        const input = document.getElementById(registerId);
        input.value = "";
        input.disabled = true;
    }

    for (const pitchId of [
        "minimumPitch",
        "maximumPitch"
    ]) {
        const select = document.getElementById(pitchId);
        select.replaceChildren();
        select.disabled = true;
    }

    const entry = tuningCatalog.find(
        item => item.id === id
    );

    if (!entry) {
        throw new Error("Unknown tuning system.");
    }

    const tuning = await fetchMusicalJSON(
        `tunings/${entry.file}`
    );

    if (tuning.id !== entry.id) {
        throw new Error("Tuning ID does not match its catalog.");
    }

    validateTuning(tuning);

    selectedTuning = tuning;

    renderRoots(tuning);
    renderRegisters(tuning);

    const compatible = structureCatalog.filter(
        item => item.tuning === tuning.id
    );

    populateCatalog(librarySelect, compatible);

    librarySelect.value = preferredSettingsOption(
        librarySelect,
        preferredLibrary
    );

    if (!librarySelect.value) {
        throw new Error(
            "No structure libraries available for this tuning."
        );
    }

    await loadStructureLibrary(librarySelect.value);
}

async function loadStructureLibrary(id) {
    const entry = structureCatalog.find(item =>
        item.id === id &&
        item.tuning === selectedTuning?.id
    );

    if (!entry) {
        throw new Error("Incompatible structure library.");
    }

    const library = await fetchMusicalJSON(
        `structures/${entry.file}`
    );

    if (library.id !== entry.id ||
        library.tuning !== selectedTuning.id ||
        !Array.isArray(library.categories)) {
        throw new Error(
            "Invalid or incompatible structure library."
        );
    }

    currentSystem = {
        tuning: selectedTuning,
        categories: library.categories
    };

    renderStructures(currentSystem.categories);
}

function validateTuning(tuning) {
    const {
        type = "equal",
        frequencyMultiplier,
        divisions,
        pitches,
        reference,
        registers
    } = tuning;

    const invalid = message => {
        throw new Error(`Invalid tuning: ${message}`);
    };

    if (!["equal", "explicit"].includes(type)) {
        invalid("unknown tuning type.");
    }

    if (!Number.isSafeInteger(divisions) || divisions < 1 ||
        !Number.isFinite(frequencyMultiplier) ||
        frequencyMultiplier <= 1) {
        invalid("invalid divisions or frequency multiplier.");
    }

    if (!Array.isArray(pitches) || pitches.length !== divisions) {
        invalid("one pitch definition is required per division.");
    }

    if (pitches.some(pitch => !pitch || typeof pitch !== "object")) {
        invalid("invalid pitch definition.");
    }

    const ordered = [...pitches].sort((a, b) => a.step - b.step);

    for (let i = 0; i < divisions; i++) {
        const pitch = ordered[i];

        if (pitch.step !== i ||
            !Array.isArray(pitch.names) || !pitch.names.length ||
            !pitch.names.every(name =>
                typeof name === "string" && name.trim() !== "")) {
            invalid("invalid pitch steps or names.");
        }
    }

    if (!reference ||
        !Number.isInteger(reference.step) ||
        reference.step < 0 || reference.step >= divisions ||
        !Number.isInteger(reference.octave) ||
        !Number.isFinite(reference.frequency) ||
        reference.frequency <= 0) {
        invalid("invalid reference pitch.");
    }

    if (!registers ||
        typeof registers.name !== "string" ||
        !registers.name.trim() ||
        ![registers.min, registers.max,
          registers.defaultMin, registers.defaultMax]
            .every(Number.isInteger) ||
        registers.min > registers.defaultMin ||
        registers.defaultMin > registers.defaultMax ||
        registers.defaultMax > registers.max) {
        invalid("invalid register range.");
    }

    if (type === "explicit") {
        const periodCents =
            1200 * Math.log2(frequencyMultiplier);

        let previous = -Infinity;

        for (let i = 0; i < divisions; i++) {
            const cents = ordered[i].cents;

            if (!Number.isFinite(cents) ||
                (i === 0 && cents !== 0) ||
                cents <= previous ||
                cents >= periodCents) {
                invalid("pitch positions must start at 0 cents " +
                    "and increase strictly within one period.");
            }

            previous = cents;
        }
    }
}

//function getFrequency(step, octave, tuning) {
//    const distance =
//        (octave - tuning.reference.octave) * tuning.divisions +
//        step - tuning.reference.step;
//
//    return tuning.reference.frequency *
//        Math.pow(
//            tuning.frequencyMultiplier,
//            distance / tuning.divisions
//        );
//}

function getFrequency(step, octave, tuning) {
    if (tuning.type === "explicit") {
        const periodOffset =
            Math.floor(step / tuning.divisions);

        const pitchStep =
            step - periodOffset * tuning.divisions;

        const pitch = tuning.pitches.find(
            p => p.step === pitchStep
        );

        const referencePitch = tuning.pitches.find(
            p => p.step === tuning.reference.step
        );

        const periods =
            octave + periodOffset - tuning.reference.octave;

        const cents =
            pitch.cents - referencePitch.cents;

        return tuning.reference.frequency *
            Math.pow(tuning.frequencyMultiplier, periods) *
            Math.pow(2, cents / 1200);
    }

    // Existing equal-tuning calculation.
    const distance =
        (octave - tuning.reference.octave) * tuning.divisions +
        step - tuning.reference.step;

    return tuning.reference.frequency *
        Math.pow(
            tuning.frequencyMultiplier,
            distance / tuning.divisions
        );
}

function getSelectedRoots() {
    return Array.from(
        document.querySelectorAll(
            'input[name="root"]:checked'
        ),
        checkbox => Number(checkbox.value)
    );
}

function getSelectedStructures() {
    const selectedIds = Array.from(
        document.querySelectorAll(
            'input[name="structure"]:checked'
        ),
        checkbox => checkbox.value
    );

    return currentSystem.categories
        .flatMap(category => category.structures)
        .filter(structure =>
            selectedIds.includes(structure.id)
        );
}

function normalizeVoicing(rule = {}) {
    const {
        mode = "defined",
        maxSpan = Infinity
    } = rule;

    if (!["defined", "expanded"].includes(mode) ||
        (maxSpan !== Infinity &&
            (!Number.isInteger(maxSpan) || maxSpan < 0))) {
        throw new Error("Invalid voicing settings.");
    }

    return { mode, maxSpan };
}

function getVoicingVariants(intervals, tuning, rule) {
    const bass = intervals[0];
    const variants = new Map();

    function addVariant(notes, expanded = false) {
        const sorted = [...notes].sort((a, b) => a - b);

        if (sorted[sorted.length - 1] - bass > rule.maxSpan) {
            return;
        }

        // Avoid introducing exact unisons.
        if (expanded &&
            new Set(sorted).size !== sorted.length) {
            return;
        }

        variants.set(sorted.join(","), sorted);
    }

    // Always consider the original defined voicing.
    addVariant(intervals);

    if (rule.mode === "expanded") {
        function expand(index, notes) {
            if (index === intervals.length) {
                addVariant(notes, true);
                return;
            }

            for (const shift of [0, tuning.divisions]) {
                const note = intervals[index] + shift;

                if (note - bass <= rule.maxSpan) {
                    expand(index + 1, [...notes, note]);
                }
            }
        }

        // Preserve the bass and expand the remaining pitches.
        expand(1, [bass]);
    }

    return [...variants.values()];
}

function generateCandidates(voicing = {}) {
    const tuning = currentSystem.tuning;
    const roots = getSelectedRoots();
    const structures = new Set(getSelectedStructures());
    const range = getPitchRange(tuning);

    const rule = normalizeVoicing(voicing);

    rule.maxSpan = Math.min(
        rule.maxSpan,
        range.max - range.min
    );

    const candidates = [];

    for (const category of currentSystem.categories) {
        const inversions = getSelectedInversions(category.id);

        for (const structure of category.structures) {
            if (!structures.has(structure)) {
                continue;
            }

            const bassIntervals =
                getInversionBassIntervals(structure, tuning);

            for (const inversion of inversions) {
                if (inversion >= bassIntervals.length) {
                    continue;
                }

                const definedIntervals = getInvertedIntervals(
                    structure,
                    inversion,
                    tuning
                );

                const variants = getVoicingVariants(
                    definedIntervals,
                    tuning,
                    rule
                );

                for (const intervals of variants) {
                    for (
                        let root = range.min - intervals[0];
                        root <= range.max -
                            intervals[intervals.length - 1];
                        root++
                    ) {
                        const rootStep =
                            ((root % tuning.divisions) +
                            tuning.divisions) % tuning.divisions;

                        if (!roots.includes(rootStep)) {
                            continue;
                        }

                        const absoluteSteps = intervals.map(
                            interval => root + interval
                        );

                        candidates.push({
                            categoryId: category.id,
                            root,
                            rootStep,
                            structure,
                            inversion,
                            absoluteSteps,
                            voicingMode: rule.mode
                        });
                    }
                }
            }
        }
    }

    return candidates;
}

function groupCandidates(candidates, getKey) {
    const groups = new Map();

    for (const candidate of candidates) {
        const key = getKey(candidate);

        if (!groups.has(key)) {
            groups.set(key, []);
        }

        groups.get(key).push(candidate);
    }

    return [...groups.values()];
}

function selectCandidate(
    candidates,
    distribution = "candidate"
) {
    if (!candidates.length) {
        throw new Error("No valid structures available.");
    }

    const pick = items =>
        items[Math.floor(Math.random() * items.length)];

    let pool = candidates;

    if (distribution === "category") {
        pool = pick(
            groupCandidates(
                pool,
                candidate => candidate.categoryId
            )
        );
    }

    if (distribution === "structure" ||
        distribution === "category") {
        pool = pick(
            groupCandidates(
                pool,
                candidate => JSON.stringify([
                    candidate.categoryId,
                    candidate.structure.id
                ])
            )
        );
    } else if (distribution !== "candidate") {
        throw new Error("Invalid generation distribution.");
    }

    const candidate = pick(pool);

    return {
        ...candidate,
        absoluteSteps: [...candidate.absoluteSteps]
    };
}

function generateStructure(
    distribution = "candidate",
    voicing = {}
) {
    return selectCandidate(
        generateCandidates(voicing),
        distribution
    );
}

function getStructureFrequencies(generated, tuning) {
    return generated.absoluteSteps.map(step =>
        getAbsoluteFrequency(step, tuning)
    );
}

function getAbsoluteStep(step, register, tuning) {
    return register * tuning.divisions + step;
}

//function getPitchRange(tuning) {
//    const minimum = document.getElementById("minimumRegister");
//    const maximum = document.getElementById("maximumRegister");
//
//    const min = minimum.valueAsNumber;
//    const max = maximum.valueAsNumber;
//
//    if (!minimum.checkValidity() ||
//        !maximum.checkValidity() ||
//        !Number.isInteger(min) ||
//        !Number.isInteger(max) ||
//        min > max) {
//        throw new Error("Invalid pitch range.");
//    }
//
//    return {
//        min: getAbsoluteStep(0, min, tuning),
//        max: getAbsoluteStep(
//            tuning.divisions - 1, max, tuning
//        )
//    };
//}

function getPitchRange(tuning) {
    const minimum = document.getElementById("minimumRegister");
    const maximum = document.getElementById("maximumRegister");

    const minimumPitch = document.getElementById("minimumPitch");
    const maximumPitch = document.getElementById("maximumPitch");

    const minRegister = minimum.valueAsNumber;
    const maxRegister = maximum.valueAsNumber;

    const minStep = Number(minimumPitch.value);
    const maxStep = Number(maximumPitch.value);

    const validStep = step =>
        tuning.pitches.some(pitch => pitch.step === step);

    if (!minimum.checkValidity() ||
        !maximum.checkValidity() ||
        !Number.isInteger(minRegister) ||
        !Number.isInteger(maxRegister) ||
        minimumPitch.value === "" ||
        maximumPitch.value === "" ||
        !validStep(minStep) ||
        !validStep(maxStep)) {
        throw new Error("Invalid pitch range.");
    }

    const min = getAbsoluteStep(
        minStep,
        minRegister,
        tuning
    );

    const max = getAbsoluteStep(
        maxStep,
        maxRegister,
        tuning
    );

    if (min > max) {
        throw new Error(
            "Minimum pitch cannot exceed maximum pitch."
        );
    }

    return { min, max };
}

function isStructureInRange(absoluteSteps, range) {
    return absoluteSteps.every(step =>
        step >= range.min && step <= range.max
    );
}

function getAbsoluteFrequency(absoluteStep, tuning) {
    const register = Math.floor(
        absoluteStep / tuning.divisions
    );

    const step = absoluteStep - register * tuning.divisions;

    return getFrequency(step, register, tuning);
}

function hasSameSound(first, second) {
    return first.absoluteSteps.length ===
        second.absoluteSteps.length &&
        first.absoluteSteps.every((step, index) =>
            step === second.absoluteSteps[index]
        );
}

function canFollow(candidate, previous, relationships, tuning) {
    const comparisons = {
        sound: () =>
            hasSameSound(candidate, previous),

        root: () =>
            candidate.rootStep === previous.rootStep,

        register: () =>
            getSoundedRootRegister(
                candidate.absoluteSteps,
                candidate.rootStep,
                tuning
            ) === getSoundedRootRegister(
                previous.absoluteSteps,
                previous.rootStep,
                tuning
            ),

        category: () =>
            candidate.categoryId === previous.categoryId,

        structure: () =>
            candidate.categoryId === previous.categoryId &&
            candidate.structure.id === previous.structure.id,

        inversion: () =>
            candidate.inversion === previous.inversion
    };

    return Object.entries(relationships).every(([property, mode]) => {
        if (!Object.hasOwn(comparisons, property)) {
            throw new Error(
                `Invalid relationship property: ${property}`
            );
        }

        if (mode === "any") {
            return true;
        }

        if (mode === "same") {
            return comparisons[property]();
        }

        if (mode === "different") {
            return !comparisons[property]();
        }

        throw new Error(
            `Invalid relationship mode: ${mode}`
        );
    });
}

function normalizeMovement(rule = {}) {
    const {
        direction = "any",
        min = 0,
        max = Infinity
    } = rule;

    if (!["any", "ascending", "descending"].includes(direction) ||
        !Number.isInteger(min) ||
        min < 0 ||
        (max !== Infinity && !Number.isInteger(max)) ||
        max < min) {
        throw new Error("Invalid pitch movement settings.");
    }

    return { direction, min, max };
}

function matchesMovement(distance, rule) {
    if (rule.direction === "ascending" && distance <= 0) {
        return false;
    }

    if (rule.direction === "descending" && distance >= 0) {
        return false;
    }

    const magnitude = Math.abs(distance);

    return magnitude >= rule.min &&
        magnitude <= rule.max;
}

function generateSequence(
    events,
    distribution = "candidate",
    relationships = {},
    movement = {},
    voicing = {}
) {
    if (!Number.isInteger(events) || events < 1) {
        throw new Error("Invalid number of events.");
    }

    const rootRule = normalizeMovement(movement.root);
    const bassRule = normalizeMovement(movement.bass);

    const candidates = generateCandidates(voicing);
    const tuning = currentSystem.tuning;

    if (!candidates.length) {
        throw new Error("No valid structures available.");
    }

    const isRestricted = rule =>
        rule.direction !== "any" ||
        rule.min !== 0 ||
        rule.max !== Infinity;

    const rootRestricted = isRestricted(rootRule);
    const bassRestricted = isRestricted(bassRule);

    const relationshipRestricted =
        Object.values(relationships)
            .some(mode => mode !== "any");

    // Determine whether two events are compatible.
    function compatible(next, previous) {
        if (relationshipRestricted &&
            !canFollow(next, previous, relationships, tuning)) {
            return false;
        }

        if (rootRestricted) {
            const distance =
                getSoundedRootStep(
                    next.absoluteSteps,
                    next.rootStep,
                    tuning
                ) -
                getSoundedRootStep(
                    previous.absoluteSteps,
                    previous.rootStep,
                    tuning
                );

            if (!matchesMovement(distance, rootRule)) {
                return false;
            }
        }

        if (bassRestricted) {
            const distance =
                next.absoluteSteps[0] -
                previous.absoluteSteps[0];

            if (!matchesMovement(distance, bassRule)) {
                return false;
            }
        }

        return true;
    }

    // Build pools of candidates capable of completing
    // the required number of remaining events.
    const pools = [candidates];

    if (relationshipRestricted ||
        rootRestricted ||
        bassRestricted) {

        for (let remaining = 1;
             remaining < events;
             remaining++) {

            const previousPool = pools[pools.length - 1];

            const viable = previousPool.filter(candidate =>
                previousPool.some(next =>
                    compatible(next, candidate)
                )
            );

            if (!viable.length) {
                throw new Error(
                    "No sequence satisfies the selected " +
                    "relationships and pitch movement."
                );
            }

            // If the pool stops shrinking, additional
            // viability calculations are unnecessary.
            if (viable.length === previousPool.length) {
                break;
            }

            pools.push(viable);
        }
    }

    // Generate the sequence using viable candidates.
    const sequence = [];

    for (let i = 0; i < events; i++) {
        const remaining = events - i - 1;

        let pool = pools[
            Math.min(remaining, pools.length - 1)
        ];

        if (i > 0) {
            pool = pool.filter(candidate =>
                compatible(candidate, sequence[i - 1])
            );
        }

        sequence.push(
            selectCandidate(pool, distribution)
        );
    }

    return sequence;
}

function getInversionBassIntervals(structure, tuning) {
    const seen = new Set();

    return structure.intervals.filter(interval => {
        const pitchClass =
            ((interval % tuning.divisions) + tuning.divisions)
            % tuning.divisions;

        if (seen.has(pitchClass)) {
            return false;
        }

        seen.add(pitchClass);
        return true;
    });
}

function getSelectedInversions(categoryId) {
    return Array.from(
        document.querySelectorAll(
            'input[name="inversion"]:checked'
        )
    )
    .filter(checkbox => checkbox.dataset.category === categoryId)
    .map(checkbox => Number(checkbox.value));
}

function getInvertedIntervals(structure, inversion, tuning) {
    const bassIntervals =
        getInversionBassIntervals(structure, tuning);

    if (!Number.isInteger(inversion) ||
        inversion < 0 ||
        inversion >= bassIntervals.length) {
        throw new Error("Invalid inversion.");
    }

    if (inversion === 0) {
        return [...structure.intervals].sort((a, b) => a - b);
    }

    const bass = bassIntervals[inversion];
    const bassIndex = structure.intervals.indexOf(bass);

    const intervals = [bass];
    const used = new Set(intervals);

    structure.intervals.forEach((interval, index) => {
        if (index === bassIndex) {
            return;
        }

        while (interval <= bass || used.has(interval)) {
            interval += tuning.divisions;
        }

        intervals.push(interval);
        used.add(interval);
    });

    return intervals.sort((a, b) => a - b);
}

function getAnswerOptions() {
    const tuning = currentSystem.tuning;
    const selectedRoots = getSelectedRoots();
    const selectedStructures = new Set(getSelectedStructures());

    const roots = tuning.pitches.filter(pitch =>
        selectedRoots.includes(pitch.step)
    );

    const categories = currentSystem.categories.map(category => {
        const selectedInversions =
            getSelectedInversions(category.id);

        const structures = category.structures
            .filter(structure => selectedStructures.has(structure))
            .map(structure => {
                const positions =
                    getInversionBassIntervals(structure, tuning).length;

                return {
                    id: structure.id,
                    name: structure.name,
                    inversions: selectedInversions.filter(
                        inversion => inversion < positions
                    )
                };
            })
            .filter(structure => structure.inversions.length > 0);

        return {
            id: category.id,
            name: category.name,
            structures
        };
    }).filter(category => category.structures.length > 0);

    const range = getPitchRange(tuning);

    const minRegister = Math.floor(
        range.min / tuning.divisions
    );

    const maxRegister = Math.floor(
        range.max / tuning.divisions
    );

    const registers = [];

    for (let i = minRegister; i <= maxRegister; i++) {
        registers.push(i);
    }

    return {
        roots,
        categories,
        registers,
        registerName: tuning.registers.name
    };
}

function playAnswerEvent(event, arpeggiated = false) {
    const bpm = document.getElementById("bpm");
    const tone = document.getElementById("tone").value;
    const toneLength = document.getElementById("toneLength");

    if (!bpm.checkValidity() ||
        !toneLength.checkValidity() ||
        !Number.isFinite(bpm.valueAsNumber) ||
        !Number.isFinite(toneLength.valueAsNumber)) {
        alert("Invalid playback settings.");
        return;
    }

    const frequencies = getStructureFrequencies(
        event,
        currentSystem.tuning
    );

    const frequencySequence = arpeggiated
        ? frequencies.map(frequency => [frequency])
        : [frequencies];

    playEventSequence(
        frequencySequence,
        bpm.valueAsNumber,
        tone,
        toneLength.valueAsNumber / 100
    ).catch(console.error);
}

function getPitchClassSignature(steps, tuning) {
    return steps.map(step =>
        ((step % tuning.divisions) + tuning.divisions)
        % tuning.divisions
    )
    .sort((a, b) => a - b)
    .join(",");
}

function checkEventAnswer(event, answer) {
    const tuning = currentSystem.tuning;

    const category = currentSystem.categories.find(
        item => item.id === answer.category
    );

    const structure = category?.structures.find(
        item => item.id === answer.structure
    );

    if (!structure ||
        !Number.isInteger(answer.inversion) ||
        answer.inversion < 0 ||
        answer.inversion >=
            getInversionBassIntervals(structure, tuning).length) {
        return false;
    }

    const intervals = getInvertedIntervals(
        structure,
        answer.inversion,
        tuning
    );

    // Align the proposed interpretation with the actual bass.
    const root = event.absoluteSteps[0] - intervals[0];

    const rootStep =
        ((root % tuning.divisions) + tuning.divisions)
        % tuning.divisions;

    if (rootStep !== answer.rootStep) {
        return false;
    }

    const absoluteSteps = intervals.map(
        interval => root + interval
    );

    if (event.voicingMode === "expanded") {
        // Compare harmonic content independently of spacing.
        if (getPitchClassSignature(absoluteSteps, tuning) !==
            getPitchClassSignature(event.absoluteSteps, tuning)) {
            return false;
        }
    } else {
        // Preserve exact-pitch validation for defined voicings.
        if (!hasSameSound(event, { absoluteSteps })) {
            return false;
        }
    }

    // Ensure the proposed root is actually sounding.
    if (!event.absoluteSteps.some(step =>
        ((step % tuning.divisions) + tuning.divisions)
        % tuning.divisions === rootStep
    )) {
        return false;
    }

    // Determine the root register from the actual voicing.
    return getSoundedRootRegister(
        event.absoluteSteps,
        rootStep,
        tuning
    ) === answer.register;
}

function getSoundedRootStep(absoluteSteps, rootStep, tuning) {
    const root = absoluteSteps.find(step =>
        ((step % tuning.divisions) + tuning.divisions)
        % tuning.divisions === rootStep
    );

    if (root === undefined) {
        throw new Error("Sounding root not found.");
    }

    return root;
}

function getSoundedRootRegister(absoluteSteps, rootStep, tuning) {
    return Math.floor(
        getSoundedRootStep(absoluteSteps, rootStep, tuning)
        / tuning.divisions
    );
}

function getMovementSettings(prefix) {
    const direction =
        document.getElementById(`${prefix}Direction`);

    const minimum =
        document.getElementById(`${prefix}MinMovement`);

    const maximum =
        document.getElementById(`${prefix}MaxMovement`);

    if (!minimum.checkValidity() ||
        !maximum.checkValidity()) {
        throw new Error("Invalid pitch movement settings.");
    }

    return {
        direction: direction.value,
        min: minimum.valueAsNumber,
        max: maximum.value === ""
            ? Infinity
            : maximum.valueAsNumber
    };
}