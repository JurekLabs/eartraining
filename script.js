let currentSystem = null;
let generatedSequence = [];
let currentExerciseId = null;

function closeDisplayedExercise(reason) {
    if (currentExerciseId !== null) {
        service.reportActivity("exercise_closed", { exerciseId: currentExerciseId, reason });
        currentExerciseId = null;
    }
}

document.getElementById("preview")
    .addEventListener("click", () => {
        const tone = document.getElementById("tone").value;
        const bpm = document.getElementById("bpm");
        const toneLength = document.getElementById("toneLength");

        if (!bpm.checkValidity() ||
            !toneLength.checkValidity() ||
            !Number.isFinite(bpm.valueAsNumber) ||
            !Number.isFinite(toneLength.valueAsNumber)) {
            alert("Invalid playback settings.");
            return;
        }

        const duration =
            (60 / bpm.valueAsNumber) *
            (toneLength.valueAsNumber / 100);

        playTone(440, duration, tone)
            .catch(console.error);
    });

async function updateMusicalSettings(update) {
    setSettingsControlsBusy(true);

    const tuning = document.getElementById("tuning");
    const library = document.getElementById("structureLibrary");
    const generate = document.getElementById("generateSequence");
    const output = document.getElementById("sequenceOutput");

    tuning.disabled = true;
    library.disabled = true;
    generate.disabled = true;

    closeDisplayedExercise("musical_settings_changed");
    currentSystem = null;
    generatedSequence = [];

    document.getElementById("answerGrid").replaceChildren();
    document.getElementById("structures").replaceChildren();

    document.getElementById("playSequence").disabled = true;
    document.getElementById("checkAll").disabled = true;

    output.textContent = "";

    try {
        await update();
    } catch (error) {
        currentSystem = null;

        document.getElementById("structures").replaceChildren();

        output.textContent = error.message;
        console.error(error);
    } finally {
        tuning.disabled = !tuning.options.length;
        library.disabled = !library.options.length;
        generate.disabled = currentSystem === null;

        setSettingsControlsBusy(false);
    }
}

document.getElementById("tuning")
    .addEventListener("change", event => {
        updateMusicalSettings(() =>
            loadTuning(event.target.value)
        );
    });

document.getElementById("structureLibrary")
    .addEventListener("change", event => {
        updateMusicalSettings(() =>
            loadStructureLibrary(event.target.value)
        );
    });

function readExerciseConfiguration() {
    if (!currentSystem) throw new Error("No musical system loaded.");
    const events = document.getElementById("events");
    if (!events.checkValidity()) {
        throw new Error("Invalid number of events.");
    }

    const distribution =
        document.getElementById("distribution").value;

    const relationships = {
        sound: document.getElementById("relationshipSound").value,
        root: document.getElementById("relationshipRoot").value,
        register: document.getElementById("relationshipRegister").value,
        category: document.getElementById("relationshipCategory").value,
        structure: document.getElementById("relationshipStructure").value,
        inversion: document.getElementById("relationshipInversion").value
    };

    const movement = {
        root: getMovementSettings("root"),
        bass: getMovementSettings("bass")
    };

    const maxVoicingSpan =
        document.getElementById("maxVoicingSpan");

    if (!maxVoicingSpan.checkValidity()) {
        throw new Error("Invalid maximum voicing span.");
    }

    const voicing = {
        mode: document.getElementById("voicingMode").value,
        maxSpan: maxVoicingSpan.value === ""
            ? null
            : maxVoicingSpan.valueAsNumber
    };

    return {
        tuningId: currentSystem.tuning.id,
        libraryId: currentSystem.libraryId,
        selection: readMusicalSelection(currentSystem),
        events: events.valueAsNumber,
        distribution,
        relationships,
        movement,
        voicing,
        playback: readPlaybackSettings()
    };

}

// The normal form and the local guided test share this display adapter.
async function generateDisplayedExercise(request = null, onChecked = null) {
    if (!currentSystem) return null;
    const generate = document.getElementById("generateSequence");
    const tuningSelect = document.getElementById("tuning");
    const librarySelect = document.getElementById("structureLibrary");
    generate.disabled = tuningSelect.disabled = librarySelect.disabled = true;
    setSettingsControlsBusy(true);
    const output = document.getElementById("sequenceOutput");
    const testPlay = document.getElementById("playSequence");
    const answerGrid = document.getElementById("answerGrid");
    testPlay.disabled = true;
    document.getElementById("checkAll").disabled = true;
    closeDisplayedExercise("new_exercise_requested");
    generatedSequence = [];
    answerGrid.replaceChildren();
    output.textContent = "";

    try {
        if (request && (request.tuningId !== currentSystem.tuning.id ||
            request.libraryId !== currentSystem.libraryId)) {
            throw new Error("The planned exercise does not match the loaded musical system.");
        }
        const exercise = await service.generateExercise(
            request ?? readExerciseConfiguration()
        );

        currentExerciseId = exercise.id;
        generatedSequence = exercise.sequence;
        renderAnswerGrid(
            generatedSequence,
            exercise.answerOptions,
            (event, arpeggiated) => playAnswerEvent(event, arpeggiated,
                exercise.id, exercise.sequence.indexOf(event)),
            async (index, answer) => {
                const correct = await service.checkAnswer(exercise.id, index, answer);
                if (onChecked) {
                    // Local guided testing is optional and cannot change the verdict.
                    try { onChecked(exercise.id, index, correct); }
                    catch (error) { console.warn("Guided test progress:", error); }
                }
                return correct;
            }
        );

        output.textContent = "";
        testPlay.disabled = false;
        document.getElementById("checkAll").disabled =
            generatedSequence.length <= 1;
        return exercise;

    } catch (error) {
        closeDisplayedExercise("exercise_failed");
        generatedSequence = [];
        answerGrid.replaceChildren();
        output.textContent = error.message;
        testPlay.disabled = true;
        document.getElementById("checkAll").disabled = true;
        return null;
    } finally {
        generate.disabled = currentSystem === null;
        tuningSelect.disabled = !tuningSelect.options.length;
        librarySelect.disabled = !librarySelect.options.length;
        setSettingsControlsBusy(false);
    }
}

document.getElementById("generateSequence")
    .addEventListener("click", () => generateDisplayedExercise());

document.getElementById("playSequence")
    .addEventListener("click", () => {
        if (!generatedSequence.length) {
            return;
        }

        const bpm = document.getElementById("bpm");
        const tone = document.getElementById("tone").value;

        if (!bpm.checkValidity() ||
            !Number.isFinite(bpm.valueAsNumber)) {
            alert("Invalid BPM.");
            return;
        }

        const frequencySequence = generatedSequence.map(
            event => event.frequencies
        );

        const toneLength = document.getElementById("toneLength");

        if (!toneLength.checkValidity() ||
            !Number.isFinite(toneLength.valueAsNumber)) {
            alert("Invalid tone length.");
            return;
        }

        service.reportActivity("sequence_played", {
            exerciseId: currentExerciseId,
            playback: { bpm: bpm.valueAsNumber, tone, toneLength: toneLength.valueAsNumber / 100 }
        });

        playEventSequence(
            frequencySequence,
            bpm.valueAsNumber,
            tone,
            toneLength.valueAsNumber / 100
        ).catch(console.error);
    });

document.getElementById("checkAll")
    .addEventListener("click", () => {
        document.querySelectorAll(
            '#answerGrid button[data-check-answer]'
        ).forEach(button => {
            button.click();
        });
    });

const configurationReady = initializeConfigurationPersistence();