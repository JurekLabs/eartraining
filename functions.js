// Browser configuration adapters and musical UI setup.
let tuningCatalog = [];
let structureCatalog = [];
let selectedTuning = null;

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
    [tuningCatalog, structureCatalog] = await service.getCatalogs();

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

    const tuning = await service.loadTuning(id);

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
    const library = await service.loadLibrary(selectedTuning?.id, id);
    currentSystem = {
        tuning: selectedTuning,
        libraryId: library.id,
        categories: library.categories
    };
    renderStructures(currentSystem.categories);
}

function getSelectedRoots() {
    return Array.from(
        document.querySelectorAll(
            'input[name="root"]:checked'
        ),
        checkbox => Number(checkbox.value)
    );
}

function getSelectedStructureIds() {
    return Array.from(
        document.querySelectorAll('input[name="structure"]:checked'),
        checkbox => checkbox.value
    );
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

function readPitchRange(tuning) {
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

    // UI validation only; the engine independently validates and converts
    // endpoints into absolute pitch coordinates when generating an exercise.
    if (minRegister > maxRegister ||
        (minRegister === maxRegister && minStep > maxStep)) {
        throw new Error("Minimum pitch cannot exceed maximum pitch.");
    }

    return { minStep, minRegister, maxStep, maxRegister };
}

// Snapshot playback settings; duration is a fraction of one beat.
function readPlaybackSettings() {
    const bpm = document.getElementById("bpm");
    const length = document.getElementById("toneLength");
    return {
        bpm: bpm.checkValidity() && Number.isFinite(bpm.valueAsNumber) ? bpm.valueAsNumber : null,
        tone: document.getElementById("tone").value,
        toneLength: length.checkValidity() && Number.isFinite(length.valueAsNumber) ? length.valueAsNumber / 100 : null
    };
}

function playAnswerEvent(event, arpeggiated = false, exerciseId = null, eventIndex = null) {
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

    const frequencies = event.frequencies;

    const frequencySequence = arpeggiated
        ? frequencies.map(frequency => [frequency])
        : [frequencies];

    service.reportActivity(arpeggiated ? "event_arpeggiated" : "event_played", {
        exerciseId, eventIndex,
        playback: { bpm: bpm.valueAsNumber, tone, toneLength: toneLength.valueAsNumber / 100 }
    });

    playEventSequence(
        frequencySequence,
        bpm.valueAsNumber,
        tone,
        toneLength.valueAsNumber / 100
    ).catch(console.error);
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
            ? null
            : maximum.valueAsNumber
    };
}

function readMusicalSelection(system) {
    return {
        roots: getSelectedRoots(),
        structureIds: getSelectedStructureIds(),
        inversionsByCategory: Object.fromEntries(system.categories.map(category =>
            [category.id, getSelectedInversions(category.id)]
        )),
        endpoints: readPitchRange(system.tuning)
    };
}
