// Configuration persistence for Free Ear; storage.js owns the storage backend.
const settingsKey = "settings";
const settingsVersion = 1;

const settingsFieldIds = [
    "bpm", "events", "distribution",
    "relationshipSound", "relationshipRoot", "relationshipRegister",
    "relationshipCategory", "relationshipStructure", "relationshipInversion",
    "rootDirection", "rootMinMovement", "rootMaxMovement",
    "bassDirection", "bassMinMovement", "bassMaxMovement",
    "tone", "toneLength", "voicingMode", "maxVoicingSpan"
];
const optionalNumberFields = new Set([
    "rootMaxMovement", "bassMaxMovement", "maxVoicingSpan"
]);
//const settingsRegisterIds = ["minimumRegister", "maximumRegister"];
const settingsRegisterIds = [
    "minimumPitch",
    "minimumRegister",
    "maximumPitch",
    "maximumRegister"
];
function settingsElement(id) {
    return document.getElementById(id);
}

function readSavedConfiguration() {
    const saved = storage.load(settingsKey);
    return saved && saved.version === settingsVersion &&
        typeof saved.tuning === "string" &&
        typeof saved.library === "string" &&
        saved.fields && typeof saved.fields === "object" &&
        saved.registers && typeof saved.registers === "object" &&
        saved.checkboxes && typeof saved.checkboxes === "object"
        ? saved : null;
}

function configurationCheckboxes() {
    return Array.from(document.querySelectorAll(
        '#configuration input[name="root"], ' +
        '#configuration input[name="structure"], ' +
        '#configuration input[name="inversion"]'
    ));
}

function configurationCheckboxKey(input) {
    return JSON.stringify([
        input.name,
        input.dataset.category ?? input.dataset.family ?? "",
        input.value
    ]);
}

function validSettingsField(input) {
    return input.checkValidity() &&
        (input.type !== "number" || input.value !== "" ||
            optionalNumberFields.has(input.id));
}

function captureConfiguration() {
    function captureFields(ids) {
        return Object.fromEntries(ids.map(id => {
            const input = settingsElement(id);
            if (!validSettingsField(input)) {
                throw new Error(`Invalid setting: ${id}.`);
            }
            return [id, input.value];
        }));
    }

    readPitchRange(currentSystem.tuning);

    return {
        version: settingsVersion,
        tuning: settingsElement("tuning").value,
        library: settingsElement("structureLibrary").value,
        fields: captureFields(settingsFieldIds),
        registers: captureFields(settingsRegisterIds),
        checkboxes: Object.fromEntries(configurationCheckboxes().map(input =>
            [configurationCheckboxKey(input), input.checked]
        ))
    };
}

function preferredSettingsOption(select, preferred) {
    return Array.from(select.options).some(option => option.value === preferred)
        ? preferred : (select.options[0]?.value ?? "");
}

// Call only after the selected tuning and library have rendered their controls.
function applySavedConfiguration(saved) {
    let adjusted = false;

    function restoreFields(ids, values) {
        for (const id of ids) {
            const value = values[id];
            if (typeof value !== "string") continue;

            const input = settingsElement(id);
            const previous = input.value;
            input.value = value;

            if (input.value !== value || !validSettingsField(input)) {
                input.value = previous;
                adjusted = true;
            }
        }
    }

    restoreFields(settingsFieldIds, saved.fields);

    const sameTuning = settingsElement("tuning").value === saved.tuning;
    const sameLibrary = sameTuning &&
        settingsElement("structureLibrary").value === saved.library;

    if (sameTuning) {
        const originalRegisters = Object.fromEntries(settingsRegisterIds.map(id =>
            [id, settingsElement(id).value]
        ));
        restoreFields(settingsRegisterIds, saved.registers);
//        if (settingsElement("minimumRegister").valueAsNumber >
//            settingsElement("maximumRegister").valueAsNumber) {
//            restoreFields(settingsRegisterIds, originalRegisters);
//            adjusted = true;
//        }
        try {
            readPitchRange(currentSystem.tuning);
        } catch (error) {
            restoreFields(settingsRegisterIds, originalRegisters);
            adjusted = true;
        }
    }

    const checkboxes = configurationCheckboxes();
    for (const input of checkboxes) {
        if (input.name === "root" ? !sameTuning : !sameLibrary) continue;
        const value = saved.checkboxes[configurationCheckboxKey(input)];
        if (typeof value === "boolean") input.checked = value;
    }

    // Recalculate the existing All/indeterminate controls after restoration.
    for (const input of checkboxes) {
        input.dispatchEvent(new Event("change", { bubbles: true }));
    }

    return adjusted || !sameTuning || !sameLibrary;
}

function setSettingsStatus(message) {
    settingsElement("settingsStatus").textContent = message;
}

function setSettingsControlsBusy(busy) {
    settingsElement("saveSettings").disabled = busy || !currentSystem;
    settingsElement("loadSettings").disabled = busy ||
        !settingsElement("tuning").options.length || !readSavedConfiguration();
    settingsElement("resetSettings").disabled = busy;
}

function showRestoredSettings(adjusted) {
    setSettingsStatus(adjusted
        ? "Settings loaded. Unavailable selections were replaced with defaults."
        : "Saved settings loaded.");
}

async function initializeConfigurationPersistence() {
    settingsElement("saveSettings").addEventListener("click", () => {
        try {
            const saved = storage.save(settingsKey, captureConfiguration());
            setSettingsStatus(saved ? "Settings saved in this browser."
                : "Unable to save settings in this browser.");
        } catch (error) {
            setSettingsStatus(error.message);
        }
        setSettingsControlsBusy(false);
    });

    settingsElement("loadSettings").addEventListener("click", async () => {
        const saved = readSavedConfiguration();
        if (!saved) {
            setSettingsStatus("No compatible saved settings found.");
            setSettingsControlsBusy(false);
            return;
        }
        if (!confirm("Load saved settings? Unsaved changes and the current exercise will be discarded.")) return;

        setSettingsStatus("");
        await updateMusicalSettings(async () => {
            const select = settingsElement("tuning");
            select.value = preferredSettingsOption(select, saved.tuning);
            await loadTuning(select.value, saved.library);
            showRestoredSettings(applySavedConfiguration(saved));
        });
        if (!currentSystem) setSettingsStatus("Unable to load saved settings. See the exercise message.");
    });

    settingsElement("resetSettings").addEventListener("click", () => {
        if (!confirm("Reset to default settings? Your saved configuration and current exercise will be discarded.")) return;
        if (storage.remove(settingsKey)) {
            location.reload();
        } else {
            setSettingsStatus("Unable to remove saved settings in this browser.");
        }
    });

    const saved = readSavedConfiguration();
    await updateMusicalSettings(async () => {
        await loadMusicalCatalogs(saved?.tuning, saved?.library);
        if (saved) showRestoredSettings(applySavedConfiguration(saved));
    });
}
