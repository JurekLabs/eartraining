//function renderRoots(tuning) {
//    const container = document.getElementById("roots");
//
//    container.replaceChildren();
//
//    tuning.pitches.forEach(pitch => {
//        const label = document.createElement("label");
//        const checkbox = document.createElement("input");
//
//        checkbox.type = "checkbox";
//        checkbox.name = "root";
//        checkbox.value = pitch.step;
//        checkbox.checked = true;
//
//        label.append(
//            checkbox,
//            pitch.names.join(" / ")
//        );
//
//        container.appendChild(label);
//    });
//
//    container.prepend(
//        createToggleAllButton(
//            container,
//            'input[name="root"]'
//        )
//    );
//}

function renderRoots(tuning) {
    const container = document.getElementById("roots");

    container.replaceChildren();
    container.classList.add("checkbox-grid", "root-options");

    tuning.pitches.forEach(pitch => {
        const label = document.createElement("label");
        const checkbox = document.createElement("input");

        checkbox.type = "checkbox";
        checkbox.name = "root";
        checkbox.value = pitch.step;
        checkbox.checked = true;

        label.append(
            checkbox,
            pitch.names.join(" / ")
        );

        container.appendChild(label);
    });

    attachSummaryToggle(
        document.querySelector("#rootSettings > summary"),
        container,
        'input[name="root"]'
    );
}

//function renderRegisters(tuning) {
//    const registers = tuning.registers;
//
//    const minimum = document.getElementById("minimumRegister");
//    const maximum = document.getElementById("maximumRegister");
//
//    minimum.min = maximum.min = registers.min;
//    minimum.max = maximum.max = registers.max;
//
//    minimum.value = registers.defaultMin;
//    maximum.value = registers.defaultMax;
//
//    document.getElementById("registerLegend").textContent =
//        `${registers.name} Range`;
//
//    document.getElementById("minimumRegisterLabel").textContent =
//        `Minimum ${registers.name}`;
//
//    document.getElementById("maximumRegisterLabel").textContent =
//        `Maximum ${registers.name}`;
//
//    minimum.disabled = false;
//    maximum.disabled = false;
//}

function renderRegisters(tuning) {
    const registers = tuning.registers;

    const minimum = document.getElementById("minimumRegister");
    const maximum = document.getElementById("maximumRegister");

    const minimumPitch = document.getElementById("minimumPitch");
    const maximumPitch = document.getElementById("maximumPitch");

    const pitches = [...tuning.pitches].sort(
        (a, b) => a.step - b.step
    );

    // Populate both pitch selectors.
    for (const select of [minimumPitch, maximumPitch]) {
        select.replaceChildren();

        for (const pitch of pitches) {
            select.appendChild(
                new Option(
                    pitch.names.join(" / "),
                    String(pitch.step)
                )
            );
        }

        select.disabled = false;
    }

    // Default to the entire register range.
    minimumPitch.value = String(pitches[0].step);
    maximumPitch.value = String(
        pitches[pitches.length - 1].step
    );

    minimum.min = maximum.min = registers.min;
    minimum.max = maximum.max = registers.max;

    minimum.value = registers.defaultMin;
    maximum.value = registers.defaultMax;

    document.getElementById("registerLegend").textContent =
        "Pitch Range";

    document.getElementById("minimumRegisterLabel").textContent =
        registers.name;

    document.getElementById("maximumRegisterLabel").textContent =
        registers.name;

    minimum.disabled = false;
    maximum.disabled = false;
}

function renderStructures(categories) {
    const container = document.getElementById("structures");

    container.replaceChildren();

    categories.forEach(category => {
        const fieldset = document.createElement("details");
//        fieldset.open = true;

        const legend = document.createElement("summary");

        legend.textContent = category.name;
        fieldset.appendChild(legend);

        const structureGrid = document.createElement("div");
        structureGrid.className = "checkbox-grid structure-options";

        fieldset.appendChild(structureGrid);

        // Individual structure checkboxes
        category.structures.forEach(structure => {
            const label = document.createElement("label");
            const checkbox = document.createElement("input");

            checkbox.type = "checkbox";
            checkbox.name = "structure";
            checkbox.value = structure.id;
            checkbox.checked = true;

//            label.append(checkbox, structure.name);
//            fieldset.appendChild(label);
            label.append(checkbox, structure.name);
            structureGrid.appendChild(label);
        });

//        // Create toggle after checkboxes exist
//        fieldset.insertBefore(
//            createToggleAllButton(
//                fieldset,
//                'input[name="structure"]'
//            ),
//            legend.nextSibling
//        );

//        fieldset.appendChild(
//            renderCategoryInversions(category)
//        );
//
//        container.appendChild(fieldset);
        fieldset.appendChild(
            renderCategoryInversions(category)
        );

        attachSummaryToggle(
            legend,
            fieldset,
            'input[name="structure"], input[name="inversion"]'
        );

        container.appendChild(fieldset);
    });

    // Global structure and inversion selection
//    const globalControls = document.createElement("div");
//
//    globalControls.appendChild(
//        createToggleAllButton(
//            container,
//            'input[name="structure"], input[name="inversion"]',
//            "All Structures and Inversions"
//        )
//    );
//
//    container.prepend(globalControls);

    // Global structure and inversion selection
    attachSummaryToggle(
        document.querySelector("#harmonicSettings > summary"),
        container,
        'input[name="structure"], input[name="inversion"]'
    );
}

