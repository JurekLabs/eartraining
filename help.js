// Contextual help for Free Ear. No musical or persistence state is changed.
(() => {
    const sections = {
        configuration: "Set the material, sequence rules and playback sound for future exercises. Expand the sections to change their settings, then generate a sequence.",
        sequenceSettings: "Control the number and timing of events, their selection probabilities and the relationships between consecutive events.",
        basicSettings: "Set the playback tempo and the total number of events, including the reference.",
        probabilitySettings: "Choose how eligible candidates are weighted when each event is selected. This controls probabilities, not guaranteed quotas.",
        relationshipSettings: "Require consecutive events to share or change particular properties. Unrestricted allows either. All selected rules must be satisfied together, including between the reference and the next event.",
        movementSettings: "Limit the direction and distance of movement between consecutive sounding roots and bass pitches. Distances use steps of the selected tuning, not necessarily semitones.",
        soundSettings: "Choose the synthesized tone and its duration. These affect playback, not harmonic identity or answer checking.",
        musicalSettings: "Define which musical events may be generated: tuning, harmonic vocabulary, roots, pitch range, voicing and inversions.",
        musicalSelectionSettings: "Choose a tuning system and a compatible structure library. Changing either clears the current exercise.",
        rootSettings: "Choose pitch classes that may serve as harmonic roots. Other pitches can still occur within a structure. All selects or deselects every root.",
        registerSettings: "Set the inclusive lowest and highest sounding pitches. Every note of every generated event must fit within this range, not just its root.",
        voicingSettings: "Control the spacing of the notes within an event while preserving its harmonic content and inversion.",
        harmonicSettings: "Choose the permitted structures and inversions. A structure needs at least one compatible selected inversion. All controls every structure and inversion in the library; a dash means only some are selected."
    };

    const fields = {
        bpm: "Playback tempo in beats per minute. During sequence playback, one event begins on each beat. Arpeggiation plays one note per beat.",
        events: "Total number of events in an exercise, including the first, known reference. Four events means three events to identify.",
        distribution: "By Candidate: every eligible realization has equal probability.\n\nBy Structure: every eligible structure has equal probability, then a realization is selected uniformly.\n\nBy Category: every eligible category has equal probability, then a structure and realization are selected uniformly within their respective groups.\n\nThe probabilities apply after range and sequence constraints have been considered.",
        relationshipSound: "Compares the complete sounding pitch arrays, including registers. Must Change excludes exact audible pitch repetitions; Must Stay the Same requires identical pitches even if their theoretical interpretation changes. This is not a tone or instrument setting.",
        relationshipRoot: "Compares the root pitch class, regardless of register. For example, C3 and C4 share the same root pitch class.",
        relationshipRegister: "Compares the register of the lowest sounding occurrence of the harmonic root, not the register of the bass. The root pitch class may still change.",
        relationshipCategory: "Compares the assigned structure category, such as Triads or Seventh Chords. Must Stay the Same keeps consecutive events in the same category, not necessarily the same structure.",
        relationshipStructure: "Compares the assigned harmonic definition within its category. Must Stay the Same can still allow different roots, inversions and voicings.",
        relationshipInversion: "Compares the assigned inversion number. Root Position is inversion zero. Equal inversion numbers need not imply equal bass pitches or harmonic structures.",
        rootDirection: "Unrestricted permits either direction or no movement. Ascending requires the lowest sounding root to rise; Descending requires it to fall, including changes of register.",
        rootMinMovement: "Smallest permitted absolute distance between consecutive lowest sounding roots, in tuning-system steps. Zero allows no movement unless the direction requires a rise or fall.",
        rootMaxMovement: "Largest permitted absolute distance between consecutive lowest sounding roots, in tuning-system steps. Leave blank for no limit. Zero fixes the sounding root to the same absolute pitch.",
        bassDirection: "Unrestricted permits either direction or no movement. Ascending requires the lowest sounding pitch to rise; Descending requires it to fall. The bass need not be the harmonic root.",
        bassMinMovement: "Smallest permitted absolute distance between consecutive bass pitches, in tuning-system steps. Zero allows no movement unless the direction requires a rise or fall.",
        bassMaxMovement: "Largest permitted absolute distance between consecutive bass pitches, in tuning-system steps. Leave blank for no limit. Zero keeps the bass on the same absolute pitch.",
        tone: "Choose the waveform or synthesized piano-like tone used for playback. Different tones can help practice recognition independently of timbre.",
        toneLength: "Duration of each sounding event or arpeggiated note as a percentage of one beat. Lower values leave more silence before the next beat; 100% lasts a full beat.",
        tuning: "Defines the pitch positions, pitch names, frequency reference and register system. A tuning-system step is 100 cents in 12-EDO, 1200/19 cents in 19-EDO and 50 cents in 24-EDO.",
        structureLibrary: "Choose a collection of harmonic definitions and categories written for the selected tuning. Only compatible libraries are offered.",
        minimumPitch: "Pitch within the selected tuning period at the lower range boundary. Combine it with the minimum register to specify an exact sounding pitch. It need not be an enabled root.",
        minimumRegister: "Register of the lower pitch boundary. Together with the minimum note, it determines the lowest permitted sounding pitch.",
        maximumPitch: "Pitch within the selected tuning period at the upper range boundary. Combine it with the maximum register to specify an exact sounding pitch. It need not be an enabled root.",
        maximumRegister: "Register of the upper pitch boundary. Together with the maximum note, it determines the highest permitted sounding pitch. The upper boundary must not be below the lower one.",
        voicingMode: "Defined Voicing uses the library's intervals and the engine's deterministic inversion voicing.\n\nExpanded Voicing also permits each non-bass pitch to rise by one tuning period, preserving the pitch-class content and bass. It does not add or omit notes or guarantee playable instrumental fingerings.",
        maxVoicingSpan: "Maximum distance from the bass to the highest sounding pitch, in tuning-system steps. Leave blank for no additional limit. This constrains spacing, not physical finger reach on an instrument."
    };

    const legends = {
        rootDirection: "Movement of the lowest sounding occurrence of the harmonic root, including register changes. This may differ from bass movement.",
        bassDirection: "Movement of the lowest sounding pitch, whether or not it is the harmonic root.",
        minimumPitch: "The lower endpoint is inclusive. Choose a note and its register independently of the enabled roots.",
        maximumPitch: "The upper endpoint is inclusive. Choose a note and its register independently of the enabled roots."
    };

    const actions = {
        preview: "Hear a reference tone at 440 Hz with the current tone, tempo and tone length.",
        saveSettings: "Save the current configuration in this browser, replacing the previous saved configuration. It will be restored automatically on your next visit.",
        loadSettings: "Restore the last explicitly saved configuration. Unsaved changes and the current exercise are discarded after confirmation.",
        resetSettings: "Delete the saved configuration and reload the application defaults after confirmation. This does not clear unrelated stored data.",
        generateSequence: "Generate a new exercise using the current settings. The first event is the known reference. If the constraints cannot be satisfied, an error is shown.",
        playSequence: "Play every event in the generated exercise in order, using the current playback settings.",
        checkAll: "Evaluate all non-reference answers. Incomplete answers are marked separately from incorrect answers."
    };

    const categoryHelp = "Select the structures to practice within this category, and their permitted inversions below. The header's All checkbox controls both structures and inversions in this category.";
    const inversionHelp = "Select which inversion numbers are permitted in this category. Root Position places the root in the bass; other positions use distinct pitch classes from the structure definition. Not every structure supports every inversion.";

    const tooltip = document.createElement("div");
    tooltip.id = "freeEarHelpTooltip";
    tooltip.className = "help-tooltip";
    tooltip.setAttribute("role", "tooltip");
    tooltip.hidden = true;
    document.body.appendChild(tooltip);

    let active = null;
    let pinned = false;
    let closeTimer;

    function hide() {
        clearTimeout(closeTimer);
        if (active) active.removeAttribute("aria-describedby");
        active = null;
        pinned = false;
        tooltip.hidden = true;
    }

    function position() {
        if (!active || tooltip.hidden) return;
        if (!active.isConnected || !active.getClientRects().length) {
            hide();
            return;
        }
        const anchor = active.getBoundingClientRect();
        const width = document.documentElement.clientWidth;
        const height = document.documentElement.clientHeight;
        if (anchor.bottom < 0 || anchor.top > height) {
            hide();
            return;
        }
        const box = tooltip.getBoundingClientRect();
        const margin = 8;
        const left = Math.max(margin, Math.min(anchor.left,
            width - box.width - margin));
        const below = anchor.bottom + margin;
        const above = anchor.top - box.height - margin;
        const top = below + box.height <= height - margin ? below :
            above >= margin ? above :
                Math.max(margin, height - box.height - margin);
        tooltip.style.left = `${left}px`;
        tooltip.style.top = `${top}px`;
    }

    function show(trigger, text, keepOpen = false) {
        clearTimeout(closeTimer);
        if (active !== trigger) hide();
        active = trigger;
        pinned = pinned || keepOpen;
        tooltip.textContent = text;
        tooltip.hidden = false;
        trigger.setAttribute("aria-describedby", tooltip.id);
        position();
    }

    function scheduleHide(trigger) {
        clearTimeout(closeTimer);
        if (!pinned) {
            closeTimer = setTimeout(() => {
                if (active === trigger && !pinned &&
                    document.activeElement !== trigger &&
                    !trigger.matches(":hover") && !tooltip.matches(":hover")) hide();
            }, 180);
        }
    }

    function makeTrigger(title, text) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "help-trigger";
        button.textContent = "i";
        button.setAttribute("aria-label", `Help: ${title}`);

        button.addEventListener("pointerenter", event => {
            if (event.pointerType !== "touch" && (!pinned || active === button)) {
                show(button, text);
            }
        });
        button.addEventListener("pointerleave", () => scheduleHide(button));
        button.addEventListener("focus", () => show(button, text));
        button.addEventListener("blur", () => scheduleHide(button));
        button.addEventListener("click", event => {
            event.preventDefault();
            event.stopPropagation();
            if (active === button && pinned) hide();
            else show(button, text, true);
        });
        // Do not let keyboard activation propagate to a disclosure header.
        button.addEventListener("keydown", event => {
            if (event.key === " " || event.key === "Enter") event.stopPropagation();
        });
        return button;
    }

    function attachHeading(heading, text) {
        if (!heading || heading.querySelector(":scope > .help-trigger")) return;
        const title = Array.from(heading.childNodes)
            .filter(node => node.nodeType === Node.TEXT_NODE)
            .map(node => node.textContent).join(" ").trim();
        const master = heading.querySelector(":scope > .summary-toggle");
        heading.insertBefore(makeTrigger(title || "Selection", text), master);
    }

    function attachLabel(id, text) {
        const label = document.querySelector(`#configuration label[for="${id}"]`);
        if (!label || label.parentElement.classList.contains("help-label")) return;
        const wrapper = document.createElement("div");
        wrapper.className = "help-label";
        const title = label.textContent.trim();
        label.before(wrapper);
        wrapper.append(label, makeTrigger(title, text));
    }

    function attachAction(id, text) {
        const action = document.getElementById(id);
        if (!action || action.parentElement.classList.contains("help-action")) return;
        const wrapper = document.createElement("span");
        wrapper.className = "help-action";
        if (id === "preview") wrapper.classList.add("help-preview");
        action.before(wrapper);
        wrapper.append(action, makeTrigger(action.textContent.trim(), text));
    }

    function refreshHeadings() {
        for (const [id, text] of Object.entries(sections)) {
            attachHeading(document.querySelector(`#${id} > summary`), text);
        }
        for (const [id, text] of Object.entries(legends)) {
            const legend = document.getElementById(id)?.closest("fieldset")
                ?.querySelector(":scope > legend");
            attachHeading(legend, text);
        }
        const structures = document.getElementById("structures");
        if (structures) {
            for (const heading of structures.querySelectorAll("details > summary")) {
                const isInversion = !!heading.parentElement.parentElement.closest("#structures details");
                attachHeading(heading, isInversion ? inversionHelp : categoryHelp);
            }
        }
    }

    // Attach only to existing elements; no edits to their IDs or values.
    for (const [id, text] of Object.entries(fields)) attachLabel(id, text);
    for (const [id, text] of Object.entries(actions)) attachAction(id, text);
    refreshHeadings();

    // Tuning changes replace register heading text and rebuild categories.
    // Reattach only missing icons, leaving checkbox and disclosure logic alone.
    const configuration = document.getElementById("configuration");
    if (configuration) {
        new MutationObserver(() => {
            if (active && !active.isConnected) hide();
            refreshHeadings();
        }).observe(configuration, { childList: true, subtree: true });
        configuration.addEventListener("toggle", position, true);
    }

    tooltip.addEventListener("pointerenter", () => clearTimeout(closeTimer));
    tooltip.addEventListener("pointerleave", () => {
        if (active) scheduleHide(active);
    });
    document.addEventListener("pointerdown", event => {
        if (active && !active.contains(event.target) &&
            !tooltip.contains(event.target)) hide();
    }, true);
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && active) {
            event.preventDefault();
            hide();
        }
    });
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
})();
