// Free Ear local guided views. Normal free practice is untouched.
// ?guided=assessment | ?guided=development | ?guided=test (legacy assessment alias)
(() => {
    "use strict";
    const requested = new URLSearchParams(location.search).get("guided");
    if (!["assessment", "development", "test"].includes(requested)) return;
    const assessment = requested !== "development";
    const mode = assessment ? "assessment" : "development";
    const $ = id => document.getElementById(id);
    const profileKey = "free-ear:guided-test:profile:v1";
    const assignmentKey = "free-ear:guided-test:assignment:v1";
    const config = $("configuration"), exercisePanel = $("exercise");
    const normalGenerate = $("generateSequence"), grid = $("answerGrid");
    const sequenceControls = $("sequenceControls");
    if (!config || !exercisePanel || !normalGenerate || !grid || !sequenceControls) return;

    const clone = value => JSON.parse(JSON.stringify(value));
    const viewUrl = view => {
        const url = new URL(location.href);
        if (view) url.searchParams.set("guided", view);
        else url.searchParams.delete("guided");
        return url.href;
    };
    // The real controls are moved rather than copied: existing playback and
    // tuning listeners continue to work, with no duplicate IDs.
    config.hidden = config.inert = true;
    if ($("about")) $("about").hidden = true;
    normalGenerate.hidden = true;
    exercisePanel.hidden = true;

    const style = document.createElement("style");
    style.textContent = `
        #guidedTest [hidden], #about[hidden], #configuration[hidden],
        #exercise[hidden], #generateSequence[hidden] { display:none!important; }
        #guidedTest .guided-fields { display:flex; flex-wrap:wrap; align-items:end; gap:12px; margin:12px 0; }
        #guidedTest .guided-fields .control { margin:0; min-width:0; }
        #guidedTest #guidedMusicalFields .control { flex:1 1 260px; }
        #guidedTest #guidedMusicalFields select { min-width:0; width:100%; }
        #guidedTest #guidedPlayback .control { flex:0 1 auto; }
        #guidedTest #preview { margin:0; }
        #guidedTest #guidedOptions[inert] { opacity:.65; }
        #guidedTest .guided-actions { display:flex; flex-wrap:wrap; gap:8px; margin:12px 0; }
        #guidedTest #guidedStart, #guidedTest #guidedHandoff {
            background:var(--accent); border-color:var(--accent); color:var(--background);
        }
        #guidedTest p { margin: .6rem 0; }
        #guidedTest #guidedStatus[data-error="true"] { color:#e56d71; }
        #guidedTest #guidedStatus { font-weight:500; }
        #guidedTest .guided-locked { color:var(--text-secondary); }
        #guidedTest #guidedAssessmentSummary { border-top:1px solid var(--border); margin-top:16px; padding-top:12px; }
        #guidedTest #guidedAssessmentSummary h3, #guidedTest #guidedAssessmentSummary h4 { margin: .8rem 0 .35rem; }
        #guidedTest #guidedAssessmentSummary ul { margin:.4rem 0 .8rem; padding-left:1.3rem; }
        #guidedTest #guidedAssessmentSummary li { margin:.35rem 0; }
        #guidedTest #guidedAssessmentSummary .guided-scope { color:var(--text-secondary); font-size:.9rem; }
        #guidedTest .guided-footer { margin-top:12px; padding-top:12px; border-top:1px solid var(--border); }
        #guidedTest .guided-footer summary { font-size:.9rem; color:var(--text-secondary); }
        #guidedNavigation { display:flex; flex-wrap:wrap; justify-content:center; gap:16px; margin:12px 0 0; font-size:.9rem; }
        @media(max-width:520px) {
            #guidedTest #guidedPlayback .control { flex:1 1 100px; }
            #guidedTest #guidedPlayback input, #guidedTest #guidedPlayback select { width:100%; min-width:0; }
        }
    `;
    document.head.append(style);

    const panel = document.createElement("details");
    panel.id = "guidedTest";
    panel.open = true;
    panel.innerHTML = `
        <summary>${assessment ? "Assessment" : "Daily Development"}</summary>
        <div id="guidedOptions">
            <div id="guidedMusicalFields" class="guided-fields" ${assessment ? "" : "hidden"}></div>
            <p id="guidedLocked" class="guided-locked" hidden></p>
            <div id="guidedPlayback" class="guided-fields"></div>
        </div>
        <div class="guided-actions">
            <button id="guidedStart" type="button" disabled>${assessment ? "Start Assessment" : "Start Practice"}</button>
            <button id="guidedNext" type="button" hidden>Next Exercise</button>
            <button id="guidedFinish" type="button" hidden>Finish Session</button>
            <button id="guidedHandoff" type="button" hidden>Begin Development</button>
        </div>
        <p id="guidedStatus" role="status" aria-live="polite">Loading…</p>
        <p id="guidedSummary" hidden></p>
        <section id="guidedAssessmentSummary" hidden></section>
        <details class="guided-footer" id="guidedDiagnostics">
            <summary>Local test tools</summary>
            <div class="guided-actions">
                <button id="guidedExport" type="button" disabled>Export Test Results</button>
                <button id="guidedReset" type="button" ${assessment ? "disabled" : "hidden"}>Reset Test Profile</button>
            </div>
            <p id="guidedDiagnosticNote"></p>
        </details>
    `;
    exercisePanel.before(panel);
    const options = $("guidedOptions"), start = $("guidedStart"), next = $("guidedNext");
    const finish = $("guidedFinish"), handoff = $("guidedHandoff"), reset = $("guidedReset");
    const exportButton = $("guidedExport"), status = $("guidedStatus"), summary = $("guidedSummary");
    const header = document.querySelector("header");
    let navigation = null;
    function addLink(parent, text, view) {
        const a = document.createElement("a");
        a.href = viewUrl(view);
        a.textContent = text;
        parent.append(a);
        return a;
    }
    // Keep Free Ear branding and distinguish the page titles.
    document.title = "Free Ear — " + (assessment ? "Assessment" : "Daily Development");
    if (header) {
        const subtitle = header.querySelector(".subtitle");
        const description = header.querySelector(".description");
        if (subtitle) subtitle.textContent = assessment ? "Assessment" : "Daily Development";
        if (description) description.hidden = true;
        navigation = document.createElement("nav");
        navigation.id = "guidedNavigation";
        navigation.setAttribute("aria-label", "Trainer views");
        addLink(navigation, "Free Practice", null);
        if (!assessment) addLink(navigation, "Assessment", "assessment");
        header.append(navigation);
    }

    let profile, assignment = null, run = null, lastExport = null;
    let assessmentResult = null, ready = false, busy = false;
    let storageMessage = "";
    const policy = {}; // Shared advancement rules; default daily plan is three exercises.
    const assessmentPolicy = {...policy, exerciseCount: 1};
    // Optional overrides for evidence thresholds only (see assessment.js).
    const assessmentLimits = {};

    function message(text, error = false) {
        status.textContent = text;
        status.dataset.error = String(error);
    }
    function setSummary(text) {
        summary.hidden = !text;
        summary.textContent = text;
    }
    function clearAssessmentSummary() {
        $("guidedAssessmentSummary").replaceChildren();
        $("guidedAssessmentSummary").hidden = true;
    }
    function renderAssessmentSummary(data) {
        const section = $("guidedAssessmentSummary");
        section.replaceChildren();
        const add = (tag, text, parent = section) => {
            const el = document.createElement(tag);
            el.textContent = text;
            parent.append(el);
            return el;
        };
        const list = lines => {
            const ul = document.createElement("ul");
            section.append(ul);
            for (const line of lines) add("li", line, ul);
        };
        add("h3", data.consensus ? "Assessment results" : "Partial assessment results");
        const scope = data.tracks ? "Category survey and controlled probes" :
            data.scope.defaultRootPosition ? "Root-position structures" : "Selected inversions";
        const note = add("p", data.tuning.name + " · " + data.library.name + " · " + scope +
            ". Coverage includes matching prior evidence; other playing conditions are not assessed here.");
        note.className = "guided-scope";
        if (!data.tracks) add("h4", "Structural recognition");
        const labels = {qualified:"qualified", provisional:"promising", needs_practice:"needs practice",
            limited:"limited evidence", unassessed:"unassessed", blocked:"unavailable"};
        if (!data.tracks) list(data.categories.map(c => c.name + ": " +
            Object.entries(c.coverage).filter(([,n]) => n > 0).map(([key,n]) => n + " " + labels[key]).join(" · ")));
        const describe = item => item.category + " — " + item.structure +
            (item.status === "provisional" ? " (promising; needs confirmation)" : "");
        const preview = items => {
            const lines = items.slice(0, 6).map(describe);
            if (items.length > lines.length) lines.push("And " + (items.length - lines.length) + " more in the category coverage above.");
            return lines;
        };
        if (data.tracks) {
            const names = new Map(data.categories.map(c => [c.categoryId,c.name]));
            const score = e => !e.measured ? "not measured" : e.correct + "/" + e.measured +
                " first-attempt acoustic matches" + (e.measured < 3 ? " (limited evidence)" : "");
            add("h4", "Harmonic shape recognition");
            list(data.tracks.harmonic.categories.map(c => (names.get(c.categoryId) ?? c.categoryId) + ": " + score(c)));
            add("h4", "Pitch movement and inversion");
            list([
                "Root pitch class, one register: " + score(data.tracks.rootMovement.sameRegister),
                "Root pitch class, register allowed to vary: " + score(data.tracks.rootMovement.pitchClassAcrossRegisters),
                "Root placement including register: " + score(data.tracks.rootMovement.variedRegister),
                "Fixed root, contrasting inversion shapes: " + score(data.tracks.inversion)
            ]);
            add("p", "These are separate evidence signals, not an overall rank. Untested structures and interpretations are not assumed mastered.");
            if (data.survey) {
                add("h4", "Survey coverage");
                list(data.survey.map(c => (names.get(c.categoryId) ?? c.categoryId) + ": " +
                    (!c.available ? "unavailable in range" : c.observations ? c.observations + " informative target(s)" : "no informative target")));
            }
        }
        if (!data.tracks && data.strengths.length) {
            add("h4", "Demonstrated or promising strengths");
            list(preview(data.strengths));
        }
        if (!data.tracks && data.priorities.length) {
            add("h4", "Areas to work on");
            list(preview(data.priorities));
        }
        if (data.placementFocus) {
            const focus = data.placementFocus;
            const label = {pitch_placement:"Pitch placement", structure_shape:"Structure shape",
                pitch_class_content:"Pitch-class content", mixed_recognition:"Recognition in context"}[focus.primarySignal];
            add("h4", "Suggested starting focus");
            add("p", label + " in " + focus.category + " — " + focus.structures.join(", ") + ".");
            add("p", focus.firstAttemptCorrect + "/" + focus.observations +
                " first-attempt answers on the sampled material across " + focus.exercises +
                " exercises. This is a provisional practice priority, not a finding of mastery or failure.");
        }
        if (!data.tracks && data.observations.length) {
            add("h4", "Observed first-attempt recognition");
            list(data.observations.map(d => d.label + ": " + d.correct + "/" + d.measured +
                (d.measured < 3 ? " (limited evidence)" : "")));
        }
        add("h4", "Recommended training");
        const recommendation = data.recommendation;
        if (recommendation?.exercises.length) {
            const action = {needs_practice:"Practice", limited:"Collect more evidence for",
                unassessed:"Assess", provisional:"Confirm", qualified:"Review"}[recommendation.status] ?? "Work on";
            if (data.tracks) add("p", "Practice the tracks independently; pitch-placement errors do not set your harmonic starting level.");
            else add("p", data.placementFocus &&
                data.placementFocus.categoryId === recommendation.categoryId
                ? "Practice the sampled contrast set while gathering more evidence."
                : action + " " + recommendation.category + " — " + recommendation.structure + ".");
            list(recommendation.exercises.map(e => {
                let text = e.repetitions + (e.repetitions === 1 ? " exercise" : " exercises") + " · " +
                    e.structures.join(", ") + " · " + (e.events - 1) + " target(s) each";
                const track = {harmonic_recognition:"Harmonic recognition", root_movement:"Root movement",
                    inversion_recognition:"Inversion recognition", harmonic_review:"Structural review",
                    integrated_recognition:"Integrated recognition"}[e.purpose];
                if (track) text = track + " · " + text + (e.reason ? " — " + e.reason : "");
                const movement = e.bassMovement;
                if (movement) text += " · Reassess bass movement: " +
                    (movement.direction === "any" ? "either direction" : movement.direction) +
                    ", " + movement.min + " tuning step(s)";
                return text;
            }));
        } else {
            add("p", data.session.informative
                ? "No feasible training assignment could be prepared under these conditions."
                : "Not enough usable listening-and-answer evidence to recommend a new assignment. Continue assessment.");
        }
        section.hidden = false;
    }
    function updateDiagnostics() {
        const scopes = profile?.scopes ?? [];
        const n = scopes.reduce((count, scope) => count + scope.conditions.length, 0);
        $("guidedDiagnosticNote").textContent =
            "Local test only · " + scopes.length + " profile scope(s) · " + n + " evidence condition(s)." +
            (storageMessage ? " " + storageMessage : "");
    }
    function readProfile() {
        try {
            const raw = sessionStorage.getItem(profileKey);
            if (!raw) return proficiency.create();
            const saved = JSON.parse(raw);
            if (saved?.schemaVersion !== 1 || !Array.isArray(saved.scopes))
                throw new Error("Incompatible test profile.");
            return saved;
        } catch {
            storageMessage = "Test profile storage unavailable or incompatible.";
            return proficiency.create();
        }
    }
    function saveProfile() {
        try {
            sessionStorage.setItem(profileKey, JSON.stringify(profile));
            storageMessage = "";
            return true;
        } catch {
            storageMessage = "Test profile could not be saved. Export before reloading.";
            return false;
        }
    }
    function systemMatches(tuningId, libraryId) {
        return currentSystem?.tuning.id === tuningId && currentSystem.libraryId === libraryId;
    }
    function definitionKey(tuning, library) {
        // One bounded local assignment, not a history. Invalidate if its
        // underlying definitions changed instead of silently switching systems.
        return JSON.stringify([tuning, library]);
    }
    function saveAssignment(value) {
        sessionStorage.setItem(assignmentKey, JSON.stringify(value));
        assignment = value;
    }
    function assignmentFor(active, plan) {
        return {
            schemaVersion: 1,
            tuningId: active.tuning.id,
            libraryId: active.library.id,
            definitions: definitionKey(active.tuning, active.library),
            base: clone(active.base),
            goal: {...active.goal, mode: "development"},
            plan: clone(plan)
        };
    }
    function validAssignment(value) {
        return value?.schemaVersion === 1 && typeof value.tuningId === "string" &&
            typeof value.libraryId === "string" && value.goal?.mode === "development" &&
            value.base?.tuningId === value.tuningId && value.base?.libraryId === value.libraryId &&
            value.plan?.mode === "development" && Array.isArray(value.plan.entries) &&
            value.plan.entries.every(e => Number.isInteger(e.repetitions) && e.repetitions > 0 &&
                e.configuration?.tuningId === value.tuningId &&
                e.configuration?.libraryId === value.libraryId) &&
            value.plan.entries.reduce((n,e)=>n+e.repetitions,0) <= 100;
    }
    function restorePlayback(playback) {
        $("bpm").value = playback.bpm;
        $("tone").value = playback.tone;
        $("toneLength").value = Math.round(playback.toneLength * 100);
    }
    function playbackSettings() {
        const playback = readPlaybackSettings();
        if (!Number.isFinite(playback.bpm) || playback.bpm < 30 || playback.bpm > 220 ||
            !Number.isFinite(playback.toneLength) || playback.toneLength < .1 || playback.toneLength > 1 ||
            !["triangle","sine","sawtooth","square","piano"].includes(playback.tone))
            throw new Error("Check the tempo and sound settings.");
        return playback;
    }

    function updateControls() {
        const active = !!run;
        const musicReady = !!currentSystem && !normalGenerate.disabled;
        const canStart = assessment ? musicReady : !!assignment?.plan?.entries.length;
        options.inert = busy || active || !ready;
        grid.inert = sequenceControls.inert = busy;
        if (navigation) navigation.inert = busy || active;
        start.hidden = active;
        start.disabled = !ready || !canStart || busy || active;
        start.textContent = assessment
            ? (lastExport ? (lastExport.assessmentSummary?.consensus ? "Reassess" : "Continue Assessment") : "Start Assessment")
            : (lastExport ? "Start Next Practice" : "Start Practice");
        next.hidden = !active;
        finish.hidden = !active;
        next.disabled = busy || !active || !run.exerciseId;
        finish.disabled = busy || !active;
        exportButton.disabled = busy || active || !lastExport;
        reset.disabled = busy || active || !ready;
        handoff.hidden = !assessment || !assessmentResult || active;
        handoff.disabled = busy || !ready || !assessmentResult;
        if (active) {
            const last = !assessment && run.position === run.budget - 1;
            next.textContent = last ? "Finish Session" : run.completed ? "Next Exercise" : "Skip Exercise";
            finish.textContent = assessment ? "Finish Assessment" : "Finish Session";
            finish.hidden = last;
        }
        updateDiagnostics();
    }
    function clearExercise(reason) {
        closeDisplayedExercise(reason);
        generatedSequence = [];
        grid.replaceChildren();
        $("playSequence").disabled = true;
        $("checkAll").disabled = true;
        $("sequenceOutput").textContent = "";
    }
    function currentEntry() { return run?.queue[run.position]; }
    function showExerciseProgress() {
        if (!run) return;
        const number = assessment ? `Exercise ${run.position + 1}` : `Exercise ${run.position + 1} of ${run.budget}`;
        const purpose = currentEntry()?.purpose;
        const track = {category_survey:"Category survey", root_movement:"Root movement",
            inversion_recognition:"Inversion recognition", harmonic_recognition:"Harmonic recognition",
            harmonic_review:"Structural review", integrated_recognition:"Integrated recognition"}[purpose];
        message(`${number} · ${run.resolved} of ${run.targets} answers correct.` +
            (run.completed ? " Complete." : "") + (track ? " " + track + "." : "") +
            (assessment && run.noRecentEvidence
                ? " Recent exercises provided no usable observations. Listen and answer, or finish whenever you prefer."
                : ""));
        updateControls();
    }
    async function refreshProgress(exerciseId) {
        const active = run;
        const report = await service.getReportingSnapshot();
        if (!active || run !== active || active.exerciseId !== exerciseId) return;
        const item = report?.exercises.find(e => e.exerciseId === exerciseId);
        if (!item) return;
        active.resolved = Math.max(active.resolved, item.summary.resolvedEvents);
        active.completed ||= item.summary.completed;
        showExerciseProgress();
    }
    async function displayCurrent() {
        const active = run;
        active.exerciseId = null;
        active.resolved = 0;
        active.completed = false;
        const entry = currentEntry();
        active.targets = entry.configuration.events - 1;
        const result = await generateDisplayedExercise(entry.configuration,
            id => { refreshProgress(id).catch(e => console.warn("Guided progress:", e)); });
        if (!result) throw new Error($("sequenceOutput").textContent || "Unable to generate planned exercise.");
        active.exerciseId = result.id;
        if (assessment) active.assessmentSteps.at(-1).exerciseId = result.id;
        exercisePanel.hidden = false;
        exercisePanel.open = true;
        showExerciseProgress();
    }
    async function begin() {
        if (!currentSystem || normalGenerate.disabled)
            throw new Error("Wait for the musical system to finish loading.");
        const {tuning, library} = await service.getPlanningDefinitions(currentSystem.tuning.id, currentSystem.libraryId);
        const playback = playbackSettings();
        let base, goal, plan;
        const assessmentSteps = [];
        if (assessment) {
            // Never inherit free-practice range, roots, inversions, movement,
            // length, or structure selection. Assessment has its own defaults.
            base = planner.defaultConfiguration(tuning, library);
            base.playback = playback;
            goal = {mode: "assessment", strategy: "independent-tracks"};
            plan = nextSurveyPlan({profile, tuning, library, goal, base, steps: assessmentSteps});
        } else {
            if (!validAssignment(assignment) || !systemMatches(assignment.tuningId, assignment.libraryId) ||
                assignment.definitions !== definitionKey(tuning, library))
                throw new Error("The assigned plan is no longer compatible. Return to assessment.");
            base = clone(assignment.base);
            base.playback = playback;
            goal = clone(assignment.goal);
            // Use the actual assigned exercises, NOT a new live plan from the
            // hidden free-practice controls. Only playback may be overridden.
            plan = clone(assignment.plan);
            for (const entry of plan.entries) entry.configuration.playback = clone(playback);
        }
        if (!plan?.entries.length) throw new Error(plan?.warnings?.join(" ") || "No feasible guided plan.");
        const existing = await service.getReportingSnapshot();
        if (existing?.active) throw new Error("A reporting session is already active. Refresh before starting.");
        clearExercise("guided_session_start");
        await service.startReportingSession();
        assessmentResult = null;
        setSummary("");
        clearAssessmentSummary();
        const queue = plan.entries.flatMap(e => Array.from({length: e.repetitions}, () => e));
        run = {base, tuning, library, goal, plan, queue,
            initialProfile: profile,
            budget: assessment ? null : queue.length,
            startedAt: Date.now(), assessmentDecision: null, recommendedPlan: null, noRecentEvidence: false,
            assessmentSteps,
            position: 0, exerciseId: null, targets: 0, resolved: 0, completed: false};
        updateControls();
        try { await displayCurrent(); }
        catch (error) {
            await endSession("guided_generation_failed");
            message("Unable to start planned exercise: " + error.message, true);
        }
    }
    function planningStep(plan, probe) {
        return {probe: clone(probe), focus: clone(plan.focus),
            purpose: plan.entries[0]?.purpose ?? null, categoryId: plan.entries[0]?.categoryId ?? probe.categoryId ?? null,
            reason: plan.entries[0]?.reason ?? plan.warnings?.join(" ") ?? null,
            unavailable: !plan.entries.length, exerciseId: null};
    }
    function nextSurveyPlan({profile, tuning, library, goal, base, steps, result=null}) {
        // Record unavailable probes too, so an infeasible category cannot
        // trap the survey. Only actual generated exercises supply evidence.
        for (;;) {
            const probe = assessmentWorkflow.nextProbe({library, goal, steps, result, base,
                policy: planner.normalizePolicy(policy)});
            if (!probe) return null;
            const plan = planner.plan({profile, tuning, library, goal, baseConfiguration: base,
                policy: assessmentPolicy, probe});
            steps.push(planningStep(plan, probe));
            if (plan.entries.length) return plan;
        }
    }
    async function planNextAssessmentExercise(active) {
        const snapshot = await service.getReportingSnapshot();
        if (!snapshot) throw new Error("Assessment report is unavailable.");
        const result = analysis.analyze(snapshot, {includeDetails: true});
        const interimProfile = proficiency.update(active.initialProfile, result);
        const nextPlan = nextSurveyPlan({profile: interimProfile, tuning: active.tuning,
            library: active.library, goal: active.goal, base: active.base,
            steps: active.assessmentSteps, result});
        if (nextPlan) {
            active.queue.push(nextPlan.entries[0]);
            const decision = assessmentWorkflow.evaluateSurvey({plan: nextPlan, result, base: active.base,
                library: active.library, steps: active.assessmentSteps, limits: assessmentLimits});
            active.noRecentEvidence = decision.noRecentEvidence;
            return true;
        }
        const plan = planner.plan({profile: interimProfile, tuning: active.tuning, library: active.library,
            baseConfiguration: active.base, goal: {...active.goal, mode: "development"}, policy});
        active.assessmentDecision = assessmentWorkflow.evaluateSurvey({plan, result,
            base: active.base, library: active.library, steps: active.assessmentSteps,
            elapsedMs: Date.now() - active.startedAt, limits: assessmentLimits});
        active.recommendedPlan = plan;
        return false;
    }
    async function endSession(reason = "guided_session_finished") {
        const active = run;
        if (!active) return;
        clearExercise(reason);
        exercisePanel.hidden = true;
        let report;
        try { report = await service.endReportingSession(); }
        finally { run = null; updateControls(); }
        if (!report) throw new Error("No guided session report was available.");
        lastExport = {report, analysis: null, profile: null, nextPlan: null,
            ...(assessment ? {assessmentSteps: active.assessmentSteps} : {})};
        try {
            const result = analysis.analyze(report, {includeDetails: assessment});
            // Keep the test export compact: the detailed targets already exist
            // in the raw report and are only needed for the placement decision.
            const {exercises: details, ...compact} = result;
            lastExport.analysis = compact;
            profile = proficiency.update(active.initialProfile, result);
            const saved = saveProfile();
            lastExport.profile = profile;
            const nextPlan = planner.plan({profile, tuning: active.tuning, library: active.library,
                baseConfiguration: active.base, goal: active.goal, policy});
            lastExport.nextPlan = nextPlan;
            const s = result.summary;
            const pct = s.firstAttemptAccuracy === null ? "not measured" : Math.round(100 * s.firstAttemptAccuracy) + "%";
            setSummary(`${s.exercisesCompleted}/${s.exercisesGenerated} exercises completed · First attempt: ${pct}.`);
            if (assessment) {
                const candidatePlan = active.recommendedPlan ?? planner.plan({
                    profile, tuning: active.tuning, library: active.library,
                    baseConfiguration: active.base, goal: {...active.goal, mode: "development"}, policy
                });
                let decision = active.assessmentDecision ?? assessmentWorkflow.evaluateSurvey({
                    plan: candidatePlan, result, base: active.base, library: active.library,
                    steps: active.assessmentSteps, elapsedMs: Date.now() - active.startedAt, limits: assessmentLimits
                });
                // An explicit early finish is partial unless the final evidence
                // independently satisfies the consensus rule.
                if (reason === "guided_generation_failed")
                    decision = {...decision, stop: true, consensus: false, reason: "generation_failed"};
                else if (!decision.stop)
                    decision = {...decision, stop: true, consensus: false, reason: "manual"};
                let developmentPlan = null;
                if (decision.usableObservations > 0) {
                    developmentPlan = candidatePlan;
                    if (saved && developmentPlan.entries.length)
                        assessmentResult = assignmentFor(active, developmentPlan);
                }
                const placement = assessmentWorkflow.summary({
                    plan: nextPlan, developmentPlan, result, decision,
                    library: active.library, tuning: active.tuning, base: active.base
                });
                lastExport.assessmentDecision = decision;
                lastExport.assessmentSummary = placement;
                lastExport.developmentPlan = developmentPlan;
                renderAssessmentSummary(placement);
                message(placement.explanation + (assessmentResult
                    ? " Your recommended plan is ready."
                    : storageMessage ? " " + storageMessage
                    : " Continue assessment to prepare a plan."));
            } else {
                if (!saved) throw new Error("Profile not saved; next assignment was not replaced.");
                saveAssignment(assignmentFor(active, nextPlan));
                message(nextPlan.entries.length ? "Session analyzed. Your next practice plan is ready."
                    : "Practice analyzed, but no feasible next plan. Return to assessment.", !nextPlan.entries.length);
            }
        } catch (error) {
            message("Session ended; processing stopped: " + error.message + ". Export Test Results to inspect it.", true);
        }
        updateControls();
    }
    async function advance() {
        if (!run) return;
        if (!assessment && run.position === run.budget - 1) return endSession();
        clearExercise(run.completed ? "guided_next" : "guided_skipped");
        run.position++;
        try {
            // Daily development executes the assigned sequence unchanged.
            // Assessment asks the same planner for a fresh single exercise.
            if (assessment && !await planNextAssessmentExercise(run))
                return await endSession("guided_assessment_finished");
            await displayCurrent();
        }
        catch (error) {
            await endSession("guided_generation_failed");
            message("Unable to generate next exercise: " + error.message, true);
        }
    }
    async function perform(action) {
        if (busy || !ready) return;
        busy = true;
        updateControls();
        try { await action(); }
        catch (error) { message(error.message || String(error), true); }
        finally { busy = false; updateControls(); }
    }
    start.addEventListener("click", () => void perform(begin));
    next.addEventListener("click", () => void perform(advance));
    finish.addEventListener("click", () => void perform(() => endSession("guided_finished_early")));
    handoff.addEventListener("click", () => void perform(async () => {
        if (!assessment || !assessmentResult) return;
        // Musical or playback changes invalidate the offered handoff. It is
        // based on the last analyzed assessment, not arbitrary hidden fields.
        if (!systemMatches(assessmentResult.tuningId, assessmentResult.libraryId)) return;
        if (!confirm("Use these assessment results to create or replace the local development plan?")) return;
        saveAssignment(assessmentResult);
        location.assign(viewUrl("development"));
    }));
    reset.addEventListener("click", () => {
        if (!assessment || busy || run || !ready) return;
        if (!confirm("Reset the local test profile and development plan? Free Practice saved settings are not affected.")) return;
        try {
            sessionStorage.removeItem(profileKey);
            sessionStorage.removeItem(assignmentKey);
            storageMessage = "";
        } catch {
            message("Unable to clear test storage.", true);
            return;
        }
        profile = proficiency.create();
        assignment = assessmentResult = lastExport = null;
        setSummary("");
        clearAssessmentSummary();
        message("Test profile and plan reset.");
        updateControls();
    });
    exportButton.addEventListener("click", () => {
        if (!lastExport || busy || run) return;
        const blob = new Blob([JSON.stringify(lastExport, null, 2)], {type: "application/json"});
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = "free-ear-guided-test.json";
        document.body.append(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    options.addEventListener("change", event => {
        if (run || busy) return;
        if (!assessment) return; // Daily plan stays locked, including on playback edits.
        assessmentResult = null;
        setSummary("");
        clearAssessmentSummary();
        message("Start assessment with these settings.");
        updateControls();
        // Existing musical change handlers synchronously disable Generate while
        // loading the new catalog. Wait for the controls/currentSystem, without
        // attaching a second loader or racing the original listeners.
        if (["tuning", "structureLibrary"].includes(event.target.id))
            waitForMusicalChange();
    });
    let changeTicket = 0;
    async function waitForMusicalChange() {
        const ticket = ++changeTicket;
        const deadline = Date.now() + 30000;
        while (ticket === changeTicket && $("tuning").disabled && Date.now() < deadline)
            await new Promise(resolve => setTimeout(resolve, 50));
        if (ticket !== changeTicket || run) return;
        updateControls();
        if (!currentSystem) message($("sequenceOutput").textContent || "Unable to load the selected musical system.", true);
    }

    function moveControl(id, destination) {
        const control = $(id);
        if (!control) throw new Error("Missing trainer control: " + id);
        destination.append(control.closest(".control") || control);
    }
    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = src;
            script.onload = resolve;
            script.onerror = () => reject(new Error("Unable to load " + src));
            document.head.append(script);
        });
    }
    (async () => {
        try {
            if (typeof configurationReady !== "undefined") await configurationReady;
            if (typeof analysis === "undefined") await loadScript("analysis.js");
            if (typeof proficiency === "undefined") await loadScript("proficiency.js");
            if (typeof planner === "undefined") await loadScript("planner.js");
            if (assessment && typeof assessmentWorkflow === "undefined") await loadScript("assessment.js");
            if (typeof generateDisplayedExercise !== "function" || typeof service.getPlanningDefinitions !== "function")
                throw new Error("Install the previous guided-training update first.");
            profile = readProfile();
            for (const id of ["bpm", "tone", "toneLength", "preview"]) moveControl(id, $("guidedPlayback"));
            if (assessment) {
                for (const id of ["tuning", "structureLibrary"]) moveControl(id, $("guidedMusicalFields"));
                // A prior daily assignment can still be opened; merely
                // revisiting assessment does not replace it.
                try {
                    const raw = sessionStorage.getItem(assignmentKey);
                    if (navigation && raw && validAssignment(JSON.parse(raw)))
                        addLink(navigation, "Daily Development", "development");
                } catch { /* Invalid assignment is not offered. */ }
                ready = true;
                message(currentSystem ? "Choose your tuning and structure library, then start assessment."
                    : $("sequenceOutput").textContent || "Choose a compatible musical system.", !currentSystem);
            } else {
                const raw = sessionStorage.getItem(assignmentKey);
                const saved = raw ? JSON.parse(raw) : null;
                if (!validAssignment(saved)) {
                    options.hidden = true;
                    message("No local development plan. Complete an assessment session and choose Begin Development.");
                    return;
                }
                await updateMusicalSettings(async () => {
                    $("tuning").value = saved.tuningId;
                    if ($("tuning").value !== saved.tuningId) throw new Error("Assigned tuning is not available.");
                    await loadTuning(saved.tuningId, saved.libraryId);
                });
                if (!systemMatches(saved.tuningId, saved.libraryId))
                    throw new Error("The assigned musical system is unavailable. Return to assessment.");
                const {tuning, library} = await service.getPlanningDefinitions(saved.tuningId, saved.libraryId);
                if (definitionKey(tuning, library) !== saved.definitions)
                    throw new Error("The assigned musical definitions changed. Return to assessment to make a new plan.");
                assignment = saved;
                restorePlayback(saved.base.playback);
                $("guidedLocked").textContent = tuning.name + " · " + library.name;
                $("guidedLocked").hidden = false;
                ready = true;
                message(assignment.plan.entries.length ? "Your assigned practice is ready."
                    : "No feasible assigned practice. Return to assessment.", !assignment.plan.entries.length);
            }
        } catch (error) {
            if (!assessment) options.hidden = true;
            message(error.message || String(error), true);
        } finally { updateControls(); }
    })();
})();