function renderCategoryInversions(category) {
    const fieldset = document.createElement("details");
//    fieldset.open = true;

    const legend = document.createElement("summary");

    legend.textContent = "Inversions";
    fieldset.appendChild(legend);

    const maxPositions = category.maxInversions;

    const inversionGrid = document.createElement("div");
    inversionGrid.className = "checkbox-grid inversion-options";

    fieldset.appendChild(inversionGrid);

    // Individual inversion checkboxes
    for (let i = 0; i < maxPositions; i++) {
        const label = document.createElement("label");
        const checkbox = document.createElement("input");

        checkbox.type = "checkbox";
        checkbox.name = "inversion";
        checkbox.dataset.category = category.id;
        checkbox.value = i;
//        checkbox.checked = i === 0;
        checkbox.checked = true;

        label.append(
            checkbox,
            i === 0 ? "Root Position" : `Inversion ${i}`
        );

//        fieldset.appendChild(label);
        inversionGrid.appendChild(label);
    }

    // Create toggle after checkboxes exist
//    fieldset.insertBefore(
//        createToggleAllButton(
//            fieldset,
//            'input[name="inversion"]'
//        ),
//        legend.nextSibling
//    );

    attachSummaryToggle(
        legend,
        fieldset,
        'input[name="inversion"]'
    );

    return fieldset;
}

function createToggleAllButton(container, selector, text = "All") {
    const label = document.createElement("label");
    const master = document.createElement("input");

    label.className = "toggle-all";

    master.type = "checkbox";

    label.append(master, text);

    const checkboxes = Array.from(
        container.querySelectorAll(selector)
    );

    function updateMaster() {
        const checkedCount = checkboxes.filter(
            checkbox => checkbox.checked
        ).length;

        master.disabled = checkboxes.length === 0;

        master.checked =
            checkboxes.length > 0 &&
            checkedCount === checkboxes.length;

        master.indeterminate =
            checkedCount > 0 &&
            checkedCount < checkboxes.length;

        label.title = master.checked
            ? "Deselect All"
            : "Select All";
    }

    master.addEventListener("change", () => {
        const checked = master.checked;

        checkboxes.forEach(checkbox => {
            checkbox.checked = checked;
        });

        checkboxes.forEach(checkbox => {
            checkbox.dispatchEvent(
                new Event("change", { bubbles: true })
            );
        });

        updateMaster();
    });

    checkboxes.forEach(checkbox => {
        checkbox.addEventListener("change", updateMaster);
    });

    updateMaster();

    return label;
}

function attachSummaryToggle(summary, container, selector) {
    // Remove any previous master control.
    summary.querySelector(".summary-toggle")?.remove();

    const toggle = createToggleAllButton(
        container,
        selector
    );

    toggle.classList.add("summary-toggle");

    // Keep checkbox interaction separate from collapsing.
    toggle.addEventListener("click", event => {
        event.stopPropagation();
    });

    toggle.addEventListener("keydown", event => {
        if (event.key === " " || event.key === "Enter") {
            event.stopPropagation();
        }
    });

    summary.appendChild(toggle);
}

function populateSelect(select, options, placeholder) {
    select.replaceChildren();

    const empty = new Option(placeholder, "");
    select.appendChild(empty);

    options.forEach(option => {
        select.appendChild(
            new Option(option.label, option.value)
        );
    });

    select.disabled = options.length === 0;

    if (options.length === 1) {
        select.value = options[0].value;
    }
}

