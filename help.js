// Contextual help for Free Ear. No musical or persistence state is changed.
(() => {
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
//        rootMinMovement: "Smallest permitted absolute distance between consecutive lowest sounding roots, in tuning-system steps. Zero allows no movement unless the direction requires a rise or fall.",
//        rootMaxMovement: "Largest permitted absolute distance between consecutive lowest sounding roots, in tuning-system steps. Leave blank for no limit. Zero fixes the sounding root to the same absolute pitch.",
        rootMinMovement: "Smallest permitted absolute distance between consecutive lowest sounding roots, measured in tuning-system steps. Steps may represent unequal acoustic intervals. Zero allows no movement unless the direction requires a rise or fall.",
        rootMaxMovement: "Largest permitted absolute distance between consecutive lowest sounding roots, measured in tuning-system steps. Steps may represent unequal acoustic intervals. Leave blank for no limit. Zero fixes the sounding root to the same absolute pitch.",
        bassDirection: "Unrestricted permits either direction or no movement. Ascending requires the lowest sounding pitch to rise; Descending requires it to fall. The bass need not be the harmonic root.",
//        bassMinMovement: "Smallest permitted absolute distance between consecutive bass pitches, in tuning-system steps. Zero allows no movement unless the direction requires a rise or fall.",
//        bassMaxMovement: "Largest permitted absolute distance between consecutive bass pitches, in tuning-system steps. Leave blank for no limit. Zero keeps the bass on the same absolute pitch.",
        bassMinMovement: "Smallest permitted absolute distance between consecutive bass pitches, measured in tuning-system steps. Steps may represent unequal acoustic intervals. Zero allows no movement unless the direction requires a rise or fall.",
        bassMaxMovement: "Largest permitted absolute distance between consecutive bass pitches, measured in tuning-system steps. Steps may represent unequal acoustic intervals. Leave blank for no limit. Zero keeps the bass on the same absolute pitch.",
        tone: "Choose the waveform or synthesized piano-like tone used for playback. Different tones can help practice recognition independently of timbre.",
        toneLength: "Duration of each sounding event or arpeggiated note as a percentage of one beat. Lower values leave more silence before the next beat; 100% lasts a full beat.",
//        tuning: "Defines the pitch positions, pitch names, frequency reference and register system. A tuning-system step is 100 cents in 12-EDO, 1200/19 cents in 19-EDO and 50 cents in 24-EDO.",
//        structureLibrary: "Choose a collection of harmonic definitions and categories written for the selected tuning. Only compatible libraries are offered.",
        tuning: "Defines the available pitch positions, pitch names, frequency reference and register system. Tunings may divide a repeating period equally or define individual pitch positions. A tuning-system step represents movement between adjacent pitch positions and does not necessarily correspond to a constant frequency interval.",
        structureLibrary: "Choose a collection of musical structures and categories written for the selected tuning. Structures are defined using pitch-step offsets. In unequal tunings, transposing a structure preserves its pitch-step pattern but may change its acoustic interval relationships. Only compatible libraries are offered.",
        minimumPitch: "Pitch within the selected tuning period at the lower range boundary. Combine it with the minimum register to specify an exact sounding pitch. It need not be an enabled root.",
        minimumRegister: "Register of the lower pitch boundary. Together with the minimum note, it determines the lowest permitted sounding pitch.",
        maximumPitch: "Pitch within the selected tuning period at the upper range boundary. Combine it with the maximum register to specify an exact sounding pitch. It need not be an enabled root.",
        maximumRegister: "Register of the upper pitch boundary. Together with the maximum note, it determines the highest permitted sounding pitch. The upper boundary must not be below the lower one.",
        voicingMode: "Defined Voicing uses the library's intervals and the engine's deterministic inversion voicing.\n\nExpanded Voicing also permits each non-bass pitch to rise by one tuning period, preserving the pitch-class content and bass. It does not add or omit notes or guarantee playable instrumental fingerings.",
//        maxVoicingSpan: "Maximum distance from the bass to the highest sounding pitch, in tuning-system steps. Leave blank for no additional limit. This constrains spacing, not physical finger reach on an instrument."
        maxVoicingSpan: "Maximum distance from the bass to the highest sounding pitch, measured in tuning-system steps. In unequal tunings, the same step span may correspond to different acoustic intervals. Leave blank for no additional limit. This constrains pitch spacing, not physical finger reach on an instrument."
    };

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
        button.addEventListener("keydown", event => {
            if (event.key === " " || event.key === "Enter") event.stopPropagation();
        });
        return button;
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

    // Help belongs only to individual configuration fields.
    for (const [id, text] of Object.entries(fields)) attachLabel(id, text);

    document.getElementById("configuration")
        ?.addEventListener("toggle", position, true);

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
