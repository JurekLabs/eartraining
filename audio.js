// Shared Web Audio context, created only in response to playback.
let audioContext;

function releaseAudioContext() {
    const context = audioContext;
    // Detach immediately so pending playback cannot reuse this context.
    audioContext = undefined;

    if (context && context.state !== "closed") {
        context.close().catch(error => {
            console.warn("Unable to close audio context:", error);
        });
    }
}

// Mobile browsers may leave an existing context silent after another
// tab or app takes control of audio. Do not reuse it after backgrounding.
document.addEventListener("visibilitychange", () => {
    if (document.hidden) releaseAudioContext();
});
window.addEventListener("pagehide", releaseAudioContext);

async function ensureAudioContext() {
    if (document.hidden) return null;

    if (audioContext &&
        ["closed", "interrupted"].includes(audioContext.state)) {
        releaseAudioContext();
    }

    if (!audioContext) {
        audioContext = new AudioContext();
    }

    const context = audioContext;

    try {
        // Call resume from the playback gesture, not a visibility handler.
        if (context.state !== "running") {
            let timeout;
            try {
                await Promise.race([
                    context.resume(),
                    new Promise((_, reject) => {
                        timeout = setTimeout(() => reject(
                            new Error("Audio context did not resume. Try playing again.")
                        ), 3000);
                    })
                ]);
            } finally {
                clearTimeout(timeout);
            }
        }

        // The user may have switched tabs while resume was pending.
        if (context !== audioContext || document.hidden) return null;

        if (context.state !== "running") {
            throw new Error("Audio context is not running. Try playing again.");
        }

        return context;
    } catch (error) {
        if (context !== audioContext || document.hidden) return null;
        // A failed or stuck context must not poison the next Play tap.
        releaseAudioContext();
        throw error;
    }
}

// Schedule all notes for a playback request on the same audio context.
function scheduleTone(context, frequency, duration, tone, startTime) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();

    oscillator.frequency.value = frequency;

    // Select the waveform.
    if (tone === "piano") {
        const real = new Float32Array([0, 1, 0.5, 0.25, 0.15, 0.08]);
        const imag = new Float32Array(real.length);

        const wave = context.createPeriodicWave(real, imag);
        oscillator.setPeriodicWave(wave);
    } else {
        oscillator.type = tone;
    }

    // Connect the audio components.
    oscillator.connect(gain);
    gain.connect(context.destination);

    const start = startTime ?? context.currentTime;
    const end = start + duration;
    const attack = Math.min(0.01, duration / 4);
    const release = Math.min(0.05, duration / 4);
    const volume = 0.12;

    // Shape the volume to avoid audible clicks.
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + attack);

    if (tone === "piano") {
        gain.gain.exponentialRampToValueAtTime(0.0001, end);
    } else {
        gain.gain.setValueAtTime(volume, end - release);
        gain.gain.linearRampToValueAtTime(0, end);
    }

    // Play the sound.
    oscillator.start(start);
    oscillator.stop(end);

    // Clean up when playback finishes.
    oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
    };
}

function scheduleStructure(context, frequencies, duration, tone, startTime) {
    frequencies.forEach(frequency => {
        scheduleTone(context, frequency, duration, tone, startTime);
    });
}

async function playTone(
    frequency,
    duration,
    tone = "triangle",
    startTime = null
) {
    const context = await ensureAudioContext();
    if (!context || context !== audioContext || document.hidden) return;

    scheduleTone(context, frequency, duration, tone, startTime);
}

async function playStructure(
    frequencies,
    duration,
    tone = "triangle",
    startTime = null
) {
    const context = await ensureAudioContext();
    if (!context || context !== audioContext || document.hidden) return;

    const start = startTime ?? context.currentTime + 0.02;
    scheduleStructure(context, frequencies, duration, tone, start);
}

async function playEventSequence(
    frequencySequence,
    bpm,
    tone = "triangle",
    toneLength = 1
) {
    if (!Number.isFinite(bpm) || bpm <= 0) {
        throw new Error("Invalid BPM.");
    }

    if (!Number.isFinite(toneLength) ||
        toneLength <= 0 || toneLength > 1) {
        throw new Error("Invalid tone length.");
    }

    const context = await ensureAudioContext();
    if (!context || context !== audioContext || document.hidden) return;

    const beatDuration = 60 / bpm;
    const toneDuration = beatDuration * toneLength;
    const startTime = context.currentTime + 0.05;

    frequencySequence.forEach((frequencies, index) => {
        scheduleStructure(
            context,
            frequencies,
            toneDuration,
            tone,
            startTime + index * beatDuration
        );
    });
}
