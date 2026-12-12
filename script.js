let currentSystem = null;
let generatedSequence = [];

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

document.getElementById("system")
    .addEventListener("change", event => {
        generatedSequence = [];

        document.getElementById("answerGrid").replaceChildren();
        document.getElementById("sequenceOutput").textContent = "";
        document.getElementById("playSequence").disabled = true;

        loadSystem(event.target.value)
            .catch(console.error);
    });

document.getElementById("generateSequence")
    .addEventListener("click", () => {
        const output = document.getElementById("sequenceOutput");
        const events = document.getElementById("events");
        const testPlay = document.getElementById("playSequence");
        const answerGrid = document.getElementById("answerGrid");

        try {
            if (!events.checkValidity()) {
                throw new Error("Invalid number of events.");
            }

            const distribution =
                document.getElementById("distribution").value;

            const relationships = {
                sound: document.getElementById("relationshipSound").value,
                root: document.getElementById("relationshipRoot").value,
                register: document.getElementById("relationshipRegister").value,
                family: document.getElementById("relationshipFamily").value,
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
                    ? Infinity
                    : maxVoicingSpan.valueAsNumber
            };

            generatedSequence = generateSequence(
                events.valueAsNumber,
                distribution,
                relationships,
                movement,
                voicing
            );

            renderAnswerGrid(
                generatedSequence,
                getAnswerOptions(),
                playAnswerEvent
            );

            output.textContent = "";
            testPlay.disabled = false;
            document.getElementById("checkAll").disabled =
                generatedSequence.length <= 1;

        } catch (error) {
            generatedSequence = [];
            answerGrid.replaceChildren();
            output.textContent = error.message;
            testPlay.disabled = true;
            document.getElementById("checkAll").disabled = true;
        }
    });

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
            structure => getStructureFrequencies(
                structure,
                currentSystem.tuning
            )
        );

        const toneLength = document.getElementById("toneLength");

        if (!toneLength.checkValidity() ||
            !Number.isFinite(toneLength.valueAsNumber)) {
            alert("Invalid tone length.");
            return;
        }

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

loadSystems().catch(console.error);