function renderAnswerGrid(sequence, options, onPlay, onCheck) {
    const container = document.getElementById("answerGrid");

    container.replaceChildren();

    sequence.forEach((event, index) => {
        const fieldset = document.createElement("div");
        const isReference = index === 0;

        fieldset.classList.add("answer-event");
        fieldset.dataset.event = index;
        fieldset.setAttribute("role", "group");

        if (isReference) {
            fieldset.classList.add("reference-event");
        }

        const header = document.createElement("div");
        header.className = "event-header";

        const title = document.createElement("h3");
        title.className = "event-title";
        title.id = `eventTitle-${index}`;

        title.textContent = isReference
            ? "Event 1 (Reference)"
            : `Event ${index + 1}`;

        fieldset.setAttribute("aria-labelledby", title.id);

        const actions = document.createElement("div");
        actions.className = "event-actions";

        header.append(title, actions);

        const controls = document.createElement("div");
        controls.className = "event-controls";

        fieldset.append(header, controls);

        // Playback buttons
        const play = document.createElement("button");
        play.type = "button";
        play.textContent = "Play";

        const arpeggiate = document.createElement("button");
        arpeggiate.type = "button";
        arpeggiate.textContent = "Arpeggiate";

        play.addEventListener("click", () => {
            onPlay(event, false);
        });

        arpeggiate.addEventListener("click", () => {
            onPlay(event, true);
        });

//        fieldset.append(play, arpeggiate);
        actions.append(play, arpeggiate);

        // Helper for creating labeled dropdowns
        function createSelect(name, text) {
            const label = document.createElement("label");
            const select = document.createElement("select");

            label.className = "answer-control";
            select.name = name;

            label.append(text, select);
            controls.appendChild(label);

            return select;
        }

        const root = createSelect("answerRoot", "Root");

        const register = createSelect(
            "answerRegister",
            options.registerName
        );

        const category = createSelect("answerCategory", "Category");
        const structure = createSelect("answerStructure", "Structure");
        const inversion = createSelect("answerInversion", "Inversion");

        // Populate roots
        populateSelect(
            root,
            options.roots.map(pitch => ({
                value: pitch.step,
                label: pitch.names.join(" / ")
            })),
            "Select Root"
        );

        populateSelect(
            register,
            options.registers.map(item => ({
                value: item,
                label: String(item)
            })),
            `Select ${options.registerName}`
        );

        // Populate categories
        populateSelect(
            category,
            options.categories.map(item => ({
                value: item.id,
                label: item.name
            })),
            "Select Category"
        );

        function updateStructures() {
            const selectedCategory = options.categories.find(
                item => item.id === category.value
            );

            populateSelect(
                structure,
                (selectedCategory?.structures || []).map(item => ({
                    value: item.id,
                    label: item.name
                })),
                "Select Structure"
            );

            updateInversions();
        }

        function updateInversions() {
            const selectedCategory = options.categories.find(
                item => item.id === category.value
            );

            const selectedStructure =
                selectedCategory?.structures.find(
                    item => item.id === structure.value
                );

            populateSelect(
                inversion,
                (selectedStructure?.inversions || []).map(item => ({
                    value: item,
                    label: item === 0
                        ? "Root Position"
                        : `Inversion ${item}`
                })),
                "Select Inversion"
            );
        }

        category.addEventListener("change", updateStructures);
        structure.addEventListener("change", updateInversions);

        // Initialize cascading selections
        updateStructures();

        if (isReference) {
            const answer = event.referenceAnswer;
            root.value = String(answer.rootStep);
            register.value = String(answer.register);
            category.value = answer.category;
            updateStructures();
            structure.value = answer.structure;
            updateInversions();
            inversion.value = String(answer.inversion);

            // Lock the known reference answers.
            root.disabled = true;
            register.disabled = true;
            category.disabled = true;
            structure.disabled = true;
            inversion.disabled = true;
        } else {
            const check = document.createElement("button");
            check.type = "button";
            check.textContent = "Check";
            check.dataset.checkAnswer = "true";

//            const feedback = document.createElement("span");
            const feedback = document.createElement("span");
            feedback.className = "answer-feedback";
            feedback.setAttribute("role", "status");

            let answerRevision = 0;
            check.addEventListener("click", async () => {
                if (root.value === "" ||
                    register.value === "" ||
                    category.value === "" ||
                    structure.value === "" ||
                    inversion.value === "") {
                    fieldset.classList.remove("correct", "incorrect");
                    fieldset.classList.add("incomplete");
                    feedback.textContent = "Incomplete";
                    return;
                }

                const answer = {
                    rootStep: Number(root.value),
                    register: Number(register.value),
                    category: category.value,
                    structure: structure.value,
                    inversion: Number(inversion.value)
                };

                const revision = answerRevision;
                check.disabled = true;
                try {
                    const correct = await onCheck(index, answer);
                    if (!fieldset.isConnected || revision !== answerRevision) return;

                    fieldset.classList.remove("incomplete");
                    fieldset.classList.toggle("correct", correct);
                    fieldset.classList.toggle("incorrect", !correct);
                    feedback.textContent = correct ? "Correct" : "Incorrect";
                } catch (error) {
                    if (!fieldset.isConnected || revision !== answerRevision) return;
                    fieldset.classList.remove("correct", "incorrect", "incomplete");
                    feedback.textContent = error.message || "Unable to check answer.";
                } finally {
                    check.disabled = false;
                }
            });

            fieldset.addEventListener("change", () => {
                answerRevision++;
                fieldset.classList.remove("correct", "incorrect", "incomplete");
                feedback.textContent = "";
            });

            const footer = document.createElement("div");
            footer.className = "event-footer";

            footer.append(feedback, check);

            fieldset.appendChild(footer);
        }

        container.appendChild(fieldset);
    });
}