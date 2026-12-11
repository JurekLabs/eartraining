let audioContext;

async function playTone(
    frequency,
    duration,
    tone = "triangle",
    startTime = null
) {
    // Create a shared audio context if one doesn't exist.
    if (!audioContext) {
        audioContext = new AudioContext();
    }

    // Resume audio if suspended by the browser.
    if (audioContext.state === "suspended") {
        await audioContext.resume();
    }

    // Create the sound and volume control.
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();

    oscillator.frequency.value = frequency;

    // Select the waveform.
    if (tone === "piano") {
        const real = new Float32Array([0, 1, 0.5, 0.25, 0.15, 0.08]);
        const imag = new Float32Array(real.length);

        const wave = audioContext.createPeriodicWave(real, imag);
        oscillator.setPeriodicWave(wave);
    } else {
        oscillator.type = tone;
    }

    // Connect the audio components.
    oscillator.connect(gain);
    gain.connect(audioContext.destination);

//    const start = audioContext.currentTime;
    const start = startTime ?? audioContext.currentTime;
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

async function playStructure(
    frequencies,
    duration,
    tone = "triangle",
    startTime = null
) {
    if (!audioContext) {
        audioContext = new AudioContext();
    }

    if (audioContext.state === "suspended") {
        await audioContext.resume();
    }

    const start = startTime ?? audioContext.currentTime + 0.02;

    frequencies.forEach(frequency => {
        playTone(frequency, duration, tone, start);
    });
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

    if (!audioContext) {
        audioContext = new AudioContext();
    }

    if (audioContext.state === "suspended") {
        await audioContext.resume();
    }

    const beatDuration = 60 / bpm;
    const toneDuration = beatDuration * toneLength;
    const startTime = audioContext.currentTime + 0.05;

    frequencySequence.forEach((frequencies, index) => {
        playStructure(
            frequencies,
            toneDuration,
            tone,
            startTime + index * beatDuration
        );
    });
}