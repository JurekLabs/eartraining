async function loadSystems() {
    const response = await fetch("systems/index.json");
    const systems = await response.json();

    const select = document.getElementById("system");

    select.replaceChildren();

    systems.forEach(system => {
        const option = document.createElement("option");

        option.value = system.file;
        option.textContent = system.name;

        select.appendChild(option);
    });

    if (select.value) {
        await loadSystem(select.value);
    }
}

async function loadSystem(file) {
    const response = await fetch(`systems/${file}`);

    if (!response.ok) {
        throw new Error(`Unable to load system: ${file}`);
    }

    currentSystem = await response.json();

    renderRoots(currentSystem.tuning);
    renderRegisters(currentSystem.tuning);
    renderStructures(currentSystem.families);

    console.log("Loaded musical system:", currentSystem);
}

function getFrequency(step, octave, tuning) {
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

    return currentSystem.families
        .flatMap(family => family.structures)
        .filter(structure =>
            selectedIds.includes(structure.id)
        );
}

function generateStructure() {
    const tuning = currentSystem.tuning;
    const roots = getSelectedRoots();
    const structures = new Set(getSelectedStructures());
    const range = getPitchRange(tuning);

    const candidates = [];

    for (const family of currentSystem.families) {
        const inversions = getSelectedInversions(family.id);

        for (const structure of family.structures) {
            if (!structures.has(structure)) {
                continue;
            }

            const bassIntervals =
                getInversionBassIntervals(structure, tuning);

            for (const inversion of inversions) {
                if (inversion >= bassIntervals.length) {
                    continue;
                }

                const intervals = getInvertedIntervals(
                    structure,
                    inversion,
                    tuning
                );

                for (
                    let root = range.min - intervals[0];
                    root <= range.max - intervals[0];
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

                    if (!isStructureInRange(absoluteSteps, range)) {
                        continue;
                    }

                    candidates.push({
                        root,
                        rootStep,
                        structure,
                        inversion,
                        absoluteSteps
                    });
                }
            }
        }
    }

    if (!candidates.length) {
        throw new Error("No valid structures available.");
    }

    return candidates[
        Math.floor(Math.random() * candidates.length)
    ];
}

function getStructureFrequencies(generated, tuning) {
    return generated.absoluteSteps.map(step =>
        getAbsoluteFrequency(step, tuning)
    );
}

function getAbsoluteStep(step, register, tuning) {
    return register * tuning.divisions + step;
}

function getPitchRange(tuning) {
    const minimum = document.getElementById("minimumRegister");
    const maximum = document.getElementById("maximumRegister");

    const min = minimum.valueAsNumber;
    const max = maximum.valueAsNumber;

    if (!minimum.checkValidity() ||
        !maximum.checkValidity() ||
        !Number.isInteger(min) ||
        !Number.isInteger(max) ||
        min > max) {
        throw new Error("Invalid pitch range.");
    }

    return {
        min: getAbsoluteStep(0, min, tuning),
        max: getAbsoluteStep(
            tuning.divisions - 1, max, tuning
        )
    };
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

function generateSequence(events) {
    if (!Number.isInteger(events) || events < 1) {
        throw new Error("Invalid number of events.");
    }

    const sequence = [];

    for (let i = 0; i < events; i++) {
        sequence.push(generateStructure());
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

function getSelectedInversions(familyId) {
    return Array.from(
        document.querySelectorAll(
            'input[name="inversion"]:checked'
        )
    )
    .filter(checkbox => checkbox.dataset.family === familyId)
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

    const families = currentSystem.families.map(family => {
        const selectedInversions =
            getSelectedInversions(family.id);

        const structures = family.structures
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
            id: family.id,
            name: family.name,
            structures
        };
    }).filter(family => family.structures.length > 0);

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
        families,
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

function checkEventAnswer(event, answer) {
    const tuning = currentSystem.tuning;

    const family = currentSystem.families.find(
        item => item.id === answer.family
    );

    const structure = family?.structures.find(
        item => item.id === answer.structure
    );

    if (!structure) {
        return false;
    }

    const intervals = getInvertedIntervals(
        structure,
        answer.inversion,
        tuning
    );

    // Align the proposed structure with the actual bass.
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

    const rootRegister = getSoundedRootRegister(
        absoluteSteps,
        rootStep,
        tuning
    );

    if (rootRegister !== answer.register) {
        return false;
    }

    return absoluteSteps.length === event.absoluteSteps.length &&
        absoluteSteps.every(
            (step, index) => step === event.absoluteSteps[index]
        );
}

function getSoundedRootRegister(absoluteSteps, rootStep, tuning) {
    const root = absoluteSteps.find(step =>
        ((step % tuning.divisions) + tuning.divisions)
        % tuning.divisions === rootStep
    );

    if (root === undefined) {
        throw new Error("Sounding root not found.");
    }

    return Math.floor(root / tuning.divisions);
}